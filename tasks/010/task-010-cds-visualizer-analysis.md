# Task 010 — technical analysis: inspector, resizable layout, interactive export

**Date:** 4 November 2026
**Analysed against:** current `main` state (Tasks 001–009 implemented, including the
"Save graph / Save all" export split from Task 800 and the Reload-metadata button
from Task 009).
**Verdict:** the task is implementable as specified. All four work packages are
feasible with the existing architecture. Two data gaps and one layout-behaviour
change need to be called out (sections 4.2, 5.2, 6.3 below). Nothing in the brief
needs to be renegotiated; the suggested adjustments are scoping details, not
design conflicts.

---

## 1. What exists today (verified in code)

| Area | Current state |
| --- | --- |
| ContentPanel | [`ContentPanel.tsx`](../../packages/frontend/src/components/ContentPanel.tsx) — single-purpose source viewer fed only by `objectName: string \| null`; module-level promise cache; `⟳ Reload`; states `idle/loading/ready/missing/error`; line-numbered `<pre>` renderer. |
| Source endpoint | `GET /api/source?name=` serves stored source from the local repository (Task 008). Untouched by this task. |
| Graph data per node | `DependencyNode` carries `columns: ObjectColumn[]` and `associations: ObjectAssociation[]` for every parsed CDS node — already in the frontend's `AnalyzeResult`, no new backend calls needed. |
| Column model | `ObjectColumn`: `name`, `expression?`, `type?`, `isKey`, `kind: "projection" \| "field"`, `localized?`, `isVirtual?`, `redirectedTo?`, `notNull?`. Covers the Interface tab's element list (name/alias, key, type, expression). Element *annotations* are **not** captured today (see 4.2). |
| Association model | `ObjectAssociation`: `name` (alias), `target`, `associationKind`, `cardinality?`, `condition?` (ON text), `usedInProjection`, `toParent?`, `redirected?`, `defaultFilter?`. Covers the Interface association list and the Implementation association declarations including ON conditions. |
| Edge model | `DependencyEdge.relationship: EdgeRelationship` with `kind`, `joinType`, `alias`, `cardinality`, `condition`, `predicates: JoinPredicate[]` (best-effort decomposed ON predicates), `left`/`right` source refs, `usedInProjection`. Covers FROM/JOIN presentation with conditions. |
| Canvas association boxes | `AssociationClusterNode` ("Associations of X (N)") + `AssociationChipNode` chips; produced by [`cluster-private.ts`](../../packages/frontend/src/view-model/cluster-private.ts), laid out by ELK as real nodes with ports, routed parent→cluster→chip. |
| Parallel edges | [`merge-parallel.ts`](../../packages/frontend/src/view-model/merge-parallel.ts) already bundles same-pair same-class edges into `MergedEdge { members, memberIds, count }` — the "preserve identities of multiple associations between the same pair" requirement is already solved at the view-model level. |
| Export | [`export-html.ts`](../../packages/frontend/src/export-html.ts) — PNG via `html-to-image` wrapped in static HTML; two buttons from Task 800: **Save graph** (image only) and **Save all** (image + objects/relationships/diagnostics tables). No JSON export exists yet. |
| Layout split | `.main-split` flex row, graph `flex: 1`, `.content-panel` `flex: 0 0 33.333%` (min 280 px, max 50%). No splitter library installed. |
| Frontend deps | React 19.3, `@xyflow/react` 12.12 (renders SVG natively), `elkjs`, `html-to-image`. No split-pane library, no code-highlighting library. |

---

## 2. Feasibility per work package

### 2.1 ContentPanel tabs — **feasible, low risk**

- **Interface tab**: fully covered by `DependencyNode.columns` + `DependencyNode.associations`. Key indicator (`isKey`), type (`type?`), expression (`expression?`), alias vs. field (`kind`), association alias/target/cardinality all exist. Filter/search for elements and associations is trivial (a controlled input + `filter()`); I will include it.
- **Implementation tab**: FROM/JOIN sources, join types, aliases, ON conditions (raw text + `predicates`) come from the graph's edges; association declarations with ON conditions come from `node.associations`. Keeping associations visually distinct from explicit JOINs is straightforward (separate sections; the data model already distinguishes `sourceRole`/`relationship.kind`).
- **Source tab**: the existing `SourceView` moves into a tab unchanged. The promise cache already prevents refetching on tab switches, so "switching tabs must not reload" holds for free.
- **Wiring change**: `ContentPanel` currently receives only `objectName`. It needs the selected `DependencyNode` and the node's incident edges. `App.tsx` already computes `selectedNode` / `selectedEdge`; passing them down is a small, contained refactor. Navigation from an association row to its target reuses the existing `handleSelectNode` — with one caveat: a target that is not a node in the current graph (not loaded / filtered out) cannot be selected; the row will show the target name as plain text in that case instead of a link.
- **Default tab = Interface** for CDS nodes; for non-CDS leaves (tables/structures) Interface shows the field list (`kind: "field"` columns) and Implementation shows "not a CDS view" — graceful, no invented data.

### 2.2 Resizable splitter — **feasible, small**

- No split-pane library is installed. Options:
  - `react-resizable-panels` — React 19 compatible, well-maintained, adds a dependency.
  - **Small custom splitter (recommended)** — the layout is a single fixed horizontal split; a custom implementation is ~100–150 lines: pointer-drag on a divider, percentage width state, `role="separator"` + `aria-valuenow`, Arrow-key resizing, double-click reset to 33.33 %, collapse/restore button, `localStorage` persistence (the app has no settings subsystem yet, but a single namespaced key is not a "persistence subsystem").
- Min widths: graph ≥ ~380 px, panel ≥ 280 px (matches the existing CSS minimum); collapse = panel width 0 with a floating restore control in the header area.
- Graph reflow: React Flow observes its container (`ResizeObserver`) and re-renders; ELK layout is computed from node sizes, not container size, so **no ELK re-run is needed** and no layout change is required. This satisfies the "no ELK changes" boundary; I will verify no clipping after drag during implementation.
- Narrow screens: below a breakpoint (~900 px) fall back to the current stacked/scroll behaviour with the splitter disabled.

### 2.3 Canvas simplification (remove association boxes) — **feasible, largest frontend change**

- Removal touches: `cluster-private.ts` (stop producing clusters/chips), `to-elk-graph.ts` / `to-react-flow.ts` (drop cluster node type and port indirection), `GraphCanvas` `nodeTypes`, `AssociationClusterNode` / `AssociationChipNode` components, cluster CSS, and the `collapsedClusters` view-state field.
- **Association edges must become direct parent→target edges.** Today some association targets exist *only* as chips inside a cluster and may not be standalone graph nodes. After removal, every association target the graph model knows about must appear as a node with a direct association edge, otherwise "selecting an association edge shows the association details" is impossible for those targets. This is a view-model change only — the underlying `DependencyGraph` data is untouched, satisfying the "do not change analysis semantics" boundary.
- **ELK impact**: the ELK *configuration* stays unchanged, but the ELK *input graph* changes (association targets become regular nodes instead of cluster containers). Expect visibly different (likely wider/deeper) layouts for association-heavy graphs. This is an unavoidable, explainable consequence of removing the boxes and should be accepted as part of the task; I will document it in the report.
- Parallel associations: already handled — `MergedEdge` keeps `memberIds`; edge selection exposes all members; the inspector can list each member's alias/cardinality/condition. "Selecting a listed association highlights its canvas edge" is implementable by setting `selectedEdgeId` to the merged edge containing that association (existing selection state, no new machinery).
- Node cards keep compact metadata (name, kind, status, depth, element/association counts) — `DependencyNodeCard` already shows most of this; only the association *list* content (if any is rendered in cards) is dropped in favour of a count.

### 2.4 Export — **feasible; recommend a small custom SVG viewer, not an embedded React Flow**

- **JSON export (do first)**: serialize `{ schemaVersion, exportedAt, systemKey, graph, layout: { nodeId → {x,y} } }`. The graph model is already JSON-safe. Layout positions are available from the rendered React Flow nodes, so the exported layout can match the on-screen layout. Sources: embed the stored source per node where available (it is local, non-secret repository data; the content panel already serves it) — this makes the exported Source tab work offline.
- **Interactive HTML**: two viable approaches:
  1. Inline a bundled React + `@xyflow/react` viewer — full fidelity but ~500 kB+ of inline JS and a second build pipeline; rejected for a prototype.
  2. **Small standalone SVG viewer (recommended)** — a single hand-written rendering module (~300–400 lines) that consumes the serialized JSON and renders nodes as SVG groups (rect + text at the exported ELK positions), edges as SVG paths (straight/polylines; the app's edge styling conventions reduced to stroke style/color per relationship class), pan/zoom via `viewBox` manipulation (wheel + pointer drag), click selection, and an inspector side panel rendering Interface/Implementation/Source from the embedded JSON. This is *not* a second analysis implementation — it only renders serialized data, exactly as the brief permits ("a small standalone rendering layer that consumes the same serialized graph model").
- **Safety**: embed data as `<script type="application/json">` with `JSON.stringify` followed by escaping of `<`, `&`, U+2028/U+2029 (standard `\u003c` replacement); all dynamic text inserted via `textContent`, never `innerHTML`; CDS source rendered as text nodes. A "Download JSON" button in the exported page re-serializes the embedded data.
- **Existing PNG exports**: keep **Save graph** / **Save all** during this task as the fallback, per section 9 of the brief; the new **Export interactive HTML** + **Download JSON** become the primary actions.

---

## 3. Data gaps to state explicitly (nothing will be invented)

1. **Element annotations** (Interface tab): `ObjectColumn` has no annotations field; the extractor does not capture element-level annotations today. The tab will show elements without an annotations column and the report will list this as a deferred limitation. (Adding it means extractor work — out of scope per the boundaries.)
2. **WHERE / GROUP BY / HAVING / parameters** (Implementation tab): `ParsedArtifact` stores `definitionKinds`, `sources`, `columns`, `associations`, `parseErrors` — no WHERE/GROUP BY/HAVING/parameter data anywhere in the pipeline. These sections will render an explicit "not captured by the current analysis pipeline" state. This is exactly the "where available / do not invent" case; a structured-expression or clause-capture enhancement is a separate parser task (the brief itself lists expression ASTs as out of scope).
3. Everything else requested (FROM, JOINs + types + aliases + ON conditions, association declarations + ON, cardinalities, keys, types, expressions) **is** available today.

---

## 4. Things I would change or sequence differently (minor)

1. **Order**: implement tabs → splitter → canvas simplification → JSON export → interactive HTML. The brief's suggested sequence already matches this; I confirm it, because the association information needs its ContentPanel home *before* the canvas boxes are removed.
2. **Splitter**: recommend the small custom splitter over adding `react-resizable-panels`, to keep the dependency footprint at zero for a prototype. If a library is preferred, `react-resizable-panels` is the right one for React 19 — say the word and I'll use it instead.
3. **Export viewer**: recommend the hand-written SVG viewer over inlining React Flow (rationale in 2.4). Trade-off to accept: the exported graph is a faithful but simplified rendering (no minimap, no ELK re-layout, straightened edges), while pan/zoom/select/inspect work fully offline.
4. **Association-edge → inspector highlighting**: fully feasible only for associations whose target node exists in the current filtered view. For associations hidden by view filters, the Interface row will show the details without a highlightable edge. This is a view-filter consequence, not a data loss.
5. **Scope guard**: Task 009's Reload-metadata and Task 800's export buttons stay untouched apart from adding the two new export actions next to them.

## 5. Risk register

| Risk | Mitigation |
| --- | --- |
| Layout quality changes when clusters disappear | Accept and document; ELK config untouched; verify with `ZC_PURREQITEMCUBE` depth-3 fixture and a real cache-only run. |
| Association targets not present as nodes today | View-model change creates direct edges/nodes from existing graph data; no backend/parser change. |
| Exported HTML size with embedded sources | Sources are text; a 200-object graph with sources is well under a few MB. Cap per-source rendering at the existing 5 000-line threshold in the viewer. |
| React Flow not re-rendering after splitter drag | Verify with ResizeObserver behaviour during implementation; force a `reactflow` instance resize call if needed (no ELK involvement). |
| Regression risk in view-model tests | `cluster-private`, `merge-graphs`, `interactions`, `view-model` test suites exist (40 frontend tests) and will be updated alongside the change. |

## 6. Estimated shape of the implementation

| Package | Work items | Size |
| --- | --- | --- |
| Frontend | ContentPanel tabs (Interface/Implementation/Source) + prop refactor + filter | Medium |
| Frontend | Custom splitter + collapse/reset/persist + CSS | Small |
| Frontend | Remove clusters/chips; direct association edges; selection wiring; test updates | Medium–large |
| Frontend | JSON export action + serialization with schema version | Small |
| Frontend | Standalone SVG export viewer + safe embedding + Download-JSON-in-export | Large |
| Shared | Possibly an export-payload type (`ExportedGraph`) with `schemaVersion` | Small |
| Backend | **None** (source endpoint and repository untouched) | — |

## 7. Conclusion

I can implement Task 010 as written. The only genuine gaps are the two data
limitations listed in section 3, which the brief already anticipates
("handle unavailable fields gracefully", "do not wait for a future structured
expression AST"). The one decision I'd like confirmed (but will otherwise take
as proposed): **custom splitter instead of a new dependency**, and **hand-written
SVG export viewer instead of an embedded React Flow bundle**. Both are within
the options the brief explicitly allows.
