import { useState, type FormEvent } from "react";
import {
  DEFAULT_CACHE_MODE,
  DEFAULT_MAX_DEPTH,
  type CacheMode,
} from "@cds-visualiser/shared";
import type { AssociationMode } from "../view-model";
import type { LayoutDirection } from "../layout/to-elk-graph";

interface ControlsProps {
  loading: boolean;
  associationMode: AssociationMode;
  /** Current visual orientation; unchecked = RIGHT, checked = DOWN. */
  direction: LayoutDirection;
  onDirectionChange: (direction: LayoutDirection) => void;
  onModeChange: (mode: AssociationMode) => void;
  onAnalyze: (name: string, maxDepth: number, cacheMode: CacheMode) => void;
  /** Re-check the local repository for the objects in the current view. */
  onReloadMetadata: () => void;
  reloading: boolean;
  /** True when a graph is loaded, so there are objects to re-check. */
  canReloadMetadata: boolean;
}

const MODE_LABEL: Record<AssociationMode, string> = {
  all: "All associations",
  used: "Used associations",
  firstLevel: "First level only",
};

const SOURCE_MODES: ReadonlyArray<{ mode: CacheMode; label: string; help: string }> = [
  {
    mode: "cache-only",
    label: "Use cache only",
    help: "Never contacts SAP; only already cached objects are shown.",
  },
  {
    mode: "cache-first",
    label: "Use SAP if needed",
    help: "Serves the cached copy first; fetches from SAP on a cache miss.",
  },
  {
    mode: "refresh",
    label: "Use SAP",
    help: "Refreshes every object from SAP and updates the cache when possible.",
  },
];

export default function Controls({
  loading,
  associationMode,
  direction,
  onDirectionChange,
  onModeChange,
  onAnalyze,
  onReloadMetadata,
  reloading,
  canReloadMetadata,
}: ControlsProps) {
  const [name, setName] = useState("");
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);
  const [cacheMode, setCacheMode] = useState<CacheMode>(DEFAULT_CACHE_MODE);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!name.trim() || loading) return;
    onAnalyze(name.trim(), maxDepth, cacheMode);
  };

  return (
    <form className="form" onSubmit={submit}>
      <label>
        CDS/DDIC object name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. ZC_PurReqItemQRY001"
          autoFocus
          spellCheck={false}
        />
      </label>
      <label>
        Maximum dependency depth
        <select value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value))}>
          {[1, 2, 3, 4].map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="graph-layout" disabled={loading}>
        <legend>Graph layout</legend>
        <label className="checkbox-row" htmlFor="layout-direction-vertical">
          <input
            id="layout-direction-vertical"
            type="checkbox"
            checked={direction === "DOWN"}
            disabled={loading}
            onChange={(event) =>
              onDirectionChange(event.target.checked ? "DOWN" : "RIGHT")
            }
          />
          <span>Vertical layout (top to bottom)</span>
        </label>
      </fieldset>
      <fieldset className="source-mode" disabled={loading}>
        <legend>Source selection</legend>
        <div className="source-options">
          {SOURCE_MODES.map((option) => (
            <label
              key={option.mode}
              className="checkbox-row"
              title={option.help}
              htmlFor={`source-mode-${option.mode}`}
            >
              <input
                id={`source-mode-${option.mode}`}
                type="checkbox"
                checked={cacheMode === option.mode}
                disabled={loading}
                onChange={(e) => {
                  if (e.target.checked) setCacheMode(option.mode);
                }}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        <p className="hint">{SOURCE_MODES.find((o) => o.mode === cacheMode)?.help}</p>
      </fieldset>
      <label
        title={
          associationMode === "used"
            ? "Uses the per-view usedInProjection flag. In the reference graph 222 of 225 associations are flagged used, so this mode changes little until root-relative path usage is available."
            : undefined
        }
      >
        Association mode
        <select
          value={associationMode}
          onChange={(e) => onModeChange(e.target.value as AssociationMode)}
          title={
            associationMode === "used"
              ? "Uses the per-view usedInProjection flag; this is not yet root-relative usage."
              : undefined
          }
        >
          {(Object.keys(MODE_LABEL) as AssociationMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {MODE_LABEL[mode]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="primary" disabled={loading || !name.trim()}>
        {loading ? "Analysing…" : "Analyse dependencies"}
      </button>
      <button
        type="button"
        className="secondary"
        onClick={onReloadMetadata}
        disabled={!canReloadMetadata || loading || reloading}
        title={
          canReloadMetadata
            ? "Re-check the local repository for the CDS and table objects in the current view, adopt manually added definitions, re-parse stored sources and rebuild the storage index. Never contacts SAP."
            : "Run an analysis first"
        }
      >
        {reloading ? "Reloading…" : "Reload metadata"}
      </button>
      <p className="hint">
        Resolves objects through SAP repository search, reads the typed source, and renders the
        dependency graph {direction === "DOWN" ? "top-to-bottom (root at the top, tables at the bottom)" : "left-to-right (root on the left, tables on the right)"}.
        Changing the layout checkbox only re-arranges the current graph; it does not run a new SAP
        analysis. Results are cached locally; depth is capped at 4. Relationship labels appear on
        hover or selection.
      </p>
    </form>
  );
}
