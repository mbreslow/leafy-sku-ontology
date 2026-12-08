import React, { useState } from "react";
import { Database, Key, Layers, Link2, Search, ShieldCheck } from "lucide-react";

const COLLECTIONS = [
  {
    id: "merchant_skus",
    name: "merchant_skus",
    role: "Operational Catalog",
    accent: "#00ed64",
    accentSoft: "rgba(0, 237, 100, 0.14)",
    summary:
      "Authoritative merchant SKU documents. Embeds 1:1 per-SKU attributes and POS source metadata while referencing canonical products and accepted taxonomy concepts.",
    pattern: "Embed 1:1 facts · Reference taxonomy",
    fields: [
      { name: "_id", type: "string", required: true, note: "Deterministic key (sku:<merchantId>:<sourceSkuId>)" },
      { name: "merchantId", type: "string", required: true, note: "Merchant namespace (m01–m16)" },
      { name: "sourceSkuId", type: "string", required: true, note: "Merchant-local SKU code (unique per merchant)" },
      { name: "canonicalProductId", type: "string | null", required: false, note: "Cross-merchant canonical product link (partial index)" },
      { name: "name", type: "string", required: true, note: "Merchant display name" },
      { name: "description", type: "string", required: true, note: "Raw merchant description" },
      { name: "imageLinks", type: "string[]", required: true, note: "Embedded media URLs (maxItems: 10)" },
      { name: "attributes", type: "object", required: true, note: "Embedded 1:1 facts (brand, volume, packaging, genres, …)" },
      { name: "sourceMetadata", type: "object", required: true, note: "Embedded POS context (merchantType, posCategory, shelfPlacement)" },
      { name: "conceptIds", type: "string[]", required: true, note: "FK → taxonomy_nodes._id (accepted tags, maxItems: 20)" },
      { name: "tagStatus", type: "enum", required: true, note: "accepted | untagged | pending_review | abstained" },
      { name: "taxonomyVersion", type: "string", required: true, note: "Ontology version partition (demo-v1)" },
      { name: "updatedAt", type: "string", required: true, note: "ISO-8601 timestamp" },
    ],
    indexes: [
      {
        name: "uniq_merchant_source_sku",
        keys: "{ merchantId: 1, sourceSkuId: 1 }",
        type: "Unique B-tree",
        purpose: "Merchant-scoped point lookups & uniqueness",
      },
      {
        name: "idx_version_canonical_id",
        keys: "{ taxonomyVersion: 1, canonicalProductId: 1, _id: 1 }",
        type: "Partial B-tree",
        purpose: "Canonical grouping + _id sort (excludes null canonicalProductId)",
      },
      {
        name: "idx_version_concepts_id",
        keys: "{ taxonomyVersion: 1, conceptIds: 1, _id: 1 }",
        type: "Multikey B-tree",
        purpose: "$in category expansion queries from $graphLookup",
      },
      {
        name: "idx_version_tagstatus_id",
        keys: "{ taxonomyVersion: 1, tagStatus: 1, _id: 1 }",
        type: "Compound B-tree",
        purpose: "Tag Review queue filtering & cursor pagination",
      },
      {
        name: "idx_version_id",
        keys: "{ taxonomyVersion: 1, _id: 1 }",
        type: "Compound B-tree",
        purpose: "Default catalog cursor pagination",
      },
      {
        name: "sku_search",
        keys: "name, description, sourceSkuId, attributes.brand (string)",
        type: "Atlas Search",
        purpose: "Keyword search with typo tolerance, prefix matching, and relevance scoring",
      },
      {
        name: "sku_vector_search",
        keys: "description (autoEmbed: voyage-4) · taxonomyVersion, merchantId, conceptIds, attributes.* (filter)",
        type: "Atlas Vector Search",
        purpose: "Semantic product search; structured facets are applied as vector prefilters",
      },
    ],
    sample: {
      _id: "sku:m01:8842",
      merchantId: "m01",
      sourceSkuId: "8842",
      canonicalProductId: "product:heineken-original-330ml-bottle",
      name: "HEINEKEN BTL",
      description: "Heineken Original Lager 330ml green glass bottle, 5.0% ABV",
      imageLinks: ["/assets/heineken-bottle-demo.svg"],
      attributes: {
        brand: "Heineken",
        volumeMl: 330,
        packaging: "bottle",
        abv: 5.0,
      },
      sourceMetadata: {
        merchantType: "bar",
        posCategory: "Imported Beer",
        shelfPlacement: "chilled_bottle_rail",
      },
      conceptIds: ["lager"],
      tagStatus: "accepted",
      taxonomyVersion: "demo-v1",
      updatedAt: "2026-01-15T12:00:00.000Z",
    },
  },
  {
    id: "taxonomy_nodes",
    name: "taxonomy_nodes",
    role: "Ontology Concepts",
    accent: "#06b6d4",
    accentSoft: "rgba(6, 182, 212, 0.14)",
    summary:
      "Curated product ontology concepts (bounded <= 100 nodes). Breadcrumbs and depth are computed dynamically from taxonomy_edges rather than duplicated on nodes.",
    pattern: "Normalized concepts · Atlas Search & AutoEmbed",
    fields: [
      { name: "_id", type: "string", required: true, note: "Concept slug (e.g. salmon, alcohol, lager)" },
      { name: "label", type: "string", required: true, note: "Human-readable display name" },
      { name: "synonyms", type: "string[]", required: true, note: "Alternative terms for lexical/AI candidate retrieval" },
      { name: "description", type: "string", required: true, note: "Curated scope definition (auto-embedded via voyage-4)" },
      { name: "taxonomyVersion", type: "string", required: true, note: "Ontology version partition (demo-v1)" },
    ],
    indexes: [
      {
        name: "idx_node_version_label",
        keys: "{ taxonomyVersion: 1, label: 1 }",
        type: "Compound B-tree",
        purpose: "Version-scoped alphabetical concept listing",
      },
      {
        name: "taxonomy_search",
        keys: "label, synonyms, description (string) · taxonomyVersion, _id (token)",
        type: "Atlas Search",
        purpose: "Full-text lexical candidate retrieval for tagging",
      },
      {
        name: "taxonomy_vector_search",
        keys: "description (autoEmbed: voyage-4) · taxonomyVersion, _id (filter)",
        type: "Atlas Vector Search",
        purpose: "Semantic candidate retrieval without manual embedding pipelines",
      },
    ],
    sample: {
      _id: "salmon",
      label: "Salmon",
      synonyms: ["atlantic salmon", "king salmon", "smoked salmon"],
      description: "Oily cold-water fish dishes and cuts such as Atlantic or sockeye salmon.",
      taxonomyVersion: "demo-v1",
    },
  },
  {
    id: "taxonomy_edges",
    name: "taxonomy_edges",
    role: "Graph Relationships",
    accent: "#a855f7",
    accentSoft: "rgba(168, 85, 247, 0.16)",
    summary:
      "Directed single-parent hierarchy edges (max depth 6) plus deduplicated symmetric lateral edges (sourceID < targetID) powering bounded $graphLookup.",
    pattern: "Edge list · Covered $graphLookup traversal",
    fields: [
      { name: "_id", type: "string", required: true, note: "Unique edge identifier" },
      { name: "sourceID", type: "string", required: true, note: "FK → taxonomy_nodes._id (parent or lex-smaller peer)" },
      { name: "targetID", type: "string", required: true, note: "FK → taxonomy_nodes._id (child or lex-larger peer)" },
      { name: "relationshipType", type: "enum", required: true, note: "parent-child | related-to" },
      { name: "taxonomyVersion", type: "string", required: true, note: "Ontology version partition (demo-v1)" },
    ],
    indexes: [
      {
        name: "uniq_edge_version_rel_endpoints",
        keys: "{ taxonomyVersion: 1, relationshipType: 1, sourceID: 1, targetID: 1 }",
        type: "Unique Covered B-tree",
        purpose: "Prevents duplicate edges + serves forward $graphLookup (descendants)",
      },
      {
        name: "idx_edge_target_covered_traversal",
        keys: "{ taxonomyVersion: 1, relationshipType: 1, targetID: 1, sourceID: 1 }",
        type: "Covered B-tree",
        purpose: "Serves reverse $graphLookup (ancestors) + bidirectional related-to",
      },
    ],
    sample: {
      _id: "edge:parent-child:fatty-fish:salmon",
      sourceID: "fatty-fish",
      targetID: "salmon",
      relationshipType: "parent-child",
      taxonomyVersion: "demo-v1",
    },
  },
  {
    id: "tagging_reviews",
    name: "tagging_reviews",
    role: "Human-in-the-Loop Queue",
    accent: "#ffc76b",
    accentSoft: "rgba(255, 199, 107, 0.14)",
    summary:
      "Isolated staging collection for LLM/replay tag suggestions and missing-concept proposals. Never pollutes catalog queries; accepted decisions commit transactionally to merchant_skus.",
    pattern: "Isolated staging · Multi-doc transaction",
    fields: [
      { name: "_id", type: "string", required: true, note: "Review run identifier" },
      { name: "skuId", type: "string", required: true, note: "FK → merchant_skus._id" },
      { name: "taxonomyVersion", type: "string", required: true, note: "Ontology version partition (demo-v1)" },
      { name: "mode", type: "enum", required: true, note: "live | replay" },
      { name: "status", type: "enum", required: true, note: "pending | reviewed" },
      { name: "inputSnapshot", type: "object", required: true, note: "Frozen SKU fields sent to model for auditability" },
      { name: "candidateIds", type: "string[]", required: true, note: "FK → taxonomy_nodes._id (retrieved candidates, maxItems: 10)" },
      { name: "suggestions", type: "object[]", required: true, note: "Proposed concepts with evidence & confidence (maxItems: 5)" },
      { name: "uncertainty", type: "enum", required: true, note: "low | medium | high" },
      { name: "missingConceptProposals", type: "object[]", required: true, note: "Non-publishing ontology gap proposals (maxItems: 3)" },
      { name: "createdAt", type: "string", required: true, note: "ISO-8601 creation timestamp" },
      { name: "updatedAt", type: "string", required: true, note: "ISO-8601 review decision timestamp" },
    ],
    indexes: [
      {
        name: "idx_review_version_recent",
        keys: "{ taxonomyVersion: 1, createdAt: -1 }",
        type: "Compound B-tree",
        purpose: "Recent review history & missing-concept queue",
      },
      {
        name: "idx_review_sku_status_recent",
        keys: "{ skuId: 1, status: 1, createdAt: -1 }",
        type: "Compound B-tree",
        purpose: "Latest pending/reviewed run per SKU",
      },
    ],
    sample: {
      _id: "rev:sku:m05:MAC-01:1736942400000",
      skuId: "sku:m05:MAC-01",
      taxonomyVersion: "demo-v1",
      mode: "replay",
      status: "pending",
      inputSnapshot: {
        name: "Truffle Mac & Cheese",
        description: "Baked elbow pasta in aged cheddar sauce with truffle oil",
      },
      candidateIds: ["mac-and-cheese", "pasta", "entree"],
      suggestions: [
        {
          conceptId: "mac-and-cheese",
          confidence: 0.94,
          evidence: ["Truffle Mac & Cheese", "elbow pasta in aged cheddar sauce"],
        },
      ],
      uncertainty: "low",
      missingConceptProposals: [],
      createdAt: "2026-01-15T12:00:00.000Z",
      updatedAt: "2026-01-15T12:00:00.000Z",
    },
  },
];

const RELATIONSHIPS = [
  {
    id: "sku-to-node",
    from: "merchant_skus",
    to: "taxonomy_nodes",
    label: "conceptIds[] → _id",
    cardinality: "N : M ref",
    description: "SKUs reference accepted leaf/branch concept IDs instead of embedding taxonomy trees.",
  },
  {
    id: "edge-to-node",
    from: "taxonomy_edges",
    to: "taxonomy_nodes",
    label: "sourceID / targetID → _id",
    cardinality: "$graphLookup",
    description: "Single-parent hierarchy & symmetric related-to edges connect concepts for 0–6 hop traversal.",
  },
  {
    id: "review-to-sku",
    from: "tagging_reviews",
    to: "merchant_skus",
    label: "skuId → _id",
    cardinality: "N : 1 tx commit",
    description: "Reviews stay isolated until a human accepts them; approval updates both collections in one transaction.",
  },
  {
    id: "review-to-node",
    from: "tagging_reviews",
    to: "taxonomy_nodes",
    label: "candidateIds[] → _id",
    cardinality: "candidates",
    description: "Retrieved ontology candidates constrain LLM/replay suggestions to valid taxonomy_nodes.",
  },
];

const NODE_POS = {
  merchant_skus: { x: 40, y: 36, w: 300, h: 174 },
  taxonomy_nodes: { x: 560, y: 36, w: 300, h: 174 },
  tagging_reviews: { x: 40, y: 280, w: 300, h: 164 },
  taxonomy_edges: { x: 560, y: 280, w: 300, h: 164 },
};

export function DocumentModelPage({ meta, treeData }) {
  const [selectedId, setSelectedId] = useState("merchant_skus");
  const [inspectorTab, setInspectorTab] = useState("schema");

  const selected = COLLECTIONS.find((c) => c.id === selectedId) || COLLECTIONS[0];
  const conceptCount = treeData?.concepts?.length ?? 55;
  const edgeCount = treeData?.edges?.length ?? 54;
  const skuCount = meta?.totalSkus ?? 320;

  const liveCounts = {
    merchant_skus: `${skuCount} docs`,
    taxonomy_nodes: `${conceptCount} docs`,
    taxonomy_edges: `${edgeCount} docs`,
    tagging_reviews: "dynamic",
  };

  const isRelHighlighted = (rel) => rel.from === selectedId || rel.to === selectedId;

  return (
    <div className="dm-page">
      <section className="card dm-hero">
        <div className="dm-hero-top">
          <div>
            <div className="section-kicker">
              <Database size={14} aria-hidden="true" />
              Single MongoDB Database · <code>leafy_sku_ontology_mvp</code>
            </div>
            <h1 className="dm-title">Document Model &amp; Collection Architecture</h1>
            <p className="dm-subtitle">
              Four collections with strict <code>$jsonSchema</code> validation combine operational merchant SKU
              records, a normalized single-parent + lateral ontology, and an isolated human-in-the-loop review queue.
              Click any collection below to inspect its schema, sample document, and indexes.
            </p>
          </div>
          <div className="dm-stat-row">
            <div className="dm-stat">
              <span className="dm-stat-val">4</span>
              <span className="dm-stat-lbl">Collections</span>
            </div>
            <div className="dm-stat">
              <span className="dm-stat-val">10</span>
              <span className="dm-stat-lbl">B-tree Indexes</span>
            </div>
            <div className="dm-stat">
              <span className="dm-stat-val">4</span>
              <span className="dm-stat-lbl">Atlas Search / Vector</span>
            </div>
            <div className="dm-stat">
              <span className="dm-stat-val">0–6</span>
              <span className="dm-stat-lbl">$graphLookup Hops</span>
            </div>
          </div>
        </div>
      </section>

      <div className="dm-layout">
        {/* Left: Interactive ER / Document Diagram */}
        <section className="card dm-diagram-card" aria-label="Interactive document model diagram">
          <div className="dm-card-header">
            <div>
              <h2 className="dm-section-title">Collection Relationships</h2>
              <p className="dm-muted">Select a collection node to highlight its foreign-key &amp; traversal links.</p>
            </div>
            <div className="dm-legend">
              <span className="dm-legend-item">
                <span className="dm-dot" style={{ background: "#00ed64" }} /> Embedded 1:1
              </span>
              <span className="dm-legend-item">
                <span className="dm-dot" style={{ background: "#06b6d4" }} /> Referenced FK
              </span>
              <span className="dm-legend-item">
                <span className="dm-dot" style={{ background: "#a855f7" }} /> $graphLookup
              </span>
            </div>
          </div>

          <div className="dm-svg-wrap">
            <svg
              viewBox="0 0 900 474"
              className="dm-svg"
              role="img"
              aria-label="MongoDB document model diagram showing merchant_skus, taxonomy_nodes, taxonomy_edges, and tagging_reviews"
            >
              <defs>
                <marker id="arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#00ed64" />
                </marker>
                <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#5e879c" />
                </marker>
              </defs>

              {/* Connector 1: merchant_skus -> taxonomy_nodes */}
              <g className={`dm-edge ${isRelHighlighted(RELATIONSHIPS[0]) ? "active" : ""}`}>
                <line
                  x1={340}
                  y1={115}
                  x2={554}
                  y2={115}
                  stroke={isRelHighlighted(RELATIONSHIPS[0]) ? "#00ed64" : "#4b7185"}
                  strokeWidth={isRelHighlighted(RELATIONSHIPS[0]) ? 2.4 : 1.5}
                  markerEnd={isRelHighlighted(RELATIONSHIPS[0]) ? "url(#arrow-active)" : "url(#arrow-muted)"}
                />
                <rect x={374} y={92} width={152} height={22} rx={6} fill="#001620" stroke={isRelHighlighted(RELATIONSHIPS[0]) ? "rgba(0,237,100,0.45)" : "rgba(255,255,255,0.12)"} />
                <text x={450} y={107} textAnchor="middle" fill={isRelHighlighted(RELATIONSHIPS[0]) ? "#00ed64" : "#b8d8e8"} fontSize="11" fontFamily="JetBrains Mono, monospace">
                  conceptIds[] → _id
                </text>
                <text x={450} y={131} textAnchor="middle" fill="#7fa8bc" fontSize="10" fontFamily="Outfit, sans-serif">
                  N : M reference ($in)
                </text>
              </g>

              {/* Connector 2: taxonomy_edges -> taxonomy_nodes */}
              <g className={`dm-edge ${isRelHighlighted(RELATIONSHIPS[1]) ? "active" : ""}`}>
                <line
                  x1={710}
                  y1={280}
                  x2={710}
                  y2={216}
                  stroke={isRelHighlighted(RELATIONSHIPS[1]) ? "#a855f7" : "#4b7185"}
                  strokeWidth={isRelHighlighted(RELATIONSHIPS[1]) ? 2.4 : 1.5}
                  markerEnd={isRelHighlighted(RELATIONSHIPS[1]) ? "url(#arrow-active)" : "url(#arrow-muted)"}
                />
                <rect x={614} y={235} width={192} height={22} rx={6} fill="#001620" stroke={isRelHighlighted(RELATIONSHIPS[1]) ? "rgba(168,85,247,0.55)" : "rgba(255,255,255,0.12)"} />
                <text x={710} y={250} textAnchor="middle" fill={isRelHighlighted(RELATIONSHIPS[1]) ? "#d8b4fe" : "#b8d8e8"} fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                  sourceID / targetID → _id
                </text>
              </g>

              {/* Connector 3: tagging_reviews -> merchant_skus */}
              <g className={`dm-edge ${isRelHighlighted(RELATIONSHIPS[2]) ? "active" : ""}`}>
                <line
                  x1={190}
                  y1={280}
                  x2={190}
                  y2={216}
                  stroke={isRelHighlighted(RELATIONSHIPS[2]) ? "#ffc76b" : "#4b7185"}
                  strokeWidth={isRelHighlighted(RELATIONSHIPS[2]) ? 2.4 : 1.5}
                  strokeDasharray="5 4"
                  markerEnd={isRelHighlighted(RELATIONSHIPS[2]) ? "url(#arrow-active)" : "url(#arrow-muted)"}
                />
                <rect x={108} y={235} width={164} height={22} rx={6} fill="#001620" stroke={isRelHighlighted(RELATIONSHIPS[2]) ? "rgba(255,199,107,0.55)" : "rgba(255,255,255,0.12)"} />
                <text x={190} y={250} textAnchor="middle" fill={isRelHighlighted(RELATIONSHIPS[2]) ? "#ffc76b" : "#b8d8e8"} fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                  skuId → _id (tx commit)
                </text>
              </g>

              {/* Connector 4: tagging_reviews -> taxonomy_nodes (diagonal) */}
              <g className={`dm-edge ${isRelHighlighted(RELATIONSHIPS[3]) ? "active" : ""}`}>
                <path
                  d="M 340 342 C 445 342, 455 170, 554 170"
                  fill="none"
                  stroke={isRelHighlighted(RELATIONSHIPS[3]) ? "#06b6d4" : "#4b7185"}
                  strokeWidth={isRelHighlighted(RELATIONSHIPS[3]) ? 2.2 : 1.4}
                  strokeDasharray="4 4"
                  markerEnd={isRelHighlighted(RELATIONSHIPS[3]) ? "url(#arrow-active)" : "url(#arrow-muted)"}
                />
                <rect x={378} y={258} width={144} height={22} rx={6} fill="#001620" stroke={isRelHighlighted(RELATIONSHIPS[3]) ? "rgba(6,182,212,0.5)" : "rgba(255,255,255,0.12)"} />
                <text x={450} y={273} textAnchor="middle" fill={isRelHighlighted(RELATIONSHIPS[3]) ? "#67e8f9" : "#b8d8e8"} fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                  candidateIds[] → _id
                </text>
              </g>

              {/* Collection Cards */}
              {COLLECTIONS.map((col) => {
                const pos = NODE_POS[col.id];
                const isSelected = col.id === selectedId;
                const previewFields = col.fields.slice(0, 5);

                return (
                  <g
                    key={col.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedId(col.id)}
                    style={{ cursor: "pointer" }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(col.id);
                      }
                    }}
                  >
                    <rect
                      width={pos.w}
                      height={pos.h}
                      rx={14}
                      fill={isSelected ? "#00394d" : "#002838"}
                      stroke={isSelected ? col.accent : "rgba(184, 216, 232, 0.22)"}
                      strokeWidth={isSelected ? 2.2 : 1.2}
                    />
                    {/* Top accent bar */}
                    <rect x={0} y={0} width={pos.w} height={6} rx={3} fill={col.accent} />

                    {/* Header */}
                    <text x={16} y={30} fill="#fafafa" fontSize="14.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                      {col.name}
                    </text>
                    <rect x={pos.w - 86} y={15} width={72} height={20} rx={10} fill={col.accentSoft} />
                    <text x={pos.w - 50} y={29} textAnchor="middle" fill={col.accent} fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                      {liveCounts[col.id]}
                    </text>

                    <text x={16} y={48} fill="#7fa8bc" fontSize="11" fontFamily="Outfit, sans-serif">
                      {col.role} · {col.indexes.length} indexes
                    </text>

                    <line x1={14} y1={58} x2={pos.w - 14} y2={58} stroke="rgba(255,255,255,0.09)" />

                    {/* Key fields preview */}
                    {previewFields.map((f, idx) => (
                      <g key={f.name} transform={`translate(16, ${76 + idx * 17})`}>
                        <text x={0} y={0} fill="#e2f1f8" fontSize="11" fontFamily="JetBrains Mono, monospace">
                          {f.name}
                        </text>
                        <text x={pos.w - 32} y={0} textAnchor="end" fill="#7fa8bc" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                          {f.type}
                        </text>
                      </g>
                    ))}
                    {col.fields.length > 5 ? (
                      <text x={16} y={pos.h - 10} fill={col.accent} fontSize="10.5" fontFamily="Outfit, sans-serif">
                        +{col.fields.length - 5} more fields — click to inspect
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="dm-rel-strip">
            {RELATIONSHIPS.map((rel) => {
              const active = isRelHighlighted(rel);
              return (
                <div key={rel.id} className={`dm-rel-pill ${active ? "active" : ""}`}>
                  <div className="dm-rel-head">
                    <Link2 size={13} aria-hidden="true" />
                    <code>{rel.label}</code>
                    <span className="dm-rel-card">{rel.cardinality}</span>
                  </div>
                  <p>{rel.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Collection Inspector */}
        <section className="card dm-inspector" aria-label="Collection schema and index inspector">
          <div className="dm-inspector-head">
            <div>
              <div className="dm-col-badge" style={{ color: selected.accent, background: selected.accentSoft }}>
                {selected.role}
              </div>
              <h2 className="dm-col-name">{selected.name}</h2>
            </div>
            <span className="dm-pattern-chip">{selected.pattern}</span>
          </div>

          <p className="dm-col-summary">{selected.summary}</p>

          <div className="dm-tabs" role="tablist" aria-label="Collection details">
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "schema"}
              className={`dm-tab ${inspectorTab === "schema" ? "active" : ""}`}
              onClick={() => setInspectorTab("schema")}
            >
              <Layers size={14} aria-hidden="true" />
              Schema ({selected.fields.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "sample"}
              className={`dm-tab ${inspectorTab === "sample" ? "active" : ""}`}
              onClick={() => setInspectorTab("sample")}
            >
              <Database size={14} aria-hidden="true" />
              Sample JSON
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === "indexes"}
              className={`dm-tab ${inspectorTab === "indexes" ? "active" : ""}`}
              onClick={() => setInspectorTab("indexes")}
            >
              <Key size={14} aria-hidden="true" />
              Indexes ({selected.indexes.length})
            </button>
          </div>

          {inspectorTab === "schema" ? (
            <div className="dm-field-list">
              {selected.fields.map((f) => (
                <div key={f.name} className="dm-field-row">
                  <div className="dm-field-top">
                    <code className="dm-field-name">{f.name}</code>
                    <span className="dm-field-type">{f.type}</span>
                    {f.required ? (
                      <span className="dm-req-badge">required</span>
                    ) : (
                      <span className="dm-opt-badge">nullable</span>
                    )}
                  </div>
                  <div className="dm-field-note">{f.note}</div>
                </div>
              ))}
            </div>
          ) : null}

          {inspectorTab === "sample" ? (
            <pre className="dm-json-block">
              <code>{JSON.stringify(selected.sample, null, 2)}</code>
            </pre>
          ) : null}

          {inspectorTab === "indexes" ? (
            <div className="dm-index-list">
              {selected.indexes.map((idx) => (
                <div key={idx.name} className="dm-index-card">
                  <div className="dm-index-top">
                    <code>{idx.name}</code>
                    <span className={`dm-idx-type ${idx.type.includes("Atlas") ? "atlas" : ""}`}>
                      {idx.type.includes("Atlas") ? <Search size={11} aria-hidden="true" /> : null}
                      {idx.type}
                    </span>
                  </div>
                  <div className="dm-index-keys">
                    <code>{idx.keys}</code>
                  </div>
                  <p className="dm-index-purpose">{idx.purpose}</p>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>

      {/* Bottom: 4 MongoDB Modeling Rationale Cards */}
      <section className="dm-principles" aria-label="Document modeling principles">
        <div className="card dm-principle-card">
          <div className="dm-principle-icon" style={{ color: "#00ed64" }}>
            <Layers size={18} aria-hidden="true" />
          </div>
          <h3>Embed 1:1 Facts, Reference Taxonomy</h3>
          <p>
            Merchant-specific <code>attributes</code> and <code>sourceMetadata</code> live inside{" "}
            <code>merchant_skus</code> for single-read retrieval, while <code>conceptIds[]</code> references{" "}
            <code>taxonomy_nodes</code> so ontology edits never rewrite catalog records.
          </p>
        </div>

        <div className="card dm-principle-card">
          <div className="dm-principle-icon" style={{ color: "#a855f7" }}>
            <Link2 size={18} aria-hidden="true" />
          </div>
          <h3>Single-Parent Tree + Lateral Peers</h3>
          <p>
            <code>taxonomy_edges</code> separates <code>parent-child</code> hierarchy from symmetric{" "}
            <code>related-to</code> links (stored once with <code>sourceID &lt; targetID</code>) so{" "}
            <code>$graphLookup</code> expands categories without pulling in lateral peers like Tuna for Salmon.
          </p>
        </div>

        <div className="card dm-principle-card">
          <div className="dm-principle-icon" style={{ color: "#ffc76b" }}>
            <ShieldCheck size={18} aria-hidden="true" />
          </div>
          <h3>Isolated Review Queue &amp; Transactions</h3>
          <p>
            Unaccepted LLM/replay suggestions live exclusively in <code>tagging_reviews</code>. Catalog queries stay
            clean until a reviewer approves tags, committing both collections atomically in a multi-document
            transaction.
          </p>
        </div>

        <div className="card dm-principle-card">
          <div className="dm-principle-icon" style={{ color: "#06b6d4" }}>
            <Key size={18} aria-hidden="true" />
          </div>
          <h3>Strict Validators &amp; Covered Indexes</h3>
          <p>
            Every collection enforces <code>$jsonSchema</code> (<code>validationLevel: "strict"</code>) alongside
            partial, multikey, and covered ESR indexes plus Atlas Search &amp; <code>voyage-4</code> AutoEmbed vector
            indexes on <code>taxonomy_nodes</code> and <code>merchant_skus</code>.
          </p>
        </div>
      </section>
    </div>
  );
}
