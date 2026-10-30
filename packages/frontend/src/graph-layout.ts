import type { DependencyGraph } from "@cds-visualiser/shared";
import type { Edge, Node } from "@xyflow/react";
import type { ElkNode } from "elkjs/lib/elk-api";
import {
  classifyGraph,
  clusterPrivate,
  filterGraph,
  isAssociationEdge,
  mergeParallel,
  type AssociationMode,
  type MergedEdge,
} from "./view-model";
import { buildElkGraph } from "./layout/to-elk-graph";
import { layoutWithWorker } from "./layout/elk-worker-client";
import {
  toReactFlow,
  type CardFlowData,
  type PortSpec,
} from "./layout/to-react-flow";

export type FlowNodeData = CardFlowData;
export type { PortSpec };

export interface BuildFlowOptions {
  showAssociations?: boolean;
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  associationMode?: AssociationMode;
  expanded?: ReadonlySet<string>;
  removed?: ReadonlySet<string>;
  roots?: readonly string[];
  collapsedClusterIds?: ReadonlySet<string>;
  pinnedPositions?: Readonly<Record<string, { x: number; y: number }>>;
  /** Measured card heights from a previous render. */
  cardHeights?: ReadonlyMap<string, number>;
  /** Injectable for tests and for the export path. */
  layout?: (graph: ElkNode) => Promise<ElkNode>;
}

export interface BuildFlowResult {
  nodes: Node[];
  edges: Edge[];
  /** The merged presentation edges, used by the details panel. */
  viewEdges: MergedEdge[];
}

/**
 * Build the clustered presentation graph and lay it out with ELK.
 *
 * The `showAssociations` flag is retained for the existing Main-panel toggle.
 * It removes association relationships before classification; the dedicated
 * `all` / `used` / `firstLevel` mode control arrives in Phase 5.
 */
export async function buildFlow(
  graph: DependencyGraph,
  options: BuildFlowOptions = {},
): Promise<BuildFlowResult> {
  const showAssociations = options.showAssociations ?? true;
  const graphForView = showAssociations
    ? graph
    : {
        ...graph,
        edges: graph.edges.filter((edge) => !isAssociationEdge(edge)),
      };

  const classified = classifyGraph(graphForView);
  const filtered = filterGraph(classified, {
    associationMode: options.associationMode ?? "all",
    expanded: options.expanded ?? new Set<string>(),
    removed: options.removed ?? new Set<string>(),
    roots: options.roots ?? [graph.rootId],
    pinned: {},
    collapsedClusters: options.collapsedClusterIds ?? new Set<string>(),
  });
  const clustered = clusterPrivate(mergeParallel(filtered));

  const build = buildElkGraph(clustered, {
    variant: "all-edges",
    cardHeights: options.cardHeights,
    collapsedClusterIds: options.collapsedClusterIds,
  });
  const laid = await (options.layout ?? layoutWithWorker)(build.graph);
  const flow = toReactFlow(clustered, build, laid, {
    selectedNodeId: options.selectedNodeId,
    selectedEdgeId: options.selectedEdgeId,
    collapsedClusterIds: options.collapsedClusterIds,
    pinnedPositions: options.pinnedPositions,
  });

  return {
    ...flow,
    viewEdges: clustered.edges,
  };
}
