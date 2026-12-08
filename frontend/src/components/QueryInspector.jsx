import React, { useState } from "react";
import { ChevronDown, ChevronRight, Terminal } from "lucide-react";

export function QueryInspector({ inspector, title = "Explainable Query Inspector" }) {
  const [open, setOpen] = useState(true);
  if (!inspector) return null;

  const consulted = inspector.consultedConceptIds || [];
  const evidencePaths = inspector.evidencePaths || [];

  return (
    <section className="inspector-box" aria-label={title}>
      <button
        type="button"
        className="inspector-header"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="row-wrap">
          <Terminal size={15} color="#00ed64" aria-hidden="true" />
          <span>{title}</span>
          {inspector.operation ? (
            <span className="badge badge-muted">{inspector.operation}</span>
          ) : null}
          {typeof inspector.elapsedMs === "number" ? (
            <span className="badge badge-accepted">{inspector.elapsedMs} ms</span>
          ) : null}
          {inspector.hasMore ? (
            <span className="badge badge-proposed">PAGINATED (hasMore)</span>
          ) : null}
          {inspector.truncated ? (
            <span className="badge badge-proposed">TRUNCATED / BOUNDED</span>
          ) : null}
        </span>
        <span className="row-wrap" style={{ color: "var(--text-muted)" }}>
          <span>{open ? "Hide MQL" : "Show MQL"}</span>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
      </button>

      {open ? (
        <div className="inspector-body stack-sm">
          <div className="row-wrap">
            {consulted.length > 0 ? (
              <span className="mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                Consulted concepts ({consulted.length}):{" "}
                <strong style={{ color: "var(--text-pri)" }}>{consulted.join(", ")}</strong>
              </span>
            ) : null}
            {inspector.categoryExpansion?.lateralExcluded ? (
              <span className="badge badge-lateral">related-to excluded from category expansion</span>
            ) : null}
          </div>

          {evidencePaths.length > 0 ? (
            <div className="callout" style={{ padding: "0.55rem 0.75rem" }}>
              <div className="kv-key" style={{ marginBottom: "0.35rem" }}>
                Resolved Hierarchy Evidence Paths (sample of displayed SKUs)
              </div>
              <div className="stack-sm" style={{ gap: "0.25rem" }}>
                {evidencePaths.slice(0, 6).map((ep) => (
                  <div key={ep.skuId} className="mono" style={{ fontSize: "0.72rem" }}>
                    <span style={{ color: "var(--accent)" }}>{ep.skuId}</span>:{" "}
                    {ep.paths && ep.paths.length > 0
                      ? ep.paths
                          .map(
                            (p) =>
                              `[${p.matchType.toUpperCase()}] ${p.path.map((n) => n.label).join(" -> ")}`,
                          )
                          .join(" | ")
                      : "Non-category filter match"}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <pre className="inspector-pre">{JSON.stringify(inspector, null, 2)}</pre>
        </div>
      ) : null}
    </section>
  );
}
