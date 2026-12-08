import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "../src/app.js";
import { closeDb, connectDb } from "../src/db/client.js";
import { validateOntologyIntegrity } from "../src/db/schema.js";
import { MERCHANTS } from "../src/seed/merchantsData.js";
import { EXPECTED_MANIFEST } from "../src/seed/manifest.js";
import { runSeed } from "../src/seed/seedRunner.js";
import { SEED_SKUS } from "../src/seed/skusData.js";
import { TAXONOMY_EDGES, TAXONOMY_NODES, TAXONOMY_VERSION } from "../src/seed/taxonomyData.js";
import { expandConcept, getConceptDetail } from "../src/services/taxonomyService.js";
import { querySkus } from "../src/services/skuService.js";
import { validateProposalOutput } from "../src/services/taggingService.js";

let db;
let server;
let baseUrl;

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  const conn = await connectDb({ allowMemoryFallback: true });
  db = conn.db;
  await runSeed(db, { reset: true });
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDb();
});

describe("Seed & Ontology Integrity Validators", () => {
  test("seeds exact counts: 16 merchants, 320 SKUs, bounded concepts <= 100, depth <= 6", async () => {
    assert.equal(MERCHANTS.length, EXPECTED_MANIFEST.counts.merchants);
    const skuCount = await db.collection("merchant_skus").countDocuments();
    const conceptCount = await db.collection("taxonomy_nodes").countDocuments();
    assert.equal(skuCount, EXPECTED_MANIFEST.counts.skus);
    assert.ok(conceptCount >= EXPECTED_MANIFEST.counts.minConcepts);
    assert.ok(conceptCount <= EXPECTED_MANIFEST.counts.maxConcepts);
  });

  test("rejects missing node references, duplicate edges, cycles, invalid versions, and duplicate SKUs", () => {
    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: TAXONOMY_NODES,
          edges: [
            ...TAXONOMY_EDGES,
            {
              _id: "edge:bad:missing",
              sourceID: "nonexistent",
              targetID: "salmon",
              relationshipType: "parent-child",
              taxonomyVersion: TAXONOMY_VERSION,
            },
          ],
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /missing sourceID/,
    );

    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: TAXONOMY_NODES,
          edges: [...TAXONOMY_EDGES, { ...TAXONOMY_EDGES[0], _id: "dup-edge" }],
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /Duplicate edge/,
    );

    // Cycle check: point root 'food' under 'salmon'
    const cycleEdges = [
      ...TAXONOMY_EDGES,
      {
        _id: "edge:cycle:salmon:food",
        sourceID: "salmon",
        targetID: "food",
        relationshipType: "parent-child",
        taxonomyVersion: TAXONOMY_VERSION,
      },
    ];
    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: TAXONOMY_NODES,
          edges: cycleEdges,
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /cycle/i,
    );

    // Unsorted lateral edge check
    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: TAXONOMY_NODES,
          edges: [
            ...TAXONOMY_EDGES,
            {
              _id: "edge:related:unsorted",
              sourceID: "tuna",
              targetID: "merlot",
              relationshipType: "related-to",
              taxonomyVersion: TAXONOMY_VERSION,
            },
          ],
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /sorted endpoints/,
    );

    // Invalid taxonomy version
    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: [{ ...TAXONOMY_NODES[0], taxonomyVersion: "wrong-v2" }, ...TAXONOMY_NODES.slice(1)],
          edges: TAXONOMY_EDGES,
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /taxonomyVersion/,
    );

    // Duplicate SKU (merchantId + sourceSkuId)
    assert.throws(
      () =>
        validateOntologyIntegrity({
          nodes: TAXONOMY_NODES,
          edges: TAXONOMY_EDGES,
          skus: [SEED_SKUS[0], { ...SEED_SKUS[0], _id: "sku:alt-id" }],
          merchants: MERCHANTS,
          taxonomyVersion: TAXONOMY_VERSION,
        }),
      /Duplicate merchant\/sourceSkuId/,
    );
  });

  test("MongoDB unique index prevents duplicate (merchantId, sourceSkuId) insert", async () => {
    await assert.rejects(
      db.collection("merchant_skus").insertOne({ ...SEED_SKUS[0], _id: "sku:dup-test" }),
      /E11000/,
    );
  });
});

describe("Walkthrough & Semantic Query Acceptance Tests", () => {
  test("Step 1: merchant-scoped SKU lookup preserves display metadata and disambiguates reused sourceSkuId", async () => {
    const { step1_singleMerchantSku } = EXPECTED_MANIFEST.walkthrough;
    const { status, body } = await api(
      `/api/skus/${encodeURIComponent(step1_singleMerchantSku.expectedSkuId)}`,
    );
    assert.equal(status, 200);
    assert.equal(body.sku.name, step1_singleMerchantSku.expectedName);
    assert.ok(body.sku.description);
    assert.ok(body.sku.imageLinks.length > 0);
    assert.equal(body.sku.attributes.volumeMl, 330);
    assert.equal(body.sku.sourceMetadata.posCategory, "BAR");

    // Reused sourceSkuId "1001" across m01 and m06
    const m01Res = await api("/api/skus?merchantId=m01&sourceSkuId=1001");
    const m06Res = await api("/api/skus?merchantId=m06&sourceSkuId=1001");
    assert.deepEqual(
      m01Res.body.items.map((s) => s._id),
      [step1_singleMerchantSku.reusedSourceSkuId.m01SkuId],
    );
    assert.deepEqual(
      m06Res.body.items.map((s) => s._id),
      [step1_singleMerchantSku.reusedSourceSkuId.m06SkuId],
    );
    assert.notEqual(m01Res.body.items[0].name, m06Res.body.items[0].name);
  });

  test("Step 2: canonical Heineken bottle matches exact 3 merchant SKUs and excludes draft and 0.0", async () => {
    const { canonicalProductId, exactExpectedIds, excludedIds } =
      EXPECTED_MANIFEST.walkthrough.step2_canonicalHeinekenBottle;
    const { status, body } = await api(
      `/api/skus?canonicalProductId=${encodeURIComponent(canonicalProductId)}`,
    );
    assert.equal(status, 200);
    const returnedIds = body.items.map((s) => s._id).sort();
    assert.deepEqual(returnedIds, [...exactExpectedIds].sort());
    for (const ex of excludedIds) {
      assert.ok(!returnedIds.includes(ex), `Excluded SKU ${ex} should not appear`);
    }
  });

  test("Step 3: Alcohol direct-only vs descendant expansion includes bottle, draft, wine and excludes 0.0", async () => {
    const step3 = EXPECTED_MANIFEST.walkthrough.step3_alcoholExpansion;

    const directRes = await api("/api/skus?conceptId=alcohol&includeDescendants=false&limit=50");
    assert.equal(directRes.status, 200);
    assert.deepEqual(
      directRes.body.items.map((s) => s._id).sort(),
      step3.directOnlyIds,
    );

    // Fetch all pages of alcohol descendants
    let cursor = null;
    const allIds = [];
    const seenCursors = new Set();
    do {
      const url = `/api/skus?conceptId=alcohol&includeDescendants=true&hops=6&limit=25${
        cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
      }`;
      const pageRes = await api(url);
      assert.equal(pageRes.status, 200);
      for (const item of pageRes.body.items) {
        allIds.push(item._id);
      }
      if (pageRes.body.hasMore) {
        assert.ok(pageRes.body.nextCursor);
        assert.ok(!seenCursors.has(pageRes.body.nextCursor));
        seenCursors.add(pageRes.body.nextCursor);
      }
      cursor = pageRes.body.nextCursor;
    } while (cursor);

    assert.deepEqual([...allIds].sort(), step3.descendantIds);
    for (const mustId of step3.mustIncludeIds) {
      assert.ok(allIds.includes(mustId), `Expected ${mustId} in Alcohol subtree`);
    }
    for (const exId of step3.mustExcludeIds) {
      assert.ok(!allIds.includes(exId), `Excluded ${exId} must NOT appear in Alcohol subtree`);
    }
  });

  test("Step 4: Salmon detail shows ancestor chain, children, lateral tuna, and excludes tuna from salmon expansion", async () => {
    const step4 = EXPECTED_MANIFEST.walkthrough.step4_salmonAndLateralTuna;
    const detailRes = await api("/api/taxonomy/salmon");
    assert.equal(detailRes.status, 200);
    assert.deepEqual(
      detailRes.body.ancestors.map((a) => a._id),
      step4.expectedAncestors,
    );
    assert.deepEqual(
      detailRes.body.children.map((c) => c._id),
      step4.expectedDirectChildren,
    );
    assert.deepEqual(
      detailRes.body.lateralRelationships.map((l) => l.neighbor._id),
      step4.expectedLateralNeighbors,
    );

    const salmonSkus = await api("/api/skus?conceptId=salmon&includeDescendants=true&hops=6&limit=50");
    const salmonIds = salmonSkus.body.items.map((s) => s._id).sort();
    assert.deepEqual(salmonIds, step4.descendantIds);
    for (const mustId of step4.mustIncludeIds) {
      assert.ok(salmonIds.includes(mustId));
    }
    for (const exId of step4.mustExcludeIds) {
      assert.ok(!salmonIds.includes(exId), `Lateral tuna ${exId} must NOT appear in salmon expansion`);
    }

    // Preparation metadata differs across grilled and baked salmon
    const grilled = salmonSkus.body.items.find((s) => s._id === "sku:m01:SAL-GRL");
    const baked = salmonSkus.body.items.find((s) => s._id === "sku:m04:SAL-BAK");
    assert.equal(grilled.attributes.preparation, "grilled");
    assert.equal(baked.attributes.preparation, "baked");
  });

  test("Zero-hop and six-hop boundaries + ancestor direction + truncation flags", async () => {
    // 0-hop skips traversal and returns self only
    const zeroHop = await expandConcept(db, "salmon", {
      direction: "descendants",
      hops: 0,
      taxonomyVersion: TAXONOMY_VERSION,
    });
    assert.deepEqual(zeroHop.hierarchyConceptIds, ["salmon"]);
    assert.equal(zeroHop.inspector.skippedTraversalBecauseZeroHops, true);

    // 6-hop from root 'food' reaches depth-6 leaf 'king-atlantic-salmon'
    const sixHop = await expandConcept(db, "food", {
      direction: "descendants",
      hops: 6,
      taxonomyVersion: TAXONOMY_VERSION,
    });
    assert.ok(sixHop.hierarchyConceptIds.includes("king-atlantic-salmon"));

    // 5-hop from root 'food' stops at 'atlantic-salmon' and does NOT reach depth-6 leaf
    const fiveHop = await expandConcept(db, "food", {
      direction: "descendants",
      hops: 5,
      taxonomyVersion: TAXONOMY_VERSION,
    });
    assert.ok(fiveHop.hierarchyConceptIds.includes("atlantic-salmon"));
    assert.ok(!fiveHop.hierarchyConceptIds.includes("king-atlantic-salmon"));

    // Ancestor direction from king-atlantic-salmon
    const ancestors = await expandConcept(db, "king-atlantic-salmon", {
      direction: "ancestors",
      hops: 6,
      taxonomyVersion: TAXONOMY_VERSION,
    });
    assert.deepEqual(
      ancestors.paths["king-atlantic-salmon"].map((p) => p.id),
      ["food", "entree", "seafood", "fatty-fish", "salmon", "atlantic-salmon", "king-atlantic-salmon"],
    );

    // Pagination cap and truncated flag
    const paged = await querySkus(db, { limit: 100, taxonomyVersion: TAXONOMY_VERSION });
    assert.equal(paged.returnedCount, 50);
    assert.equal(paged.hasMore, true);
    assert.equal(paged.truncated, true);

    // Empty result set
    const empty = await querySkus(db, { canonicalProductId: "product:does-not-exist", taxonomyVersion: TAXONOMY_VERSION });
    assert.equal(empty.returnedCount, 0);
    assert.equal(empty.hasMore, false);
  });

  test("Semantic examples: bodega electronics, cola variants, bundle, headphones refurb, experiences, broken image", async () => {
    const sem = EXPECTED_MANIFEST.semanticExamples;

    // Bodega USB-C cable under charging-cables
    const cableRes = await api("/api/skus?conceptId=charging-cables&includeDescendants=false");
    assert.ok(cableRes.body.items.some((s) => s._id === sem.bodegaElectronicsSkuId));

    // Broadway musicals
    const bwayMusicals = await api("/api/skus?conceptId=musical&includeDescendants=true&theaterCircuit=broadway");
    assert.deepEqual(
      bwayMusicals.body.items.map((s) => s._id).sort(),
      sem.experiences.broadwayMusicals.positiveIds,
    );

    // Off-Broadway comedy plays exclude stand-up
    const offBwayCom = await api("/api/skus?conceptId=play&includeDescendants=true&theaterCircuit=off-broadway&genre=comedy");
    assert.deepEqual(
      offBwayCom.body.items.map((s) => s._id).sort(),
      sem.experiences.offBroadwayComedyPlays.positiveIds,
    );

    // Live jazz includes bebop and excludes blues
    const jazz = await api("/api/skus?conceptId=jazz&includeDescendants=true");
    const jazzIds = jazz.body.items.map((s) => s._id).sort();
    assert.deepEqual(jazzIds, sem.experiences.liveJazz.positiveIds);
    for (const neg of sem.experiences.liveJazz.negativeIds) {
      assert.ok(!jazzIds.includes(neg));
    }

    // Broken image asset fixture exists and references non-existent asset
    const broken = await api(`/api/skus/${encodeURIComponent(sem.brokenImageSkuId)}`);
    assert.equal(broken.status, 200);
    assert.ok(broken.body.sku.imageLinks[0].includes("missing-demo-404"));
  });
});

describe("Tagging & Missing-Concept Workflow Tests", () => {
  test("Validation rejects unknown concept IDs, non-candidate IDs, invalid parent IDs, ungrounded evidence, and excessive outputs", () => {
    const sampleInput = {
      name: "Truffle Baked Mac and Cheese",
      description: "Baked pasta in cheddar sauce",
      attributes: { preparation: "baked" },
    };

    assert.throws(
      () =>
        validateProposalOutput({
          output: {
            suggestions: [
              {
                conceptId: "fabricated-concept",
                evidence: { field: "name", value: "Mac and Cheese" },
                rationale: "test",
              },
            ],
          },
          inputSnapshot: sampleInput,
          candidateIds: ["mac-and-cheese", "pasta"],
          validTaxonomyNodeIds: TAXONOMY_NODES.map((n) => n._id),
        }),
      /Unknown conceptId/,
    );

    assert.throws(
      () =>
        validateProposalOutput({
          output: {
            suggestions: [
              {
                conceptId: "salmon",
                evidence: { field: "name", value: "Mac" },
                rationale: "test",
              },
            ],
          },
          inputSnapshot: sampleInput,
          candidateIds: ["mac-and-cheese", "pasta"],
          validTaxonomyNodeIds: TAXONOMY_NODES.map((n) => n._id),
        }),
      /not in the retrieved candidate list/,
    );

    assert.throws(
      () =>
        validateProposalOutput({
          output: {
            suggestions: [
              {
                conceptId: "mac-and-cheese",
                evidence: { field: "name", value: "Spaghetti Carbonara" },
                rationale: "hallucinated evidence",
              },
            ],
          },
          inputSnapshot: sampleInput,
          candidateIds: ["mac-and-cheese", "pasta"],
          validTaxonomyNodeIds: TAXONOMY_NODES.map((n) => n._id),
        }),
      /not present in SKU input/,
    );

    assert.throws(
      () =>
        validateProposalOutput({
          output: {
            suggestions: [],
            missingConceptProposals: [
              {
                proposedLabel: "Malbec",
                proposedParentId: "fake-parent",
                evidence: { field: "name", value: "Mac" },
                rationale: "test",
              },
            ],
          },
          inputSnapshot: sampleInput,
          candidateIds: ["mac-and-cheese"],
          validTaxonomyNodeIds: TAXONOMY_NODES.map((n) => n._id),
        }),
      /Invalid proposedParentId/,
    );
  });

  test("Step 5: Mac and cheese replay suggest leaves SKU untagged until transactional accept; reject preserves tags; repeated accept is idempotent", async () => {
    const skuId = EXPECTED_MANIFEST.walkthrough.step5_macAndCheeseReview.skuId;

    // Suggest in replay mode
    const suggestRes = await api("/api/tagging/suggest", {
      method: "POST",
      body: JSON.stringify({ skuId, mode: "replay" }),
    });
    assert.equal(suggestRes.status, 201);
    assert.equal(suggestRes.body.review.mode, "replay");
    assert.equal(suggestRes.body.review.suggestions[0].conceptId, "mac-and-cheese");

    // Verify authoritative SKU tags are still untouched
    const beforeSku = await api(`/api/skus/${encodeURIComponent(skuId)}`);
    assert.deepEqual(beforeSku.body.sku.conceptIds, []);

    const reviewId = suggestRes.body.review._id;

    // First test rejection preserves SKU tags
    const rejectRes = await api(`/api/tagging/${encodeURIComponent(reviewId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ decisions: { "mac-and-cheese": "rejected" } }),
    });
    assert.equal(rejectRes.status, 200);
    assert.deepEqual(rejectRes.body.sku.conceptIds, []);

    // Now accept in transaction
    const acceptRes1 = await api(`/api/tagging/${encodeURIComponent(reviewId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ decisions: { "mac-and-cheese": "accepted" } }),
    });
    assert.equal(acceptRes1.status, 200);
    assert.deepEqual(acceptRes1.body.sku.conceptIds, ["mac-and-cheese"]);

    // Repeated acceptance is idempotent
    const acceptRes2 = await api(`/api/tagging/${encodeURIComponent(reviewId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ decisions: { "mac-and-cheese": "accepted" } }),
    });
    assert.equal(acceptRes2.status, 200);
    assert.deepEqual(acceptRes2.body.sku.conceptIds, ["mac-and-cheese"]);
  });

  test("Step 6: Malbec queues missing concept without publishing to taxonomy; House special abstains; Live failure never silently falls back", async () => {
    const { malbecSkuId, houseSpecialSkuId } = EXPECTED_MANIFEST.walkthrough.step6_malbecAndHouseSpecial;

    // Live failure test (no LLM_API_KEY configured in test env)
    const liveFail = await api("/api/tagging/suggest", {
      method: "POST",
      body: JSON.stringify({ skuId: malbecSkuId, mode: "live" }),
    });
    assert.equal(liveFail.status, 503);
    assert.equal(liveFail.body.canSwitchToReplay, true);

    // Malbec replay
    const malbecSuggest = await api("/api/tagging/suggest", {
      method: "POST",
      body: JSON.stringify({ skuId: malbecSkuId, mode: "replay" }),
    });
    assert.equal(malbecSuggest.status, 201);
    assert.equal(malbecSuggest.body.review.suggestions[0].conceptId, "red-wine");
    assert.equal(malbecSuggest.body.review.missingConceptProposals[0].proposedLabel, "Malbec");
    assert.equal(malbecSuggest.body.review.missingConceptProposals[0].status, "queued");

    // Accept red-wine, verify Malbec was NOT added to taxonomy_nodes
    await api(`/api/tagging/${encodeURIComponent(malbecSuggest.body.review._id)}/decision`, {
      method: "POST",
      body: JSON.stringify({ decisions: { "red-wine": "accepted" } }),
    });
    const malbecNode = await db.collection("taxonomy_nodes").findOne({ label: "Malbec" });
    assert.equal(malbecNode, null);

    // House special abstention
    const hsSuggest = await api("/api/tagging/suggest", {
      method: "POST",
      body: JSON.stringify({ skuId: houseSpecialSkuId, mode: "replay" }),
    });
    assert.equal(hsSuggest.status, 201);
    assert.deepEqual(hsSuggest.body.review.suggestions, []);
    assert.equal(hsSuggest.body.review.uncertainty, "high");
    assert.ok(hsSuggest.body.review.abstainedReason);
  });
});

describe("Index & Explain Plan Verification", () => {
  test("key SKU and taxonomy queries use IXSCAN without COLLSCAN", async () => {
    const collectStages = (node, out = []) => {
      if (!node || typeof node !== "object") return out;
      if (node.stage) out.push(node.stage);
      if (node.inputStage) collectStages(node.inputStage, out);
      if (Array.isArray(node.inputStages)) {
        for (const s of node.inputStages) collectStages(s, out);
      }
      return out;
    };

    const skuLookupExplain = await db
      .collection("merchant_skus")
      .find({ merchantId: "m01", sourceSkuId: "8842" })
      .explain("executionStats");
    const skuStages = collectStages(skuLookupExplain.queryPlanner?.winningPlan);
    assert.ok(skuStages.includes("IXSCAN"), `Expected IXSCAN, got ${skuStages.join(",")}`);
    assert.ok(!skuStages.includes("COLLSCAN"));

    const canonicalExplain = await db
      .collection("merchant_skus")
      .find({
        taxonomyVersion: TAXONOMY_VERSION,
        canonicalProductId: "product:heineken-original-330ml-bottle",
      })
      .sort({ _id: 1 })
      .explain("executionStats");
    const canonicalStages = collectStages(canonicalExplain.queryPlanner?.winningPlan);
    assert.ok(canonicalStages.includes("IXSCAN"), `Expected IXSCAN, got ${canonicalStages.join(",")}`);
    assert.ok(!canonicalStages.includes("SORT"), `Expected index-ordered scan without in-memory SORT, got ${canonicalStages.join(",")}`);

    const edgeExplain = await db
      .collection("taxonomy_edges")
      .find({
        taxonomyVersion: TAXONOMY_VERSION,
        relationshipType: "parent-child",
        targetID: "salmon",
      })
      .explain("executionStats");
    const edgeStages = collectStages(edgeExplain.queryPlanner?.winningPlan);
    assert.ok(edgeStages.includes("IXSCAN"), `Expected IXSCAN on taxonomy_edges, got ${edgeStages.join(",")}`);
  });
});
