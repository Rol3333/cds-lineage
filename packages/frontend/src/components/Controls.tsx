import { useState, type FormEvent } from "react";
import { DEFAULT_MAX_DEPTH } from "@cds-visualiser/shared";
import type { AssociationMode } from "../view-model";

interface ControlsProps {
  loading: boolean;
  associationMode: AssociationMode;
  onModeChange: (mode: AssociationMode) => void;
  onAnalyze: (name: string, maxDepth: number) => void;
}

const MODE_LABEL: Record<AssociationMode, string> = {
  all: "All associations",
  used: "Used associations",
  firstLevel: "First level only",
};

export default function Controls({
  loading,
  associationMode,
  onModeChange,
  onAnalyze,
}: ControlsProps) {
  const [name, setName] = useState("");
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!name.trim() || loading) return;
    onAnalyze(name.trim(), maxDepth);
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
      <p className="hint">
        Resolves objects through SAP repository search, reads the typed source, and renders the
        dependency graph left-to-right. Results are cached locally; depth is capped at 4. Root is
        on the left and source tables end on the right. Relationship labels appear on hover or
        selection.
      </p>
    </form>
  );
}
