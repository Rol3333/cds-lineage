import { Handle, Position, type NodeProps } from "@xyflow/react";
import { KIND_LABEL, STATUS_LABEL } from "../format";
import type { ChipFlowData } from "../layout/to-react-flow";
import { useGraphActions } from "./GraphActionsContext";

/**
 * Compact presentation for a shared association-only target. The chip is a
 * React Flow node so ELK can place it and its real association edges can attach.
 */
export default function AssociationChipNode({ data, selected }: NodeProps) {
  const chipData = data as unknown as ChipFlowData;
  const actions = useGraphActions();
  const chip = chipData.chip;

  return (
    <div
      className={[
        "association-chip",
        `kind-${chip.kind}`,
        `status-${chip.status}`,
        selected ? "selected" : "",
        chipData.highlighted ? "highlighted" : "",
        chipData.faded ? "faded" : "",
        chipData.traced ? "traced" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      title={`${chip.name} · ${KIND_LABEL[chip.kind]} · ${STATUS_LABEL[chip.status]}`}
      role="button"
      tabIndex={0}
      onClick={(event) => {
        event.stopPropagation();
        actions?.onSelectNode(chip.nodeId);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          actions?.onSelectNode(chip.nodeId);
        }
      }}
    >
      {chipData.targetPorts.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type="target"
          position={Position.Left}
          isConnectable={false}
          style={{ top: `${port.offset}%` }}
        />
      ))}
      {chipData.sourcePorts.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type="source"
          position={Position.Right}
          isConnectable={false}
          style={{ top: `${port.offset}%` }}
        />
      ))}
      <span className="chip-name">{chip.name}</span>
    </div>
  );
}
