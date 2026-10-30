import { useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react";
import type { RelationshipEdgeData } from "../layout/to-react-flow";

/**
 * Relationship edge whose label is intentionally hidden until the user hovers
 * or selects it. ELK supplies the path and label anchors; the smooth-step
 * fallback keeps the component usable before a layout is available.
 */
export default function RelationshipEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
  markerEnd,
  style,
}: EdgeProps) {
  const [hovered, setHovered] = useState(false);
  const edgeData = data as RelationshipEdgeData | undefined;
  const [fallbackPath, fallbackLabelX, fallbackLabelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 10,
    offset: 24,
  });
  const path = edgeData?.path ?? fallbackPath;
  const labelX = edgeData?.labelX ?? fallbackLabelX;
  const labelY = edgeData?.labelY ?? fallbackLabelY;
  const label = edgeData?.label;
  const condition = edgeData?.condition;
  const showLabel = Boolean(label) && (hovered || selected);
  const showCount =
    (edgeData?.count ?? 0) > 1 &&
    edgeData?.badgeX !== undefined &&
    edgeData?.badgeY !== undefined;

  return (
    <>
      {/* A background-coloured halo keeps crossings readable under the line. */}
      <path
        d={path}
        fill="none"
        stroke="#fbfcfe"
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={style}
        className={edgeData?.traced ? "traced" : undefined}
        interactionWidth={24}
      />
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        style={{ cursor: "pointer" }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label${selected ? " selected" : ""}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            <span>{label}</span>
            {condition && <code className="edge-condition">ON {condition}</code>}
          </div>
        </EdgeLabelRenderer>
      )}
      {showCount && (
        <EdgeLabelRenderer>
          <div
            className="edge-count-badge"
            style={{
              transform: `translate(-50%, -50%) translate(${edgeData!.badgeX}px, ${edgeData!.badgeY}px)`,
            }}
          >
            x{edgeData!.count}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
