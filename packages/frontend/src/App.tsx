import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CACHE_MODE,
  DEFAULT_MAX_DEPTH,
  type AnalyzeResult,
  type CacheMode,
} from "@cds-visualiser/shared";
import {
  classifyGraph,
  clearPins,
  collapseNode,
  createDefaultViewState,
  createEmptyViewState,
  expandAllBelow,
  expandNode,
  mergeAnalyzeResults,
  pinNode,
  removeNode,
  resetView,
  restoreNodes,
  shortestBackbonePath,
  type AssociationMode,
  type MergedEdge,
  type TracePath,
  type ViewState,
} from "./view-model";
import { analyzeCds, fetchHealth, reloadMetadata, type Health } from "./api";
import DetailsPanel from "./components/DetailsPanel";
import ErrorsPanel from "./components/ErrorsPanel";
import GraphCanvas from "./components/GraphCanvas";
import ContentPanel from "./components/ContentPanel";
import MainPanel from "./components/MainPanel";
import Splitter, {
  DEFAULT_CONTENT_RATIO,
  MAX_CONTENT_RATIO,
  MIN_CONTENT_RATIO,
} from "./components/Splitter";
import { exportGraphHtml } from "./export-html";
import type { LayoutDirection } from "./layout/to-elk-graph";
import {
  LAYOUT_DIRECTION_STORAGE_KEY,
  readLayoutDirection,
} from "./layout/layout-preference";
import {
  buildExportedGraph,
  downloadJson,
  type ExportedGraph,
} from "./export-json";
import { exportInteractiveHtml } from "./export-interactive-html";

type SidebarTab = "main" | "details" | "errors";

function missingDependencies(
  result: AnalyzeResult | null,
  nodeId: string,
): string[] {
  if (!result) return [];
  const node = result.graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return [];
  const known = new Set(result.graph.nodes.map((candidate) => candidate.id));
  return node.dependencies.filter((dependency) => !known.has(dependency));
}

function limitMessage(
  name: string,
  result: AnalyzeResult,
  depth: number,
): string | null {
  const notExpanded = result.graph.nodes.filter(
    (node) => node.status === "not-expanded" || node.errorCode === "max-depth",
  ).length;
  const messages: string[] = [];
  if (result.truncated && result.limitReached === "max-objects") {
    messages.push(
      `Analysis of ${name} reached the object limit. Some dependencies are not loaded.`,
    );
  } else if (result.truncated) {
    messages.push(
      `Analysis of ${name} was truncated before all dependencies were loaded.`,
    );
  }
  if (notExpanded > 0) {
    messages.push(
      `${notExpanded} ${
        notExpanded === 1 ? "dependency was" : "dependencies were"
      } not expanded at the depth cap (${depth}).`,
    );
  }
  return messages.length > 0 ? messages.join(" ") : null;
}

function traceFromRoots(
  graph: AnalyzeResult["graph"],
  roots: readonly string[],
  targetId: string,
): TracePath | null {
  const classified = classifyGraph(graph);
  let best: TracePath | null = null;
  for (const root of roots) {
    const path = shortestBackbonePath(classified, root, targetId);
    if (path.nodes.size === 0) continue;
    if (!best || path.nodes.size < best.nodes.size) best = path;
  }
  return best;
}

export default function App() {
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [exporting, setExporting] = useState<
    "all" | "graph" | "json" | "interactive" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [viewState, setViewState] = useState<ViewState>(createEmptyViewState);
  const [lastRemoved, setLastRemoved] = useState<string | null>(null);
  const [viewMessage, setViewMessage] = useState<string | null>(null);
  const [analysisDepth, setAnalysisDepth] = useState(DEFAULT_MAX_DEPTH);
  const [analysisCacheMode, setAnalysisCacheMode] = useState<CacheMode>(DEFAULT_CACHE_MODE);
  const [activeTab, setActiveTab] = useState<SidebarTab>("main");
  const [viewEdges, setViewEdges] = useState<MergedEdge[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [contentRatio, setContentRatio] = useState<number>(() => {
    const stored = Number(window.localStorage.getItem("cds-visualiser.content-ratio"));
    return Number.isFinite(stored) && stored >= MIN_CONTENT_RATIO && stored <= MAX_CONTENT_RATIO
      ? stored
      : DEFAULT_CONTENT_RATIO;
  });
  const [contentCollapsed, setContentCollapsed] = useState(false);
  // Visual orientation only. Strict validation keeps arbitrary values out.
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>(() =>
    readLayoutDirection(window.localStorage.getItem(LAYOUT_DIRECTION_STORAGE_KEY)),
  );
  // Direction of the last completed ELK layout, used for export consistency.
  const completedDirectionRef = useRef<LayoutDirection>(layoutDirection);

  useEffect(() => {
    window.localStorage.setItem(LAYOUT_DIRECTION_STORAGE_KEY, layoutDirection);
  }, [layoutDirection]);

  useEffect(() => {
    window.localStorage.setItem("cds-visualiser.content-ratio", String(contentRatio));
  }, [contentRatio]);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  const handleAnalyze = useCallback(async (name: string, maxDepth: number, cacheMode: CacheMode) => {
    setLoading(true);
    setError(null);
    setViewMessage(null);
    setLastRemoved(null);
    setViewEdges([]);
    setAnalysisDepth(maxDepth);
    setAnalysisCacheMode(cacheMode);
    try {
      const res = await analyzeCds({ name, maxDepth, cacheMode });
      setResult(res);
      setViewMessage(limitMessage(name, res, maxDepth));
      if (res.graph.nodes.length > 0) {
        setViewState({
          ...createDefaultViewState(res.graph),
          selectedNodeId: res.graph.rootId,
        });
        setActiveTab("details");
      } else {
        setViewState(createDefaultViewState(res.graph));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResult(null);
      setViewState(createEmptyViewState());
    } finally {
      setLoading(false);
    }
  }, []);

  const handleMakeRoot = useCallback(
    async (id: string) => {
      if (!result || loading) return;
      setLoading(true);
      setError(null);
      setViewMessage(null);
      setViewEdges([]);
      try {
        const res = await analyzeCds({
          name: id,
          maxDepth: analysisDepth,
          cacheMode: analysisCacheMode,
        });
        setResult(res);
        setViewState({
          ...createDefaultViewState(res.graph),
          selectedNodeId: res.graph.rootId,
        });
        setLastRemoved(null);
        setActiveTab("details");
        setViewMessage(limitMessage(id, res, analysisDepth));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [analysisDepth, analysisCacheMode, loading, result],
  );

  const handleAddRoot = useCallback(
    async (id: string) => {
      if (!result || loading) return;
      if (viewState.roots.includes(id)) {
        setViewMessage(`${id} is already a root in this view.`);
        return;
      }
      setLoading(true);
      setError(null);
      setViewMessage(null);
      try {
        const res = await analyzeCds({
          name: id,
          maxDepth: analysisDepth,
          cacheMode: analysisCacheMode,
        });
        if (res.graph.nodes.length === 0) {
          setViewMessage(`No graph was returned for ${id}.`);
          return;
        }
        setResult((current) =>
          current ? mergeAnalyzeResults(current, res) : res,
        );
        setViewState((state) => ({
          ...state,
          roots: [...state.roots, res.graph.rootId],
          selectedNodeId: res.graph.rootId,
          selectedEdgeId: null,
          traceNodeId: null,
        }));
        setActiveTab("details");
        setViewMessage(limitMessage(id, res, analysisDepth));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [analysisDepth, analysisCacheMode, loading, result, viewState.roots],
  );

  const handleSelectNode = useCallback((id: string) => {
    setViewState((state) => ({
      ...state,
      selectedNodeId: id,
      selectedEdgeId: null,
      traceNodeId: null,
    }));
    setActiveTab("details");
  }, []);

  const handleSelectEdge = useCallback((id: string) => {
    setViewState((state) => ({
      ...state,
      selectedNodeId: null,
      selectedEdgeId: id,
      traceNodeId: null,
    }));
    setActiveTab("details");
  }, []);

  const handleClearSelection = useCallback(() => {
    setViewState((state) => ({
      ...state,
      selectedNodeId: null,
      selectedEdgeId: null,
      traceNodeId: null,
    }));
  }, []);

  const handleModeChange = useCallback((associationMode: AssociationMode) => {
    setViewState((state) => ({ ...state, associationMode }));
    setViewMessage(null);
  }, []);

  const handleExpandNode = useCallback(
    (id: string) => {
      const missing = missingDependencies(result, id);
      const node = result?.graph.nodes.find((candidate) => candidate.id === id);
      if (missing.length > 0) {
        setViewMessage(
          `Dependencies not loaded: ${missing.slice(0, 4).join(", ")}${
            missing.length > 4 ? ` and ${missing.length - 4} more` : ""
          }. Run a deeper analysis or load them from SAP.`,
        );
      } else if (node?.expandable && node.dependencies.length === 0) {
        setViewMessage(
          "No loaded dependencies to expand. Run a deeper analysis or load the object from SAP.",
        );
      } else {
        setViewMessage(null);
      }
      setViewState((state) => expandNode(state, id));
    },
    [result],
  );

  const handleExpandAll = useCallback(
    (id: string) => {
      const missing = missingDependencies(result, id);
      if (missing.length > 0) {
        setViewMessage(
          `Some descendants are not loaded (${missing.length}). Run a deeper analysis or load them from SAP.`,
        );
      } else {
        setViewMessage(null);
      }
      if (result) {
        setViewState((state) => expandAllBelow(state, result.graph, id));
      }
    },
    [result],
  );

  const handleCollapseNode = useCallback((id: string) => {
    setViewState((state) => collapseNode(state, id));
    setViewMessage(null);
  }, []);

  const handleRemoveNode = useCallback((id: string) => {
    setViewState((state) => removeNode(state, id));
    setLastRemoved(id);
    setViewMessage(`Removed ${id}. Use Restore last removed to undo.`);
  }, []);

  const handleRestoreRemoved = useCallback(() => {
    if (!lastRemoved) return;
    setViewState((state) => restoreNodes(state, [lastRemoved]));
    setViewMessage(`Restored ${lastRemoved}.`);
    setLastRemoved(null);
  }, [lastRemoved]);

  const handleResetView = useCallback(() => {
    setViewState((state) => ({
      ...resetView(state),
      selectedNodeId: null,
      selectedEdgeId: null,
    }));
    setLastRemoved(null);
    setViewMessage(null);
  }, []);

  const handleRelayoutAll = useCallback(() => {
    setViewState((state) => clearPins(state));
    setViewMessage("Pins cleared. Re-layout queued.");
  }, []);

  const handlePinNode = useCallback(
    (id: string, position: { x: number; y: number }) => {
      setViewState((state) => pinNode(state, id, position));
      setViewMessage(`Pinned ${id}. Use Re-layout all to clear pins.`);
    },
    [],
  );

  // Latest laid-out node boxes, kept for the JSON/interactive-HTML exports.
  const layoutBoxesRef = useRef<
    Record<string, { x: number; y: number; width: number; height: number }>
  >({});
  const handleNodesLaidOut = useCallback(
    (boxes: Record<string, { x: number; y: number; width: number; height: number }>) => {
      layoutBoxesRef.current = boxes;
    },
    [],
  );


  const handleTracePath = useCallback(
    (id: string) => {
      if (!result) return;
      const path = traceFromRoots(result.graph, viewState.roots, id);
      if (!path || path.nodes.size === 0) {
        setViewMessage(`No backbone path from the current roots to ${id}.`);
        return;
      }
      setViewState((state) => ({
        ...state,
        selectedNodeId: id,
        selectedEdgeId: null,
        traceNodeId: state.traceNodeId === id ? null : id,
      }));
      setViewMessage(null);
      setActiveTab("details");
    },
    [result, viewState.roots],
  );

  const selectedNode =
    result && viewState.selectedNodeId
      ? result.graph.nodes.find((node) => node.id === viewState.selectedNodeId) ?? null
      : null;
  const selectedEdge =
    result && viewState.selectedEdgeId
      ? viewEdges.find((edge) => edge.id === viewState.selectedEdgeId) ??
        viewEdges.find((edge) =>
          edge.memberIds.includes(viewState.selectedEdgeId ?? ""),
        ) ??
        result.graph.edges.find((edge) => edge.id === viewState.selectedEdgeId) ??
        null
      : null;
  const hasGraph = result != null && result.graph.nodes.length > 0;
  const issueCount = result?.graph.diagnostics?.length ?? 0;
  const activeCacheMode = result?.cache?.mode ?? health?.cacheMode;

  // Content window target: the selected node, or — when only an association
  // edge is selected — the association's target object.
  const contentNodeId =
    viewState.selectedNodeId ?? (selectedEdge ? selectedEdge.to : null);
  const contentNode =
    result && contentNodeId
      ? result.graph.nodes.find((node) => node.id === contentNodeId) ?? null
      : null;
  const contentObjectName =
    contentNode && contentNode.status !== "read-error" ? contentNode.id : null;

  // The merged presentation edge for the selected association (if any), used
  // by the inspector to show the association's details.
  const selectedMergedEdge = useMemo(() => {
    const id = viewState.selectedEdgeId;
    if (!id) return null;
    return (
      viewEdges.find((edge) => edge.id === id || edge.memberIds.includes(id)) ??
      null
    );
  }, [viewEdges, viewState.selectedEdgeId]);

  const tracePath = useMemo(() => {
    if (!result || !viewState.traceNodeId) return null;
    return traceFromRoots(result.graph, viewState.roots, viewState.traceNodeId);
  }, [result, viewState.roots, viewState.traceNodeId]);

  // Objects the "Reload metadata" action re-checks in the local repository:
  // the loaded CDS / DDIC table / structure objects plus unresolved nodes —
  // a manually added definition may exist in storage for an object that is
  // currently shown as unknown.
  const reloadableNames = useMemo(() => {
    if (!result) return [] as string[];
    return result.graph.nodes
      .filter(
        (node) =>
          (node.status === "loaded" &&
            (node.kind === "cds" || node.kind === "table" || node.kind === "structure")) ||
          node.status === "unknown",
      )
      .map((node) => node.id);
  }, [result]);

  const handleReloadMetadata = useCallback(async () => {
    if (!result || reloading || loading) return;
    setReloading(true);
    setError(null);
    try {
      const summary = await reloadMetadata(reloadableNames);
      // Refresh the graph from the local repository only, so the view reflects
      // exactly what storage now contains (never contacts SAP).
      const res = await analyzeCds({
        name: result.graph.rootId,
        maxDepth: analysisDepth,
        cacheMode: "cache-only",
      });
      setResult(res);
      setViewState((state) => ({
        ...state,
        selectedNodeId: res.graph.rootId,
        selectedEdgeId: null,
        traceNodeId: null,
      }));
      const parts = [
        `${summary.adopted} adopted`,
        `${summary.reparsed} reparsed`,
        `${summary.unchanged} unchanged`,
      ];
      if (summary.missing > 0) parts.push(`${summary.missing} not in cache`);
      setViewMessage(
        `Metadata reloaded: ${parts.join(", ")}. Graph refreshed from the local repository.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReloading(false);
    }
  }, [result, reloading, loading, reloadableNames, analysisDepth]);

  const handleLayoutApplied = useCallback((direction: LayoutDirection) => {
    completedDirectionRef.current = direction;
  }, []);

  const handleLayoutError = useCallback((direction: LayoutDirection) => {
    // Do not leave the checkbox claiming an orientation that is not displayed.
    if (direction !== completedDirectionRef.current) {
      setLayoutDirection(completedDirectionRef.current);
    }
  }, []);

  const buildExport = useCallback(async (): Promise<ExportedGraph | null> => {
    if (!result) return null;
    return buildExportedGraph({
      result,
      layout: layoutBoxesRef.current,
      // Direction and node boxes both come from the same completed layout.
      direction: completedDirectionRef.current,
      systemKey: health?.systemKey,
      fixtureMode: health?.fixtureMode,
    });
  }, [result, health]);

  const handleExportJson = useCallback(async () => {
    if (!result || exporting) return;
    setExporting("json");
    setError(null);
    try {
      const data = await buildExport();
      if (data) downloadJson(data, result.graph.rootId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(null);
    }
  }, [result, exporting, buildExport]);

  const handleExportInteractiveHtml = useCallback(async () => {
    if (!result || exporting) return;
    setExporting("interactive");
    setError(null);
    try {
      const data = await buildExport();
      if (data) exportInteractiveHtml(data, result.graph.rootId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(null);
    }
  }, [result, exporting, buildExport]);

  const handleSaveHtml = useCallback(
    async (mode: "all" | "graph") => {
      if (!result || !hasGraph || exporting) return;
      const element = document.querySelector(".react-flow") as HTMLElement | null;
      if (!element) {
        setError("The graph is not ready to export yet.");
        return;
      }

      setExporting(mode);
      setError(null);
      try {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await exportGraphHtml({
          graph: result.graph,
          element,
          viewState,
          direction: completedDirectionRef.current,
          systemKey: health?.systemKey,
          fixtureMode: health?.fixtureMode,
          mode: mode === "graph" ? "graph-only" : "all",
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setExporting(null);
      }
    },
    [result, hasGraph, exporting, health, viewState],
  );

  return (
    <div className="app">
      <header className="header">
        <div className="header-main">
          <h1>Abapify CDS Visualiser</h1>
          {health?.fixtureMode && <span className="badge fixture">Fixture mode (no SAP)</span>}
          {health && !health.fixtureMode && activeCacheMode && (
            <span className="badge cache-mode">
              source: {activeCacheMode}
              {health.systemKey ? ` · ${health.systemKey}` : ""}
            </span>
          )}
        </div>
        <button
          type="button"
          className="secondary"
          onClick={handleExportInteractiveHtml}
          disabled={!hasGraph || exporting !== null}
          title={
            hasGraph
              ? "Export a self-contained interactive HTML graph (SVG, pan/zoom, inspector, embedded JSON)"
              : "Run an analysis first"
          }
        >
          {exporting === "interactive" ? "Exporting…" : "Export HTML"}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={handleExportJson}
          disabled={!hasGraph || exporting !== null}
          title={
            hasGraph
              ? "Download the graph data as JSON (schema-versioned, includes sources and layout)"
              : "Run an analysis first"
          }
        >
          {exporting === "json" ? "Exporting…" : "JSON"}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => handleSaveHtml("graph")}
          disabled={!hasGraph || exporting !== null}
          title={
            hasGraph
              ? "Save the graph image only as a self-contained HTML file (PNG fallback)"
              : "Run an analysis first"
          }
        >
          {exporting === "graph" ? "Saving…" : "Save graph"}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => handleSaveHtml("all")}
          disabled={!hasGraph || exporting !== null}
          title={
            hasGraph
              ? "Save a self-contained HTML report (graph, objects, relationships, errors)"
              : "Run an analysis first"
          }
        >
          {exporting === "all" ? "Saving…" : "Save all"}
        </button>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-tabs" role="tablist" aria-label="Inspector">
            <TabButton
              tab="main"
              activeTab={activeTab}
              label="Main"
              onClick={setActiveTab}
            />
            <TabButton
              tab="details"
              activeTab={activeTab}
              label="Details"
              onClick={setActiveTab}
            />
            <TabButton
              tab="errors"
              activeTab={activeTab}
              label="Errors"
              count={issueCount}
              onClick={setActiveTab}
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <div className="tab-content">
            {activeTab === "main" && (
              <MainPanel
                result={result}
                loading={loading}
                viewState={viewState}
                viewMessage={viewMessage}
                lastRemoved={lastRemoved}
                onModeChange={handleModeChange}
                direction={layoutDirection}
                onDirectionChange={setLayoutDirection}
                onRestoreRemoved={handleRestoreRemoved}
                onResetView={handleResetView}
                onRelayoutAll={handleRelayoutAll}
                onAnalyze={handleAnalyze}
                onReloadMetadata={handleReloadMetadata}
                reloading={reloading}
                canReloadMetadata={reloadableNames.length > 0}
              />
            )}
            {activeTab === "details" && (
              <DetailsPanel
                node={selectedNode}
                edge={selectedEdge}
                graph={result?.graph ?? null}
                onSelectNode={handleSelectNode}
                onExpandNode={handleExpandNode}
                onExpandAll={handleExpandAll}
                onCollapseNode={handleCollapseNode}
                onRemoveNode={handleRemoveNode}
                onTracePath={handleTracePath}
                onMakeRoot={handleMakeRoot}
                onAddRoot={handleAddRoot}
                busy={loading}
              />
            )}
            {activeTab === "errors" && <ErrorsPanel graph={result?.graph ?? null} />}
          </div>
        </aside>

        <div
          className="main-split"
          style={
            {
              "--content-flex": contentCollapsed
                ? "0 0 0px"
                : `0 0 ${Math.round(contentRatio * 10000) / 100}%`,
            } as React.CSSProperties
          }
        >
          <main className="canvas">
            {!hasGraph && !loading && (
              <div className="empty-state">
                <div>
                  <p style={{ fontSize: 18, marginBottom: 4 }}>No graph yet</p>
                  <p style={{ margin: 0 }}>
                    Enter a CDS entity name and run an analysis to see its dependencies.
                  </p>
                </div>
              </div>
            )}
            {loading && hasGraph === false && (
              <div className="empty-state">
                <div>Analysing…</div>
              </div>
            )}
            {hasGraph && result && (
              <GraphCanvas
                graph={result.graph}
                viewState={viewState}
                direction={layoutDirection}
                tracePath={tracePath}
                onSelectNode={handleSelectNode}
                onSelectEdge={handleSelectEdge}
                onClearSelection={handleClearSelection}
                onViewEdges={setViewEdges}
                onPinNode={handlePinNode}
                onNodesLaidOut={handleNodesLaidOut}
                onLayoutApplied={handleLayoutApplied}
                onLayoutError={handleLayoutError}
              />
            )}
          </main>

          {!contentCollapsed && (
            <Splitter
              ratio={contentRatio}
              onRatioChange={setContentRatio}
              onReset={() => setContentRatio(DEFAULT_CONTENT_RATIO)}
            />
          )}
          <ContentPanel
            objectName={contentObjectName}
            node={contentNode}
            graph={result?.graph ?? null}
            selectedEdge={selectedMergedEdge}
            onSelectNode={handleSelectNode}
            onSelectEdge={handleSelectEdge}
            onCollapse={() => setContentCollapsed(true)}
          />
          {contentCollapsed && (
            <button
              type="button"
              className="content-restore"
              title="Restore the inspector panel"
              onClick={() => setContentCollapsed(false)}
            >
              ◀ Inspector
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TabButton({
  tab,
  activeTab,
  label,
  count,
  onClick,
}: {
  tab: SidebarTab;
  activeTab: SidebarTab;
  label: string;
  count?: number;
  onClick: (tab: SidebarTab) => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === tab}
      className={`tab-button${activeTab === tab ? " active" : ""}`}
      onClick={() => onClick(tab)}
    >
      {label}
      {count !== undefined && count > 0 && <span className="tab-count">{count}</span>}
    </button>
  );
}
