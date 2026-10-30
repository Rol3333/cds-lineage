import { Panel } from "@xyflow/react";

/** Compact edge legend for the graph canvas. */
export default function GraphLegend() {
  return (
    <Panel position="bottom-left" className="graph-legend">
      <span className="legend-title">Edges</span>
      <span className="legend-item">
        <span className="legend-line primary" />
        primary source
      </span>
      <span className="legend-item">
        <span className="legend-line join" />
        join
      </span>
      <span className="legend-item">
        <span className="legend-line association" />
        association
      </span>
      <span className="legend-item">
        <span className="legend-line unused" />
        unused
      </span>
      <span className="legend-item">
        <span className="legend-badge">x7</span>
        merged
      </span>
    </Panel>
  );
}
