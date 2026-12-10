import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api";
import type { DependencyNode } from "@cds-visualiser/shared";
import type { MergedEdge, PresentationGraph } from "../view-model";
import { CARD_WIDTH, estimateCardHeight } from "./measure";

export type ElkLayoutVariant = "all-edges" | "backbone-edges";
export type VisualNodeKind = "card";
/** Visual orientation only; graph semantics and edge direction never change. */
export type LayoutDirection = "RIGHT" | "DOWN";
export type ElkPortSide = "EAST" | "WEST" | "NORTH" | "SOUTH";

/** Single source of truth for the runtime default used by every layout path. */
export const DEFAULT_LAYOUT_DIRECTION: LayoutDirection = "RIGHT";

/**
 * Port sides for an edge in a given direction. Sources leave the card towards
 * the dependency flow, targets receive from the opposite side.
 */
export function elkPortSides(direction: LayoutDirection): {
  source: ElkPortSide;
  target: ElkPortSide;
} {
  return direction === "DOWN"
    ? { source: "SOUTH", target: "NORTH" }
    : { source: "EAST", target: "WEST" };
}

export interface ElkGraphBuildOptions {
  variant?: ElkLayoutVariant;
  direction?: LayoutDirection;
  /** Measured card heights from a previous render, keyed by node id. */
  cardHeights?: ReadonlyMap<string, number>;
}

export interface EdgePorts {
  sourcePort: string;
  targetPort: string;
}

export interface ElkGraphBuild {
  graph: ElkNode;
  nodeKind: Map<string, VisualNodeKind>;
  includedEdgeIds: Set<string>;
  excludedEdges: MergedEdge[];
  edgePorts: Map<string, EdgePorts>;
}

export const DEFAULT_ELK_LAYOUT_OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.padding": "[top=24,left=24,bottom=24,right=24]",
  "elk.spacing.nodeNode": "40",
  "elk.layered.spacing.nodeNodeBetweenLayers": "100",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  "elk.layered.considerModelOrder.strategy": "PREFER_NODES",
  "elk.layered.mergeEdges": "false",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.portConstraints": "FIXED_SIDE",
};

function cardLayoutOptions(
  node: DependencyNode,
  isRoot: boolean,
  hasIncoming: boolean,
): Record<string, string> {
  const options: Record<string, string> = {
    "elk.portConstraints": "FIXED_SIDE",
  };
  // A second root can already be a dependency of the primary root. ELK rejects
  // FIRST on a node with an incoming edge, so only source roots get FIRST.
  if (isRoot && !hasIncoming) {
    options["elk.layered.layering.layerConstraint"] = "FIRST";
  } else if (node.kind === "table") {
    options["elk.layered.layering.layerConstraint"] = "LAST";
  }
  return options;
}

function port(
  id: string,
  side: ElkPortSide,
  index: number,
): ElkPort {
  return {
    id,
    width: 1,
    height: 1,
    layoutOptions: {
      "elk.port.side": side,
      "elk.port.index": String(index),
    },
  };
}

function includeEdge(
  edge: MergedEdge,
  variant: ElkLayoutVariant,
): boolean {
  if (variant === "all-edges") return true;
  // The backbone variant defers association edges to the custom curve layer.
  return edge.edgeClass === "dataflow";
}

/**
 * Convert the presentation graph into an ELK flat graph.
 *
 * Every visible object is a card node. Nodes are sorted by id, and every
 * included edge receives a deterministic source/target port. The returned
 * maps let the caller map ELK positions and edge sections back to React Flow
 * without re-deriving ids.
 */
export function buildElkGraph(
  presentation: PresentationGraph,
  options: ElkGraphBuildOptions = {},
): ElkGraphBuild {
  const variant = options.variant ?? "all-edges";
  const direction = options.direction ?? DEFAULT_LAYOUT_DIRECTION;
  const sides = elkPortSides(direction);
  const roots = new Set(presentation.roots);

  const nodes = new Map<string, ElkNode>();
  const nodeKind = new Map<string, VisualNodeKind>();
  const incomingNodes = new Set(
    presentation.edges
      .filter((edge) => edge.from !== edge.to)
      .map((edge) => edge.to),
  );

  for (const card of presentation.cards) {
    nodes.set(card.id, {
      id: card.id,
      width: CARD_WIDTH,
      height: options.cardHeights?.get(card.id) ?? estimateCardHeight(card),
      layoutOptions: cardLayoutOptions(
        card,
        roots.has(card.id),
        incomingNodes.has(card.id),
      ),
    });
    nodeKind.set(card.id, "card");
  }

  const nodeIds = new Set(nodes.keys());
  const included: { edge: MergedEdge; from: string; to: string }[] = [];
  const excludedEdges: MergedEdge[] = [];

  for (const edge of [...presentation.edges].sort((a, b) => a.id.localeCompare(b.id))) {
    const from = edge.from;
    const to = edge.to;
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
    if (includeEdge(edge, variant)) included.push({ edge, from, to });
    else excludedEdges.push(edge);
  }

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const { edge, from, to } of included) {
    const out = outgoing.get(from);
    if (out) out.push(edge.id);
    else outgoing.set(from, [edge.id]);
    const inc = incoming.get(to);
    if (inc) inc.push(edge.id);
    else incoming.set(to, [edge.id]);
  }

  const edgePorts = new Map<string, EdgePorts>();
  const elkEdges: ElkExtendedEdge[] = included.map(({ edge, from, to }) => {
    const sourceIndex = (outgoing.get(from) ?? []).indexOf(edge.id);
    const targetIndex = (incoming.get(to) ?? []).indexOf(edge.id);
    const sourcePort = `${from}:out:${sourceIndex}`;
    const targetPort = `${to}:in:${targetIndex}`;
    edgePorts.set(edge.id, { sourcePort, targetPort });
    return {
      id: edge.id,
      sources: [sourcePort],
      targets: [targetPort],
    };
  });

  for (const [id, node] of nodes) {
    const outs = [...(outgoing.get(id) ?? [])].sort();
    const ins = [...(incoming.get(id) ?? [])].sort();
    node.ports = [
      ...outs.map((_, index) => port(`${id}:out:${index}`, sides.source, index)),
      ...ins.map((_, index) => port(`${id}:in:${index}`, sides.target, index)),
    ];
  }

  const graph: ElkNode = {
    id: "__root",
    layoutOptions: {
      ...DEFAULT_ELK_LAYOUT_OPTIONS,
      "elk.direction": direction,
    },
    children: [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id!)),
    edges: elkEdges.sort((a, b) => a.id.localeCompare(b.id)),
  };

  return {
    graph,
    nodeKind,
    includedEdgeIds: new Set(included.map(({ edge }) => edge.id)),
    excludedEdges,
    edgePorts,
  };
}
