import type { PinPosition, ViewState } from "./types";

interface EdgeLike {
  id: string;
  from: string;
  to: string;
  edgeClass?: "dataflow" | "association";
}

interface GraphLike {
  edges: readonly EdgeLike[];
}

export interface FocusResult {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  upstream: ReadonlySet<string>;
  downstream: ReadonlySet<string>;
  levels: ReadonlyMap<string, number>;
}

export interface TracePath {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

function adjacency(
  graph: GraphLike,
  direction: "forward" | "reverse",
): Map<string, EdgeLike[]> {
  const result = new Map<string, EdgeLike[]>();
  for (const edge of graph.edges) {
    const from = direction === "forward" ? edge.from : edge.to;
    const list = result.get(from);
    if (list) list.push(edge);
    else result.set(from, [edge]);
  }
  return result;
}

/** All nodes reachable from `id` by following edges in their normal direction. */
export function descendantsOf(graph: GraphLike, id: string): Set<string> {
  const next = adjacency(graph, "forward");
  const seen = new Set<string>();
  const queue = [id];
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]!;
    for (const edge of next.get(current) ?? []) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }
  return seen;
}

export function expandNode(state: ViewState, id: string): ViewState {
  if (state.expanded.has(id)) return state;
  const expanded = new Set(state.expanded);
  expanded.add(id);
  return { ...state, expanded };
}

export function expandAllBelow(
  state: ViewState,
  graph: GraphLike,
  id: string,
): ViewState {
  const expanded = new Set(state.expanded);
  expanded.add(id);
  for (const descendant of descendantsOf(graph, id)) expanded.add(descendant);
  return { ...state, expanded };
}

export function collapseNode(state: ViewState, id: string): ViewState {
  if (!state.expanded.has(id)) return state;
  const expanded = new Set(state.expanded);
  expanded.delete(id);
  return { ...state, expanded };
}

export function removeNode(state: ViewState, id: string): ViewState {
  const removed = new Set(state.removed);
  removed.add(id);
  const expanded = new Set(state.expanded);
  expanded.delete(id);
  const pinned = { ...state.pinned };
  delete pinned[id];
  return { ...state, removed, expanded, pinned };
}

export function restoreNodes(
  state: ViewState,
  ids: readonly string[],
): ViewState {
  if (ids.length === 0) return state;
  const removed = new Set(state.removed);
  for (const id of ids) removed.delete(id);
  return { ...state, removed };
}

export function resetView(state: ViewState): ViewState {
  return {
    ...state,
    expanded: new Set<string>(),
    removed: new Set<string>(),
    collapsedClusters: new Set<string>(),
    pinned: {},
    traceNodeId: null,
  };
}

export function toggleCluster(state: ViewState, clusterId: string): ViewState {
  const collapsedClusters = new Set(state.collapsedClusters);
  if (collapsedClusters.has(clusterId)) collapsedClusters.delete(clusterId);
  else collapsedClusters.add(clusterId);
  return { ...state, collapsedClusters };
}

export function pinNode(
  state: ViewState,
  id: string,
  position: PinPosition,
): ViewState {
  return {
    ...state,
    pinned: { ...state.pinned, [id]: position },
  };
}

export function clearPins(state: ViewState): ViewState {
  return { ...state, pinned: {} };
}

/**
 * Transitive upstream (dependencies) and downstream (dependents) sets around a
 * selected object. Levels are the shortest hop distance from the selection.
 */
export function focusGraph(graph: GraphLike, id: string): FocusResult {
  const next = adjacency(graph, "forward");
  const previous = adjacency(graph, "reverse");
  const levels = new Map<string, number>();
  const nodes = new Set<string>([id]);
  levels.set(id, 0);

  const walk = (
    index: Map<string, EdgeLike[]>,
    pick: (edge: EdgeLike) => string,
  ): Set<string> => {
    const visited = new Set<string>([id]);
    const localQueue = [id];
    for (let cursor = 0; cursor < localQueue.length; cursor += 1) {
      const current = localQueue[cursor]!;
      const currentLevel = levels.get(current) ?? 0;
      for (const edge of index.get(current) ?? []) {
        const nextId = pick(edge);
        nodes.add(nextId);
        const known = levels.get(nextId);
        if (known === undefined || known > currentLevel + 1) {
          levels.set(nextId, currentLevel + 1);
        }
        if (!visited.has(nextId)) {
          visited.add(nextId);
          localQueue.push(nextId);
        }
      }
    }
    return visited;
  };

  const upstream = walk(next, (edge) => edge.to);
  const downstream = walk(previous, (edge) => edge.from);
  upstream.delete(id);
  downstream.delete(id);

  const edges = new Set<string>();
  for (const edge of graph.edges) {
    if (nodes.has(edge.from) && nodes.has(edge.to)) edges.add(edge.id);
  }
  return { nodes, edges, upstream, downstream, levels };
}

/** Shortest root-to-target path using data-flow edges only. */
export function shortestBackbonePath(
  graph: GraphLike,
  rootId: string,
  targetId: string,
): TracePath {
  if (rootId === targetId) {
    return { nodes: new Set([rootId]), edges: new Set() };
  }

  const next = new Map<string, EdgeLike[]>();
  for (const edge of graph.edges) {
    if (edge.edgeClass !== undefined && edge.edgeClass !== "dataflow") continue;
    const list = next.get(edge.from);
    if (list) list.push(edge);
    else next.set(edge.from, [edge]);
  }

  const parent = new Map<string, { previous: string; edgeId: string }>();
  const queue = [rootId];
  const seen = new Set([rootId]);
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]!;
    if (current === targetId) break;
    for (const edge of next.get(current) ?? []) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      parent.set(edge.to, { previous: current, edgeId: edge.id });
      queue.push(edge.to);
    }
  }

  if (!parent.has(targetId)) return { nodes: new Set(), edges: new Set() };

  const nodes = new Set<string>([targetId]);
  const edges = new Set<string>();
  let current = targetId;
  while (current !== rootId) {
    const step = parent.get(current);
    if (!step) return { nodes: new Set(), edges: new Set() };
    nodes.add(step.previous);
    edges.add(step.edgeId);
    current = step.previous;
  }
  return { nodes, edges };
}
