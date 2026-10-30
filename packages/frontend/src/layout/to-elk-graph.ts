import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api";
import type { DependencyNode } from "@cds-visualiser/shared";
import type { ClusteredGraph, MergedEdge } from "../view-model";
import {
  CHIP_HEIGHT,
  CHIP_WIDTH,
  CLUSTER_HEADER_HEIGHT,
  CLUSTER_PADDING,
} from "../view-model";
import { CARD_WIDTH, estimateCardHeight } from "./measure";

export type ElkLayoutVariant = "all-edges" | "backbone-edges";
export type VisualNodeKind = "card" | "chip" | "cluster";
export type LayoutDirection = "RIGHT" | "DOWN";

export interface ElkGraphBuildOptions {
  variant?: ElkLayoutVariant;
  direction?: LayoutDirection;
  /** Measured card heights from a previous render, keyed by node id. */
  cardHeights?: ReadonlyMap<string, number>;
  collapsedClusterIds?: ReadonlySet<string>;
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
  side: "EAST" | "WEST",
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
  targetVisualId: string,
): boolean {
  if (variant === "all-edges") return true;
  if (edge.edgeClass === "dataflow" || edge.clusterId) return true;
  // Association edges to shared chips are needed to place the chips. Only
  // association edges between backbone cards are deferred to the custom curve
  // layer in the spike variant.
  return targetVisualId.startsWith("chip:");
}

/**
 * Convert the clustered presentation graph into an ELK flat graph.
 *
 * Nodes are sorted by id, and every included edge receives a deterministic
 * source/target port. The returned maps let the caller map ELK positions and
 * edge sections back to React Flow without re-deriving ids.
 */
export function buildElkGraph(
  clustered: ClusteredGraph,
  options: ElkGraphBuildOptions = {},
): ElkGraphBuild {
  const variant = options.variant ?? "all-edges";
  const direction = options.direction ?? "RIGHT";
  const roots = new Set(clustered.roots);
  const chipByNodeId = new Map(
    clustered.chips.map((chip) => [chip.nodeId, chip.id]),
  );
  const visualId = (id: string) => chipByNodeId.get(id) ?? id;

  const nodes = new Map<string, ElkNode>();
  const nodeKind = new Map<string, VisualNodeKind>();
  const incomingNodes = new Set(
    clustered.edges
      .filter((edge) => edge.from !== edge.to)
      .map((edge) => edge.to),
  );

  for (const card of clustered.cards) {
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

  for (const chip of clustered.chips) {
    nodes.set(chip.id, {
      id: chip.id,
      width: CHIP_WIDTH,
      height: CHIP_HEIGHT,
      layoutOptions: { "elk.portConstraints": "FIXED_SIDE" },
    });
    nodeKind.set(chip.id, "chip");
  }

  for (const cluster of clustered.clusters) {
    const collapsed = options.collapsedClusterIds?.has(cluster.id) ?? false;
    nodes.set(cluster.id, {
      id: cluster.id,
      width: cluster.width,
      height: collapsed
        ? CLUSTER_PADDING * 2 + CLUSTER_HEADER_HEIGHT
        : cluster.height,
      layoutOptions: { "elk.portConstraints": "FIXED_SIDE" },
    });
    nodeKind.set(cluster.id, "cluster");
  }

  const nodeIds = new Set(nodes.keys());
  const included: { edge: MergedEdge; from: string; to: string }[] = [];
  const excludedEdges: MergedEdge[] = [];

  for (const edge of [...clustered.edges].sort((a, b) => a.id.localeCompare(b.id))) {
    const from = visualId(edge.from);
    const to = visualId(edge.to);
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
    if (includeEdge(edge, variant, to)) included.push({ edge, from, to });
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
      ...outs.map((_, index) => port(`${id}:out:${index}`, "EAST", index)),
      ...ins.map((_, index) => port(`${id}:in:${index}`, "WEST", index)),
    ];
  }

  return {
    graph: {
      id: "__root",
      layoutOptions: {
        ...DEFAULT_ELK_LAYOUT_OPTIONS,
        "elk.direction": direction,
      },
      children: [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id)),
      edges: elkEdges.sort((a, b) => a.id.localeCompare(b.id)),
    },
    nodeKind,
    includedEdgeIds: new Set(included.map(({ edge }) => edge.id)),
    excludedEdges,
    edgePorts,
  };
}
