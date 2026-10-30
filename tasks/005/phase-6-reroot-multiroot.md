# Phase 6 — re-root, multi-root, graph merge, and limit messaging

Date: 30 October 2026

Governing brief: `tasks/005/cds-visualiser-layout-redesign-task-updated.md`

## Scope

Phase 6 adds the two root-changing actions:

- **Make root** — analyse the selected object and replace the canvas.
- **Add as another root** — analyse the selected object and merge its graph into
  the current graph, keeping stable object IDs.

Both actions use the existing `POST /api/analyze` endpoint and the current
analysis depth.

## Implementation

### Graph merge

Added `packages/frontend/src/view-model/merge-graphs.ts`:

- `mergeGraphs(base, incoming)`
  - deduplicates nodes and edges by stable ID
  - keeps the base `rootId`
  - prefers a freshly loaded node over an older read/parse error
  - deduplicates warnings
  - deduplicates diagnostics by category/object/message and renames colliding
    diagnostic IDs
- `mergeAnalyzeResults(base, incoming)`
  - ORs `truncated`
  - keeps the incoming `limitReached`
  - combines cache hit/miss counters

### Root actions

`App` now has:

- `handleMakeRoot(id)`
  - calls `analyzeCds({ name: id, maxDepth: analysisDepth })`
  - replaces `result`
  - resets view state, pins, removals, and selection to the new root
- `handleAddRoot(id)`
  - rejects an object that is already a root
  - analyses the object
  - merges the result into the existing graph
  - appends the new root to `viewState.roots`
  - selects the new root
- The current `analysisDepth` is remembered from the last main analysis.

`DetailsPanel` has `Make root` and `Add as another root` actions. They are
disabled while a request is running.

`MainPanel` now shows the root count in the view-status row.

### Multi-root ELK fix

A second root can already be a dependency of the primary root. ELK rejects a
`FIRST` layer constraint on a node with an incoming edge.

`buildElkGraph` now applies `FIRST` only to roots with no incoming visible edge.
This keeps the primary source root in the first layer and lets an added root be
placed by its relationship to the existing graph.

### Limit messaging

`limitMessage` now reports:

- `max-objects` truncation
- general truncation
- nodes that were not expanded at the maximum depth

Example observed on the reference graph at depth 1:

```
169 dependencies were not expanded at the depth cap (1).
```

The message appears in the Main panel’s view controls.

## Browser validation

Using the cache-only backend and the cached `ZC_PurReqItemCube` fixture:

- Initial `all` view: **57 nodes / 78 edges**.
- `Add as another root` on `I_PURCHASEREQUISITIONITEM`:
  - **2 roots**
  - **74 nodes / 117 edges**
  - no layout error
- `Make root` on `ZI_MM_USERORGUNITDEDUP`:
  - **1 root**
  - **1 node / 0 edges** in cache-only mode (the object has no loaded
    dependencies)
  - no layout error
- Depth-1 analysis:
  - **49 nodes / 63 edges**
  - limit message displayed as expected
- Returning to depth 3 restored **57 nodes / 78 edges**.

## Automated validation

- `npm test` — backend **104 passed**, frontend **40 passed**
- `npm run typecheck` — backend, frontend, shared passed
- `npm run build` — passed
  - main bundle **477.06 kB** (gzip 150.04 kB)
  - ELK worker emitted separately

## Known limitations

- Multi-root trace uses the shortest backbone path from any current root, but
  does not show multiple simultaneous root paths.
- Adding a root keeps existing pins/removals; new nodes are unpinned.
- Backend-backed expansion of unloaded dependencies is still represented by the
  clear “not loaded / depth cap” message. It is not yet an inline fetch action.
- Make root / add root use the current analysis depth; there is no per-action
  depth override.
- Level labels and root join numbering remain pending.

## Next

Phase 7: full validation, large-fixture before/after comparison, final
completion report, and cleanup of remaining visual/layout limitations.
