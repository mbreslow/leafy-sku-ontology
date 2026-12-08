import React, { useEffect, useRef } from "react";
import * as d3 from "d3";

/**
 * Renders a bounded D3 neighborhood graph (<= 100 nodes) with deterministic layered
 * placement for parent-child edges and curved dashed bidirectional arcs for related-to edges.
 * Hierarchy and lateral edges are always distinguishable by stroke style, markers, and labels
 * without relying on color alone.
 */
export function OntologyGraph({
  expansion,
  selectedConceptId,
  onSelectConcept,
  includeLateral,
}) {
  const svgRef = useRef(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !expansion) return;

    const nodes = expansion.nodes || [];
    const hierarchyEdges = expansion.hierarchyEdges || [];
    const lateralEdges = includeLateral ? expansion.lateralEdges || [] : [];

    const width = 920;
    const marginX = 95;
    const marginY = 36;

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    if (nodes.length === 0) return;

    const nodeById = new Map(nodes.map((n) => [n._id, { ...n }]));

    // Build level assignment via BFS from nodes with no incoming parent-child edge in the subgraph
    const incomingCount = new Map(nodes.map((n) => [n._id, 0]));
    const childrenByParent = new Map();
    for (const e of hierarchyEdges) {
      if (nodeById.has(e.sourceID) && nodeById.has(e.targetID)) {
        incomingCount.set(e.targetID, (incomingCount.get(e.targetID) || 0) + 1);
        if (!childrenByParent.has(e.sourceID)) childrenByParent.set(e.sourceID, []);
        childrenByParent.get(e.sourceID).push(e.targetID);
      }
    }

    const roots = nodes
      .filter((n) => (incomingCount.get(n._id) || 0) === 0)
      .sort((a, b) => a.label.localeCompare(b.label));

    const depthById = new Map();
    const queue = [];
    for (const r of roots) {
      depthById.set(r._id, 0);
      queue.push(r._id);
    }

    while (queue.length > 0) {
      const cur = queue.shift();
      const d = depthById.get(cur);
      const kids = (childrenByParent.get(cur) || []).sort((a, b) =>
        (nodeById.get(a)?.label || a).localeCompare(nodeById.get(b)?.label || b),
      );
      for (const kid of kids) {
        if (!depthById.has(kid)) {
          depthById.set(kid, d + 1);
          queue.push(kid);
        }
      }
    }

    for (const n of nodes) {
      if (!depthById.has(n._id)) {
        depthById.set(n._id, 1);
      }
    }

    // Group by depth for clean non-overlapping layered coordinates
    const levels = new Map();
    for (const n of nodes) {
      const d = depthById.get(n._id) || 0;
      if (!levels.has(d)) levels.set(d, []);
      levels.get(d).push(n._id);
    }

    const sortedDepths = [...levels.keys()].sort((a, b) => a - b);
    const maxPerRow = Math.max(...sortedDepths.map((d) => levels.get(d).length), 1);
    const dynamicWidth = Math.max(width, maxPerRow * 165 + marginX * 2);
    const rowHeight = 80;
    const height = Math.max(300, sortedDepths.length * rowHeight + marginY * 2);

    svg
      .attr("viewBox", `0 0 ${dynamicWidth} ${height}`)
      .attr("width", "100%")
      .attr("height", Math.min(480, height));

    const positions = new Map();
    sortedDepths.forEach((d, rowIdx) => {
      const ids = levels.get(d);
      const y = marginY + rowIdx * rowHeight + 16;
      const span = dynamicWidth - marginX * 2;
      const step = ids.length > 1 ? span / (ids.length - 1) : 0;
      ids.forEach((id, colIdx) => {
        const x = ids.length === 1 ? dynamicWidth / 2 : marginX + colIdx * step;
        positions.set(id, { x, y });
      });
    });

    const defs = svg.append("defs");

    // Solid directed arrowhead for parent-child
    defs
      .append("marker")
      .attr("id", "arrow-parent-child")
      .attr("viewBox", "0 0 10 10")
      .attr("refX", 9)
      .attr("refY", 5)
      .attr("markerWidth", 7)
      .attr("markerHeight", 7)
      .attr("orient", "auto")
      .append("path")
      .attr("d", "M 0 1 L 10 5 L 0 9 z")
      .attr("fill", "#00ed64");

    // Bidirectional diamond marker for lateral related-to
    defs
      .append("marker")
      .attr("id", "diamond-lateral")
      .attr("viewBox", "0 0 10 10")
      .attr("refX", 5)
      .attr("refY", 5)
      .attr("markerWidth", 7)
      .attr("markerHeight", 7)
      .append("path")
      .attr("d", "M 5 0 L 10 5 L 5 10 L 0 5 z")
      .attr("fill", "#a855f7");

    const zoomLayer = svg.append("g");
    svg.call(
      d3
        .zoom()
        .scaleExtent([0.5, 2.2])
        .on("zoom", (event) => {
          zoomLayer.attr("transform", event.transform);
        }),
    );

    // Draw parent-child edges (solid lines + directed arrow + label)
    const hierarchyLayer = zoomLayer.append("g");
    for (const edge of hierarchyEdges) {
      const src = positions.get(edge.sourceID);
      const tgt = positions.get(edge.targetID);
      if (!src || !tgt) continue;

      const midY = (src.y + tgt.y) / 2;
      const pathD = `M ${src.x} ${src.y + 18} C ${src.x} ${midY}, ${tgt.x} ${midY}, ${tgt.x} ${tgt.y - 20}`;
      hierarchyLayer
        .append("path")
        .attr("d", pathD)
        .attr("fill", "none")
        .attr("stroke", "#00ed64")
        .attr("stroke-opacity", 0.72)
        .attr("stroke-width", 2)
        .attr("marker-end", "url(#arrow-parent-child)");

      hierarchyLayer
        .append("text")
        .attr("x", (src.x + tgt.x) / 2)
        .attr("y", midY - 3)
        .attr("text-anchor", "middle")
        .attr("fill", "#7fa8bc")
        .attr("font-family", "JetBrains Mono, monospace")
        .attr("font-size", "9px")
        .text("parent-child");
    }

    // Draw lateral related-to edges (dashed arcs + bidirectional diamond markers + explicit label)
    const lateralLayer = zoomLayer.append("g");
    lateralEdges.forEach((edge, idx) => {
      const src = positions.get(edge.sourceID);
      const tgt = positions.get(edge.targetID);
      if (!src || !tgt) return;

      const dx = tgt.x - src.x;
      const dy = tgt.y - src.y;
      const curveLift = Math.abs(dy) < 12 ? -42 - (idx % 2) * 18 : 28;
      const cx = (src.x + tgt.x) / 2;
      const cy = (src.y + tgt.y) / 2 + curveLift;

      const startX = src.x + (dx >= 0 ? 12 : -12);
      const endX = tgt.x + (dx >= 0 ? -12 : 12);

      lateralLayer
        .append("path")
        .attr("d", `M ${startX} ${src.y} Q ${cx} ${cy} ${endX} ${tgt.y}`)
        .attr("fill", "none")
        .attr("stroke", "#a855f7")
        .attr("stroke-width", 2.2)
        .attr("stroke-dasharray", "6,4")
        .attr("marker-start", "url(#diamond-lateral)")
        .attr("marker-end", "url(#diamond-lateral)");

      const labelX = (startX + 2 * cx + endX) / 4;
      const labelY = (src.y + 2 * cy + tgt.y) / 4 - 4;
      lateralLayer
        .append("rect")
        .attr("x", labelX - 42)
        .attr("y", labelY - 10)
        .attr("width", 84)
        .attr("height", 14)
        .attr("rx", 7)
        .attr("fill", "#1e1035")
        .attr("stroke", "#a855f7")
        .attr("stroke-dasharray", "3,2")
        .attr("stroke-width", 1);

      lateralLayer
        .append("text")
        .attr("x", labelX)
        .attr("y", labelY)
        .attr("text-anchor", "middle")
        .attr("fill", "#e9d5ff")
        .attr("font-family", "JetBrains Mono, monospace")
        .attr("font-size", "9px")
        .attr("font-weight", "700")
        .text("↔ related-to");
    });

    // Draw concept nodes
    const nodeLayer = zoomLayer.append("g");
    for (const n of nodes) {
      const pos = positions.get(n._id);
      if (!pos) continue;
      const isSelected = n._id === selectedConceptId;
      const isLateralOnly =
        !expansion.hierarchyConceptIds?.includes(n._id) &&
        lateralEdges.some((le) => le.sourceID === n._id || le.targetID === n._id);

      const boxWidth = Math.max(114, Math.min(182, n.label.length * 7.6 + 26));
      const g = nodeLayer
        .append("g")
        .attr("transform", `translate(${pos.x}, ${pos.y})`)
        .style("cursor", "pointer")
        .on("click", () => onSelectConcept?.(n._id));

      g.append("rect")
        .attr("x", -boxWidth / 2)
        .attr("y", -18)
        .attr("width", boxWidth)
        .attr("height", 36)
        .attr("rx", 9)
        .attr("fill", isSelected ? "#00ed64" : isLateralOnly ? "#24133d" : "#003345")
        .attr("stroke", isSelected ? "#fafafa" : isLateralOnly ? "#a855f7" : "#06b6d4")
        .attr("stroke-width", isSelected ? 2.4 : 1.5)
        .attr("stroke-dasharray", isLateralOnly ? "5,3" : null);

      g.append("text")
        .attr("y", -1)
        .attr("text-anchor", "middle")
        .attr("fill", isSelected ? "#001e2b" : "#fafafa")
        .attr("font-family", "Outfit, sans-serif")
        .attr("font-size", "12px")
        .attr("font-weight", "700")
        .text(n.label.length > 22 ? `${n.label.slice(0, 20)}…` : n.label);

      g.append("text")
        .attr("y", 12)
        .attr("text-anchor", "middle")
        .attr("fill", isSelected ? "#002838" : "#7fa8bc")
        .attr("font-family", "JetBrains Mono, monospace")
        .attr("font-size", "9px")
        .text(isLateralOnly ? `${n._id} [lateral]` : n._id);
    }
  }, [expansion, selectedConceptId, includeLateral, onSelectConcept]);

  return (
    <div className="graph-canvas-wrap">
      <div className="graph-legend">
        <span className="legend-item">
          <svg width="38" height="12" aria-hidden="true">
            <line x1="2" y1="6" x2="29" y2="6" stroke="#00ed64" strokeWidth="2.2" />
            <polygon points="29,2 37,6 29,10" fill="#00ed64" />
          </svg>
          <span>Solid directed arrow = parent-child (inherits category)</span>
        </span>
        <span className="legend-item">
          <svg width="38" height="12" aria-hidden="true">
            <line
              x1="4"
              y1="6"
              x2="34"
              y2="6"
              stroke="#a855f7"
              strokeWidth="2.2"
              strokeDasharray="5,3"
            />
            <polygon points="4,2 8,6 4,10 0,6" fill="#a855f7" />
            <polygon points="34,2 38,6 34,10 30,6" fill="#a855f7" />
          </svg>
          <span>Dashed diamond line = related-to (lateral peer only, never expands)</span>
        </span>
        <span style={{ marginLeft: "auto", color: "var(--text-muted)" }}>
          Click any node to inspect · Scroll/drag to zoom
        </span>
      </div>
      <svg ref={svgRef} role="img" aria-label="Bounded ontology neighborhood graph" />
    </div>
  );
}
