import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type EdgeTypes,
  type NodeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import type { DependencyGraph } from "@cds-visualiser/shared";
import { buildFlow, type BuildFlowResult } from "../graph-layout";
import {
  focusGraph,
  type MergedEdge,
  type TracePath,
  type ViewState,
} from "../view-model";
import type {
  ChipFlowData,
  ClusterFlowData,
  RelationshipEdgeData,
} from "../layout/to-react-flow";
import AssociationChipNode from "./AssociationChipNode";
import AssociationClusterNode from "./AssociationClusterNode";
import DependencyNodeCard from "./DependencyNodeCard";
import GraphLegend from "./GraphLegend";
import RelationshipEdge from "./RelationshipEdge";
import { GraphActionsContext } from "./GraphActionsContext";

const nodeTypes: NodeTypes = {
  card: DependencyNodeCard,
  chip: AssociationChipNode,
  cluster: AssociationClusterNode,
};
const edgeTypes: EdgeTypes = { relationship: RelationshipEdge };
const HEIGHT_CHANGE_THRESHOLD = 12;
const MAX_MEASURED_RELAYOUTS = 2;

interface GraphCanvasProps {
  graph: DependencyGraph;
  viewState: ViewState;
  tracePath?: TracePath | null;
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onClearSelection: () => void;
  onViewEdges?: (edges: MergedEdge[]) => void;
  onPinNode?: (id: string, position: { x: number; y: number }) => void;
  onToggleCluster?: (clusterId: string) => void;
}

function edgeMatchesSet(
  edgeId: string,
  memberIds: readonly string[] | undefined,
  ids: ReadonlySet<string>,
): boolean {
  return ids.has(edgeId) || (memberIds ?? []).some((id) => ids.has(id));
}

export default function GraphCanvas({
  graph,
  viewState,
  tracePath,
  onSelectNode,
  onSelectEdge,
  onClearSelection,
  onViewEdges,
  onPinNode,
  onToggleCluster,
}: GraphCanvasProps) {
  const [base, setBase] = useState<BuildFlowResult>({
    nodes: [],
    edges: [],
    viewEdges: [],
  });
  const [loading, setLoading] = useState(true);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<any, any> | null>(null);
  const flowInstanceRef = useRef<ReactFlowInstance<any, any> | null>(null);
  const requestId = useRef(0);
  const measuredRelayouts = useRef(0);
  const hasFitted = useRef(false);
  const selectedNodeRef = useRef<string | null>(viewState.selectedNodeId ?? null);

  useEffect(() => {
    selectedNodeRef.current = viewState.selectedNodeId ?? null;
  }, [viewState.selectedNodeId]);

  const {
    associationMode,
    expanded,
    removed,
    roots,
    collapsedClusters,
    pinned,
  } = viewState;

  const runLayout = useCallback(
    async (cardHeights?: ReadonlyMap<string, number>) => {
      const request = requestId.current + 1;
      requestId.current = request;

      setLoading(true);
      setLayoutError(null);
      try {
        const result = await buildFlow(graph, {
          associationMode,
          expanded,
          removed,
          roots,
          collapsedClusterIds: collapsedClusters,
          pinnedPositions: pinned,
          cardHeights,
        });
        if (request !== requestId.current) return;
        setBase(result);
        onViewEdges?.(result.viewEdges);
      } catch (error) {
        if (request !== requestId.current) return;
        setLayoutError(
          error instanceof Error ? error.message : "Layout failed.",
        );
      } finally {
        if (request === requestId.current) setLoading(false);
      }
    },
    [
      associationMode,
      collapsedClusters,
      expanded,
      graph,
      onViewEdges,
      pinned,
      removed,
      roots,
    ],
  );

  useEffect(() => {
    measuredRelayouts.current = 0;
    void runLayout();
  }, [runLayout]);

  useEffect(() => {
    hasFitted.current = false;
  }, [graph.maxDepth, graph.rootId]);

  useEffect(() => {
    if (!flowInstance || base.nodes.length === 0) return;

    let innerFrame = 0;
    let measureFrame = 0;
    const outerFrame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => {
        if (!hasFitted.current) {
          flowInstance.fitView({ padding: 0.25, duration: 0 });
          hasFitted.current = true;
        } else {
          const anchorId = selectedNodeRef.current;
          const node = anchorId
            ? base.nodes.find((candidate) => candidate.id === anchorId)
            : undefined;
          if (node) {
            const current = flowInstance.getViewport();
            flowInstance.setCenter(
              node.position.x + (node.width ?? 0) / 2,
              node.position.y + (node.height ?? 0) / 2,
              { zoom: current.zoom, duration: 200 },
            );
          } else {
            flowInstance.fitView({ padding: 0.25, duration: 200 });
          }
        }

        measureFrame = requestAnimationFrame(() => {
          if (measuredRelayouts.current >= MAX_MEASURED_RELAYOUTS) return;

          const renderedHeights = new Map<string, number>();
          for (const element of document.querySelectorAll<HTMLElement>(
            ".react-flow__node[data-id] .node-card",
          )) {
            const wrapper = element.closest<HTMLElement>(".react-flow__node");
            const id = wrapper?.dataset.id;
            if (id) renderedHeights.set(id, element.offsetHeight);
          }

          const heights = new Map<string, number>();
          for (const node of flowInstance.getNodes()) {
            if (node.type !== "card") continue;
            const measured = renderedHeights.get(node.id);
            const declared = typeof node.height === "number" ? node.height : undefined;
            if (
              measured !== undefined &&
              declared !== undefined &&
              Math.abs(measured - declared) > HEIGHT_CHANGE_THRESHOLD
            ) {
              heights.set(node.id, measured);
            }
          }
          if (heights.size > 0) {
            measuredRelayouts.current += 1;
            void runLayout(heights);
          }
        });
      });
    });

    return () => {
      cancelAnimationFrame(outerFrame);
      cancelAnimationFrame(innerFrame);
      cancelAnimationFrame(measureFrame);
    };
  }, [base, flowInstance, runLayout]);

  const { nodes, edges } = useMemo(() => {
    const selectedEdge = viewState.selectedEdgeId
      ? base.edges.find((edge) => {
          const data = edge.data as RelationshipEdgeData | undefined;
          return (
            edge.id === viewState.selectedEdgeId ||
            data?.memberIds.includes(viewState.selectedEdgeId ?? "")
          );
        })
      : undefined;
    const highlighted = new Set<string>();
    if (selectedEdge) {
      highlighted.add(selectedEdge.source);
      highlighted.add(selectedEdge.target);
    }

    let selectionVisualId: string | null = null;
    if (viewState.selectedNodeId) {
      const match = base.nodes.find((node) => {
        const data = node.data as Record<string, unknown>;
        const kind = data.nodeKind;
        if (kind === "chip") {
          return (data as unknown as ChipFlowData).chip.nodeId === viewState.selectedNodeId;
        }
        if (kind === "cluster") {
          const cluster = (data as unknown as ClusterFlowData).cluster;
          return (
            cluster.parentId === viewState.selectedNodeId ||
            cluster.targets.some((chip) => chip.nodeId === viewState.selectedNodeId)
          );
        }
        return node.id === viewState.selectedNodeId;
      });
      selectionVisualId = match?.id ?? null;
    }

    const focus =
      selectionVisualId && !viewState.selectedEdgeId
        ? focusGraph({ edges: base.viewEdges }, selectionVisualId)
        : null;
    const trace = tracePath && tracePath.nodes.size > 0 ? tracePath : null;

    return {
      nodes: base.nodes.map((node) => {
        const data = node.data as Record<string, unknown>;
        const kind = data.nodeKind;
        const selected =
          node.id === viewState.selectedNodeId ||
          (kind === "chip" &&
            (data as unknown as ChipFlowData).chip.nodeId ===
              viewState.selectedNodeId) ||
          (kind === "cluster" &&
            (data as unknown as ClusterFlowData).cluster.parentId ===
              viewState.selectedNodeId);
        const faded = trace
          ? !trace.nodes.has(node.id)
          : focus
            ? !focus.nodes.has(node.id)
            : false;
        const traced = trace ? trace.nodes.has(node.id) : false;
        const focusRole =
          focus && node.id !== selectionVisualId
            ? focus.upstream.has(node.id)
              ? "upstream"
              : focus.downstream.has(node.id)
                ? "downstream"
                : undefined
            : focus && node.id === selectionVisualId
              ? "both"
              : undefined;
        return {
          ...node,
          selected,
          draggable: kind === "card",
          data: {
            ...data,
            highlighted: highlighted.has(node.id),
            faded,
            traced,
            focusRole,
            focusLevel: focus?.levels.get(node.id),
          },
        };
      }),
      edges: base.edges.map((edge) => {
        const data = edge.data as unknown as RelationshipEdgeData;
        const selected =
          edge.id === viewState.selectedEdgeId ||
          data.memberIds.includes(viewState.selectedEdgeId ?? "");
        const traced = trace
          ? edgeMatchesSet(edge.id, data.memberIds, trace.edges)
          : false;
        const focused = focus
          ? edgeMatchesSet(edge.id, data.memberIds, focus.edges)
          : false;
        const faded = trace ? !traced : focus ? !focused : false;
        return {
          ...edge,
          selected,
          data: {
            ...data,
            faded,
            traced,
          },
          style: {
            ...edge.style,
            opacity: faded ? 0.16 : 1,
            strokeWidth: selected
              ? 2.6
              : traced
                ? 2.4
                : data.edgeClass === "association"
                  ? 1.2
                  : 1.6,
          },
          zIndex: selected || traced ? 10 : 0,
        };
      }),
    };
  }, [base, tracePath, viewState.selectedEdgeId, viewState.selectedNodeId]);

  const actions = useMemo(
    () => ({ onSelectNode, onSelectEdge, onToggleCluster }),
    [onSelectEdge, onSelectNode, onToggleCluster],
  );

  return (
    <div className="graph-canvas">
      {loading && <div className="graph-loading">Laying out…</div>}
      {layoutError && <div className="layout-error">{layoutError}</div>}
      <GraphActionsContext.Provider value={actions}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          minZoom={0.02}
          maxZoom={2}
          onInit={(instance) => {
            flowInstanceRef.current = instance;
            setFlowInstance(instance);
          }}
          onNodeDragStart={(_, node) => onSelectNode(node.id)}
          onNodeDragStop={(_, node) => {
            onPinNode?.(node.id, node.position);
          }}
          onNodeClick={(_, node) => {
            const data = node.data as Record<string, unknown>;
            if (data.nodeKind === "chip") {
              onSelectNode((data as unknown as ChipFlowData).chip.nodeId);
            } else if (data.nodeKind === "cluster") {
              onSelectNode((data as unknown as ClusterFlowData).cluster.parentId);
            } else {
              onSelectNode(node.id);
            }
          }}
          onEdgeClick={(_, edge) => onSelectEdge(edge.id)}
          onPaneClick={onClearSelection}
        >
          <Background gap={20} />
          <Controls />
          <MiniMap pannable zoomable />
          <GraphLegend />
        </ReactFlow>
      </GraphActionsContext.Provider>
    </div>
  );
}
