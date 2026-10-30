# Phase 5 — modes, on-demand visibility, focus/trace, pins, and viewport stability

Date: 29 October 2026

Governing brief: `tasks/005/cds-visualiser-layout-redesign-task-updated.md`

## View state

`App` now owns one `ViewState` object:

```ts
interface ViewState {
  associationMode: "all" | "used" | "firstLevel";
  expanded: ReadonlySet<string>;
  removed: ReadonlySet<string>;
  roots: readonly string[];
  pinned: Readonly<Record<string, { x: number; y: number }>>;
  collapsedClusters: ReadonlySet<string>;
  selectedNodeId?: string | null;
  selectedEdgeId?: string | null;
  traceNodeId?: string | null;
}
```

The existing association checkbox was replaced by an association-mode selector.
The default is `all`.

## Implemented interactions

- **Modes**
  - `all`: all associations.
  - `used`: uses the existing per-view `usedInProjection` flag.
  - `firstLevel`: root plus direct dependencies; deeper objects appear only
    after expansion.
- **Expand / collapse**
  - Expand one level adds the object to `expanded`.
  - Expand all below adds the whole loaded descendant set.
  - Collapse removes the object from `expanded`; descendants disappear when no
    other expanded path reaches them.
- **Remove / restore**
  - Remove hides an object and unreachable descendants.
  - Restore last removed undoes the most recent removal.
  - Reset view clears expansion, removals, collapsed clusters, pins, and trace.
- **Cluster collapse**
  - The cluster header has a chevron toggle.
  - Collapsed clusters are header-only ELK nodes and re-layout on toggle.
- **Focus**
  - Selecting an object computes transitive upstream (dependencies) and
    downstream (dependents) sets.
  - Upstream/downstream/selected nodes are coloured by role; unrelated nodes and
    edges fade.
  - Focus is a styling layer and does not trigger a re-layout.
- **Trace path**
  - `Trace path` highlights the shortest root-to-object data-flow path.
  - Association shortcuts are ignored.
  - Traced nodes and edges get a stronger outline; other elements fade.
- **Pins**
  - Cards are draggable. Dragging stores a session-only pin.
  - Pins are applied after ELK; affected edges are re-routed with a simple cubic
    path from the pinned node to its neighbour.
  - `Re-layout all` clears pins.
- **Unloaded dependencies**
  - Expanding an object with missing dependencies shows a clear message naming
    the unloaded objects and asks for a deeper analysis or SAP load.
  - No backend call is made from the view in this phase; this is the explicit
    “not loaded” path allowed by the brief.

## Viewport stability

- GraphCanvas is not remounted when mode, expansion, removal, cluster collapse,
  or pin state changes.
- After relayout, the selected object is kept visible by centering it at the
  current zoom. If nothing is selected, the view fits the graph.
- Measured-height re-layout waits until the viewport update has been applied, so
  the height correction does not immediately undo the viewport change.
- Stale layout results are still ignored through the request sequence number.

## Mode counts on the cached fixture

| Mode / action | Nodes | Edges |
| --- | ---: | ---: |
| `all` clustered view | 57 | 78 |
| `used` clustered view | 57 | 77 |
| `firstLevel` pure view model | 17 | 28 |
| `firstLevel` clustered presentation | 14 | 18 |
| `firstLevel` + expand one object | 23 | 35 |
| `firstLevel` + expand all below | 35 | 50 |

The `used` mode barely changes the reference graph because 222 of 225
associations are flagged used by the per-view flag. The UI tooltip states that
this is not yet root-relative usage.

## Validation

Commands:

- `npm test` — backend 104 passed, frontend 35 passed.
- `npm run typecheck` — backend, frontend, shared passed.
- `npm run build` — passed.
  - Main bundle: 473.93 kB (gzip 149.11 kB).
  - ELK worker: 1,631.86 kB, emitted separately.

Browser checks:

- `all` restored to 40 cards, 6 shared chips, 11 clusters, 78 edges.
- `used` produced 57 nodes / 77 edges.
- `firstLevel` produced 14 nodes / 18 edges.
- Expand one level increased to 23 nodes / 35 edges.
- Expand all below increased to 35 nodes / 50 edges.
- Remove/restore worked; Reset view returned to the default 57/78 view.
- Cluster collapse reduced a cluster to a 50 px header and re-laid out the graph.
- Trace path highlighted 2 nodes and 1 edge and faded 21 nodes.
- Focus highlighted selected/upstream/downstream nodes and faded the rest.
- No console warnings or layout errors after a fresh reload.
- Save HTML from a `firstLevel` expanded view produced a 1.25 MB report with a
  3442 × 4100 PNG.

## Known limitations

- Viewport anchoring is implemented as “keep the selected object visible by
  centering it,” not as exact pixel preservation of its previous screen position.
  Exact anchoring can be tightened later.
- Pin dragging was verified through the pure pin/reroute test; the desktop
  automation harness could not synthesize a React Flow drag reliably.
- `used` is still based on the per-view flag, not root-relative path usage.
- Level labels and root join numbering are still not rendered. The shared model
  does not expose declaration order for root joins.
- Expanding unloaded dependencies shows a clear message instead of calling the
  backend; loading them is part of the re-root/multi-root work.
- Make root / add root, backend expansion, and multi-root merging remain Phase 6.

## Next

Phase 6: re-root and multi-root analysis, merge by object ID, loaded-depth limit
messaging, and backend-backed expansion.
