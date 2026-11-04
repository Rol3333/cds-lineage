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
 * Presentation graph handed to the layout.
 *
 * Every visible object is a `card`; association targets are first-class nodes
 * connected by direct association edges (Task 010 removed the separate
 * association-list boxes/chips from the canvas).
 */
export interface PresentationGraph {
  roots: string[];
  cards: DependencyNode[];
  edges: MergedEdge[];
  backboneNodeIds: string[];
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
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  /** When set, the shortest root-to-node backbone path is highlighted. */
  traceNodeId?: string | null;
}

export function createDefaultViewState(graph: { rootId: string }): ViewState {
  return {
    associationMode: "all",
    expanded: new Set<string>(),
    removed: new Set<string>(),
    roots: [graph.rootId],
    pinned: {},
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
