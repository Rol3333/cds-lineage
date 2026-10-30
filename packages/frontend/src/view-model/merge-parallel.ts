import type { ClassifiedEdge, FilteredGraph, MergedEdge, MergedGraph } from "./types";
import { isAssociationUsed } from "./classify";

function mergedId(edge: ClassifiedEdge): string {
  return `merged:${edge.from}->${edge.to}:${edge.edgeClass}`;
}

/**
 * Merge parallel relationships with the same source, target, and class.
 *
 * Members are retained in a stable order. A merged edge is marked unused only
 * when every member is known to be unused; a single used member keeps it used.
 */
export function mergeParallel(graph: FilteredGraph): MergedGraph {
  const groups = new Map<string, ClassifiedEdge[]>();
  for (const edge of graph.edges) {
    const key = `${edge.from}\u0000${edge.to}\u0000${edge.edgeClass}`;
    const list = groups.get(key);
    if (list) list.push(edge);
    else groups.set(key, [edge]);
  }

  const edges = [...groups.values()]
    .map((members) => {
      const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
      const representative = sorted[0]!;
      const joinTypes = [
        ...new Set(
          sorted
            .map((edge) => edge.joinType ?? edge.relationship?.joinType)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort();
      const markable =
        representative.edgeClass === "association" ||
        representative.sourceRole === "join" ||
        representative.relationship?.kind === "join";
      const unused =
        markable && sorted.every((edge) => !isAssociationUsed(edge));

      return {
        ...representative,
        id: mergedId(representative),
        joinType: joinTypes.length === 1 ? joinTypes[0] : undefined,
        members: sorted,
        memberIds: sorted.map((edge) => edge.id),
        count: sorted.length,
        joinTypes,
        unused,
      } satisfies MergedEdge;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    ...graph,
    edges,
  };
}
