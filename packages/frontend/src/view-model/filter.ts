import type { ClassifiedEdge, ClassifiedGraph, FilteredGraph, ViewState } from "./types";
import { isAssociationUsed } from "./classify";

function edgeAllowed(edge: ClassifiedEdge, mode: ViewState["associationMode"]): boolean {
  if (edge.edgeClass !== "association") return true;
  if (mode === "used") return isAssociationUsed(edge);
  return true;
}

/**
 * Apply association mode, expansion, and removals.
 *
 * `all` and `used` traverse the whole reachable graph. `firstLevel` always
 * expands the roots and expands other nodes only when they are in
 * `state.expanded`.
 */
export function filterGraph(graph: ClassifiedGraph, state: ViewState): FilteredGraph {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const requestedRoots = state.roots.length > 0 ? state.roots : [graph.rootId];
  const roots = requestedRoots.filter(
    (id) => nodeIds.has(id) && !state.removed.has(id),
  );
  const rootSet = new Set(roots);

  const edges = [...graph.edges]
    .filter(
      (edge) =>
        !state.removed.has(edge.from) &&
        !state.removed.has(edge.to) &&
        edgeAllowed(edge, state.associationMode),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const adjacency = new Map<string, ClassifiedEdge[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.from);
    if (list) list.push(edge);
    else adjacency.set(edge.from, [edge]);
  }

  const visible = new Set<string>();
  const queue: string[] = [];
  for (const root of roots) {
    visible.add(root);
    queue.push(root);
  }

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]!;
    const canExpand =
      state.associationMode !== "firstLevel" ||
      rootSet.has(current) ||
      state.expanded.has(current);
    if (!canExpand) continue;

    for (const edge of adjacency.get(current) ?? []) {
      if (visible.has(edge.to)) continue;
      visible.add(edge.to);
      queue.push(edge.to);
    }
  }

  return {
    rootId: graph.rootId,
    roots,
    nodes: graph.nodes.filter((node) => visible.has(node.id)),
    edges: edges.filter((edge) => visible.has(edge.from) && visible.has(edge.to)),
  };
}
