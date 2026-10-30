# Phase 1 — inspection and feasibility

Governing brief: `cds-visualiser-layout-redesign-task-updated.md`.
The older `abapify-elkjs-graph-layout-task-main.md` still applies for
inspection, dimensions, ELK-to-React-Flow routing, and testing, but the updated
brief wins on direction, view modes, clustering, and interaction scope.

## Verdict

The redesign is feasible without backend, parser, or lineage-model changes.

It is **not** a drop-in ELK replacement. The current readability problem is
mostly caused by 225 association edges (88% of all relationships) being rendered
with the same weight and full-card presentation as 30 data-flow edges. ELK alone
would still produce a large, association-dominated graph. The updated brief's
pre-ELK pipeline (classification, filtering, edge merging, private-target
clusters, chips) is the part that actually makes the graph readable.

No fatal blocker was found. The highest-risk work is:

1. asynchronous ELK layout plus React Flow integration;
2. measured card dimensions;
3. pinned/manual positions with re-routing;
4. multi-root merging;
5. keeping export working when layout becomes asynchronous.

## Confirmed decisions

- Data-flow backbone is **not collapsible** in `all` and `used` modes. Keep that
  open for later.
- The existing per-view `usedInProjection` flag is acceptable for `used` mode
  for now.
- Left-to-right (`RIGHT`) is the default direction for now.
- Pins are session-only.
- No SAP connection is required for development or testing: the cached
  `DS4-100` repository is sufficient.

## Current pipeline

### Data to React Flow

`App.tsx` owns `AnalyzeResult`, selection, active inspector tab, and the current
`showAssociations` boolean. `GraphCanvas.tsx` calls the synchronous
`buildFlow(graph, { showAssociations, selectedNodeId, selectedEdgeId })` inside
`useMemo`.

`graph-layout.ts` currently:

1. filters only association edges when `showAssociations` is false;
2. computes connected nodes and groups edges by source/target;
3. creates one source/target port per edge;
4. runs Dagre as a multigraph;
5. **overwrites Dagre coordinates** with `layoutDepths()`, a custom grid grouped
   by stored dependency depth;
6. emits React Flow nodes with fixed `240 × 108` dimensions;
7. emits smooth-step edges with hover/selection labels.

The Dagre pass is therefore not the final layout engine. Removing the custom
depth grid is required, as the task says.

### Dimensions

`DependencyNodeCard` CSS fixes the width at `240px`, but height is content
dependent. Measured on the current depth-3 graph at zoom `0.141026`:

- rendered card width: `240px` world / `33.85px` screen;
- rendered card heights: about `85px` to `148px` world;
- nominal layout height: `108px`.

So the layout currently underestimates tall cards by up to about `40px`.
`export-html.ts` also uses `getNodesBounds()` on the fixed-height nodes, so tall
cards can be clipped by the exported bounds even when the on-screen grid happens
not to overlap. A future ELK layout must use measured or estimated real heights.

### Handles and edges

`DependencyNodeCard.tsx` creates dynamic handles on the **top** (targets) and
**bottom** (sources). `RelationshipEdge.tsx` draws a `getSmoothStepPath()` using
React Flow's handle coordinates. There is no obstacle-aware routing and no use of
external bend points.

For left-to-right ELK this must become left/right ports, with a deterministic
relationship-ID-to-port mapping. ELK edge sections must be carried into edge data
and rendered by a custom edge component.

### Export

`export-html.ts` calls `buildFlow()` again to compute full-graph bounds before
`html-to-image`. Once layout is asynchronous, export must either await the same
layout pipeline or reuse the last successful laid-out nodes. Otherwise Save HTML
will capture stale or missing geometry.

### Existing interaction limits

- `nodesDraggable={false}`; manual pins are not possible yet.
- `GraphCanvas` remounts on graph size and `showAssociations`; this loses
  viewport state. New modes/expansion should not remount on every view change.
- Only node/edge selection exists; there are no modes, expand/collapse/remove,
  clusters, chips, level labels, pins, re-root, or multi-root.
- `DetailsPanel` already has rich node and relationship details, including
  conditions and predicates. It can be extended for merged relationships and
  hidden cluster chips rather than rewritten.
- No backend changes are required. `DependencyGraph` already carries
  `sourceRole`, `relationship`, `usedInProjection`, and node metadata.

## Cache-only data validation

Command used the existing backend in cache-only mode against `DS4-100`:

```text
POST /api/analyze
{ "name": "ZC_PurReqItemCube", "maxDepth": 3 }
```

Result matches the updated brief's reference table:

| Fact | Observed |
| --- | --- |
| Objects / relationships | 200 / 255 |
| Data-flow edges | 30 |
| Association edges | 225 |
| Primary sources | 20 |
| Joins | 10 |
| Objects touched by data-flow edges | 40 |
| Objects by depth 0/1/2/3 | 1 / 16 / 169 / 14 |
| Associations flagged used | 222 / 225 |
| Max out-degree | `I_PRODUCT`, 101 |
| Max in-degree | `I_UNITOFMEASURE`, 9 |
| Max parallel edges | 8 (`I_PRODUCT` → `I_UNITOFMEASURETEXT`) |
| Truncation | `truncated: true`, `limitReached: "max-objects"` |

The fixture is therefore reproducible without SAP.

## Clustering evidence

After classifying and merging:

- 225 association edges merge to **191** parallel-free association edges.
- 174 distinct association targets exist.
- 160 are association-only targets (not touched by data-flow edges).
- 154 of those are private to one parent; they collapse into **11 clusters**.
- Only **6** association-only targets are shared by more than one parent and
  must remain standalone chips.
- Largest private cluster: `I_PRODUCT`, **72 chips**.
- Other large clusters: `I_PURREQNACCTASSGMT` 29, `I_PURCHASEREQUISITIONITEM` 16,
  `I_COMPANYCODE` 11, `I_SUPPLIER` 8, `I_CALENDARDATE` 7.

Projected `all` mode view:

- **57 React Flow nodes**: 40 backbone cards + 11 clusters + 6 shared chips.
- **78 visible edges**: 30 data-flow + 23 association-to-backbone merged edges +
  14 shared-association merged edges + 11 cluster edges.

Projected `firstLevel` mode:

- root plus 16 direct targets = **17 nodes**;
- 21 root edges = 14 root associations + 7 root data-flow edges;
- **28 visible edges** once relationships between already-visible direct
  dependencies are kept;
- no root-level chips/clusters, because all root association targets are also
  backbone objects.

This is the strongest feasibility evidence: the pipeline reduces the visible
graph from 200 cards / 255 edges to about 57 nodes / 78 edges without deleting
data from the model. It should be materially more readable even before ELK.

### Correction to the brief

The brief says there are “about 30” shared association targets that stay
standalone. In the actual fixture there are **6 association-only shared chips**.
The 30 figure is the number of targets with total in-degree greater than one, but
most of those are backbone cards (for example `I_PRODUCT`, `I_PURCHASEREQUISITIONITEM`).
This does not block the design; it makes clustering more effective than expected.

## Important semantic issue: disconnected backbone components

The 40 data-flow objects do **not** form one chain from the root.

- Root component: 17 objects, levels 0/1/2/3 = 1/7/7/1.
- Remaining 23 objects form 11 separate data-flow components of size 2–3, entered
  through association edges from backbone objects.
- Examples: `I_PRODUCT → MARA`, `I_COMPANYCODE → T001 → TKA02`,
  `I_USERCONTACTCARD → USR21`.

This affects two requirements:

1. “Level 0 … Level N” cannot be a single root-relative numbering for all 40
   backbone objects.
2. “Database tables in the last layer” can still be enforced with ELK layer
   constraints, but not every table is at the same data-flow distance from the
   root.

Recommended interpretation for implementation:

- Keep all 40 data-flow objects as cards and draw all 30 data-flow edges.
- Compute a **component-local backbone level** as the shortest data-flow distance
  from a node with no incoming data-flow edge. Root component is 0..3; other
  components have local levels 0..1/2.
- Enforce root `FIRST` and database tables `LAST` with ELK layer constraints, so
  every lineage ends in a source-table lane.
- Label the lanes as backbone levels; document that association-entered
  components have their own local level zero.

Alternative: show only the root’s data-flow chain as the main backbone and place
other data-flow components in separate “association lineage” lanes. This is more
faithful to a single root-relative hierarchy but adds another layout partition
and is more UI work.

This decision is needed before Phase 3.

## Feasibility by workstream

### 1. Pure view pipeline — feasible, low risk

`classify`, `filter`, `mergeParallel`, and `clusterPrivate` can be pure
TypeScript modules with deterministic tests. They depend only on the existing
`DependencyGraph` and view state.

Risks are semantic, not technical: reachability after removal, diamonds, cycles,
and expansion rules need explicit definitions and tests. The brief already
requires those tests.

### 2. ELK layout — feasible, medium risk

`elkjs@0.12.1` is available from npm. The package includes:

- `lib/elk-api.js` / `lib/elk-api.d.ts`;
- `lib/elk-worker.min.js` (about 1.6 MB);
- `lib/elk.bundled.js` (about 1.6 MB).

Vite 8 can load the worker with a `?url` import and `new ELK({ workerUrl })`, or
with a small custom worker. The exact worker setup must be verified after
installing the package.

ELK layout is asynchronous. The current synchronous `buildFlow` API and
`useMemo` call must be replaced with an effect/worker state machine. The existing
`graph-layout.test.ts` will need to move to pure conversion tests and an injected
layout adapter, with ELK itself exercised in Node for geometry tests.

Bundle impact is acceptable if the worker is lazy-loaded; it should not be
included in the initial UI chunk.

### 3. Edge routing and ports — feasible, medium risk

ELK returns edge sections with start/end points and bend points. A custom edge
can draw those points as a polyline or rounded orthogonal path and keep the
existing hover hit area, arrow, label, and selection behavior.

Left/right ports need a deterministic mapping from view edge ID to ELK port ID.
The current per-edge handle distribution can be retained as the source of that
mapping, but handles must move to the left/right sides.

Parallel edges are already merged in the view model, so most port contention
disappears. The remaining distinct edges need distinct ports.

### 4. Real dimensions — feasible, medium risk

React Flow exposes `measured.width`/`measured.height` and `useNodesInitialized`.
The practical approach:

1. estimate card height from data before the first layout;
2. run layout;
3. measure rendered cards;
4. re-layout only if a height differs by a threshold (for example 12 px);
5. guard with a layout generation counter and a maximum re-layout count.

Chips and clusters have computed fixed sizes and need no measurement.

The current measured height range (85–148 px) means an estimate based on content
is necessary. A single fixed 108 px height is not acceptable.

### 5. Chips and clusters — feasible, medium effort

The data supports 11 clusters and 154 chips. A cluster can be a custom React
Flow node containing a header and a deterministic chip grid. The cluster is one
ELK node; the individual parent-to-target edges are implied by membership and
shown through chip selection/hover and the details panel.

Open implementation detail: whether a cluster is collapsed by default. Keeping
clusters expanded preserves “many small objects stay visible”; collapsing all by
default hides data behind counts. Recommendation: expanded by default, with a
collapse control on the header.

### 6. Modes, expand/remove, focus, pins — feasible, higher effort

- `all` / `used` / `firstLevel` filtering is straightforward once the pipeline
  exists.
- Expand/collapse/remove/restore need a well-defined reachability function and
  tests.
- Focus/trace highlighting is a styling layer and should not trigger layout.
- Pins are the highest-risk interaction: dragging a node invalidates ELK routes.
  A reasonable first implementation is to keep pins as position overrides and
  re-run ELK on “Re-layout all”; re-routing only affected edges after a drag can
  be a follow-up if it becomes disproportionate.

### 7. Re-root and multi-root — feasible, medium effort

`POST /api/analyze` already supports a new root. “Make root” replaces the
current graph; “Add as another root” merges nodes/edges by ID and keeps a
`roots: string[]` view state. Backend limits and truncation messages can be
reused.

The existing `DependencyGraph` has a single `rootId`; multi-root should be a
frontend view-state concern, not a shared-model change, unless the UI needs to
persist multiple roots. This keeps the backend contract stable.

### 8. Export — feasible, low/medium risk

Save HTML must become asynchronous or reuse the last successful layout. The
existing `html-to-image` path and inventory tables can remain. Full-graph bounds
must include clusters/chips and real card heights.

## Recommended implementation order

1. **Phase 2:** pure pipeline and fixture tests. No UI change.
2. **Phase 3:** ELK conversion, worker, left/right ports, remove Dagre/grid.
   Backbone cards only first.
3. **Phase 4:** chips/clusters, ELK section paths, halos, legend, merged-edge
   badges, level lanes.
4. **Phase 5:** modes, expand/collapse/remove/restore, focus/trace, pins,
   viewport anchoring.
5. **Phase 6:** re-root / multi-root.
6. **Phase 7:** full validation, before/after, completion report.

This matches the updated brief’s phase order. Phase 3 should not begin until the
backbone-level interpretation is confirmed.

## Validation strategy

- Save the cache-only depth-3 `AnalyzeResult` as a frontend test fixture.
- Unit-test pure stages against the fixture and small synthetic graphs.
- Test ELK geometry in Node without a browser worker; test the worker adapter
  separately.
- Assert no overlapping node/cluster bounding boxes for representative acyclic
  fixtures.
- Assert every visible relationship is represented directly, in a merged edge,
  or inside a cluster.
- Run `npm test`, `npm run typecheck`, and `npm run build`.
- Use the current depth-3 export as the before image and compare at the same
  scale after implementation.

Current before image: `3904 × 3736` px, 200 cards / 255 edges.

## Decisions needed before Phase 2/3

1. **Backbone levels for disconnected components.** Recommended: component-local
   data-flow levels plus root `FIRST` / tables `LAST` constraints.
2. **Default association mode.** Recommended: `all`, with clusters and chips, so
   nothing is hidden by default. `firstLevel` remains the quick focus mode.
3. **Cluster default state.** Recommended: expanded, collapsible header.
4. **Pins scope.** Recommended: implement pins after core layout/modes; if edge
   re-routing after drag is expensive, defer it and document.
5. **Multi-root timing.** Recommended: keep it in Phase 6 after the single-root
   layout is stable.

## Commands run

```text
npm ls @xyflow/react elkjs @dagrejs/dagre vite --depth=0
npm view elkjs version
npm pack elkjs --dry-run --json
cache-only POST /api/analyze for ZC_PurReqItemCube, maxDepth 3
```

No SAP calls were made.
