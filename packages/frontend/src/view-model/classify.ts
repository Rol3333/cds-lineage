import type { DependencyEdge, DependencyGraph } from "@cds-visualiser/shared";
import type { ClassifiedEdge, ClassifiedGraph } from "./types";
import { isAssociationEdge } from "./types";

/**
 * The single place where the association "used" flag is interpreted.
 *
 * A missing flag is treated as used so older persisted artifacts do not lose
 * relationships in `used` mode.
 */
export function isAssociationUsed(edge: DependencyEdge): boolean {
  return edge.relationship?.usedInProjection !== false;
}

export function classifyEdge(edge: DependencyEdge): ClassifiedEdge {
  return {
    ...edge,
    edgeClass: isAssociationEdge(edge) ? "association" : "dataflow",
  };
}

export function classifyGraph(graph: DependencyGraph): ClassifiedGraph {
  return {
    rootId: graph.rootId,
    roots: [graph.rootId],
    nodes: graph.nodes,
    edges: graph.edges.map(classifyEdge),
  };
}
