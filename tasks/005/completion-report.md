# Task 005 completion report — CDS dependency graph redesign

Date: 30 October 2026

Governing brief: `tasks/005/cds-visualiser-layout-redesign-task-updated.md`

## Outcome

The CDS dependency view now uses an ELK-backed data-flow backbone with compact
association chips, private association clusters, merged parallel edges, on-demand
visibility, focus/trace, session pins, and re-root/multi-root analysis.

The large cached fixture is readable at overview zoom without hiding
relationships by default.

## Final pipeline

```
DependencyGraph
  classify
  filter (mode, expanded, removed)
  mergeParallel
  clusterPrivate
  buildElkGraph (ports, constraints, measured heights, pins)
  ELK layered layout in a web worker
  toReactFlow (ELK sections, chips, clusters, merged-edge metadata)
```

## Final ELK configuration

- `elk.algorithm`: `layered`
- `elk.direction`: `RIGHT`
- `elk.edgeRouting`: `ORTHOGONAL`
- `elk.padding`: `[top=24,left=24,bottom=24,right=24]`
- `elk.spacing.nodeNode`: `40`
- `elk.layered.spacing.nodeNodeBetweenLayers`: `100`
- `elk.layered.crossingMinimization.strategy`: `LAYER_SWEEP`
- `elk.layered.considerModelOrder.strategy`: `PREFER_NODES`
- `elk.layered.mergeEdges`: `false`
- `elk.layered.nodePlacement.strategy`: `BRANDES_KOEPF`
- `elk.portConstraints`: `FIXED_SIDE`
- Root nodes: `FIRST` only when they have no incoming visible edge
- Database tables: `LAST`

### Trade-off

The ELK spike compared:

- all visible presentation edges in ELK
- only data-flow/cluster edges in ELK, with association-card edges drawn later

All-edges won:

| | All edges | Deferred curves |
|---|---:|---:|
| Layers | 11 | 20 |
| Tables last | yes | no |
| Curves crossing cards | 0 | 15 |

The all-edge variant has more bends but keeps the table lane and avoids curves
through cards. Association edges are still drawn lighter/dashed.

## Node sizes

- Cards use a documented estimate before first render.
- After render, actual card content heights are measured from the DOM.
- Re-layout runs only when a height differs by more than 12 px.
- Maximum measured re-layouts: 2.
- Chips are 168 × 28.
- Clusters use the deterministic Phase 2 grid formula.
- Collapsed clusters use header-only height.

## Edge routing

- ELK sections and bend points are used directly.
- Edges render beneath opaque cards.
- A background-coloured halo sits under each line.
- Labels and ON conditions appear on hover/selection.
- Merged edges show a count badge near the target end.
- Association and unused edges are lighter/dashed.
- A legend is rendered in the canvas.

## Behaviour on the large fixture

Cached `ZC_PurReqItemCube` depth-3 graph:

| Metric | Result |
|---|---:|
| Presentation nodes | 57 |
| Backbone cards | 40 |
| Shared chips | 6 |
| Clusters | 11 |
| Chips inside clusters | 154 |
| Visible edges | 78 |
| Merged-edge badges | 15 |
| Node overlaps | 0 |
| Edge samples through non-endpoint nodes | 0 |
| Graph size | 2696 × 4391 px |

### Modes

| Mode / action | Nodes | Edges |
|---|---:|---:|
| `all` | 57 | 78 |
| `used` | 57 | 77 |
| `firstLevel` pure view model | 17 | 28 |
| `firstLevel` clustered | 14 | 18 |
| `firstLevel` + expand one | 23 | 35 |
| `firstLevel` + expand all below | 35 | 50 |

`used` uses the existing per-view `usedInProjection` flag. In the reference graph
222 of 225 associations are flagged used, so the mode barely changes the view.
The UI tooltip states this limitation.

### Interactions

- Expand one level, expand all below, collapse.
- Remove from view, restore last removed, reset view.
- Collapse/expand association clusters.
- Focus: upstream/downstream transitive highlighting without re-layout.
- Trace path: shortest root-to-object data-flow path.
- Session-only pins with post-drag edge re-routing.
- Make root and add as another root.
- Multi-root graph merge by stable object ID.
- Depth-cap and object-limit messages.

## Validation

Commands run:

- `npm test` — backend **104 passed**, frontend **40 passed**
- `npm run typecheck` — backend, frontend, shared passed
- `npm run build` — passed
  - main bundle **477.32 kB** (gzip 150.12 kB)
  - ELK worker **1,631.86 kB**, emitted separately

Browser validation:

- Initial `all` view: 57 nodes / 78 edges.
- Add root `I_PURCHASEREQUISITIONITEM`: 2 roots, 74 nodes / 117 edges.
- Make root `ZI_MM_USERORGUNITDEDUP`: 1 root, 1 node in cache-only mode.
- Depth-1 analysis: 49 nodes / 63 edges with:
  - `169 dependencies were not expanded at the depth cap (1).`
- Save HTML: **1.87 MB** HTML with a **2856 × 4895** PNG.
- No node overlaps and no sampled edge passes through a non-endpoint node.

## `@abapify/acds` 0.4.27

Three backend tests were updated for the parser upgrade. No parser or
application implementation code was changed.

- Named-argument projections now parse successfully.
- The real `ZC_PurReqItemCube` fixture has no parser errors.
- Dependency traversal and genuine resolution diagnostics remain covered.

Report: `tasks/005/abapify-version-update-report.md`

Remaining upstream warning: Chevrotain reports that the
`NamespacedIdentifier` custom token pattern should specify `<line_breaks>`. It is
non-fatal and comes from `@abapify/acds`.

## Before / after

Before:

- 200 card nodes / 255 edges.
- Dagre followed by custom depth-grid coordinate overrides.
- Fixed 240 × 108 node assumptions.
- Association-only targets rendered as full cards.
- Large graph dominated by association fans.

After:

- 57 presentation nodes / 78 edges.
- ELK is the effective layout engine.
- Association-only targets are chips or clusters.
- Parallel edges are merged with count badges.
- Data-flow backbone stays visible and traceable.
- Table lane is preserved on the right.
- Measured card heights drive the final layout.

## Known limitations and follow-ups

- `used` mode is still based on the per-view flag, not root-relative path usage.
- Viewport stability keeps the selected object visible by centering it; it does
  not preserve the exact previous pixel position.
- Pin dragging is covered by pure pin/reroute tests; the desktop automation
  harness could not reliably synthesize a React Flow drag.
- Level labels and root join numbering are not rendered. The shared model does
  not expose declaration order for root joins.
- Unloaded dependency expansion shows a clear message but does not inline-fetch
  from the backend.
- Multi-root tracing selects one shortest path from any current root; it does
  not show simultaneous paths from every root.
- Save HTML re-runs the layout pipeline rather than reusing the last canvas
  layout. It awaits the same pipeline, so the output matches the view.
- The upstream Chevrotain lexer warning remains.

## Files of interest

- `packages/frontend/src/view-model/` — pure classification, filtering, merging,
  clustering, interactions, graph merge.
- `packages/frontend/src/layout/` — ELK conversion, worker client, measurement,
  React Flow mapping, spike test.
- `packages/frontend/src/graph-layout.ts` — clustered async layout entry point.
- `packages/frontend/src/components/GraphCanvas.tsx` — worker layout, measured
  re-layout, modes, focus/trace, pins, viewport handling.
- `packages/frontend/src/components/AssociationChipNode.tsx` and
  `AssociationClusterNode.tsx` — compact association presentations.
- `packages/frontend/src/components/RelationshipEdge.tsx` — ELK paths, halos,
  conditions, count badges.
- `packages/frontend/src/App.tsx` — view state, root actions, multi-root merge,
  limit messaging.
- `tasks/005/phase-*.md` — per-phase implementation reports.
