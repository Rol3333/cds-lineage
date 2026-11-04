import type { DependencyNode } from "@cds-visualiser/shared";
import type { MergedEdge, MergedGraph, PresentationGraph } from "./types";

/**
 * Build the presentation graph handed to the layout.
 *
 * Since Task 010 the canvas shows every visible object as a first-class node:
 * association-only targets are regular cards connected by direct association
 * edges. The former separate association-list boxes/chips ("Associations of
 * X (N)") were removed; association details live in the ContentPanel
 * inspector instead. The underlying graph data is unchanged.
 */
export function flattenGraph(graph: MergedGraph): PresentationGraph {
  const cards: DependencyNode[] = [...graph.nodes].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const edges: MergedEdge[] = [...graph.edges].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  return {
    roots: graph.roots,
    cards,
    edges,
    backboneNodeIds: cards.map((card) => card.id),
  };
}
