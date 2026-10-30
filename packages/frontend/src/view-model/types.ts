import type {
  DependencyEdge,
  DependencyNode,
  SourceRole,
} from "@cds-visualiser/shared";

/** Relationship class used by the view pipeline. */
export type EdgeClass = "dataflow" | "association";

/**
 * Association visibility policy.
 *
 * - `all`        — show every association.
 * - `used`       — hide associations that contribute no output columns.
 * - `firstLevel` — show the root and its direct dependencies; deeper objects
 *                  appear only after an explicit expansion.
 */
export type AssociationMode = "all" | "used" | "firstLevel";

/** A dependency edge with its data-flow/association class attached. */
export interface ClassifiedEdge extends DependencyEdge {
  edgeClass: EdgeClass;
}

/**
 * One visible edge after parallel relationships have been merged.
 *
 * `members` keeps every original relationship so the Details tab can list
 * aliases, cardinalities and conditions individually.
 */
export interface MergedEdge extends ClassifiedEdge {
  members: ClassifiedEdge[];
  memberIds: string[];
  count: number;
  /** Distinct join types among the members, sorted. */
  joinTypes: string[];
  /** True only when every member is known to be unused in projections. */
  unused: boolean;
  /** Number of targets represented by a cluster edge. */
  targetCount?: number;
  /** Set when this edge points at an association cluster. */
  clusterId?: string;
}

/** A shared association-only target rendered as a compact chip. */
export interface ChipNode {
  id: string;
  nodeId: string;
  name: string;
  kind: DependencyNode["kind"];
  status: DependencyNode["status"];
  depth: number;
  parentIds: string[];
}

/** A group of association-only targets private to one parent. */
export interface AssociationCluster {
  id: string;
  parentId: string;
  targetIds: string[];
  targets: ChipNode[];
  columns: number;
  rows: number;
  width: number;
  height: number;
}

export interface ClassifiedGraph {
  rootId: string;
  roots: string[];
  nodes: DependencyNode[];
  edges: ClassifiedEdge[];
}

export interface FilteredGraph extends ClassifiedGraph {}

export interface MergedGraph extends ClassifiedGraph {
  edges: MergedEdge[];
}

/**
 * Presentation graph after clustering.
 *
 * `cards` are backbone objects, `chips` are shared association-only targets,
 * and `clusters` are private association-only target groups. Clustered target
 * ids are listed in `hiddenNodeIds`; they remain available in the full graph
 * for the Details tab.
 */
export interface ClusteredGraph {
  roots: string[];
  cards: DependencyNode[];
  chips: ChipNode[];
  clusters: AssociationCluster[];
  edges: MergedEdge[];
  backboneNodeIds: string[];
  hiddenNodeIds: string[];
}

export interface PinPosition {
  x: number;
  y: number;
}

/** UI state that affects the pure view pipeline and interaction styling. */
export interface ViewState {
  associationMode: AssociationMode;
  expanded: ReadonlySet<string>;
  removed: ReadonlySet<string>;
  roots: readonly string[];
  /** Session-only manual node positions, keyed by node id. */
  pinned: Readonly<Record<string, PinPosition>>;
  /** Association clusters collapsed to their header. */
  collapsedClusters: ReadonlySet<string>;
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  /** When set, the shortest root-to-node backbone path is highlighted. */
  traceNodeId?: string | null;
}

export const CHIP_WIDTH = 168;
export const CHIP_HEIGHT = 28;
export const CHIP_GAP = 6;
export const CLUSTER_PADDING = 10;
export const CLUSTER_HEADER_HEIGHT = 30;
export const CLUSTER_HEADER_GAP = 6;
export const CLUSTER_MAX_COLUMNS = 8;

export function createDefaultViewState(graph: { rootId: string }): ViewState {
  return {
    associationMode: "all",
    expanded: new Set<string>(),
    removed: new Set<string>(),
    roots: [graph.rootId],
    pinned: {},
    collapsedClusters: new Set<string>(),
    selectedNodeId: null,
    selectedEdgeId: null,
    traceNodeId: null,
  };
}

export function createEmptyViewState(): ViewState {
  return {
    associationMode: "all",
    expanded: new Set<string>(),
    removed: new Set<string>(),
    roots: [],
    pinned: {},
    collapsedClusters: new Set<string>(),
    selectedNodeId: null,
    selectedEdgeId: null,
    traceNodeId: null,
  };
}

export function isAssociationEdge(edge: DependencyEdge): boolean {
  return (
    edge.relationship?.kind === "association" ||
    (edge.relationship?.kind === undefined && edge.sourceRole === "association")
  );
}

export function edgeSourceRole(edge: DependencyEdge): SourceRole | undefined {
  return edge.sourceRole ?? edge.relationship?.kind;
}
