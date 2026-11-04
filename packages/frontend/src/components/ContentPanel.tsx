import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DependencyEdge, DependencyNode, ObjectSource } from "@cds-visualiser/shared";
import type { MergedEdge } from "../view-model";
import { fetchObjectSource, SourceNotCachedError } from "../api";

type SourceState =
  | { phase: "idle" }
  | { phase: "loading"; name: string }
  | { phase: "ready"; name: string; data: ObjectSource }
  | { phase: "missing"; name: string; message: string }
  | { phase: "error"; name: string; message: string };

type PanelTab = "interface" | "implementation" | "source";

interface ContentPanelProps {
  /** Canonical object name to show, or null when nothing is selected. */
  objectName: string | null;
  /** Full node metadata (columns, associations) for the selected object. */
  node: DependencyNode | null;
  /** The whole analysis graph, for implementation details and navigation. */
  graph: DependencyEdge[] extends never ? never : {
    nodes: DependencyNode[];
    edges: DependencyEdge[];
  } | null;
  /** Set when an association edge is selected in the canvas. */
  selectedEdge: MergedEdge | null;
  onSelectNode: (id: string) => void;
  /** Highlights the canvas edge that represents a listed association. */
  onSelectEdge: (edgeId: string) => void;
  /** Collapses the panel (splitter layout). */
  onCollapse?: () => void;
}

/**
 * Module-level caches so re-selecting the same object does not refetch.
 * Keyed by canonical name; `force` fetches bypass and replace the entry.
 * Resolved sources are kept for the JSON/HTML exports.
 */
const sourceCache = new Map<string, Promise<ObjectSource>>();
const resolvedSources = new Map<string, ObjectSource>();

/** Returns the already-loaded source for an object, if any (export support). */
export function peekCachedSource(name: string): ObjectSource | undefined {
  return resolvedSources.get(name.trim().toUpperCase());
}

function loadSource(name: string, force: boolean): Promise<ObjectSource> {
  const cached = force ? undefined : sourceCache.get(name);
  if (cached) return cached;
  const promise = fetchObjectSource(name);
  sourceCache.set(name, promise);
  promise.catch(() => sourceCache.delete(name));
  return promise;
}

/**
 * Right-hand inspector: Interface (exposed elements + associations),
 * Implementation (FROM/JOIN/association declarations) and Source (stored CDS
 * source) for the object selected in the graph.
 */
export default function ContentPanel({
  objectName,
  node,
  graph,
  selectedEdge,
  onSelectNode,
  onSelectEdge,
  onCollapse,
}: ContentPanelProps) {
  const [tab, setTab] = useState<PanelTab>("interface");
  const [state, setState] = useState<SourceState>({ phase: "idle" });
  const requestSeq = useRef(0);

  const fetchNow = useCallback((name: string, force: boolean) => {
    const seq = ++requestSeq.current;
    setState({ phase: "loading", name });
    loadSource(name, force)
      .then((data) => {
        resolvedSources.set(name.toUpperCase(), data);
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

  // Selecting an association edge brings its details to the front.
  useEffect(() => {
    if (selectedEdge) setTab("interface");
  }, [selectedEdge]);

  const knownNodeIds = useMemo(
    () => new Set((graph?.nodes ?? []).map((candidate) => candidate.id)),
    [graph],
  );

  return (
    <section className="content-panel" aria-label="Object inspector">
      <header className="content-header">
        <h2>Inspector</h2>
        {objectName && <span className="inspector-object" title={objectName}>{objectName}</span>}
        {onCollapse && (
          <button
            type="button"
            className="content-collapse"
            title="Collapse the inspector panel"
            onClick={onCollapse}
          >
            ❯
          </button>
        )}
        {tab === "source" && state.phase === "ready" && (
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
      <div className="inspector-tabs" role="tablist" aria-label="Inspector views">
        <TabButton tab="interface" active={tab} label="Interface" onClick={setTab} />
        <TabButton tab="implementation" active={tab} label="Implementation" onClick={setTab} />
        <TabButton tab="source" active={tab} label="Source" onClick={setTab} />
      </div>
      <div className="content-body">
        {!objectName && (
          <div className="content-empty">
            <p>Select a CDS view or an association in the graph to inspect it here.</p>
          </div>
        )}
        {objectName && tab === "interface" && (
          <InterfaceTab
            node={node}
            objectName={objectName}
            edges={graph?.edges ?? []}
            selectedEdge={selectedEdge}
            knownNodeIds={knownNodeIds}
            onSelectNode={onSelectNode}
            onSelectEdge={onSelectEdge}
          />
        )}
        {objectName && tab === "implementation" && (
          <ImplementationTab node={node} objectName={objectName} edges={graph?.edges ?? []} />
        )}
        {objectName && tab === "source" && <SourceTabContent state={state} />}
      </div>
    </section>
  );
}

function TabButton({
  tab,
  active,
  label,
  onClick,
}: {
  tab: PanelTab;
  active: PanelTab;
  label: string;
  onClick: (tab: PanelTab) => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active === tab}
      className={`inspector-tab${active === tab ? " active" : ""}`}
      onClick={() => onClick(tab)}
    >
      {label}
    </button>
  );
}

// --- Interface tab ----------------------------------------------------------

function InterfaceTab({
  node,
  objectName,
  edges,
  selectedEdge,
  knownNodeIds,
  onSelectNode,
  onSelectEdge,
}: {
  node: DependencyNode | null;
  objectName: string;
  edges: DependencyEdge[];
  selectedEdge: MergedEdge | null;
  knownNodeIds: ReadonlySet<string>;
  onSelectNode: (id: string) => void;
  onSelectEdge: (edgeId: string) => void;
}) {
  const [elementFilter, setElementFilter] = useState("");
  const [associationFilter, setAssociationFilter] = useState("");

  const columns = useMemo(() => {
    const list = node?.columns ?? [];
    const needle = elementFilter.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (column) =>
        column.name.toLowerCase().includes(needle) ||
        (column.expression ?? "").toLowerCase().includes(needle) ||
        (column.type ?? "").toLowerCase().includes(needle),
    );
  }, [node, elementFilter]);

  const associations = useMemo(() => {
    const list = node?.associations ?? [];
    const needle = associationFilter.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (association) =>
        association.name.toLowerCase().includes(needle) ||
        association.target.toLowerCase().includes(needle),
    );
  }, [node, associationFilter]);

  return (
    <div className="inspector-view">
      {selectedEdge && (
        <AssociationHighlightCard
          edge={selectedEdge}
          knownNodeIds={knownNodeIds}
          onSelectNode={onSelectNode}
        />
      )}

      {!node && (
        <div className="content-empty">
          <p>
            No parsed metadata for <strong>{objectName}</strong> is loaded in this
            graph. Run an analysis that includes it to see its interface.
          </p>
        </div>
      )}

      {node && (
        <>
          <section className="inspector-section">
            <h3>
              Elements <span className="count">({node.columns?.length ?? 0})</span>
            </h3>
            {(node.columns?.length ?? 0) > 8 && (
              <input
                className="inspector-filter"
                type="search"
                placeholder="Filter elements…"
                value={elementFilter}
                onChange={(event) => setElementFilter(event.target.value)}
              />
            )}
            {columns.length === 0 ? (
              <p className="inspector-none">
                {elementFilter ? "No elements match the filter." : "No output elements captured."}
              </p>
            ) : (
              <table className="inspector-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Key</th>
                    <th>Type</th>
                    <th>Expression</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((column) => (
                    <tr key={column.name}>
                      <td>
                        <strong>{column.name}</strong>
                        {column.kind === "field" && <span className="tag field">field</span>}
                        {column.localized && <span className="tag info">localized</span>}
                        {column.isVirtual && <span className="tag info">virtual</span>}
                        {column.notNull && <span className="tag info">not null</span>}
                        {column.redirectedTo && (
                          <span className="tag info">→ {column.redirectedTo}</span>
                        )}
                      </td>
                      <td>{column.isKey ? "🔑" : ""}</td>
                      <td>{column.type ?? "—"}</td>
                      <td>
                        {column.expression ? <code>{column.expression}</code> : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="inspector-section">
            <h3>
              Associations{" "}
              <span className="count">({node.associations?.length ?? 0})</span>
            </h3>
            {(node.associations?.length ?? 0) > 8 && (
              <input
                className="inspector-filter"
                type="search"
                placeholder="Filter associations…"
                value={associationFilter}
                onChange={(event) => setAssociationFilter(event.target.value)}
              />
            )}
            {associations.length === 0 ? (
              <p className="inspector-none">
                {associationFilter
                  ? "No associations match the filter."
                  : "No associations declared."}
              </p>
            ) : (
              <ul className="association-list">
                {associations.map((association) => {
                  const edge = findAssociationEdge(node, association.name, edges);
                  const targetKnown = knownNodeIds.has(association.target.toUpperCase());
                  return (
                    <li key={association.name} className="association-row">
                      <div className="association-main">
                        <strong>{association.name}</strong>
                        {association.associationKind === "composition" && (
                          <span className="tag info">composition</span>
                        )}
                        {association.cardinality && (
                          <span className="tag info">{association.cardinality}</span>
                        )}
                        {association.usedInProjection ? (
                          ""
                        ) : (
                          <span className="tag unused">unused</span>
                        )}
                        {" → "}
                        {targetKnown ? (
                          <button
                            type="button"
                            className="link-button"
                            title={`Inspect ${association.target}`}
                            onClick={() => onSelectNode(association.target.toUpperCase())}
                          >
                            {association.target}
                          </button>
                        ) : (
                          <span title="Not loaded in the current graph">{association.target}</span>
                        )}
                        {edge && (
                          <button
                            type="button"
                            className="link-button"
                            title="Highlight this association in the graph"
                            onClick={() => onSelectEdge(edge.id)}
                          >
                            ⤳ edge
                          </button>
                        )}
                      </div>
                      {association.condition && (
                        <details className="association-condition">
                          <summary>ON condition</summary>
                          <code>{association.condition}</code>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Finds the graph edge that represents one declared association of `node`. */
function findAssociationEdge(
  node: DependencyNode,
  alias: string,
  edges: DependencyEdge[],
): DependencyEdge | null {
  return (
    edges.find(
      (edge) => edge.from === node.id && edge.relationship?.alias === alias,
    ) ?? null
  );
}

function AssociationHighlightCard({
  edge,
  knownNodeIds,
  onSelectNode,
}: {
  edge: MergedEdge;
  knownNodeIds: ReadonlySet<string>;
  onSelectNode: (id: string) => void;
}) {
  const relationship = edge.relationship;
  const targetKnown = knownNodeIds.has(edge.to);
  return (
    <div className="association-highlight">
      <h3>Selected association{edge.count > 1 ? `s (${edge.count})` : ""}</h3>
      <p>
        <strong>{relationship?.alias ?? edge.from}</strong> →{" "}
        {targetKnown ? (
          <button
            type="button"
            className="link-button"
            onClick={() => onSelectNode(edge.to)}
          >
            {edge.to}
          </button>
        ) : (
          edge.to
        )}
        {relationship?.cardinality ? ` · ${relationship.cardinality}` : ""}
      </p>
      {relationship?.condition && (
        <p>
          <code>{relationship.condition}</code>
        </p>
      )}
      {edge.count > 1 && (
        <ul className="association-list">
          {edge.members.map((member) => (
            <li key={member.id} className="association-row">
              <div className="association-main">
                <strong>{member.relationship?.alias ?? member.id}</strong>
                {member.relationship?.cardinality && (
                  <span className="tag info">{member.relationship.cardinality}</span>
                )}
              </div>
              {member.relationship?.condition && (
                <details className="association-condition">
                  <summary>ON condition</summary>
                  <code>{member.relationship.condition}</code>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Implementation tab -----------------------------------------------------

const NOT_CAPTURED =
  "Not captured by the current analysis pipeline (the stored parser result does not include this clause).";

function ImplementationTab({
  node,
  objectName,
  edges,
}: {
  node: DependencyNode | null;
  objectName: string;
  edges: DependencyEdge[];
}) {
  const outgoing = useMemo(
    () => edges.filter((edge) => edge.from === objectName),
    [edges, objectName],
  );
  const primary = outgoing.filter(
    (edge) => (edge.sourceRole ?? edge.relationship?.kind) === "primary",
  );
  const joins = outgoing.filter(
    (edge) => (edge.sourceRole ?? edge.relationship?.kind) === "join",
  );
  const setOperations = outgoing.filter(
    (edge) => (edge.sourceRole ?? edge.relationship?.kind) === "set-operation",
  );

  if (!node) {
    return (
      <div className="inspector-view">
        <div className="content-empty">
          <p>
            No parsed metadata for <strong>{objectName}</strong> is loaded in this
            graph.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="inspector-view">
      <section className="inspector-section">
        <h3>Main FROM source</h3>
        {primary.length === 0 ? (
          <p className="inspector-none">No primary source captured.</p>
        ) : (
          <ul className="source-list">
            {primary.map((edge) => (
              <li key={edge.id}>
                <strong>{edge.relationship?.right?.name ?? edge.to}</strong>
                {edge.relationship?.alias ? ` as ${edge.relationship.alias}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="inspector-section">
        <h3>Joins ({joins.length})</h3>
        {joins.length === 0 ? (
          <p className="inspector-none">No explicit JOINs in the defining view.</p>
        ) : (
          <ul className="source-list">
            {joins.map((edge) => (
              <li key={edge.id}>
                <div>
                  <strong>{edge.joinType ?? edge.relationship?.joinType ?? "join"}</strong>{" "}
                  {edge.relationship?.right?.name ?? edge.to}
                  {edge.relationship?.alias ? ` as ${edge.relationship.alias}` : ""}
                </div>
                {edge.relationship?.condition && (
                  <code className="condition">{edge.relationship.condition}</code>
                )}
                {edge.relationship?.predicates && edge.relationship.predicates.length > 0 && (
                  <ul className="predicate-list">
                    {edge.relationship.predicates.map((predicate, index) => (
                      <li key={index}>
                        <code>{predicate.text}</code>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="inspector-section">
        <h3>Association declarations ({node.associations?.length ?? 0})</h3>
        <p className="inspector-hint">
          Associations are relationship declarations, not executed JOINs.
        </p>
        {(node.associations?.length ?? 0) === 0 ? (
          <p className="inspector-none">No associations declared.</p>
        ) : (
          <ul className="association-list">
            {(node.associations ?? []).map((association) => (
              <li key={association.name} className="association-row">
                <div className="association-main">
                  <strong>{association.name}</strong> → {association.target}
                  {association.cardinality ? ` · ${association.cardinality}` : ""}
                </div>
                {association.condition && (
                  <details className="association-condition">
                    <summary>ON condition</summary>
                    <code>{association.condition}</code>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {setOperations.length > 0 && (
        <section className="inspector-section">
          <h3>Set operations ({setOperations.length})</h3>
          <ul className="source-list">
            {setOperations.map((edge) => (
              <li key={edge.id}>
                <strong>{edge.relationship?.joinType ?? "set operation"}</strong>{" "}
                {edge.relationship?.right?.name ?? edge.to}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="inspector-section">
        <h3>WHERE / GROUP BY / HAVING / parameters</h3>
        <p className="inspector-none">{NOT_CAPTURED}</p>
      </section>
    </div>
  );
}

// --- Source tab -------------------------------------------------------------

function SourceTabContent({ state }: { state: SourceState }) {
  return (
    <>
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
      {state.phase === "ready" && <SourceView data={state.data} />}
    </>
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
