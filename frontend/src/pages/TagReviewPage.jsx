import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Code2, HelpCircle, Sparkles, XCircle } from "lucide-react";
import { api } from "../api/client.js";
import { QueryInspector } from "../components/QueryInspector.jsx";
import { SkuImage } from "../components/SkuImage.jsx";

function InspectButton({ onClick, title, label }) {
  return (
    <button
      type="button"
      className="btn btn-sm"
      title={title}
      aria-label={title}
      onClick={onClick}
      style={{
        padding: "0.18rem 0.42rem",
        fontSize: "0.7rem",
        gap: "0.25rem",
        display: "inline-flex",
        alignItems: "center",
      }}
    >
      <Code2 size={12} aria-hidden="true" />
      {label ? <span>{label}</span> : null}
    </button>
  );
}

export function TagReviewPage({
  concepts,
  selectedSkuId,
  onSelectSkuId,
  onSkuUpdated,
}) {
  const [state, setState] = useState(null);
  const [skuDetail, setSkuDetail] = useState(null);
  const [mode, setMode] = useState("replay");
  const [branchConceptId, setBranchConceptId] = useState("");
  const [activeReview, setActiveReview] = useState(null);
  const [draftDecisions, setDraftDecisions] = useState({});
  const [inspector, setInspector] = useState(null);
  const [queueInspector, setQueueInspector] = useState(null);
  const [skuInspector, setSkuInspector] = useState(null);
  const [suggestInspector, setSuggestInspector] = useState(null);
  const [decisionInspector, setDecisionInspector] = useState(null);
  const [requestedTab, setRequestedTab] = useState(null);
  const [tabRequestKey, setTabRequestKey] = useState(0);
  const inspectorRef = useRef(null);
  const [liveError, setLiveError] = useState(null);
  const [saveBanner, setSaveBanner] = useState(null);
  const [busy, setBusy] = useState(false);
  const [liveModels, setLiveModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [liveModelsError, setLiveModelsError] = useState(null);

  const openInspector = (payload, tab = "mql") => {
    if (!payload) return;
    setInspector(payload);
    setRequestedTab(tab);
    setTabRequestKey((k) => k + 1);
    requestAnimationFrame(() => {
      inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const loadTaggingState = async () => {
    const res = await api.getTaggingState();
    setState(res);
    if (res.inspector) setQueueInspector(res.inspector);
    return res;
  };

  useEffect(() => {
    loadTaggingState().catch(() => {});
    api
      .getLiveModels()
      .then((res) => {
        setLiveModels(res.models || []);
        setSelectedModel(res.defaultModel || "");
      })
      .catch((err) => setLiveModelsError(err.message));
  }, []);

  useEffect(() => {
    if (!selectedSkuId) return;
    let active = true;
    setLiveError(null);
    setSaveBanner(null);
    api
      .getSku(selectedSkuId)
      .then((res) => {
        if (!active) return;
        setSkuDetail(res.sku);
        setSkuInspector(res.inspector);
        setInspector(res.inspector);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedSkuId]);

  // Sync active review when SKU changes or reviews reload
  useEffect(() => {
    if (!state || !selectedSkuId) return;
    const latest = (state.reviews || []).find((r) => r.skuId === selectedSkuId) || null;
    setActiveReview(latest);
    if (latest) {
      const init = {};
      for (const s of latest.suggestions || []) {
        init[s.conceptId] = s.decision || "pending";
      }
      setDraftDecisions(init);
    } else {
      setDraftDecisions({});
    }
  }, [state, selectedSkuId]);

  const handleSuggest = async (overrideMode) => {
    if (!selectedSkuId) return;
    const runMode = overrideMode || mode;
    setBusy(true);
    setLiveError(null);
    setSaveBanner(null);
    try {
      const res = await api.suggestTags({
        skuId: selectedSkuId,
        mode: runMode,
        branchConceptId: branchConceptId || null,
        model: runMode === "live" ? selectedModel || null : null,
      });
      setActiveReview(res.review);
      setSkuDetail((prev) => ({ ...(prev || {}), ...res.sku }));
      setSuggestInspector(res.inspector);
      setInspector(res.inspector);
      const init = {};
      for (const s of res.review.suggestions || []) {
        init[s.conceptId] = s.decision || "pending";
      }
      setDraftDecisions(init);
      await loadTaggingState();
    } catch (err) {
      if (runMode === "live") {
        setLiveError({
          message: err.message,
          code: err.payload?.code || "LIVE_LLM_ERROR",
          canSwitchToReplay: Boolean(err.payload?.canSwitchToReplay ?? true),
        });
      } else {
        setLiveError({
          message: err.message,
          code: "REPLAY_ERROR",
          canSwitchToReplay: false,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDecision = async () => {
    if (!activeReview) return;
    setBusy(true);
    setSaveBanner(null);
    try {
      const res = await api.submitDecision(activeReview._id, {
        decisions: draftDecisions,
      });
      setActiveReview(res.review);
      setDecisionInspector(res.inspector);
      setInspector(res.inspector);
      const refreshedSku = await api.getSku(res.sku._id);
      setSkuDetail(refreshedSku.sku);
      await loadTaggingState();
      onSkuUpdated?.();
      setSaveBanner(
        `Saved transactionally (${res.review.reviewerIdentity} at ${res.review.reviewedAt}). Accepted tags: ${
          res.sku.conceptIds.length ? res.sku.conceptIds.join(", ") : "none"
        }. Missing concepts remain queued.`,
      );
    } catch (err) {
      setLiveError({ message: err.message, code: "DECISION_ERROR", canSwitchToReplay: false });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAcceptedTag = async (conceptId) => {
    if (!activeReview) return;
    setBusy(true);
    try {
      const res = await api.submitDecision(activeReview._id, {
        decisions: draftDecisions,
        removeConceptIds: [conceptId],
      });
      setActiveReview(res.review);
      setDecisionInspector(res.inspector);
      setInspector(res.inspector);
      const refreshedSku = await api.getSku(res.sku._id);
      setSkuDetail(refreshedSku.sku);
      await loadTaggingState();
      onSkuUpdated?.();
    } finally {
      setBusy(false);
    }
  };

  const conceptLabel = (id) => concepts.find((c) => c._id === id)?.label || id;

  return (
    <div className="stack-md">
      <div className="grid-review">
        {/* Left Sidebar: Mode + Queue + Missing Concept Queue */}
        <aside className="stack-md">
          <section className="card card-accent-top" aria-label="Execution mode and candidate scope">
            <div className="card-title">
              <span>Tagging Execution Mode</span>
              <span className={`badge ${mode === "live" ? "badge-inherited" : "badge-accepted"}`}>
                {mode === "live" ? "LIVE LLM" : "REPLAY FIXTURE"}
              </span>
            </div>

            <div className="stack-sm">
              <div className="mode-toggle" role="group" aria-label="Tagging execution mode">
                <button
                  type="button"
                  className={`mode-btn ${mode === "replay" ? "active" : ""}`}
                  onClick={() => {
                    setMode("replay");
                    setLiveError(null);
                  }}
                >
                  Replay (Fixture)
                </button>
                <button
                  type="button"
                  className={`mode-btn ${mode === "live" ? "active" : ""}`}
                  onClick={() => {
                    setMode("live");
                    setLiveError(null);
                  }}
                >
                  Live (Server LLM)
                </button>
              </div>

              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {mode === "replay"
                  ? "Replay uses saved fixture-authored proposals to demonstrate the review & validation workflow deterministically."
                  : state?.liveLlmConfigured
                    ? `Live mode invokes server-side model (${selectedModel || "none selected"}) with bounded <=10 candidates. Errors never fall back silently.`
                    : "Server LLM key is unset. Running Live mode will surface an explicit error and offer switching to Replay."}
              </div>

              {mode === "live" && (
                <div className="field">
                  <label htmlFor="rev-model">Model (cheapest first)</label>
                  <select
                    id="rev-model"
                    className="select"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    disabled={liveModels.length === 0}
                  >
                    {liveModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} · ${m.pricePerMTok.input} in / ${m.pricePerMTok.output} out per 1M
                      </option>
                    ))}
                  </select>
                  {liveModelsError && (
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                      Could not load gateway models: {liveModelsError}
                    </div>
                  )}
                  {!liveModelsError && liveModels.length === 0 && (
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                      No live models available (server LLM key may be unset).
                    </div>
                  )}
                </div>
              )}

              <div className="field">
                <label htmlFor="rev-branch">Optional Candidate Branch Scope</label>
                <select
                  id="rev-branch"
                  className="select"
                  value={branchConceptId}
                  onChange={(e) => setBranchConceptId(e.target.value)}
                >
                  <option value="">All concepts (top 10 retrieved)</option>
                  {concepts.map((c) => (
                    <option key={c._id} value={c._id}>
                      {"— ".repeat(c.depth || 0)}
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="card" aria-label="Reviewable SKUs">
            <div className="card-title">
              <span>Review Queue SKUs</span>
              <span className="row-wrap" style={{ gap: "0.35rem" }}>
                <span className="badge badge-muted">{state?.reviewableSkus?.length || 0}</span>
                {queueInspector ? (
                  <InspectButton
                    title="Inspect Review Queue MQL"
                    onClick={() => openInspector(queueInspector, "mql")}
                  />
                ) : null}
              </span>
            </div>
            <div className="stack-sm">
              {(state?.reviewableSkus || []).map((sku) => (
                <button
                  key={sku._id}
                  type="button"
                  className={`queue-item ${sku._id === selectedSkuId ? "active" : ""}`}
                  onClick={() => onSelectSkuId(sku._id)}
                >
                  <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                    <strong style={{ color: "var(--text-pri)", fontSize: "0.84rem" }}>{sku.name}</strong>
                    <span
                      className={`badge ${
                        sku.tagStatus === "accepted"
                          ? "badge-accepted"
                          : sku.tagStatus === "abstained"
                            ? "badge-error"
                            : "badge-proposed"
                      }`}
                    >
                      {sku.tagStatus}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                    {sku._id} · tags: {(sku.conceptIds || []).length}
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="card" aria-label="Missing-concept queue">
            <div className="card-title">
              <span>Missing-Concept Queue</span>
              <span className="badge badge-proposed">
                {state?.missingConceptQueue?.length || 0} queued
              </span>
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "0.6rem" }}>
              Gaps stay queued for taxonomy-owner review. They receive no concept ID and never alter catalog results.
            </p>
            {(state?.missingConceptQueue || []).length === 0 ? (
              <div className="callout">No missing-concept proposals queued yet. Try suggesting tags for Malbec.</div>
            ) : (
              <div className="stack-sm">
                {state.missingConceptQueue.map((item) => (
                  <div key={item.proposalId} className="callout callout-warn">
                    <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                      <strong>{item.proposedLabel}</strong>
                      <span className="badge badge-proposed">QUEUED · NOT PUBLISHED</span>
                    </div>
                    <div className="mono" style={{ fontSize: "0.72rem", marginTop: "0.25rem" }}>
                      Parent: {conceptLabel(item.proposedParentId)} ({item.proposedParentId})
                    </div>
                    <div className="mono" style={{ fontSize: "0.7rem", opacity: 0.9, marginTop: "0.2rem" }}>
                      Evidence ({item.evidence?.field}): "{item.evidence?.value}"
                    </div>
                    <div style={{ fontSize: "0.72rem", marginTop: "0.25rem" }}>
                      From {item.skuName} ({item.skuId})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>

        {/* Right Main Area: SKU Facts + Proposal + Accept/Reject */}
        <section className="stack-md" aria-label="SKU tagging workspace">
          {skuDetail ? (
            <div className="card card-accent-top">
              <div className="card-title">
                <span className="row-wrap">
                  <Sparkles size={16} color="#00ed64" aria-hidden="true" />
                  <span>Incoming SKU Facts</span>
                  <span className="badge badge-muted">{skuDetail._id}</span>
                  {skuInspector ? (
                    <InspectButton
                      title="Inspect SKU lookup MQL"
                      onClick={() => openInspector(skuInspector, "mql")}
                    />
                  ) : null}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => handleSuggest()}
                >
                  {busy
                    ? "Running…"
                    : `Suggest Tags (${mode === "live" ? "Live LLM" : "Replay"})`}
                </button>
              </div>

              <div className="row-wrap" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <SkuImage imageLinks={skuDetail.imageLinks} name={skuDetail.name} size="hero" />
                <div className="stack-sm" style={{ flex: 1 }}>
                  <h2 style={{ fontSize: "1.12rem", color: "var(--text-pri)" }}>{skuDetail.name}</h2>
                  <p style={{ fontSize: "0.86rem", color: "var(--text-sec)" }}>{skuDetail.description}</p>
                  <div className="row-wrap">
                    <span className="kv-key">Authoritative Accepted Tags:</span>
                    {(skuDetail.resolvedTags || []).length > 0 ? (
                      skuDetail.resolvedTags.map((t) => (
                        <span key={t.conceptId} className="badge badge-accepted">
                          <CheckCircle2 size={11} aria-hidden="true" />
                          ACCEPTED: {t.label}
                          {activeReview ? (
                            <button
                              type="button"
                              aria-label={`Remove accepted tag ${t.label}`}
                              style={{
                                background: "transparent",
                                border: 0,
                                color: "inherit",
                                cursor: "pointer",
                                marginLeft: "0.25rem",
                                fontWeight: 800,
                              }}
                              onClick={() => handleRemoveAcceptedTag(t.conceptId)}
                            >
                              ×
                            </button>
                          ) : null}
                        </span>
                      ))
                    ) : (
                      <span className="badge badge-muted">None accepted yet</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="kv-grid" style={{ marginTop: "0.85rem" }}>
                <div className="kv-item">
                  <div className="kv-key">attributes</div>
                  <div className="kv-val">{JSON.stringify(skuDetail.attributes || {})}</div>
                </div>
                <div className="kv-item">
                  <div className="kv-key">sourceMetadata</div>
                  <div className="kv-val">{JSON.stringify(skuDetail.sourceMetadata || {})}</div>
                </div>
              </div>
            </div>
          ) : null}

          {liveError ? (
            <div className="callout callout-err" role="alert">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span className="row-wrap">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <strong>
                    Live LLM Error ({liveError.code}):
                  </strong>{" "}
                  <span>{liveError.message}</span>
                </span>
                {liveError.canSwitchToReplay ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setMode("replay");
                      setLiveError(null);
                    }}
                  >
                    Switch Explicitly to Replay Mode
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {saveBanner ? <div className="callout callout-ok">{saveBanner}</div> : null}

          {activeReview ? (
            <div className="card">
              <div className="card-title">
                <span className="row-wrap">
                  <span>Tag Proposal &amp; Human Review</span>
                  <span
                    className={`badge ${
                      activeReview.mode === "live" ? "badge-inherited" : "badge-muted"
                    }`}
                  >
                    MODE: {activeReview.mode.toUpperCase()} ({activeReview.modelInfo?.model})
                  </span>
                  <span
                    className={`badge ${
                      activeReview.status === "reviewed" ? "badge-accepted" : "badge-proposed"
                    }`}
                  >
                    REVIEW: {activeReview.status.toUpperCase()}
                  </span>
                  <span className="badge badge-muted">
                    UNCERTAINTY: {activeReview.uncertainty?.toUpperCase()}
                  </span>
                  {suggestInspector?.llmCall ? (
                    <InspectButton
                      title="Inspect LLM Call prompt & response"
                      label="LLM"
                      onClick={() => openInspector(suggestInspector, "llm")}
                    />
                  ) : null}
                  {decisionInspector || suggestInspector ? (
                    <InspectButton
                      title="Inspect Review MQL"
                      label="MQL"
                      onClick={() => openInspector(decisionInspector || suggestInspector, "mql")}
                    />
                  ) : null}
                </span>

                {activeReview.suggestions?.length > 0 ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={handleSaveDecision}
                  >
                    Save Review Decision (Transaction)
                  </button>
                ) : null}
              </div>

              {/* Bounded retrieved candidates */}
              <div style={{ marginBottom: "0.9rem" }}>
                <div className="row-wrap" style={{ marginBottom: "0.35rem", gap: "0.45rem" }}>
                  <span className="kv-key">
                    Bounded Retrieved Candidates ({activeReview.candidateIds?.length || 0} / max 10)
                  </span>
                  {suggestInspector?.preLlm ? (
                    <InspectButton
                      title="Inspect Pre-LLM candidate retrieval & dynamic breadcrumbs"
                      label="PRE-LLM"
                      onClick={() => openInspector(suggestInspector, "pre-llm")}
                    />
                  ) : null}
                </div>
                <div className="row-wrap">
                  {(activeReview.candidatesSummary || []).map((c) => (
                    <span key={c._id} className="badge badge-muted" title={c.breadcrumbLabels}>
                      {c.label} ({c._id})
                    </span>
                  ))}
                </div>
              </div>

              {/* Abstention banner */}
              {activeReview.abstainedReason ? (
                <div className="callout callout-err" style={{ marginBottom: "0.9rem" }}>
                  <div className="row-wrap">
                    <HelpCircle size={16} aria-hidden="true" />
                    <strong>Abstained (No Authoritative Tag Invented):</strong>
                  </div>
                  <p style={{ marginTop: "0.3rem", fontSize: "0.84rem" }}>
                    {activeReview.abstainedReason}
                  </p>
                </div>
              ) : null}

              {/* Proposed suggestions */}
              {activeReview.suggestions?.length > 0 ? (
                <div className="stack-sm">
                  <div className="kv-key">
                    Proposed Existing-Concept Suggestions (Distinct from Accepted Tags until Saved)
                  </div>
                  {activeReview.suggestions.map((sug) => {
                    const decision = draftDecisions[sug.conceptId] || sug.decision || "pending";
                    return (
                      <div
                        key={sug.conceptId}
                        className="callout"
                        style={{
                          border: "1px dashed rgba(255, 199, 107, 0.55)",
                          background: "rgba(255, 199, 107, 0.06)",
                        }}
                      >
                        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                          <div className="row-wrap">
                            <span className="badge badge-proposed">
                              PROPOSED: {conceptLabel(sug.conceptId)} ({sug.conceptId})
                            </span>
                            <span
                              className={`badge ${
                                decision === "accepted"
                                  ? "badge-accepted"
                                  : decision === "rejected"
                                    ? "badge-error"
                                    : "badge-muted"
                              }`}
                            >
                              decision: {decision}
                            </span>
                          </div>

                          <div className="row-wrap">
                            <button
                              type="button"
                              className={`btn btn-sm btn-accept ${decision === "accepted" ? "selected" : ""}`}
                              onClick={() =>
                                setDraftDecisions((prev) => ({
                                  ...prev,
                                  [sug.conceptId]: "accepted",
                                }))
                              }
                            >
                              <CheckCircle2 size={13} />
                              Accept
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm btn-reject ${decision === "rejected" ? "selected" : ""}`}
                              onClick={() =>
                                setDraftDecisions((prev) => ({
                                  ...prev,
                                  [sug.conceptId]: "rejected",
                                }))
                              }
                            >
                              <XCircle size={13} />
                              Reject
                            </button>
                          </div>
                        </div>

                        <div className="mono" style={{ fontSize: "0.75rem", color: "var(--amber)", marginTop: "0.45rem" }}>
                          Cited Input Evidence — field: <strong>{sug.evidence?.field}</strong> → "
                          {sug.evidence?.value}"
                        </div>
                        <p style={{ fontSize: "0.82rem", color: "var(--text-sec)", marginTop: "0.25rem" }}>
                          {sug.rationale}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Missing-concept proposals inside this review */}
              {(activeReview.missingConceptProposals || []).length > 0 ? (
                <div className="stack-sm" style={{ marginTop: "0.9rem" }}>
                  <div className="kv-key">
                    Missing-Concept Proposals (Queued for Taxonomy Owner — Not Published)
                  </div>
                  {activeReview.missingConceptProposals.map((m) => (
                    <div key={m.proposalId} className="callout callout-warn">
                      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                        <strong>
                          Proposed Concept: {m.proposedLabel} (under{" "}
                          {conceptLabel(m.proposedParentId)} / {m.proposedParentId})
                        </strong>
                        <span className="badge badge-proposed">STATUS: {m.status.toUpperCase()}</span>
                      </div>
                      <div className="mono" style={{ fontSize: "0.74rem", marginTop: "0.3rem" }}>
                        Evidence — field: <strong>{m.evidence?.field}</strong> → "{m.evidence?.value}"
                      </div>
                      <p style={{ fontSize: "0.82rem", marginTop: "0.25rem" }}>{m.rationale}</p>
                    </div>
                  ))}
                </div>
              ) : null}

              {activeReview.reviewedAt ? (
                <div className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.75rem" }}>
                  Reviewed by {activeReview.reviewerIdentity} at {activeReview.reviewedAt} · prompt:{" "}
                  {activeReview.modelInfo?.promptVersion} · latency: {activeReview.modelInfo?.latencyMs} ms
                </div>
              ) : null}
            </div>
          ) : (
            <div className="callout">
              Click <strong>Suggest Tags</strong> above to retrieve bounded candidate concepts and generate a reviewable proposal.
            </div>
          )}
        </section>
      </div>

      <QueryInspector
        inspector={inspector}
        title="Tagging & Review Transaction Inspector"
        containerRef={inspectorRef}
        requestedTab={requestedTab}
        tabRequestKey={tabRequestKey}
      />
    </div>
  );
}
