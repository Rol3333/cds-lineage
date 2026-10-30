import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { ElkEdgeSection, ElkNode } from "elkjs/lib/elk-api";
import type { DependencyNode } from "@cds-visualiser/shared";
import type {
  AssociationCluster,
  ChipNode,
  ClusteredGraph,
  MergedEdge,
} from "../view-model";
import { joinTypeLabel, relationshipKindLabel } from "../format";
import type { ElkGraphBuild } from "./to-elk-graph";

export interface PortSpec {
  id: string;
  side: "left" | "right";
  /** Percentage from the top edge of the node. */
  offset: number;
}

interface PortedNodeData {
  sourcePorts: PortSpec[];
  targetPorts: PortSpec[];
  faded?: boolean;
  traced?: boolean;
  focusRole?: "upstream" | "downstream" | "both";
  focusLevel?: number;
}

export interface CardFlowData extends DependencyNode, PortedNodeData {
  nodeKind: "card";
  highlighted?: boolean;
}

export interface ChipFlowData extends PortedNodeData {
  nodeKind: "chip";
  chip: ChipNode;
  highlighted?: boolean;
}

export interface ClusterFlowData extends PortedNodeData {
  nodeKind: "cluster";
  cluster: AssociationCluster;
  parentName: string;
  collapsed: boolean;
  highlighted?: boolean;
}

export type GraphFlowNodeData = CardFlowData | ChipFlowData | ClusterFlowData;

export interface RelationshipEdgeData {
  label: string;
  kind: string;
  unused: boolean;
  edgeClass: MergedEdge["edgeClass"];
  count: number;
  targetCount?: number;
  condition?: string;
  path?: string;
  labelX?: number;
  labelY?: number;
  badgeX?: number;
  badgeY?: number;
  memberIds: string[];
  faded?: boolean;
  traced?: boolean;
}

export interface ToReactFlowOptions {
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  collapsedClusterIds?: ReadonlySet<string>;
  pinnedPositions?: Readonly<Record<string, { x: number; y: number }>>;
}

function visualId(
  id: string,
  chipByNodeId: ReadonlyMap<string, string>,
): string {
  return chipByNodeId.get(id) ?? id;
}

function matchesEdgeId(edge: MergedEdge, id: string | null | undefined): boolean {
  return Boolean(id) && (edge.id === id || edge.memberIds.includes(id!));
}

function portSpecs(
  edgeIds: string[],
  side: PortSpec["side"],
): PortSpec[] {
  const sorted = [...edgeIds].sort();
  return sorted.map((id, index) => ({
    id,
    side,
    offset: ((index + 1) / (sorted.length + 1)) * 100,
  }));
}

function pointsOf(sections: ElkEdgeSection[] | undefined): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const section of sections ?? []) {
    points.push(section.startPoint, ...(section.bendPoints ?? []), section.endPoint);
  }
  return points;
}

function pathAndLabel(sections: ElkEdgeSection[] | undefined): {
  path?: string;
  labelX?: number;
  labelY?: number;
  badgeX?: number;
  badgeY?: number;
} {
  if (!sections || sections.length === 0) return {};
  const path = sections
    .map((section) => {
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
      return points
        .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
        .join(" ");
    })
    .join(" ");

  const points = pointsOf(sections);
  if (points.length === 0) return { path };
  const last = points[points.length - 1]!;
  const beforeLast = points[points.length - 2] ?? last;
  const endDx = last.x - beforeLast.x;
  const endDy = last.y - beforeLast.y;
  const endLength = Math.hypot(endDx, endDy);
  const badgeDistance = 24;
  const badgeX =
    last.x - (endLength === 0 ? 0 : (endDx / endLength) * badgeDistance);
  const badgeY =
    last.y - (endLength === 0 ? 0 : (endDy / endLength) * badgeDistance);

  let total = 0;
  const lengths: number[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    const length = Math.hypot(current.x - previous.x, current.y - previous.y);
    lengths.push(length);
    total += length;
  }
  let remaining = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index]!;
    if (remaining <= length) {
      const previous = points[index]!;
      const current = points[index + 1]!;
      const ratio = length === 0 ? 0 : remaining / length;
      return {
        path,
        labelX: previous.x + (current.x - previous.x) * ratio,
        labelY: previous.y + (current.y - previous.y) * ratio,
        badgeX,
        badgeY,
      };
    }
    remaining -= length;
  }
  return { path, labelX: last.x, labelY: last.y, badgeX, badgeY };
}

interface NodeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Simple post-pin route. Drag-time rerouting is deferred, but once a drag ends
 * we redraw the affected edges from the pinned node to its neighbour so the
 * graph does not keep a stale ELK path.
 */
function pinnedEdgePath(source: NodeBox, target: NodeBox): {
  path: string;
  labelX: number;
  labelY: number;
  badgeX: number;
  badgeY: number;
} {
  const sx = source.x + source.width;
  const sy = source.y + source.height / 2;
  const tx = target.x;
  const ty = target.y + target.height / 2;
  const midX = (sx + tx) / 2;
  return {
    path: `M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ty}, ${tx} ${ty}`,
    labelX: (sx + tx) / 2,
    labelY: (sy + ty) / 2,
    badgeX: tx - 24,
    badgeY: ty,
  };
}

function edgeLabel(edge: MergedEdge): string {
  const relationship = edge.relationship;
  const kind = edge.sourceRole ?? relationship?.kind ?? "primary";
  const parts: string[] = [];

  if (kind === "join") {
    if (edge.joinTypes.length > 1) {
      parts.push(`${edge.joinTypes.length} join types`);
    } else {
      parts.push(joinTypeLabel(edge.joinType ?? relationship?.joinType));
    }
  } else if (kind === "association") {
    parts.push(relationshipKindLabel(kind));
    if (relationship?.associationKind === "composition") parts.push("composition");
    if (relationship?.cardinality) parts.push(relationship.cardinality);
  } else {
    parts.push(relationshipKindLabel(kind));
  }

  if (edge.clusterId) {
    parts.push(`${edge.targetCount ?? edge.count} targets`);
  } else if (relationship?.alias) {
    parts.push(relationship.alias);
  }
  if (edge.unused) parts.push("unused");
  return parts.join(" · ");
}

function edgeStroke(edge: MergedEdge, selected: boolean): string {
  if (edge.unused) return "#94a3b8";
  if (edge.edgeClass === "association") return "#8b5cf6";
  if (edge.sourceRole === "join") return "#2563eb";
  if (edge.sourceRole === "set-operation") return "#0f766e";
  return selected ? "#334155" : "#64748b";
}

function edgeDash(edge: MergedEdge): string | undefined {
  if (edge.edgeClass === "association") return edge.unused ? "2 4" : "6 4";
  if (edge.unused) return "3 4";
  return undefined;
}

/**
 * Map ELK positions and edge sections back to React Flow nodes/edges.
 *
 * Ports are ordered by merged-edge id so the mapping is deterministic across
 * layouts. Edge paths come from ELK sections; the React Flow handles are kept
 * for interaction and selection but are not used to compute the path.
 */
export function toReactFlow(
  clustered: ClusteredGraph,
  build: ElkGraphBuild,
  laid: ElkNode,
  options: ToReactFlowOptions = {},
): { nodes: Node[]; edges: Edge[] } {
  const laidById = new Map((laid.children ?? []).map((node) => [node.id, node]));
  const chipByNodeId = new Map(
    clustered.chips.map((chip) => [chip.nodeId, chip.id]),
  );
  const cardById = new Map(clustered.cards.map((card) => [card.id, card]));
  const chipById = new Map(clustered.chips.map((chip) => [chip.id, chip]));
  const clusterById = new Map(clustered.clusters.map((cluster) => [cluster.id, cluster]));

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const edge of clustered.edges) {
    if (!build.includedEdgeIds.has(edge.id)) continue;
    const ports = build.edgePorts.get(edge.id);
    if (!ports) continue;
    const from = visualId(edge.from, chipByNodeId);
    const to = visualId(edge.to, chipByNodeId);
    const out = outgoing.get(from);
    if (out) out.push(ports.sourcePort);
    else outgoing.set(from, [ports.sourcePort]);
    const inc = incoming.get(to);
    if (inc) inc.push(ports.targetPort);
    else incoming.set(to, [ports.targetPort]);
  }

  const selectedEdge = clustered.edges.find((edge) =>
    matchesEdgeId(edge, options.selectedEdgeId),
  );
  const highlighted = new Set<string>();
  if (selectedEdge) {
    highlighted.add(visualId(selectedEdge.from, chipByNodeId));
    highlighted.add(visualId(selectedEdge.to, chipByNodeId));
  }

  const nodes: Node[] = [];
  for (const [id, node] of laidById) {
    const kind = build.nodeKind.get(id);
    if (!kind) continue;
    const sourcePorts = portSpecs(outgoing.get(id) ?? [], "right");
    const targetPorts = portSpecs(incoming.get(id) ?? [], "left");
    const isHighlighted = highlighted.has(id);

    if (kind === "card") {
      const card = cardById.get(id);
      if (!card) continue;
      const selected = id === options.selectedNodeId;
      const data: CardFlowData = {
        ...card,
        nodeKind: "card",
        sourcePorts,
        targetPorts,
        highlighted: isHighlighted,
      };
      nodes.push({
        id,
        type: "card",
        position: { x: node.x ?? 0, y: node.y ?? 0 },
        width: node.width,
        height: node.height,
        selected,
        data: data as unknown as Record<string, unknown>,
      });
    } else if (kind === "chip") {
      const chip = chipById.get(id);
      if (!chip) continue;
      const selected =
        id === options.selectedNodeId || chip.nodeId === options.selectedNodeId;
      const data: ChipFlowData = {
        nodeKind: "chip",
        chip,
        sourcePorts,
        targetPorts,
        highlighted: isHighlighted,
      };
      nodes.push({
        id,
        type: "chip",
        position: { x: node.x ?? 0, y: node.y ?? 0 },
        width: node.width,
        height: node.height,
        selected,
        data: data as unknown as Record<string, unknown>,
      });
    } else {
      const cluster = clusterById.get(id);
      if (!cluster) continue;
      const selected =
        id === options.selectedNodeId ||
        cluster.parentId === options.selectedNodeId;
      const data: ClusterFlowData = {
        nodeKind: "cluster",
        cluster,
        parentName: cardById.get(cluster.parentId)?.name ?? cluster.parentId,
        collapsed: options.collapsedClusterIds?.has(cluster.id) ?? false,
        sourcePorts,
        targetPorts,
        highlighted: isHighlighted,
      };
      nodes.push({
        id,
        type: "cluster",
        position: { x: node.x ?? 0, y: node.y ?? 0 },
        width: node.width,
        height: node.height,
        selected,
        data: data as unknown as Record<string, unknown>,
      });
    }
  }

  const nodeBoxes = new Map<string, NodeBox>();
  for (const node of nodes) {
    const pinned = options.pinnedPositions?.[node.id];
    if (pinned) node.position = { x: pinned.x, y: pinned.y };
    nodeBoxes.set(node.id, {
      x: node.position.x,
      y: node.position.y,
      width: node.width ?? 0,
      height: node.height ?? 0,
    });
  }

  const laidEdges = new Map((laid.edges ?? []).map((edge) => [edge.id, edge]));
  const edges: Edge[] = clustered.edges
    .filter((edge) => build.includedEdgeIds.has(edge.id))
    .map((edge) => {
      const from = visualId(edge.from, chipByNodeId);
      const to = visualId(edge.to, chipByNodeId);
      const ports = build.edgePorts.get(edge.id);
      const sections = laidEdges.get(edge.id)?.sections;
      const sourceBox = nodeBoxes.get(from);
      const targetBox = nodeBoxes.get(to);
      const pinned =
        Boolean(options.pinnedPositions?.[from]) ||
        Boolean(options.pinnedPositions?.[to]);
      const pathInfo =
        pinned && sourceBox && targetBox
          ? pinnedEdgePath(sourceBox, targetBox)
          : pathAndLabel(sections);
      const selected = matchesEdgeId(edge, options.selectedEdgeId);
      const stroke = edgeStroke(edge, selected);
      const condition =
        edge.relationship?.condition ??
        edge.members.map((member) => member.relationship?.condition).find(Boolean);
      const data: RelationshipEdgeData = {
        label: edgeLabel(edge),
        kind: edge.sourceRole ?? edge.relationship?.kind ?? "primary",
        unused: edge.unused,
        edgeClass: edge.edgeClass,
        count: edge.count,
        targetCount: edge.targetCount,
        condition,
        path: pathInfo.path,
        labelX: pathInfo.labelX,
        labelY: pathInfo.labelY,
        badgeX: pathInfo.badgeX,
        badgeY: pathInfo.badgeY,
        memberIds: edge.memberIds,
      };
      return {
        id: edge.id,
        source: from,
        target: to,
        sourceHandle: ports?.sourcePort,
        targetHandle: ports?.targetPort,
        type: "relationship",
        data: data as unknown as Record<string, unknown>,
        style: {
          stroke,
          strokeWidth: selected ? 2.6 : edge.edgeClass === "association" ? 1.2 : 1.6,
          strokeDasharray: edgeDash(edge),
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
        selected,
        zIndex: selected ? 10 : 0,
      } satisfies Edge;
    });

  return { nodes, edges };
}
