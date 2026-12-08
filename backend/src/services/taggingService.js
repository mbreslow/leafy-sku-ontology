import crypto from "node:crypto";
import { getConfig } from "../config.js";
import { sanitizeInspector } from "../db/client.js";
import { REPLAY_SUGGESTIONS } from "../seed/replayFixtures.js";
import { callLiveLlm } from "./llmAdapter.js";
import { expandConcept, resolveBreadcrumbsForConceptIds } from "./taxonomyService.js";

const MAX_CANDIDATES = 10;
const MAX_SUGGESTIONS = 5;
const MAX_MISSING_PROPOSALS = 3;

function normalizeTokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function getInputFieldValue(inputSnapshot, fieldPath) {
  if (!fieldPath || typeof fieldPath !== "string") return undefined;
  const parts = fieldPath.split(".");
  let cur = inputSnapshot;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in cur) {
      cur = cur[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

function evidenceMatchesInput(inputSnapshot, evidence) {
  if (!evidence || typeof evidence !== "object") return false;
  if (!evidence.field || evidence.value === undefined || evidence.value === null) return false;
  const actual = getInputFieldValue(inputSnapshot, evidence.field);
  if (actual === undefined || actual === null) return false;

  const actualStr = Array.isArray(actual)
    ? actual.join(" ").toLowerCase()
    : typeof actual === "object"
      ? JSON.stringify(actual).toLowerCase()
      : String(actual).toLowerCase();
  const claimedStr = String(evidence.value).trim().toLowerCase();
  if (!claimedStr) return false;

  return actualStr.includes(claimedStr);
}

export function validateProposalOutput({
  output,
  inputSnapshot,
  candidateIds,
  validTaxonomyNodeIds,
}) {
  const errors = [];
  const candidateSet = new Set(candidateIds);
  const validNodeSet = new Set(validTaxonomyNodeIds);

  if (!output || typeof output !== "object") {
    throw new Error("Proposal output must be a JSON object.");
  }

  const rawSuggestions = Array.isArray(output.suggestions) ? output.suggestions : [];
  const rawMissing = Array.isArray(output.missingConceptProposals)
    ? output.missingConceptProposals
    : [];

  if (rawSuggestions.length > MAX_SUGGESTIONS) {
    errors.push(`Too many suggestions (${rawSuggestions.length} > max ${MAX_SUGGESTIONS}).`);
  }
  if (rawMissing.length > MAX_MISSING_PROPOSALS) {
    errors.push(`Too many missing-concept proposals (${rawMissing.length} > max ${MAX_MISSING_PROPOSALS}).`);
  }

  const seenConceptIds = new Set();
  const validatedSuggestions = [];

  for (const s of rawSuggestions) {
    if (!s || typeof s !== "object") {
      errors.push("Malformed suggestion entry.");
      continue;
    }
    if (!validNodeSet.has(s.conceptId)) {
      errors.push(`Unknown conceptId '${s.conceptId}' does not exist in taxonomy.`);
      continue;
    }
    if (!candidateSet.has(s.conceptId)) {
      errors.push(`Selected conceptId '${s.conceptId}' was not in the retrieved candidate list.`);
      continue;
    }
    if (seenConceptIds.has(s.conceptId)) {
      errors.push(`Duplicate suggestion for conceptId '${s.conceptId}'.`);
      continue;
    }
    if (!evidenceMatchesInput(inputSnapshot, s.evidence)) {
      errors.push(
        `Evidence for '${s.conceptId}' (${s.evidence?.field}: ${s.evidence?.value}) is missing or not present in SKU input.`,
      );
      continue;
    }
    seenConceptIds.add(s.conceptId);
    validatedSuggestions.push({
      conceptId: s.conceptId,
      evidence: {
        field: String(s.evidence.field),
        value: String(s.evidence.value),
      },
      rationale: String(s.rationale || "").slice(0, 400),
      decision: "pending",
    });
  }

  const validatedMissing = [];
  for (const m of rawMissing) {
    if (!m || typeof m !== "object") {
      errors.push("Malformed missing-concept proposal.");
      continue;
    }
    if (!m.proposedLabel || typeof m.proposedLabel !== "string") {
      errors.push("Missing-concept proposal requires proposedLabel.");
      continue;
    }
    if (!validNodeSet.has(m.proposedParentId)) {
      errors.push(`Invalid proposedParentId '${m.proposedParentId}' for missing concept '${m.proposedLabel}'.`);
      continue;
    }
    if (!evidenceMatchesInput(inputSnapshot, m.evidence)) {
      errors.push(
        `Evidence for missing concept '${m.proposedLabel}' is missing or not present in SKU input.`,
      );
      continue;
    }
    validatedMissing.push({
      proposalId: `gap:${crypto.randomUUID().slice(0, 8)}`,
      proposedLabel: m.proposedLabel.trim(),
      proposedParentId: m.proposedParentId,
      evidence: {
        field: String(m.evidence.field),
        value: String(m.evidence.value),
      },
      rationale: String(m.rationale || "").slice(0, 400),
      status: "queued",
    });
  }

  if (errors.length > 0) {
    const err = new Error(`Proposal validation rejected: ${errors.join("; ")}`);
    err.validationErrors = errors;
    err.status = 422;
    throw err;
  }

  const uncertainty = ["low", "medium", "high"].includes(output.uncertainty)
    ? output.uncertainty
    : validatedSuggestions.length === 0
      ? "high"
      : "medium";

  return {
    suggestions: validatedSuggestions,
    uncertainty,
    abstainedReason: output.abstainedReason ? String(output.abstainedReason) : null,
    missingConceptProposals: validatedMissing,
  };
}

export async function retrieveCandidateConcepts(db, sku, { branchConceptId, taxonomyVersion }) {
  let scopedNodes = await db
    .collection("taxonomy_nodes")
    .find({ taxonomyVersion })
    .sort({ label: 1 })
    .toArray();

  if (branchConceptId) {
    const branch = await expandConcept(db, branchConceptId, {
      direction: "descendants",
      hops: 6,
      includeLateral: false,
      taxonomyVersion,
    });
    if (branch) {
      const allowed = new Set(branch.hierarchyConceptIds);
      scopedNodes = scopedNodes.filter((n) => allowed.has(n._id));
    }
  }

  const skuText = [
    sku.name,
    sku.description,
    JSON.stringify(sku.attributes || {}),
  ]
    .join(" ")
    .toLowerCase();
  const skuTokens = new Set(normalizeTokens(skuText));

  const scored = scopedNodes.map((node) => {
    const labelLower = node.label.toLowerCase();
    let score = 0;
    if (skuText.includes(labelLower)) score += 10;

    for (const syn of node.synonyms || []) {
      const synLower = syn.toLowerCase();
      if (skuText.includes(synLower)) score += 7;
      for (const tok of normalizeTokens(synLower)) {
        if (skuTokens.has(tok)) score += 2;
      }
    }

    for (const tok of normalizeTokens(node.label)) {
      if (skuTokens.has(tok)) score += 4;
    }
    for (const tok of normalizeTokens(node.description)) {
      if (skuTokens.has(tok)) score += 1;
    }

    return { node, score };
  });

  scored.sort((a, b) => b.score - a.score || a.node.label.localeCompare(b.node.label));
  const topCandidates = scored.slice(0, MAX_CANDIDATES).map((item) => item.node);
  const breadcrumbs = await resolveBreadcrumbsForConceptIds(
    db,
    topCandidates.map((c) => c._id),
    taxonomyVersion,
  );

  return topCandidates.map((c) => ({
    ...c,
    breadcrumb: breadcrumbs[c._id] || [{ id: c._id, label: c.label }],
    breadcrumbLabels: (breadcrumbs[c._id] || []).map((b) => b.label).join(" -> "),
  }));
}

export async function createTaggingSuggestion(
  db,
  { skuId, mode = "replay", branchConceptId = null, taxonomyVersion },
) {
  const started = performance.now();
  const normalizedMode = mode === "live" ? "live" : "replay";

  const sku = await db.collection("merchant_skus").findOne({ _id: skuId, taxonomyVersion });
  if (!sku) {
    const err = new Error(`SKU '${skuId}' not found.`);
    err.status = 404;
    throw err;
  }

  const allNodes = await db
    .collection("taxonomy_nodes")
    .find({ taxonomyVersion })
    .sort({ label: 1 })
    .toArray();
  const validNodeIds = allNodes.map((n) => n._id);

  const candidates = await retrieveCandidateConcepts(db, sku, {
    branchConceptId,
    taxonomyVersion,
  });
  const candidateIds = candidates.map((c) => c._id);

  const inputSnapshot = {
    skuId: sku._id,
    merchantId: sku.merchantId,
    sourceSkuId: sku.sourceSkuId,
    name: sku.name,
    description: sku.description,
    attributes: sku.attributes,
    sourceMetadata: sku.sourceMetadata,
    taxonomyVersion,
  };

  let rawOutput;
  let modelInfo;

  if (normalizedMode === "replay") {
    const fixture = REPLAY_SUGGESTIONS[sku._id];
    if (!fixture) {
      const err = new Error(
        `No saved replay suggestion fixture exists for SKU '${sku._id}'. Try Mac & Cheese, Malbec, or House Special, or configure Live LLM mode.`,
      );
      err.status = 404;
      throw err;
    }
    rawOutput = fixture;
    modelInfo = {
      model: "replay-fixture-authored",
      promptVersion: fixture.promptVersion || "replay-fixture-v1",
      latencyMs: Number((performance.now() - started).toFixed(2)),
    };
  } else {
    const liveResult = await callLiveLlm({
      sku,
      candidates,
      taxonomyVersion,
      allConcepts: allNodes,
    });
    rawOutput = liveResult.output;
    modelInfo = liveResult.modelInfo;
  }

  const validated = validateProposalOutput({
    output: rawOutput,
    inputSnapshot,
    candidateIds,
    validTaxonomyNodeIds: validNodeIds,
  });

  const now = new Date().toISOString();
  const reviewDoc = {
    _id: `review:${sku._id}:${Date.now()}`,
    skuId: sku._id,
    taxonomyVersion,
    mode: normalizedMode,
    status: "pending",
    inputSnapshot,
    candidateIds,
    candidatesSummary: candidates.map((c) => ({
      _id: c._id,
      label: c.label,
      breadcrumbLabels: c.breadcrumbLabels,
    })),
    modelInfo,
    suggestions: validated.suggestions,
    uncertainty: validated.uncertainty,
    abstainedReason: validated.abstainedReason,
    missingConceptProposals: validated.missingConceptProposals,
    reviewerIdentity: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await db.collection("tagging_reviews").insertOne(reviewDoc);

  return {
    review: reviewDoc,
    sku,
    inspector: sanitizeInspector({
      operation: "createTaggingSuggestion",
      mode: normalizedMode,
      branchConceptId: branchConceptId || null,
      retrievedCandidateCount: candidates.length,
      candidateIds,
      modelInfo,
      authoritativeSkuTagsModified: false,
      elapsedMs: Number((performance.now() - started).toFixed(2)),
    }),
  };
}

export async function applyReviewDecision(
  db,
  client,
  { reviewId, decisions = {}, removeConceptIds = [], reviewerIdentity, taxonomyVersion },
) {
  const cfg = getConfig();
  const actor = reviewerIdentity || cfg.reviewerIdentity;
  const started = performance.now();

  let updatedReview = null;
  let updatedSku = null;

  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const review = await db
        .collection("tagging_reviews")
        .findOne({ _id: reviewId }, { session });
      if (!review) {
        const err = new Error(`Tagging review '${reviewId}' not found.`);
        err.status = 404;
        throw err;
      }

      const sku = await db
        .collection("merchant_skus")
        .findOne({ _id: review.skuId, taxonomyVersion }, { session });
      if (!sku) {
        const err = new Error(`SKU '${review.skuId}' not found.`);
        err.status = 404;
        throw err;
      }

      const nextSuggestions = (review.suggestions || []).map((s) => {
        const chosen = decisions[s.conceptId];
        if (chosen === "accepted" || chosen === "rejected" || chosen === "pending") {
          return { ...s, decision: chosen };
        }
        return s;
      });

      const acceptedIds = nextSuggestions
        .filter((s) => s.decision === "accepted")
        .map((s) => s.conceptId);

      // Preserve existing accepted direct tags unless explicitly removed
      const removeSet = new Set(Array.isArray(removeConceptIds) ? removeConceptIds : []);
      const mergedConceptSet = new Set(
        (sku.conceptIds || []).filter((id) => !removeSet.has(id)),
      );
      for (const id of acceptedIds) {
        if (!removeSet.has(id)) mergedConceptSet.add(id);
      }
      const nextConceptIds = [...mergedConceptSet];

      const nextTagStatus =
        nextConceptIds.length > 0
          ? "accepted"
          : review.abstainedReason
            ? "abstained"
            : "untagged";

      const now = new Date().toISOString();

      await db.collection("merchant_skus").updateOne(
        { _id: sku._id },
        {
          $set: {
            conceptIds: nextConceptIds,
            tagStatus: nextTagStatus,
            updatedAt: now,
          },
        },
        { session },
      );

      await db.collection("tagging_reviews").updateOne(
        { _id: review._id },
        {
          $set: {
            suggestions: nextSuggestions,
            status: "reviewed",
            reviewerIdentity: actor,
            reviewedAt: now,
            updatedAt: now,
          },
        },
        { session },
      );

      updatedReview = await db
        .collection("tagging_reviews")
        .findOne({ _id: review._id }, { session });
      updatedSku = await db
        .collection("merchant_skus")
        .findOne({ _id: sku._id }, { session });
    });
  } finally {
    await session.endSession();
  }

  return {
    review: updatedReview,
    sku: updatedSku,
    inspector: sanitizeInspector({
      operation: "applyReviewDecision",
      transaction: true,
      reviewId,
      skuId: updatedSku?._id,
      resultingConceptIds: updatedSku?.conceptIds || [],
      missingConceptsPublishedToTaxonomy: false,
      elapsedMs: Number((performance.now() - started).toFixed(2)),
    }),
  };
}

export async function listTaggingState(db, taxonomyVersion) {
  const [reviews, queueSkus] = await Promise.all([
    db.collection("tagging_reviews").find({ taxonomyVersion }).sort({ createdAt: -1 }).limit(50).toArray(),
    db
      .collection("merchant_skus")
      .find({
        taxonomyVersion,
        $or: [{ tagStatus: { $in: ["untagged", "pending_review", "abstained"] } }, { _id: { $in: ["sku:m05:MAC-01", "sku:m10:WINE-MAL-750", "sku:m02:HS-001"] } }],
      })
      .sort({ _id: 1 })
      .toArray(),
  ]);

  const missingConceptQueue = [];
  for (const r of reviews) {
    for (const m of r.missingConceptProposals || []) {
      missingConceptQueue.push({
        reviewId: r._id,
        skuId: r.skuId,
        skuName: r.inputSnapshot?.name || r.skuId,
        mode: r.mode,
        createdAt: r.createdAt,
        ...m,
      });
    }
  }

  return {
    reviews,
    reviewableSkus: queueSkus,
    missingConceptQueue,
  };
}
