import { useCallback, useEffect, useRef, useState } from "react";
import type { ObjectSource } from "@cds-visualiser/shared";
import { fetchObjectSource, SourceNotCachedError } from "../api";

type SourceState =
  | { phase: "idle" }
  | { phase: "loading"; name: string }
  | { phase: "ready"; name: string; data: ObjectSource }
  | { phase: "missing"; name: string; message: string }
  | { phase: "error"; name: string; message: string };

interface ContentPanelProps {
  /** Canonical object name to show, or null when nothing is selected. */
  objectName: string | null;
}

/**
 * Module-level promise cache so re-selecting the same object does not refetch.
 * Keyed by canonical name; `force` fetches bypass and replaces the entry.
 */
const sourceCache = new Map<string, Promise<ObjectSource>>();

function loadSource(name: string, force: boolean): Promise<ObjectSource> {
  const cached = force ? undefined : sourceCache.get(name);
  if (cached) return cached;
  const promise = fetchObjectSource(name);
  sourceCache.set(name, promise);
  promise.catch(() => sourceCache.delete(name));
  return promise;
}

/**
 * Right-hand content window: shows the stored CDS/DDIC source of the object
 * the user selected in the graph (a view card or an association chip/edge —
 * both resolve to the target object's name).
 */
export default function ContentPanel({ objectName }: ContentPanelProps) {
  const [state, setState] = useState<SourceState>({ phase: "idle" });
  const requestSeq = useRef(0);

  const fetchNow = useCallback((name: string, force: boolean) => {
    const seq = ++requestSeq.current;
    setState({ phase: "loading", name });
    loadSource(name, force)
      .then((data) => {
        if (requestSeq.current === seq) setState({ phase: "ready", name, data });
      })
      .catch((err: unknown) => {
        if (requestSeq.current !== seq) return;
        if (err instanceof SourceNotCachedError) {
          setState({ phase: "missing", name, message: err.message });
        } else {
          setState({
            phase: "error",
            name,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
  }, []);

  useEffect(() => {
    if (!objectName) {
      requestSeq.current += 1;
      setState({ phase: "idle" });
      return;
    }
    fetchNow(objectName, false);
  }, [objectName, fetchNow]);

  return (
    <section className="content-panel" aria-label="Object source">
      <header className="content-header">
        <h2>Content</h2>
        {state.phase === "ready" && (
          <button
            type="button"
            className="content-reload"
            title="Re-read this source from the local repository"
            onClick={() => fetchNow(state.name, true)}
          >
            ⟳ Reload
          </button>
        )}
      </header>
      <div className="content-body">
        {state.phase === "idle" && (
          <div className="content-empty">
            <p>Select a CDS view or an association in the graph to see its source here.</p>
          </div>
        )}
        {state.phase === "loading" && (
          <div className="content-empty">
            <p>Loading source for {state.name}…</p>
          </div>
        )}
        {state.phase === "missing" && (
          <div className="content-empty">
            <p>
              <strong>{state.name}</strong> has no source in the local repository.
            </p>
            <p>{state.message}</p>
            <p className="content-hint">
              Run an analysis with “Use SAP if needed” or “Use SAP” to fetch it,
              then press Reload.
            </p>
          </div>
        )}
        {state.phase === "error" && (
          <div className="content-empty content-error">
            <p>Source could not be read: {state.message}</p>
          </div>
        )}
        {state.phase === "ready" && (
          <SourceView data={state.data} />
        )}
      </div>
    </section>
  );
}

const MAX_RENDERED_LINES = 5_000;

function SourceView({ data }: { data: ObjectSource }) {
  const lines = data.source.split(/\r\n|\n|\r/);
  const renderGutter = lines.length <= MAX_RENDERED_LINES;
  const name = data.objectType
    ? `${data.name}${data.objectSubtype ? `/${data.objectSubtype}` : ""}`
    : data.name;

  return (
    <div className="source-view">
      <div className="source-meta">
        <span className="source-name" title={data.canonicalName}>{name}</span>
        {data.packageName && <span className="source-pkg">{data.packageName}</span>}
        <span className={`source-format fmt-${data.sourceFormat}`}>{data.sourceFormat}</span>
        <span className="source-size">{data.sourceBytes.toLocaleString()} B</span>
        <span className="source-lines">{lines.length.toLocaleString()} lines</span>
      </div>
      <div className="source-scroll" role="region" aria-label={`${data.name} source`}>
        {renderGutter ? (
          <pre className="source-pre">
            <code>
              {lines.map((line, index) => (
                <span className="source-line" key={index}>
                  <span className="source-ln">{index + 1}</span>
                  <span className="source-text">{line || " "}</span>
                </span>
              ))}
            </code>
          </pre>
        ) : (
          <pre className="source-pre plain">
            <code>{data.source}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
