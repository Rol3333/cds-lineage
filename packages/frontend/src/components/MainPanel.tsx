import type { AnalyzeResult, CacheMode } from "@cds-visualiser/shared";
import type { AssociationMode, ViewState } from "../view-model";
import type { LayoutDirection } from "../layout/to-elk-graph";
import Controls from "./Controls";

interface MainPanelProps {
  result: AnalyzeResult | null;
  loading: boolean;
  viewState: ViewState;
  viewMessage: string | null;
  lastRemoved: string | null;
  onModeChange: (mode: AssociationMode) => void;
  direction: LayoutDirection;
  onDirectionChange: (direction: LayoutDirection) => void;
  onRestoreRemoved: () => void;
  onResetView: () => void;
  onRelayoutAll: () => void;
  onAnalyze: (name: string, maxDepth: number, cacheMode: CacheMode) => void;
  onReloadMetadata: () => void;
  reloading: boolean;
  canReloadMetadata: boolean;
}

export default function MainPanel({
  result,
  loading,
  viewState,
  viewMessage,
  lastRemoved,
  onModeChange,
  direction,
  onDirectionChange,
  onRestoreRemoved,
  onResetView,
  onRelayoutAll,
  onAnalyze,
  onReloadMetadata,
  reloading,
  canReloadMetadata,
}: MainPanelProps) {
  const graph = result?.graph;
  const errorCount = graph?.diagnostics?.length ?? 0;
  const unusedCount =
    graph?.edges.filter((edge) => edge.relationship?.usedInProjection === false).length ?? 0;
  const pinnedCount = Object.keys(viewState.pinned).length;
  const hasViewChanges =
    viewState.expanded.size > 0 ||
    viewState.removed.size > 0 ||
    pinnedCount > 0;

  return (
    <div className="main-panel">
      <Controls
        loading={loading}
        associationMode={viewState.associationMode}
        onModeChange={onModeChange}
        direction={direction}
        onDirectionChange={onDirectionChange}
        onAnalyze={onAnalyze}
        onReloadMetadata={onReloadMetadata}
        reloading={reloading}
        canReloadMetadata={canReloadMetadata}
      />

      {graph && (
        <section className="details-section">
          <h3>Analysis summary</h3>
          <div className="summary-grid">
            <div>
              <span className="summary-value">{graph.nodes.length}</span>
              <span className="summary-label">objects</span>
            </div>
            <div>
              <span className="summary-value">{graph.edges.length}</span>
              <span className="summary-label">relationships</span>
            </div>
            <div>
              <span className="summary-value">{errorCount}</span>
              <span className="summary-label">issues</span>
            </div>
            <div>
              <span className="summary-value">{unusedCount}</span>
              <span className="summary-label">unused</span>
            </div>
          </div>
          <p className="hint">
            Root: <strong>{graph.rootId}</strong>. Unused joins and associations remain visible but
            are marked as unused when no projection column references their alias.
          </p>
        </section>
      )}

      {graph && (
        <section className="details-section">
          <h3>View controls</h3>
          <div className="view-status">
            <span>
              {viewState.roots.length} root{viewState.roots.length === 1 ? "" : "s"}
            </span>
            <span>{viewState.expanded.size} expanded</span>
            <span>{viewState.removed.size} removed</span>
            <span>{pinnedCount} pinned</span>
          </div>
          <div className="view-actions">
            <button
              type="button"
              className="secondary"
              disabled={!lastRemoved}
              onClick={onRestoreRemoved}
            >
              Restore last removed
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!hasViewChanges}
              onClick={onResetView}
            >
              Reset view
            </button>
            <button
              type="button"
              className="secondary"
              disabled={pinnedCount === 0}
              onClick={onRelayoutAll}
            >
              Re-layout all
            </button>
          </div>
          {viewMessage && <p className="hint view-message">{viewMessage}</p>}
          <p className="hint">
            Expand, collapse and remove act on the view only. In <code>all</code> and{" "}
            <code>used</code> modes the data-flow backbone stays visible;{" "}
            <code>firstLevel</code> reveals deeper objects only when expanded.
          </p>
        </section>
      )}

      <section className="details-section">
        <h3>Legend</h3>
        <div className="legend">
          <span className="legend-item"><span className="legend-line primary" /> Primary</span>
          <span className="legend-item"><span className="legend-line join" /> Join</span>
          <span className="legend-item"><span className="legend-line association" /> Association</span>
          <span className="legend-item"><span className="legend-line unused" /> Unused</span>
        </div>
      </section>
    </div>
  );
}
