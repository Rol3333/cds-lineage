# Task 010 — implementation report: inspector, resizable layout, interactive export

**Date:** 4 November 2026
**Predecessor documents:** `task-010-cds-visualizer-inspector-and-export.md` (brief),
`task-010-cds-visualizer-analysis.md` (technical analysis).

## What was built

1. **ContentPanel inspector with three tabs** — Interface (default),
   Implementation, Source.
2. **Resizable graph/inspector split** — draggable, keyboard-accessible
   splitter with collapse/restore and reset.
3. **Simplified canvas** — the separate association-list boxes/chips
   ("Associations of X (N)") are removed; association targets are first-class
   nodes with direct association edges.
4. **Interactive HTML export** — standalone, offline SVG viewer with
   pan/zoom, selection and an embedded inspector.
5. **JSON graph export** — versioned, lossless payload with layout and
   sources; also downloadable from inside the exported HTML.

The PNG exports (**Save graph** / **Save all**) remain as the fallback the
brief allows.

---

## 1. ContentPanel: Interface / Implementation / Source

`packages/frontend/src/components/ContentPanel.tsx` (rewritten):

- **Props** expanded from `objectName` to `{ objectName, node, graph,
  selectedEdge, onSelectNode, onSelectEdge, onCollapse }`. `App.tsx` passes
  the selected `DependencyNode`, the whole graph, and the selected merged
  association edge.
- **Interface tab (default)** — elements table (name, key 🔑, type,
  expression, field/localized/virtual/not-null/redirected tags) and the
  association list (alias, target, cardinality, composition/unused tags,
  expandable ON condition). Filter inputs appear for lists longer than 8
  entries. Association targets that exist in the current graph are clickable
  and navigate the inspector to that object; each row has an "⤳ edge" action
  that highlights the corresponding canvas edge (reuses the existing
  `selectedEdgeId` state, which matches merged-edge members).
- **Implementation tab** — main FROM source, explicit JOINs (type, alias, ON
  condition, decomposed predicates), set operations, and association
  declarations in a **separate section** labelled "Associations are
  relationship declarations, not executed JOINs." WHERE / GROUP BY / HAVING /
  parameters render an explicit *"Not captured by the current analysis
  pipeline"* state — nothing is invented (the stored parser result does not
  contain these clauses; see the analysis, section 3).
- **Source tab** — the Task 008 source view unchanged (line-number gutter,
  5 000-line fallback, `⟳ Reload`). The module-level promise cache prevents
  refetching on tab switches or re-selections.
- **Association edge selection** — selecting an association edge in the
  canvas switches the inspector to the Interface tab and shows a highlighted
  association card (owner → target, cardinality, ON condition; for merged
  edges with several members, all members are listed). "Go to target"
  navigates to the target object when it is loaded.
- Element **annotations** are not captured by the extractor and are therefore
  not shown (deferred limitation, documented in the analysis).

## 2. Resizable layout

- New [`Splitter.tsx`](../../packages/frontend/src/components/Splitter.tsx):
  pointer-drag resizing, `role="separator"` with ARIA value semantics,
  Arrow-key resizing (±2 %), double-click reset, clamped 15 %–60 %.
- `App.tsx` keeps `contentRatio` (persisted in `localStorage` key
  `cds-visualiser.content-ratio`) and `contentCollapsed` state; the split is
  applied through the `--content-flex` CSS variable on `.main-split`.
- **Collapse/restore**: a `❯` button in the inspector header collapses the
  panel; a vertical "◀ Inspector" restore button appears in its place.
- Default split is 1/3 (33.33 %); minimum inspector width 280 px is kept in
  CSS; the graph pane keeps `flex: 1; min-width: 0`.
- React Flow reflows with the container (ResizeObserver); no ELK change was
  needed, matching the analysis prediction.

## 3. Canvas simplification

- [`view-model/flatten.ts`](../../packages/frontend/src/view-model/flatten.ts)
  (new) replaces `cluster-private.ts`: the presentation graph now keeps
  **every visible object as a card** and every merged relationship as a
  direct edge — no chips, no clusters, no hidden nodes, no cluster edges.
- Removed: `AssociationChipNode.tsx`, `AssociationClusterNode.tsx`,
  `toggleCluster`, the `collapsedClusters` view-state field, chip/cluster
  branches in `to-elk-graph.ts` / `to-react-flow.ts`, and all cluster/chip
  CSS.
- `MergedEdge` keeps `members`/`memberIds`, so multiple associations between
  the same pair remain individually identifiable (Details tab and inspector
  list every member).
- Association edges keep their visual convention (dashed violet, unused
  variant dotted grey); data-flow edges are unchanged.
- **Layout consequence** (accepted, per the analysis): association targets
  are now regular ELK nodes, so association-heavy graphs lay out wider/deeper
  than with the cluster boxes. The ELK *configuration* is untouched.

## 4. Exports

### JSON (`packages/frontend/src/export-json.ts`)

- `ExportedGraph` payload: `schemaVersion: 1`, `kind:
  "cds-visualiser-graph"`, `exportedAt`, `systemKey?`, `fixtureMode?`,
  `cache?`, `graph` (full semantic model), `layout` (node boxes from the
  live ELK layout, reported by the new `GraphCanvas.onNodesLaidOut`
  callback), and `sources` (stored CDS source per object — cached reads plus
  best-effort local-repository fetches for loaded CDS nodes).
- `serializeExport` escapes `<`, `>`, `&`, U+2028/U+2029 so the payload can
  never break out of a `<script>` context.
- Header action **JSON** downloads `<root>-graph.json`.

### Interactive HTML (`packages/frontend/src/export-interactive-html.ts`)

- Header action **Export HTML** downloads `<root>-interactive.html`.
- The file embeds the serialized payload in
  `<script type="application/json" id="export-data">` and a **standalone
  viewer** (~350 lines of dependency-free ES5-compatible JavaScript):
  - renders nodes as SVG cards and edges as bezier paths at the exported
    ELK positions (same layout as the screen);
  - pan (pointer drag) and zoom (wheel, around the cursor) via `viewBox`;
  - click a node → inspector with **Interface / Implementation / Source**
    tabs rendered from the embedded data (same graceful "not captured"
    states as the app);
  - click an edge → relationship details (owner, target, kind, cardinality,
    ON condition, predicates);
  - **Download JSON** button re-exports the embedded payload;
  - header shows root object, depth, system key, fixture badge, counts and
    export timestamp.
- All dynamic text is inserted via `textContent`/`createTextNode` — CDS
  source and labels can never become markup. No remote scripts, fonts or
  network access (the only `http://` strings are the W3C SVG namespace
  identifiers, verified by test).

## 5. Tests

- New `src/export-json.test.ts` (4 tests): versioned payload build, safe
  serialization (no `</script>` breakout, U+2028/2029 escaped, Unicode and
  special characters round-trip), embedded-payload integrity in the exported
  HTML (parses back, no remote resources, no `src=`), header escaping.
- Updated for the flat canvas: `view-model.test.ts` (`flattenGraph`
  pass-through semantics, fixture assertions now "every reachable object is a
  card with direct edges"), `interactions.test.ts` (cluster toggle removed),
  `graph-layout.test.ts` (association targets are first-class cards with
  direct edges; no `cluster:`/`chip:` pseudo-nodes), `elk-spike.test.ts`
  (rewritten as a flat-layout sanity test: one box per object, no overlaps,
  all edges routed, root in the first layer).

## 6. Verification

- `npm run typecheck` — clean (backend, frontend, shared).
- `npm run build` — clean (vite production build; the >500 kB chunk warning
  is pre-existing, from the ELK worker bundle).
- Frontend tests **42 / 42**; backend tests untouched (**118 / 118** from
  Task 009 — no backend changes in this task).
- Not manually smoke-tested in a live browser in this session; the automated
  suite covers the view-model, layout and export invariants, and the manual
  `ZC_PURREQITEMCUBE` smoke test from the acceptance list remains to be done
  by the user (noted as the one open acceptance item).

## 7. Acceptance criteria status

| Criterion | Status |
| --- | --- |
| Task 008 source display continues to work | ✅ (Source tab, same endpoint/cache) |
| Interface / Implementation / Source tabs | ✅ |
| Interface shows elements + associations from stored metadata | ✅ |
| Implementation shows FROM/JOIN, associations kept distinct | ✅ |
| Missing metadata handled gracefully, not invented | ✅ (explicit "not captured" states) |
| Splitter, default 2/3–1/3, collapse/restore, reset | ✅ |
| Graph resizes after splitter movement | ✅ (React Flow ResizeObserver) |
| Association-list box removed from canvas | ✅ |
| Association edges and data preserved | ✅ (direct edges, merged members kept) |
| Association edge/list selection exposes details in inspector | ✅ |
| Interactive standalone HTML export, SVG, offline | ✅ |
| Pan/zoom/selection in exported HTML | ✅ |
| Separate JSON export with semantic data | ✅ |
| HTML embeds data + offers JSON download | ✅ |
| Unicode/multiline/special characters safe | ✅ (tested) |
| Manual smoke test with `ZC_PURREQITEMCUBE` | ⬜ left for the user (live browser) |

## 8. Deferred limitations

- Element annotations and WHERE/GROUP BY/HAVING/parameters are not captured
  by the current parser pipeline and are shown as explicit gaps (parser
  enhancement is a separate task, per the brief's out-of-scope list).
- The exported SVG viewer is a faithful but simplified rendering (no minimap,
  no ELK re-layout, fixed bezier edges); interactivity (pan/zoom/select/
  inspect/JSON download) is fully functional offline.
- `collapsedClusters` view-state field and `toggleCluster` were removed
  together with the cluster UI; no behaviour depended on them after the
  canvas simplification.

## 9. Files

| Area | Files |
| --- | --- |
| New | `view-model/flatten.ts`, `components/Splitter.tsx`, `export-json.ts`, `export-interactive-html.ts`, `export-json.test.ts` |
| Rewritten | `components/ContentPanel.tsx`, `layout/to-elk-graph.ts`, `layout/to-react-flow.ts`, `layout/elk-spike.test.ts` |
| Modified | `App.tsx`, `GraphCanvas.tsx`, `MainPanel.tsx`, `DetailsPanel.tsx`, `GraphActionsContext.tsx`, `graph-layout.ts`, `view-model/types.ts`, `view-model/interactions.ts`, `view-model/index.ts`, `index.css`, `view-model/interactions.test.ts`, `view-model/view-model.test.ts`, `graph-layout.test.ts` |
| Deleted | `view-model/cluster-private.ts`, `components/AssociationChipNode.tsx`, `components/AssociationClusterNode.tsx` |
| Dependencies added | **None** |
