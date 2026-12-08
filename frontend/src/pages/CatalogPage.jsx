import React, { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, GitBranch, Layers, RotateCcw, Search } from "lucide-react";
import { api } from "../api/client.js";
import { QueryInspector } from "../components/QueryInspector.jsx";
import { SkuImage } from "../components/SkuImage.jsx";

export function CatalogPage({
  meta,
  concepts,
  filters,
  onChangeFilters,
  onOpenOntology,
  onOpenTagReview,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedSkuId, setSelectedSkuId] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .querySkus({
        merchantId: filters.merchantId,
        sourceSkuId: filters.sourceSkuId,
        canonicalProductId: filters.canonicalProductId,
        conceptId: filters.conceptId,
        includeDescendants: filters.conceptId ? String(filters.includeDescendants) : undefined,
        hops: filters.conceptId ? filters.hops : undefined,
        theaterCircuit: filters.theaterCircuit,
        genre: filters.genre,
        preparation: filters.preparation,
        condition: filters.condition,
        search: filters.search,
        limit: filters.limit || 25,
        cursor: filters.cursor || undefined,
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        const firstId = res.items?.[0]?._id || null;
        setSelectedSkuId((prev) =>
          prev && res.items?.some((item) => item._id === prev) ? prev : firstId,
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Failed to query SKUs");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters]);

  useEffect(() => {
    if (!selectedSkuId) {
      setSelectedDetail(null);
      return;
    }
    let active = true;
    api
      .getSku(selectedSkuId)
      .then((res) => {
        if (active) setSelectedDetail(res.sku);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedSkuId]);

  const updateFilter = (patch) => {
    setCursorHistory([]);
    onChangeFilters((prev) => ({ ...prev, ...patch, cursor: "" }));
  };

  const handleNextPage = () => {
    if (!data?.nextCursor) return;
    setCursorHistory((prev) => [...prev, filters.cursor || ""]);
    onChangeFilters((prev) => ({ ...prev, cursor: data.nextCursor }));
  };

  const handlePrevPage = () => {
    if (cursorHistory.length === 0) return;
    const prevCursor = cursorHistory[cursorHistory.length - 1];
    setCursorHistory((prev) => prev.slice(0, -1));
    onChangeFilters((prev) => ({ ...prev, cursor: prevCursor }));
  };

  const clearFilters = () => {
    setCursorHistory([]);
    onChangeFilters({
      merchantId: "",
      sourceSkuId: "",
      canonicalProductId: "",
      conceptId: "",
      includeDescendants: true,
      hops: 6,
      theaterCircuit: "",
      genre: "",
      preparation: "",
      condition: "",
      search: "",
      limit: 25,
      cursor: "",
    });
  };

  const activeSku =
    selectedDetail && selectedDetail._id === selectedSkuId
      ? selectedDetail
      : data?.items?.find((s) => s._id === selectedSkuId) || null;

  return (
    <div className="stack-md">
      {/* Filter Controls Card */}
      <section className="card card-accent-top" aria-label="Catalog filters">
        <div className="card-title">
          <span className="row-wrap">
            <Search size={16} color="#00ed64" aria-hidden="true" />
            <span>Merchant SKU Catalog &amp; Explainable Expansion</span>
          </span>
          <button type="button" className="btn btn-sm" onClick={clearFilters}>
            <RotateCcw size={13} />
            Reset Filters
          </button>
        </div>

        <div className="filters-grid">
          <div className="field">
            <label htmlFor="cat-merchant">Merchant (16 seeded)</label>
            <select
              id="cat-merchant"
              className="select"
              value={filters.merchantId}
              onChange={(e) => updateFilter({ merchantId: e.target.value })}
            >
              <option value="">All merchants</option>
              {(meta?.merchants || []).map((m) => (
                <option key={m.merchantId} value={m.merchantId}>
                  {m.merchantId} · {m.name} ({m.merchantType})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-source-sku">Source SKU ID</label>
            <input
              id="cat-source-sku"
              className="input mono"
              placeholder="e.g. 8842 or 1001"
              value={filters.sourceSkuId}
              onChange={(e) => updateFilter({ sourceSkuId: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="cat-canonical">Canonical Product ID</label>
            <select
              id="cat-canonical"
              className="select mono"
              value={filters.canonicalProductId}
              onChange={(e) => updateFilter({ canonicalProductId: e.target.value })}
            >
              <option value="">Any / ungrouped</option>
              {(meta?.canonicalProductIds || []).map((cp) => (
                <option key={cp} value={cp}>
                  {cp}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-concept">Taxonomy Concept</label>
            <select
              id="cat-concept"
              className="select"
              value={filters.conceptId}
              onChange={(e) => updateFilter({ conceptId: e.target.value })}
            >
              <option value="">All concepts</option>
              {concepts.map((c) => (
                <option key={c._id} value={c._id}>
                  {"— ".repeat(c.depth || 0)}
                  {c.label} ({c._id})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-desc">Category Expansion</label>
            <label className="checkbox-row" htmlFor="cat-desc">
              <input
                id="cat-desc"
                type="checkbox"
                checked={Boolean(filters.includeDescendants)}
                disabled={!filters.conceptId}
                onChange={(e) => updateFilter({ includeDescendants: e.target.checked })}
              />
              <span>Include descendants</span>
            </label>
          </div>

          <div className="field">
            <label htmlFor="cat-hops">
              Max Hops: {filters.includeDescendants ? filters.hops : 0} (0–6)
            </label>
            <input
              id="cat-hops"
              type="range"
              min="0"
              max="6"
              value={filters.includeDescendants ? filters.hops : 0}
              disabled={!filters.conceptId || !filters.includeDescendants}
              onChange={(e) => updateFilter({ hops: Number(e.target.value) })}
            />
          </div>

          <div className="field">
            <label htmlFor="cat-search">Text Search (Name/Desc/SKU)</label>
            <input
              id="cat-search"
              className="input"
              placeholder="e.g. Heineken, Salmon, BROKEN"
              value={filters.search}
              onChange={(e) => updateFilter({ search: e.target.value })}
            />
          </div>
        </div>

        {/* Facet attributes row (kept strictly separate from taxonomy hierarchy) */}
        <div
          className="filters-grid"
          style={{ marginTop: "0.75rem", paddingTop: "0.75rem", borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="field">
            <label htmlFor="cat-circuit">Facet: Theater Circuit</label>
            <select
              id="cat-circuit"
              className="select"
              value={filters.theaterCircuit}
              onChange={(e) => updateFilter({ theaterCircuit: e.target.value })}
            >
              <option value="">Any circuit</option>
              <option value="broadway">broadway</option>
              <option value="off-broadway">off-broadway</option>
              <option value="off-off-broadway">off-off-broadway</option>
              <option value="unknown">unknown</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-genre">Facet: Experience Genre</label>
            <select
              id="cat-genre"
              className="select"
              value={filters.genre}
              onChange={(e) => updateFilter({ genre: e.target.value })}
            >
              <option value="">Any genre</option>
              <option value="drama">drama</option>
              <option value="comedy">comedy</option>
              <option value="musical comedy">musical comedy</option>
              <option value="jazz">jazz</option>
              <option value="bebop">bebop</option>
              <option value="blues">blues</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-prep">Facet: Preparation</label>
            <select
              id="cat-prep"
              className="select"
              value={filters.preparation}
              onChange={(e) => updateFilter({ preparation: e.target.value })}
            >
              <option value="">Any preparation</option>
              <option value="grilled">grilled</option>
              <option value="baked">baked</option>
              <option value="seared">seared</option>
              <option value="raw">raw</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-cond">Facet: Condition</label>
            <select
              id="cat-cond"
              className="select"
              value={filters.condition}
              onChange={(e) => updateFilter({ condition: e.target.value })}
            >
              <option value="">Any condition</option>
              <option value="new">new</option>
              <option value="refurbished">refurbished</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cat-limit">Page Size (cap 50)</label>
            <select
              id="cat-limit"
              className="select mono"
              value={filters.limit}
              onChange={(e) => updateFilter({ limit: Number(e.target.value) })}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>
      </section>

      {error ? <div className="callout callout-err">{error}</div> : null}

      <div className="grid-2">
        {/* Left: Results Table */}
        <section className="card" aria-label="SKU results">
          <div className="card-title">
            <span className="row-wrap">
              <span>Matching Merchant SKUs</span>
              {data ? (
                <>
                  <span className="badge badge-accepted">
                    {data.returnedCount} of {data.totalCount} total
                  </span>
                  {data.inspector?.elapsedMs !== undefined ? (
                    <span className="badge badge-muted">{data.inspector.elapsedMs} ms</span>
                  ) : null}
                  {data.truncated ? (
                    <span className="badge badge-proposed">PARTIAL / TRUNCATED</span>
                  ) : null}
                </>
              ) : null}
            </span>

            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-sm"
                disabled={cursorHistory.length === 0 || loading}
                onClick={handlePrevPage}
              >
                ← Prev Page
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!data?.hasMore || loading}
                onClick={handleNextPage}
              >
                Next Page →
              </button>
            </div>
          </div>

          {loading ? (
            <div className="callout">Querying MongoDB `merchant_skus`…</div>
          ) : data && data.items.length === 0 ? (
            <div className="callout callout-warn">
              No SKUs matched the current filters. Try clearing attribute facets or enabling{" "}
              <strong>Include descendants</strong>.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="sku-table">
                <thead>
                  <tr>
                    <th>SKU &amp; Merchant</th>
                    <th>Canonical Identity</th>
                    <th>Accepted Tags &amp; Match Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.items || []).map((sku) => {
                    const isSelected = sku._id === selectedSkuId;
                    return (
                      <tr
                        key={sku._id}
                        className={isSelected ? "selected" : ""}
                        onClick={() => setSelectedSkuId(sku._id)}
                      >
                        <td>
                          <div className="row-wrap" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                            <SkuImage imageLinks={sku.imageLinks} name={sku.name} size="thumb" />
                            <div>
                              <div style={{ fontWeight: 700, color: "var(--text-pri)" }}>{sku.name}</div>
                              <div className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                {sku.merchantId} ({sku.sourceMetadata?.merchantName}) · sourceSkuId:{" "}
                                <strong style={{ color: "var(--text-sec)" }}>{sku.sourceSkuId}</strong>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td>
                          {sku.canonicalProductId ? (
                            <span className="badge badge-muted">{sku.canonicalProductId}</span>
                          ) : (
                            <span className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                              null (unlinked)
                            </span>
                          )}
                        </td>

                        <td>
                          <div className="stack-sm" style={{ gap: "0.3rem" }}>
                            <div className="row-wrap">
                              {(sku.resolvedTags || []).length > 0 ? (
                                sku.resolvedTags.map((t) => (
                                  <span key={t.conceptId} className="badge badge-accepted">
                                    <CheckCircle2 size={11} aria-hidden="true" />
                                    {t.label}
                                  </span>
                                ))
                              ) : (
                                <span className="badge badge-proposed">UNTAGGED ({sku.tagStatus})</span>
                              )}
                            </div>

                            {sku.matchExplanation?.hierarchyPaths?.map((hp, i) => (
                              <div key={i} className="row-wrap">
                                <span
                                  className={`badge ${
                                    hp.matchType === "direct" ? "badge-accepted" : "badge-inherited"
                                  }`}
                                >
                                  {hp.matchType === "direct" ? "DIRECT" : "DESCENDANT"}:{" "}
                                  {hp.path.map((n) => n.label).join(" → ")}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Selected SKU Full Detail */}
        <aside className="card" aria-label="SKU detail">
          <div className="card-title">
            <span className="row-wrap">
              <Layers size={16} color="#06b6d4" aria-hidden="true" />
              <span>Merchant SKU Detail</span>
            </span>
            {activeSku ? <span className="badge badge-muted">{activeSku._id}</span> : null}
          </div>

          {!activeSku ? (
            <div className="callout">Select any SKU row to inspect merchant-preserved metadata.</div>
          ) : (
            <div className="stack-md">
              <div className="row-wrap" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <SkuImage imageLinks={activeSku.imageLinks} name={activeSku.name} size="hero" />
                <div className="stack-sm" style={{ gap: "0.3rem" }}>
                  <h2 style={{ fontSize: "1.1rem", color: "var(--text-pri)", lineHeight: 1.25 }}>
                    {activeSku.name}
                  </h2>
                  <p style={{ fontSize: "0.84rem", color: "var(--text-sec)" }}>
                    {activeSku.description}
                  </p>
                  <div className="row-wrap">
                    <span className="badge badge-muted">merchantId: {activeSku.merchantId}</span>
                    <span className="badge badge-muted">sourceSkuId: {activeSku.sourceSkuId}</span>
                    <span
                      className={`badge ${
                        activeSku.tagStatus === "accepted"
                          ? "badge-accepted"
                          : activeSku.tagStatus === "abstained"
                            ? "badge-error"
                            : "badge-proposed"
                      }`}
                    >
                      status: {activeSku.tagStatus}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                  Canonical Product Reference (Explicit Fixture Mapping)
                </div>
                <div className="callout mono" style={{ fontSize: "0.78rem" }}>
                  {activeSku.canonicalProductId || "null — distinct merchant offering"}
                </div>
              </div>

              <div>
                <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                  Accepted Direct Taxonomy Tags &amp; Ancestor Breadcrumbs
                </div>
                {(activeSku.resolvedTags || []).length === 0 ? (
                  <div className="callout callout-warn">
                    No accepted tags on this SKU yet. Send it to Tag Review to propose tags.
                  </div>
                ) : (
                  <div className="stack-sm">
                    {activeSku.resolvedTags.map((tag) => (
                      <div
                        key={tag.conceptId}
                        className="callout callout-ok"
                        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, color: "var(--text-pri)" }}>
                            {tag.label}{" "}
                            <span className="mono" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                              ({tag.conceptId})
                            </span>
                          </div>
                          <div className="mono" style={{ fontSize: "0.72rem", color: "var(--accent)" }}>
                            {tag.breadcrumb.map((b) => b.label).join(" → ")}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenOntology(tag.conceptId)}
                        >
                          <GitBranch size={13} />
                          Ontology
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                  Product Attributes (Embedded Metadata — Never Modeled as Taxonomy Nodes)
                </div>
                <div className="kv-grid">
                  {Object.entries(activeSku.attributes || {}).map(([k, v]) => (
                    <div key={k} className="kv-item">
                      <div className="kv-key">{k}</div>
                      <div className="kv-val">
                        {Array.isArray(v) || typeof v === "object" ? JSON.stringify(v) : String(v)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                  Merchant Source Metadata (Separate from Item Classification)
                </div>
                <div className="kv-grid">
                  {Object.entries(activeSku.sourceMetadata || {}).map(([k, v]) => (
                    <div key={k} className="kv-item">
                      <div className="kv-key">{k}</div>
                      <div className="kv-val">
                        {Array.isArray(v) || typeof v === "object" ? JSON.stringify(v) : String(v)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onOpenTagReview(activeSku._id)}
                >
                  Open in Tag Review
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>

      <QueryInspector
        inspector={data?.inspector}
        title="Catalog Query Inspector (Sanitized MQL + $graphLookup + Evidence Paths)"
      />
    </div>
  );
}
