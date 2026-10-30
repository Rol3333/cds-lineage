import type { DependencyNode } from "@cds-visualiser/shared";
import type {
  AssociationCluster,
  ChipNode,
  ClusteredGraph,
  MergedEdge,
  MergedGraph,
} from "./types";
import {
  CHIP_GAP,
  CHIP_HEIGHT,
  CHIP_WIDTH,
  CLUSTER_HEADER_GAP,
  CLUSTER_HEADER_HEIGHT,
  CLUSTER_MAX_COLUMNS,
  CLUSTER_PADDING,
} from "./types";
import { isAssociationUsed } from "./classify";

export interface ClusterGrid {
  columns: number;
  rows: number;
  width: number;
  height: number;
}

/**
 * Choose a roughly 3:2 chip grid and return the cluster's outer dimensions.
 *
 * A wider cluster is easier to scan than a tall narrow one, but a hard column
 * cap keeps very large clusters from becoming horizontal ribbons.
 */
export function clusterGrid(count: number): ClusterGrid {
  if (count <= 0) {
    return {
      columns: 0,
      rows: 0,
      width: CLUSTER_PADDING * 2,
      height: CLUSTER_PADDING * 2 + CLUSTER_HEADER_HEIGHT,
    };
  }

  const targetColumns = Math.sqrt(
    (count * 1.5 * CHIP_HEIGHT) / CHIP_WIDTH,
  );
  const columns = Math.max(
    1,
    Math.min(CLUSTER_MAX_COLUMNS, Math.ceil(targetColumns)),
  );
  const rows = Math.ceil(count / columns);
  const width =
    CLUSTER_PADDING * 2 + columns * CHIP_WIDTH + (columns - 1) * CHIP_GAP;
  const height =
    CLUSTER_PADDING * 2 +
    CLUSTER_HEADER_HEIGHT +
    CLUSTER_HEADER_GAP +
    rows * CHIP_HEIGHT +
    (rows - 1) * CHIP_GAP;

  return { columns, rows, width, height };
}

function nodeName(node: DependencyNode | undefined, id: string): string {
  return node?.name ?? id;
}

function sortTargetIds(ids: Iterable<string>, nodeById: Map<string, DependencyNode>): string[] {
  return [...ids].sort((a, b) => {
    const byName = nodeName(nodeById.get(a), a).localeCompare(
      nodeName(nodeById.get(b), b),
    );
    return byName !== 0 ? byName : a.localeCompare(b);
  });
}

/**
 * Collapse association-only targets that have exactly one visible parent and
 * whose parent is a backbone card into one cluster per parent.
 *
 * Shared targets, and targets whose parent is itself only reachable through an
 * association, stay as standalone chips. The reference graph has no targets in
 * the latter category.
 */
export function clusterPrivate(graph: MergedGraph): ClusteredGraph {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const backbone = new Set(graph.roots);
  for (const edge of graph.edges) {
    if (edge.edgeClass === "dataflow") {
      backbone.add(edge.from);
      backbone.add(edge.to);
    }
  }

  const parentIdsByTarget = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    const parents = parentIdsByTarget.get(edge.to);
    if (parents) parents.add(edge.from);
    else parentIdsByTarget.set(edge.to, new Set([edge.from]));
  }

  const associationOnly = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.edgeClass === "association" && !backbone.has(edge.to)) {
      associationOnly.add(edge.to);
    }
  }

  const privateByParent = new Map<string, Set<string>>();
  for (const targetId of associationOnly) {
    const parents = parentIdsByTarget.get(targetId);
    if (!parents || parents.size !== 1) continue;
    const parentId = [...parents][0]!;
    if (!backbone.has(parentId)) continue;
    const targets = privateByParent.get(parentId);
    if (targets) targets.add(targetId);
    else privateByParent.set(parentId, new Set([targetId]));
  }

  const clustered = new Set<string>();
  for (const targets of privateByParent.values()) {
    for (const targetId of targets) clustered.add(targetId);
  }

  const chipFor = (targetId: string): ChipNode => {
    const node = nodeById.get(targetId);
    return {
      id: `chip:${targetId}`,
      nodeId: targetId,
      name: nodeName(node, targetId),
      kind: node?.kind ?? "unknown",
      status: node?.status ?? "unknown",
      depth: node?.depth ?? 0,
      parentIds: [...(parentIdsByTarget.get(targetId) ?? [])].sort(),
    };
  };

  const clusters: AssociationCluster[] = [...privateByParent.entries()]
    .map(([parentId, targets]) => {
      const targetIds = sortTargetIds(targets, nodeById);
      const grid = clusterGrid(targetIds.length);
      return {
        id: `cluster:${parentId}`,
        parentId,
        targetIds,
        targets: targetIds.map(chipFor),
        ...grid,
      } satisfies AssociationCluster;
    })
    .sort((a, b) => a.parentId.localeCompare(b.parentId));

  const chips: ChipNode[] = sortTargetIds(
    [...associationOnly].filter((targetId) => !clustered.has(targetId)),
    nodeById,
  ).map(chipFor);

  const cards = graph.nodes
    .filter((node) => backbone.has(node.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const cardIds = new Set(cards.map((card) => card.id));
  const chipIds = new Set(chips.map((chip) => chip.nodeId));

  const edges: MergedEdge[] = graph.edges
    .filter((edge) => {
      if (edge.edgeClass === "dataflow") {
        return cardIds.has(edge.from) && cardIds.has(edge.to);
      }
      return (
        (cardIds.has(edge.from) || chipIds.has(edge.from)) &&
        (cardIds.has(edge.to) || chipIds.has(edge.to))
      );
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const cluster of clusters) {
    const targetSet = new Set(cluster.targetIds);
    const members = graph.edges.filter(
      (edge) =>
        edge.edgeClass === "association" &&
        edge.from === cluster.parentId &&
        targetSet.has(edge.to),
    );
    const joinTypes = [
      ...new Set(members.flatMap((member) => member.joinTypes)),
    ].sort();
    edges.push({
      id: `cluster-edge:${cluster.id}`,
      from: cluster.parentId,
      to: cluster.id,
      sourceRole: "association",
      edgeClass: "association",
      members,
      memberIds: members.map((member) => member.id),
      count: members.length,
      joinTypes,
      unused:
        members.length > 0 &&
        members.every((member) => !isAssociationUsed(member)),
      targetCount: cluster.targetIds.length,
      clusterId: cluster.id,
    });
  }

  edges.sort((a, b) => a.id.localeCompare(b.id));

  return {
    roots: graph.roots,
    cards,
    chips,
    clusters,
    edges,
    backboneNodeIds: [...backbone].sort(),
    hiddenNodeIds: [...clustered].sort(),
  };
}
