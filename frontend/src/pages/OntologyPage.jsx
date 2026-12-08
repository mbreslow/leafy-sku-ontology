import React, { useEffect, useState } from "react";
import { ArrowRight, GitBranch, Network } from "lucide-react";
import { api } from "../api/client.js";
import { OntologyGraph } from "../components/OntologyGraph.jsx";
import { QueryInspector } from "../components/QueryInspector.jsx";

function TreeNode({ node, selectedId, onSelect, expandedSet, onToggle }) {
  const hasChildren = (node.children || []).length > 0;
  const isExpanded = expandedSet.has(node._id);
  const isActive = node._id === selectedId;

  return (
    <div>
      <div
        className={`tree-row ${isActive ? "active" : ""}`}
        onClick={() => onSelect(node._id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(node._id);
          }
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="tree-toggle"
            aria-label={isExpanded ? `Collapse ${node.label}` : `Expand ${node.label}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(node._id);
            }}
          >
            {isExpanded ? "−" : "+"}
          </button>
        ) : (
          <span style={{ width: 20, display: "inline-block", textAlign: "center", opacity: 0.4 }}>
            ·
          </span>
        )}
        <span style={{ flex: 1 }}>{node.label}</span>
        {node.lateralCount > 0 ? (
          <span className="badge badge-lateral" title="Has lateral related-to edges">
            ↔ {node.lateralCount}
          </span>
        ) : null}
      </div>

      {hasChildren && isExpanded ? (
        <div className="tree-children">
          {node.children.map((child) => (
            <TreeNode
              key={child._id}
              node={child}
              selectedId={selectedId}
              onSelect={onSelect}
              expandedSet={expandedSet}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function OntologyPage({
  treeData,
  selectedConceptId,
  onSelectConcept,
  includeLateral,
  onToggleLateral,
  onFilterCatalogByConcept,
}) {
  const [direction, setDirection] = useState("descendants");
  const [hops, setHops] = useState(6);
  const [detail, setDetail] = useState(null);
  const [expansion, setExpansion] = useState(null);
  const [loading, setLoading] = useState(false);
  const [expandedSet, setExpandedSet] = useState(() => new Set(["beverage", "food", "electronics", "experience", "alcohol", "seafood", "fatty-fish", "salmon", "performing-arts", "theater", "live-music"]));

  useEffect(() => {
    if (!selectedConceptId) return;
    let active = true;
    setLoading(true);
    Promise.all([
      api.getConceptDetail(selectedConceptId),
      api.expandConcept(selectedConceptId, { direction, hops, includeLateral }),
    ])
      .then(([det, exp]) => {
        if (!active) return;
        setDetail(det);
        setExpansion(exp);
        // Ensure ancestors of selected concept are expanded in tree
        if (det?.ancestors?.length) {
          setExpandedSet((prev) => {
            const next = new Set(prev);
            for (const a of det.ancestors) next.add(a._id);
            next.add(selectedConceptId);
            return next;
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedConceptId, direction, hops, includeLateral]);

  const toggleNode = (id) => {
    setExpandedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="stack-md">
      <div className="grid-ontology">
        {/* Left: Collapsible Tree */}
        <aside className="card card-accent-top" aria-label="Taxonomy hierarchy tree">
          <div className="card-title">
            <span className="row-wrap">
              <GitBranch size={16} color="#00ed64" aria-hidden="true" />
              <span>Single-Parent Taxonomy</span>
            </span>
            <span className="badge badge-muted">{treeData?.concepts?.length || 0} nodes</span>
          </div>
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "0.75rem" }}>
            Roots have depth 0; max depth 6 edges. Depth &amp; breadcrumbs are computed dynamically from{" "}
            <span className="mono">taxonomy_edges</span>.
          </p>

          <div className="stack-sm" style={{ gap: "0.15rem", maxHeight: 620, overflowY: "auto" }}>
            {(treeData?.roots || []).map((root) => (
              <TreeNode
                key={root._id}
                node={root}
                selectedId={selectedConceptId}
                onSelect={onSelectConcept}
                expandedSet={expandedSet}
                onToggle={toggleNode}
              />
            ))}
          </div>
        </aside>

        {/* Right: Concept Detail + D3 Neighborhood */}
        <section className="stack-md" aria-label="Selected concept neighborhood">
          <div className="card card-accent-top">
            <div className="card-title">
              <span className="row-wrap">
                <Network size={16} color="#06b6d4" aria-hidden="true" />
                <span>{detail?.concept?.label || selectedConceptId}</span>
                <span className="badge badge-muted">{selectedConceptId}</span>
                {detail?.counts ? (
                  <>
                    <span className="badge badge-accepted">{detail.counts.directSkus} direct SKUs</span>
                    <span className="badge badge-inherited">{detail.counts.subtreeSkus} subtree SKUs</span>
                  </>
                ) : null}
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onFilterCatalogByConcept(selectedConceptId)}
              >
                Filter Catalog by Concept
                <ArrowRight size={13} />
              </button>
            </div>

            {detail ? (
              <div className="stack-sm">
                <p style={{ fontSize: "0.86rem", color: "var(--text-sec)" }}>
                  {detail.concept.description}
                </p>

                {detail.concept.synonyms?.length > 0 ? (
                  <div className="row-wrap">
                    <span className="kv-key">Synonyms:</span>
                    {detail.concept.synonyms.map((syn) => (
                      <span key={syn} className="badge badge-muted">
                        {syn}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div>
                  <div className="kv-key" style={{ marginBottom: "0.3rem" }}>
                    Ancestor Chain (parent-child)
                  </div>
                  <div className="breadcrumb-row">
                    {detail.breadcrumb.map((b, idx) => (
                      <React.Fragment key={b._id}>
                        {idx > 0 ? <span style={{ color: "var(--text-muted)" }}>→</span> : null}
                        <button
                          type="button"
                          className={`crumb-btn ${b._id === selectedConceptId ? "current" : ""}`}
                          onClick={() => onSelectConcept(b._id)}
                        >
                          {b.label}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                </div>

                <div className="grid-2" style={{ gap: "0.75rem", marginTop: "0.25rem" }}>
                  <div className="callout">
                    <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                      Immediate Children ({detail.children.length})
                    </div>
                    {detail.children.length === 0 ? (
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        Leaf concept (no narrower concepts)
                      </span>
                    ) : (
                      <div className="row-wrap">
                        {detail.children.map((c) => (
                          <button
                            key={c._id}
                            type="button"
                            className="crumb-btn"
                            onClick={() => onSelectConcept(c._id)}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="callout">
                    <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                      Direct Lateral Relationships (related-to)
                    </div>
                    {detail.lateralRelationships.length === 0 ? (
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        No lateral edges on this concept
                      </span>
                    ) : (
                      <div className="stack-sm" style={{ gap: "0.35rem" }}>
                        <div className="row-wrap">
                          {detail.lateralRelationships.map((lr) => (
                            <button
                              key={lr.edgeId}
                              type="button"
                              className="badge badge-lateral"
                              style={{ cursor: "pointer" }}
                              onClick={() => onSelectConcept(lr.neighbor._id)}
                            >
                              ↔ related-to: {lr.neighbor.label}
                            </button>
                          ))}
                        </div>
                        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                          Symmetric peer association only — never expands descendant queries.
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Neighborhood Controls + Bounded D3 Graph */}
          <div className="card">
            <div className="card-title">
              <span>Bounded $graphLookup Neighborhood</span>
              <div className="row-wrap">
                <div className="mode-toggle" role="group" aria-label="Traversal direction">
                  <button
                    type="button"
                    className={`mode-btn ${direction === "descendants" ? "active" : ""}`}
                    onClick={() => setDirection("descendants")}
                  >
                    Descendants
                  </button>
                  <button
                    type="button"
                    className={`mode-btn ${direction === "ancestors" ? "active" : ""}`}
                    onClick={() => setDirection("ancestors")}
                  >
                    Ancestors
                  </button>
                </div>

                <label className="row-wrap mono" style={{ fontSize: "0.76rem", color: "var(--text-sec)" }}>
                  <span>Hops: {hops}</span>
                  <input
                    type="range"
                    min="0"
                    max="6"
                    value={hops}
                    onChange={(e) => setHops(Number(e.target.value))}
                  />
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={includeLateral}
                    onChange={(e) => onToggleLateral(e.target.checked)}
                  />
                  <span>Show lateral (related-to)</span>
                </label>
              </div>
            </div>

            {expansion?.truncated ? (
              <div className="callout callout-warn" style={{ marginBottom: "0.75rem" }}>
                Neighborhood output capped at 100 nodes (`truncated: true`).
              </div>
            ) : null}

            {loading && !expansion ? (
              <div className="callout">Loading $graphLookup neighborhood…</div>
            ) : (
              <OntologyGraph
                expansion={expansion}
                selectedConceptId={selectedConceptId}
                onSelectConcept={onSelectConcept}
                includeLateral={includeLateral}
              />
            )}
          </div>
        </section>
      </div>

      <QueryInspector
        inspector={expansion?.inspector || detail?.inspector}
        title="Ontology Traversal Inspector ($graphLookup Pipeline + Lateral Filter)"
      />
    </div>
  );
}
