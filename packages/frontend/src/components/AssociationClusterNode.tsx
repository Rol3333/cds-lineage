import { Handle, Position, type NodeProps } from "@xyflow/react";
import { KIND_LABEL, STATUS_LABEL } from "../format";
import type { ClusterFlowData } from "../layout/to-react-flow";
import {
  CHIP_GAP,
  CHIP_HEIGHT,
  CHIP_WIDTH,
  CLUSTER_HEADER_GAP,
  CLUSTER_HEADER_HEIGHT,
  CLUSTER_PADDING,
} from "../view-model";
import { useGraphActions } from "./GraphActionsContext";

/**
 * One ELK node representing a parent's private association targets. Chip
 * positions inside the cluster are deterministic and do not use ELK.
 */
export default function AssociationClusterNode({ data, selected }: NodeProps) {
  const clusterData = data as unknown as ClusterFlowData;
  const actions = useGraphActions();
  const cluster = clusterData.cluster;
  const collapsed = clusterData.collapsed;

  return (
    <div
      className={[
        "association-cluster",
        collapsed ? "collapsed" : "",
        selected ? "selected" : "",
        clusterData.highlighted ? "highlighted" : "",
        clusterData.faded ? "faded" : "",
        clusterData.traced ? "traced" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        width: cluster.width,
        height: collapsed ? CLUSTER_PADDING * 2 + CLUSTER_HEADER_HEIGHT : cluster.height,
      }}
    >
      {clusterData.targetPorts.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type="target"
          position={Position.Left}
          isConnectable={false}
          style={{ top: `${port.offset}%` }}
        />
      ))}
      {clusterData.sourcePorts.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type="source"
          position={Position.Right}
          isConnectable={false}
          style={{ top: `${port.offset}%` }}
        />
      ))}

      <div
        className="cluster-header"
        title={`Associations of ${clusterData.parentName} (${cluster.targets.length})`}
        role="button"
        tabIndex={0}
        onClick={(event) => {
          event.stopPropagation();
          actions?.onSelectNode(cluster.parentId);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            actions?.onSelectNode(cluster.parentId);
          }
        }}
      >
        <span className="cluster-title">
          Associations of {clusterData.parentName}{" "}
          <span className="cluster-count">({cluster.targets.length})</span>
        </span>
        <button
          type="button"
          className="cluster-toggle"
          title={collapsed ? "Expand cluster" : "Collapse cluster"}
          onClick={(event) => {
            event.stopPropagation();
            actions?.onToggleCluster?.(cluster.id);
          }}
        >
          {collapsed ? "▸" : "▾"}
        </button>
      </div>

      {!collapsed && (
        <div className="cluster-grid">
          {cluster.targets.map((chip, index) => {
            const column = index % Math.max(1, cluster.columns);
            const row = Math.floor(index / Math.max(1, cluster.columns));
            return (
              <button
                key={chip.id}
                type="button"
                className={[
                  "cluster-chip",
                  `kind-${chip.kind}`,
                  `status-${chip.status}`,
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{
                  left:
                    CLUSTER_PADDING +
                    column * (CHIP_WIDTH + CHIP_GAP),
                  top:
                    CLUSTER_PADDING +
                    CLUSTER_HEADER_HEIGHT +
                    CLUSTER_HEADER_GAP +
                    row * (CHIP_HEIGHT + CHIP_GAP),
                  width: CHIP_WIDTH,
                  height: CHIP_HEIGHT,
                }}
                title={`${chip.name} · ${KIND_LABEL[chip.kind]} · ${STATUS_LABEL[chip.status]}`}
                onClick={(event) => {
                  event.stopPropagation();
                  actions?.onSelectNode(chip.nodeId);
                }}
              >
                {chip.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
