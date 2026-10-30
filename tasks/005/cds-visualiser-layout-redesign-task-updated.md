# Task: Redesign the CDS dependency graph view (data-flow backbone, association modes, on-demand expansion, ELK layout)

## 0. How to use this document

This is an implementation brief for an AI coding agent working in the
`Rol3333/cds-lineage` repository (npm workspaces: `packages/shared`,
`packages/backend`, `packages/frontend`).

- It **extends** `abapify-elkjs-graph-layout-task.md`. That document's inspection
  steps, node-dimension handling, ELK-to-React-Flow edge routing, and test
  requirements still apply. Where the two conflict, **this document wins**.
- It was written from the README, `packages/backend/src/parser/extract-sources.ts`,
  and an exported graph for `ZC_PURREQITEMCUBE`. The frontend source was **not**
  inspected when this was written. Verify every file name, type, and option name
  against the checked-out branch and the installed package versions before
  relying on it. If something here contradicts the code, report it and adapt;
  do not force the code to match this text.
- Work in the phases in section 11. Stop and report after each phase.

## 1. Problem and evidence

The current view is unreadable: cards overlap, join paths are hidden behind
cards and other edges, and it is impossible to see which tables a join connects.

Measured on the `ZC_PURREQITEMCUBE` export (max depth 3):

| Fact | Value |
| ---- | ----- |
| Objects / relationships | 200 / 255 |
| Association relationships | 225 (88%) |
| Data-flow relationships (`FROM` primary source + joins) | 30 (20 primary source, 7 left outer join, 3 inner join) |
| Objects touched by data-flow relationships | 40 |
| Objects by depth (0 / 1 / 2 / 3) | 1 / 16 / 169 / 14 |
| Objects with status "Read error" | 170 (159 of them are reached only through associations) |
| Out-degree of `I_PRODUCT` | 101 |
| Targets with in-degree greater than 1 | 30 (e.g. `I_UNITOFMEASURE` 9, `I_UNITOFMEASURETEXT` 8) |
| Parallel edges between one pair | up to 8 (`I_PRODUCT` to `I_UNITOFMEASURETEXT`) |
| Relationships flagged "used" | 222 of 225 associations |

Root cause: association edges (navigation metadata) are drawn with the same
visual weight as data-flow edges (the real lineage), and each association target
is a full-size card. A layered layout of that produces one very wide row of
about 170 cards plus a wall of edges. Changing the layout engine alone cannot
fix this.

Error and diagnostic messages are **out of scope** for this task; do not spend
effort on how they are displayed beyond making sure they do not break layout.

## 2. Goals

1. Join and `FROM` paths are traceable end to end: a user can follow a line from
   a view to the exact table it joins, without it hiding behind cards or other
   lines.
2. The full dependency chain from the root to the source tables is visible, with
   levels clearly identifiable. Selecting any object highlights all of its
   upstream and downstream levels.
3. Many small objects stay visible: association targets are drawn compactly and
   grouped, not as full cards spread across the canvas.
4. Tables and views can be arranged: automatic layout by default, manual drag
   with persisted positions, and a re-layout action.
5. The user controls how much is shown (association modes, section 5) and can
   add and remove objects interactively.

## 3. Non-goals

- Changing SAP connectivity, repository caching, CDS parsing, or lineage
  semantics. (One exception: section 5.2 describes a dependency on parser
  capabilities; do not implement parser changes in this task.)
- Replacing React Flow or rewriting the whole UI.
- Persisting layouts or manual positions across sessions. The graph is generated at
  runtime; saving visualisations is a separate, larger piece of work (see section 5.1).
- Adding a second graph-layout library without a documented, tested reason.
- Hiding data silently. Anything not drawn must be discoverable (count badge,
  collapsed group, mode toggle).

## 4. Design decisions

### 4.1 ELK.js stays the layout engine

Use `elkjs` with the `layered` algorithm for the backbone layout. It supports
layering constraints, ports, orthogonal edge routing, crossing minimisation, and
partitioning, which is what this graph needs. It is **not** sufficient by
itself; the changes below are what fix the readability, and they happen before
ELK is called.

Known limits to design around:

- ELK is not incremental: adding or removing a node recomputes positions.
  Section 8.4 describes how to keep the view stable.
- Large flat fans (one node with 100 targets) lay out poorly in any layered
  algorithm. Section 4.4 removes the fans before layout.
- Orthogonal routing with many edges produces many bends. Keeping the visible
  edge count small (section 4.2) is the real mitigation.
- Run ELK in a web worker so layout never blocks the UI. Verify the worker setup
  that the installed `elkjs` version and Vite support.

### 4.2 Two edge classes with different visual weight

Classify every relationship once, in a single pure function:

- **`dataflow`**: primary `FROM` source, `inner join`, `left outer join`, and any
  other join or set-operation source. These form the **backbone**.
- **`association`**: declared associations and compositions.

Backbone edges are always drawn as full, prominent lines. Association edges are
secondary: thinner, lighter, dashed, and subject to the modes in section 5.

Do not change the stored relationship data or its direction. Classification is a
derived property used only by the view layer. Prefer deriving it from existing
relationship metadata (relationship kind) rather than from display strings. If
the kind is only available as a formatted label, add a small mapping function
with tests, and document it.

### 4.3 Three node presentations

| Presentation | Used for | Approximate size |
| ------------ | -------- | ---------------- |
| **Card** | Root, and every object that is part of a backbone edge (views, tables) | existing card, real measured height |
| **Chip** | Association-only targets | name only, about 168 x 28 px, one line, ellipsis plus tooltip |
| **Cluster** | A group of chips that belong to one parent | header "Associations of X (n)" plus a chip grid |

Chips keep the many small objects visible at overview zoom and cut their
footprint to a fraction of a card.

### 4.4 Cluster private association targets (the key change)

For each parent view `P`, the association targets that are reached **only** from
`P` (among currently visible edges) are placed in a single cluster attached to
`P`:

- The cluster is **one node** in the ELK graph with a fixed computed size.
  `P` has a single edge to the cluster (or none if the cluster is drawn as part
  of `P`'s card); the individual `P` to target edges are implied by membership
  and are shown on hover/selection of a chip.
- Chip positions **inside** the cluster are computed by simple deterministic
  code (sorted by name, N columns chosen so the cluster is roughly 3:2 wide, with
  a maximum column count). Do **not** use ELK for the inside of a cluster.
- Targets with more than one distinct visible parent are **not** clustered. They
  stay as standalone chips in the layered layout, with real edges, so shared
  dependencies remain visible (about 30 such objects in the reference graph).
- A cluster can be collapsed to its header showing only the count.
- Parallel relationships to the same target are covered by section 4.5.

### 4.5 Merge parallel edges

Edges with the same source, target, and class are drawn as **one** edge with a
count badge (for example "x7"). The individual aliases, cardinalities, and ON
conditions are listed in the details panel. The underlying relationships and
their IDs must remain intact in the data model; merging is a view-model step.
Do not merge edges of different classes (a join and an association between the
same pair stay separate).

### 4.6 Direction and layers

- Start with `RIGHT` (left to right): root on the left, sources on the right.
  Long CDS names and wide cards make top-to-bottom layouts very wide; left to
  right grows vertically and is easier to scroll. Make direction a single
  constant so it can be flipped; compare `DOWN` once and record the result.
- Use a layer constraint so the **root is in the first layer** and **database
  tables are in the last layer**, so every lineage visibly ends in a "source
  tables" lane. If the installed ELK version does not support this the way
  expected, report it and use partitioning instead; do not silently drop the
  requirement.
- Show level labels ("Level 0 ... Level N") as lightweight column or row
  headers derived from the backbone depth, not from association hops.

## 5. Visibility modes and interactivity

### 5.1 View state

Keep view state in one serialisable object (React state or a small store; follow
existing conventions):

```ts
type AssociationMode = "all" | "used" | "firstLevel";

interface ViewState {
  associationMode: AssociationMode;
  expanded: Set<string>;      // node IDs whose direct dependencies are revealed
  removed: Set<string>;       // node IDs the user removed from the view
  pinned: Record<string, { x: number; y: number }>; // manual positions, in memory only
  selectedNodeId?: string;
  selectedEdgeId?: string;
}
```

Pins are **session-only**: keep them in memory, do not write them to localStorage,
the repository, or the backend, and do not add a saved-layout feature. They are lost
on reload or when the root changes. Persistent layouts would need a visualisation
storage design and are a follow-up.

The visible graph is a **pure function** of
`(fullGraph, ViewState) -> VisibleGraph`. All filtering happens client-side on
the data the backend already returned, except for re-rooting (section 5.4).

### 5.2 Association modes

1. **`all`** ("crazy view"): all association relationships are eligible. Still
   uses chips, clusters, and merged parallel edges, so it must remain usable.
2. **`used`**: only associations used in the CDS output.
3. **`firstLevel`**: show the root and its **direct** dependencies only (every
   object one relationship away from the root, both data-flow and association).
   Deeper objects appear only when the user expands a specific object
   (section 5.3).

**Important caveat for `used`.** In the reference export, 222 of 225
associations are flagged "used", so this mode barely changes that graph. The
existing flag appears to describe whether a view exposes the association in its
own projection, not whether it matters to the *root's* output. A meaningful
`used` mode needs a root-relative definition: for example, an association is
relevant if the root's select list, `WHERE`, or `ON` conditions reference it
(directly or through a path such as `_Product._ProductGroup`), or the root
re-exposes it. That requires path-expression support in the parser (planned
separately as "Stage 3 paths"). For this task:

- Implement `used` using the existing flag, behind a single function
  (`isAssociationUsed(edge)`) so the definition can change later.
- State this limitation in the UI (tooltip on the mode control) and in the
  completion report.
- Do not attempt to infer root-relative usage heuristically from names.

### 5.3 Expand, collapse, remove (on-demand objects)

Per-object actions (node context menu or toolbar on selection):

- **Expand**: reveal the object's direct dependencies (one level). Repeating on a
  revealed object continues down the tree.
- **Expand all below**: reveal the whole loaded subtree under the object.
- **Collapse**: hide the object's dependencies that are not reachable by another
  visible path.
- **Remove from view**: hide the object. Descendants that are no longer
  reachable from any visible root are hidden too. Removal never deletes cached
  repository data.
- **Restore**: an undo for the last removal, plus a "reset view" action.

Rules:

- In `firstLevel` mode, expansion is how deeper objects are added.
- In `all` and `used` modes, expansion state still applies to clusters
  (collapse/expand) but does not hide backbone objects by default. Open question
  for the human (section 13): should the backbone also collapse in these modes?
- Expand and collapse change **visibility only**; they never change the
  underlying `DependencyGraph`.
- Reachability, "descendants no longer reachable", and cycle handling are pure
  functions with unit tests. Cycles must not cause infinite loops.

### 5.4 Analysing another node (re-root and multi-root)

- **Make root**: request a fresh analysis (`POST /api/analyze`) for the chosen
  object and replace the canvas.
- **Add as another root**: analyse the chosen object and **merge** its graph into
  the current one, deduplicating by object ID. Nodes keep stable IDs. The view
  state tracks multiple roots.
- The depth cap of 4 and other backend limits are unchanged and must be
  respected; show a clear message when an object is at the loaded depth limit
  instead of silently doing nothing.

### 5.5 Focus and trace

- Selecting an object highlights its transitive **upstream** (dependencies) and
  **downstream** (dependents) chains, colours or labels them by level, and fades
  everything else. This delivers "if I am checking a table, all dependency
  levels are pointed out".
- A **Trace path** action highlights one root-to-selected-object path (shortest
  backbone path first).
- Selecting an edge highlights it and its two endpoints.
- Highlighting is a styling layer over the existing graph; it must not trigger a
  re-layout.

## 6. Pipeline

Implement as small pure stages with clear input and output types, each unit
tested:

```
DependencyGraph (shared model, unchanged)
  1. classify          -> relationships tagged dataflow | association
  2. filter            -> apply ViewState (mode, expanded, removed)
  3. mergeParallel     -> view edges with count and member relationship IDs
  4. clusterPrivate    -> chips grouped into clusters; others stay standalone
  5. measure           -> node sizes (card height from data or measurement, chip fixed, cluster computed)
  6. toElkGraph        -> ELK nodes, ports, edges, layout options
  7. elk.layout        -> positions and edge sections (in a worker)
  8. toReactFlow       -> React Flow nodes/edges, bend points in edge data
  9. applyPinned       -> manual overrides, then re-route affected edges
```

Remove the existing Dagre pass and any custom depth/grid positioning that
overwrites coordinates. If another feature depends on them, report it first.

## 7. ELK configuration

Option names below are from memory of the ELK reference. **Verify each against
the installed `elkjs` version** and record the final values in the PR
description.

- `elk.algorithm`: `layered`
- `elk.direction`: `RIGHT` (see 4.6)
- `elk.edgeRouting`: `ORTHOGONAL`
- `elk.layered.spacing.nodeNodeBetweenLayers` and `elk.spacing.nodeNode`:
  start generous, then tighten against the large fixture
- `elk.layered.crossingMinimization.strategy`: default (layer sweep) first;
  evaluate alternatives
- `elk.layered.considerModelOrder.strategy`: use a stable model order so results
  are deterministic; sort inputs by ID before building the ELK graph
- `elk.layered.layering.layerConstraint` (node-level): `FIRST` for the root,
  `LAST` for database tables
- `elk.portConstraints`: `FIXED_SIDE` with explicit ports so each join edge
  attaches to a distinct, deterministic handle (see 8.1)
- `elk.layered.mergeEdges`: evaluate, but prefer explicit edge merging
  (section 4.5) so counts stay accurate
- Hierarchy: avoid compound/hierarchical ELK graphs for clusters (section 4.4).
  If a compound node is later needed, evaluate `elk.hierarchyHandling`
  separately and document its limits.

Determinism: identical input must produce identical output. Sort nodes and
edges by ID, and do not use random or time-based inputs.

## 8. Rendering and interaction details

### 8.1 Handles and ports

Inspect `DependencyNodeCard.tsx` and `RelationshipEdge.tsx`. Provide an explicit,
deterministic mapping from a relationship (or merged edge) ID to a handle/port
ID. Do not change which objects a relationship connects. Joins attach at
separate ports on the card so two joins to the same view do not share one
endpoint.

### 8.2 Edge drawing

- Use ELK edge sections and bend points as the path (a custom edge component
  where necessary). Keep the arrow direction (`from` depends on `to`).
- Draw edges **beneath** nodes; cards are opaque. Add a thin background-coloured
  halo under each line so crossings read clearly.
- Colour and dash by class and join type: primary source, left outer join, inner
  join, association (light, dashed). Provide a legend.
- Number the root's joins in declaration order if that order is available from
  the parsed data (for example "1".."7"); otherwise skip and note it.
- On hover, show the ON condition. The invisible hit area must follow the
  visible path.
- Parallel merged edges show their count badge near the target end.

### 8.3 Node sizes

Follow the ELK task document, section 3. Cards: use measured sizes (re-layout
only when a size changes by more than a threshold, with a guard against
resize/layout loops) or a documented estimate that tests cover with a tall card.
Chips and clusters have computed sizes and need no measurement.

### 8.4 Stability when adding or removing objects

ELK recomputes everything. To avoid the view jumping:

1. After each relayout, **anchor the viewport** to the object the user just
   acted on, so that object stays at the same screen position.
2. Animate node and edge transitions (short, cancellable).
3. Evaluate ELK's interactive options (`elk.layered.layering.strategy:
   INTERACTIVE`, `elk.layered.crossingMinimization.semiInteractive`) using the
   previous positions as hints. Keep them only if they measurably reduce
   movement on the fixture; otherwise keep the simple approach and say so.
4. Pinned (manually dragged) nodes keep their positions across relayouts within the
   current session; offer "Re-layout all" to clear pins. Pins are not persisted.

### 8.5 Stale results

Layout is asynchronous. Tag each layout request with a sequence number and
ignore results that arrive after a newer request. Show a light loading
indicator for layouts over a threshold (for example 300 ms). Never leave the
previous graph in a broken half-updated state if layout fails; keep the last good
layout and show a non-blocking error.

## 9. Tests

Add to the existing frontend test setup (check how `graph-layout.test.ts` runs).

Unit tests (pure stages):

- classify: primary source, inner join, left outer join, association,
  composition, unknown kinds
- filter: each association mode; expand, collapse, remove; reachability after
  removal; cycles; diamond (node reachable by two paths); empty graph
- mergeParallel: counts, member relationship IDs preserved, different classes not
  merged
- clusterPrivate: private targets clustered, shared targets standalone,
  deterministic grid, cluster size formula
- ELK mapping: node and edge IDs preserved, metadata preserved, correct
  source/target, missing or invalid endpoints do not crash, disconnected
  components, cycles, a tall card, empty input
- Geometry: bounding boxes of nodes (including clusters) do not overlap for
  representative acyclic fixtures; every visible relationship is represented
  (directly or inside a merged edge or cluster)

Fixture: save the real `ZC_PURREQITEMCUBE` `AnalyzeResult` JSON as a test
fixture (from `POST /api/analyze` or the `storage/` cache). Do not parse the HTML
export. Expected counts for that fixture are in the table in section 1 and the
appendix; assert them.

Run the repository's frontend type-check, lint, and test commands. Report
exactly which commands passed and which could not be run. Do not claim a result
you did not observe.

## 10. Visual acceptance

On the large fixture, compare before and after at the same zoom level:

1. No cards, chips, or clusters overlap or are clipped.
2. The full backbone (about 40 objects, 30 edges) is visible and traceable from
   the root to the source tables.
3. Join lines can be followed with the eye; none passes through a card.
4. `all` mode is usable (clusters, chips, merged edges), not perfect.
5. `firstLevel` mode shows only the root and level 1; expanding one object adds
   only its dependencies, and the view does not jump.
6. Remove, restore, make root, and add root work and keep stable IDs.
7. Zoom, pan, fit-to-view, selection, and details panel still work.

Do not require every object to be readable on one screen at fit-to-view. The
overview should communicate structure; zoom reveals detail.

## 11. Implementation phases

Report after each phase and wait for confirmation if anything is unexpected.

1. **Inspect.** Trace the current pipeline per the ELK task document. Write the
   findings and confirm or correct the assumptions in this brief.
2. **Pure pipeline.** `classify`, `filter` (modes, expand, collapse, remove),
   `mergeParallel`, `clusterPrivate`, with tests. No UI change yet.
3. **ELK layout.** `toElkGraph`, worker-based layout, mapping back to React Flow,
   removal of Dagre and grid overrides. Backbone only first, then chips and
   clusters.
4. **Rendering.** Card/chip/cluster components, edge paths from ELK sections,
   halos, legend, merged edge badges.
5. **Modes and interactions.** Mode control, expand/collapse/remove/restore,
   focus and trace highlighting, pinning and re-layout, viewport anchoring.
6. **Re-root and multi-root.** Backend calls, merge, limits messaging.
7. **Validation.** Full test run, large-fixture before/after, completion report.

## 12. Completion report

Report: files changed and why; final ELK options and trade-offs; how sizes are
handled; how routes are rendered; behaviour of each mode on the large fixture
(object and edge counts shown); commands run and results; before/after findings;
known limitations (including the `used` mode caveat) and follow-ups.

## 13. Open questions for the human

1. In `all` and `used` modes, should the data-flow backbone also be collapsible,
   or always fully visible? (Default assumed: always visible.)
2. Is `used` acceptable with the current per-view flag until parser path support
   lands, or should that mode wait?
3. ~~Should manual pins be saved across sessions?~~ **Decided:** session-only.
   Persisting layouts is out of scope for this task.
4. Is left-to-right acceptable as the default direction?

## Appendix: backbone (data-flow) relationships in the reference graph

30 relationships across 40 objects. Use these as test expectations.

```
E_PURCHASEREQUISITIONITEM        -> EBAN                            primary source
I_CALENDARDATE                   -> SCAL_TT_DATE                    primary source
I_COMPANYCODE                    -> T001                            primary source
I_COMPANYCODE                    -> TKA02                           left outer join
I_PRODUCT                        -> MARA                            primary source
I_PRODUCTGROUP_2                 -> T023                            primary source
I_PURCHASEORDER                  -> R_PURCHASINGDOCUMENT            primary source
I_PURCHASEREQUISITION            -> I_PURCHASEREQUISITIONITEM       primary source
I_PURCHASEREQUISITIONITEM        -> I_PURCHASEREQUISITIONITEMBASIC  primary source
I_PURCHASEREQUISITIONITEMBASIC   -> EBAN                            primary source
I_PURCHASINGDOCUMENTTYPE         -> T161                            primary source
I_PURREQNACCTASSGMT              -> I_PURREQNACCTASSGMTBASIC        primary source
I_PURREQNRELEASESTATUS           -> DD07L                           primary source
I_SUPPLIER                       -> LFA1                            primary source
I_USERCONTACTCARD                -> USR21                           primary source
ZC_PURREQITEMCUBE                -> I_PURCHASEREQUISITIONITEM       primary source
ZC_PURREQITEMCUBE                -> ZI_MM_USERORGUNITDEDUP          left outer join
ZC_PURREQITEMCUBE                -> ZI_MMPURORDINVAMTQTY            left outer join
ZC_PURREQITEMCUBE                -> ZP_MM_PR_DOC_TF                 left outer join
ZC_PURREQITEMCUBE                -> ZP_MM_PUREQ_APRDAT              left outer join
ZC_PURREQITEMCUBE                -> ZP_MM_PURREQ_CLSDAT             left outer join
ZC_PURREQITEMCUBE                -> ZP_MM_PURREQ_REGD               left outer join
ZI_MM_CMCDHDRLAST2               -> ZI_GET_LATEST_APPROVER          primary source
ZI_MMPURORDINVAMTQTY             -> I_PURCHASEORDERITEM             inner join
ZI_MMPURORDINVAMTQTY             -> ZI_MMINCOMININVOICEANDITEM      primary source
ZP_MM_PUREQ_APRDAT               -> I_ADM_LOGHIST                   inner join
ZP_MM_PUREQ_APRDAT               -> I_PURCHASEREQUISITION           primary source
ZP_MM_PUREQ_APRDAT               -> I_WORKFLOWTASKAPPLOBJECT        inner join
ZP_MM_PURREQ_CLSDAT              -> I_CHANGEDOCUMENTITEM            primary source
ZP_MM_PURREQ_REGD                -> I_CHANGEDOCUMENTITEM            primary source
```

Note: some of these edges start at objects that the export lists at depth 1 or 2
because depth counts hops through associations as well. Level labels in the UI
should use backbone depth (section 4.6), which differs from that stored depth.
