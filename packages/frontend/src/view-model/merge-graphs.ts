import type {
  AnalyzeResult,
  DependencyEdge,
  DependencyGraph,
  DependencyNode,
} from "@cds-visualiser/shared";

function mergeNodes(
  base: DependencyNode[],
  incoming: DependencyNode[],
): DependencyNode[] {
  const byId = new Map(base.map((node) => [node.id, node]));
  for (const node of incoming) {
    const existing = byId.get(node.id);
    // A fresh analysis can turn a previous read/parse error into a loaded node.
    if (!existing || (existing.status !== "loaded" && node.status === "loaded")) {
      byId.set(node.id, node);
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function mergeEdges(
  base: DependencyEdge[],
  incoming: DependencyEdge[],
): DependencyEdge[] {
  const byId = new Map(base.map((edge) => [edge.id, edge]));
  for (const edge of incoming) {
    if (!byId.has(edge.id)) byId.set(edge.id, edge);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Merge a second analysed graph into the existing one, keeping stable IDs.
 * The base root remains the primary root; additional roots live in ViewState.
 */
export function mergeGraphs(
  base: DependencyGraph,
  incoming: DependencyGraph,
): DependencyGraph {
  const diagnostics = [...(base.diagnostics ?? [])];
  const diagnosticKeys = new Set(
    diagnostics.map(
      (diagnostic) =>
        `${diagnostic.category}|${diagnostic.objectId ?? ""}|${diagnostic.message}`,
    ),
  );
  const diagnosticIds = new Set(diagnostics.map((diagnostic) => diagnostic.id));
  for (const diagnostic of incoming.diagnostics ?? []) {
    const key = `${diagnostic.category}|${diagnostic.objectId ?? ""}|${diagnostic.message}`;
    if (diagnosticKeys.has(key)) continue;
    diagnosticKeys.add(key);
    let id = diagnostic.id;
    if (diagnosticIds.has(id)) id = `${incoming.rootId}:${id}`;
    diagnosticIds.add(id);
    diagnostics.push({ ...diagnostic, id });
  }

  return {
    ...base,
    maxDepth: Math.max(base.maxDepth, incoming.maxDepth),
    nodes: mergeNodes(base.nodes, incoming.nodes),
    edges: mergeEdges(base.edges, incoming.edges),
    warnings: [...new Set([...base.warnings, ...incoming.warnings])],
    diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
  };
}

export function mergeAnalyzeResults(
  base: AnalyzeResult,
  incoming: AnalyzeResult,
): AnalyzeResult {
  const cache =
    base.cache && incoming.cache
      ? {
          mode: incoming.cache.mode,
          systemKey: incoming.cache.systemKey ?? base.cache.systemKey,
          hits: base.cache.hits + incoming.cache.hits,
          misses: base.cache.misses + incoming.cache.misses,
        }
      : incoming.cache ?? base.cache;

  return {
    graph: mergeGraphs(base.graph, incoming.graph),
    truncated: base.truncated || incoming.truncated,
    limitReached: incoming.limitReached ?? base.limitReached,
    cache,
  };
}
