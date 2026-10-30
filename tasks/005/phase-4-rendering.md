# Phase 4 — clustered rendering, ELK paths, and measured re-layout

Date: 29 October 2026

Governing brief: `tasks/005/cds-visualiser-layout-redesign-task-updated.md`

## Scope

Phase 4 switched the live canvas from the temporary card-only ELK view to the
clustered presentation graph and added the rendering pieces required by the
brief.

ELK was already installed in Phase 3 (`elkjs@0.12.1`); no additional runtime
dependency was needed in this phase.

## Presentation

The live canvas now uses:

```
classify -> filter -> mergeParallel -> clusterPrivate -> buildElkGraph -> ELK -> React Flow
```

On the cached `ZC_PURREQITEMCUBE` depth-3 fixture:

| Element | Count |
| --- | ---: |
| React Flow nodes | 57 |
| Backbone cards | 40 |
| Shared association chips | 6 |
| Clusters | 11 |
| Chips inside clusters | 154 |
| Visible edges | 78 |
| Merged-edge count badges | 15 |
| Node overlaps | 0 |
| Edge samples passing through a non-endpoint node | 0 |

The clustered graph is about **2696 × 4391 px** after measured-height re-layout.

## Rendering changes

- `AssociationChipNode`
  - 168 × 28 compact chip for shared association-only targets.
  - Ellipsis and tooltip; click selects the underlying object.
- `AssociationClusterNode`
  - Header `Associations of <parent> (n)` plus a deterministic chip grid.
  - Uses the Phase 2 cluster dimensions; ELK sees the cluster as one node.
  - Cluster chips are clickable and select the underlying object.
- `GraphActionsContext`
  - Keeps selection callbacks out of node data and gives both chip and cluster
    components access to graph actions.
- `GraphLegend`
  - Primary source, join, association, unused, and merged-edge badge.
- `RelationshipEdge`
  - Draws ELK sections directly.
  - Adds a background-coloured halo under each line.
  - Shows the relationship label and ON condition on hover/selection.
  - Shows merged count badges near the target end.
- `DetailsPanel`
  - Understands merged edges and lists member aliases, cardinalities, join
    types, conditions, and target objects.
  - Cluster edges display `Associations (n)` instead of a non-existent node.
- `GraphCanvas`
  - Uses `card`, `chip`, and `cluster` node types.
  - No longer remounts when the association toggle changes; a DOM probe stayed
    mounted across an off/on toggle.
  - Fits the view after each successful layout.

## Measured-height re-layout

The first layout uses `estimateCardHeight`. After React Flow renders, the canvas
reads the actual `.node-card` heights from the DOM and compares them with the
declared node heights.

- Re-layout threshold: **12 px**
- Maximum measured re-layouts per graph/view change: **2**
- Stale results are ignored through a layout request sequence number.
- If layout fails, the last good graph remains visible and a non-blocking error
  is shown.

On the reference fixture all 40 card wrappers now match their rendered card
content height (maximum delta **0 px**).

## Export

`Save HTML` still awaits the same asynchronous pipeline, now with the clustered
presentation. Verified on the depth-3 fixture:

- HTML size: **1.88 MB**
- Embedded PNG: **2856 × 4895**
- The image includes cards, chips, clusters, and the real measured card heights.

## Validation

Commands:

- `npm test` — backend 104 passed, frontend 28 passed.
- `npm run typecheck` — backend, frontend, shared passed.
- `npm run build` — passed.
  - Main bundle: 463.15 kB (gzip 145.84 kB).
  - ELK worker: 1,631.86 kB, emitted separately.

Browser checks on the cached depth-3 fixture:

- 40 cards, 6 shared chips, 11 clusters, 154 cluster chips, 78 edges.
- 15 merged-edge count badges and the legend rendered.
- 0 node overlaps.
- 0 cluster chips clipped by their cluster.
- 0 edge samples passing through a non-endpoint card/chip/cluster.
- Hover on a cluster edge showed `Association · 7 targets` and its ON condition.
- Clicking a cluster chip opened the underlying object in Details.
- Clicking a cluster edge opened merged relationship details for all 7 members.
- Toggling associations off produced 16 cards / 17 data-flow edges with no chips
  or clusters; toggling back restored 57 nodes / 78 edges.
- The React Flow root stayed mounted across the association toggle.

## Known limitations / next phases

- Cluster collapse is rendered as a header but the collapse interaction is not
  wired yet. It requires re-layout and viewport anchoring (Phase 5).
- Level labels and root join numbering are not added yet. The shared model does
  not expose declaration order, so numbering will be skipped or documented.
- Association mode control (`all` / `used` / `firstLevel`), expand/collapse/
  remove/restore, focus/trace, pins, and viewport anchoring are Phase 5.
- Save HTML re-runs the layout pipeline rather than reusing the last canvas
  layout. It does await the same pipeline, so the exported image matches the
  clustered view.
- Re-root and multi-root remain Phase 6.

## Next

Phase 5: mode control, cluster collapse/expand, on-demand expansion, remove and
restore, focus/trace highlighting, pinning, and viewport anchoring.
