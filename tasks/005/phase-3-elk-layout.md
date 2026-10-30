# Phase 3 — ELK layout spike and card-only integration

Date: 29 October 2026

Governing brief: `tasks/005/cds-visualiser-layout-redesign-task-updated.md`

## Scope

Phase 3 replaced the Dagre/custom depth-grid layout with ELK and completed the
spike that decides how association edges participate in the layout.

The live canvas still uses the **card-only** presentation in this phase. Chips,
clusters, mode controls, expansion, and pinning remain Phase 4/5 work.

## ELK spike

Fixture: `packages/frontend/src/fixtures/zc-purreqitemcube-depth3.json`

Pipeline: `classify -> filter(all) -> mergeParallel -> clusterPrivate`, then
`buildElkGraph` and ELK `layered` with `direction=RIGHT`.

Two variants were compared:

- **A — all edges:** every visible presentation edge is passed to ELK.
- **B — backbone edges:** data-flow, cluster, and association-to-chip edges are
  passed to ELK; association edges between backbone cards are drawn afterwards
  as separate lighter curves.

| Metric | A: all edges | B: deferred association curves |
| --- | ---: | ---: |
| Nodes | 57 | 57 |
| ELK edges | 78 | 55 |
| Deferred association edges | 0 | 23 |
| Layers | 11 | 20 |
| Root first | yes | yes |
| Tables last | yes (layer 10 of 10) | no (tables at layer 15 of 19) |
| Width | 2760 px | 4624 px |
| Height | 4798 px | 3653 px |
| Bends | 144 | 80 |
| Node overlaps | 0 | 0 |
| Deferred curves crossing a card | 0 | 15 |

### Decision

**Use variant A: pass all visible presentation edges to ELK.**

Variant A keeps database tables in the final layer and produces almost half the
layer count. Variant B's deferred curves cross cards in 15 cases, and its
association-only layering pushes tables out of the last lane. The extra bends in
variant A are preferable to misleading layering and overlapping curves.

Association edges still receive lighter/dashed rendering; they simply
participate in ELK routing.

The spike is locked by `src/layout/elk-spike.test.ts`.

## Implementation

### New layout modules

- `src/layout/measure.ts`
  - `CARD_WIDTH = 240`, estimated card heights from title/meta/error content.
  - First layout uses estimates; measured-height correction is Phase 4/5.
- `src/layout/to-elk-graph.ts`
  - Flat ELK graph for cards, chips, and clusters.
  - Deterministic left/right ports per included edge.
  - Root `FIRST`, database tables `LAST`.
  - `RIGHT` direction, orthogonal routing, crossing minimisation, model-order
    preference, and no ELK edge merging.
  - Variant flag retained for the spike test.
- `src/layout/elk-layout.ts`
  - Main-thread ELK runner used by tests and as a fallback.
- `src/layout/elk-worker-client.ts`
  - Browser layout through `elkjs/lib/elk-worker.min.js` loaded with Vite `?url`.
  - The worker is created lazily and kept for subsequent layouts.
- `src/layout/to-react-flow.ts`
  - Maps ELK positions, ports, and edge sections back to React Flow.
  - Edge paths and label anchors come from ELK sections.
  - Card, chip, and cluster data shapes are ready for Phase 4.
  - Ports are ordered by merged-edge id for deterministic handles.

### Live canvas

- `src/graph-layout.ts` now builds the classified/filtered graph and awaits ELK
  layout. Dagre and `layoutDepths()` are gone.
- `src/components/GraphCanvas.tsx` runs layout asynchronously, shows a small
  "Laying out…" indicator, and keeps selection updates out of the layout
  dependency list.
- `src/components/DependencyNodeCard.tsx` uses left/right handles matching ELK.
- `src/components/RelationshipEdge.tsx` draws ELK sections directly and keeps the
  smooth-step path only as a fallback.
- `src/export-html.ts` awaits the same asynchronous layout pipeline.
- `src/index.css` adds canvas/loading/edge-count styles.
- `src/vite-env.d.ts` enables Vite asset URL typing.
- `src/view-model/cluster-private.ts` now stores `targets` on each cluster so
  Phase 4 can render cluster contents without another graph lookup.

Dependencies: `elkjs@0.12.1` added; `@dagrejs/dagre` removed from the frontend.

## Validation

Commands:

- `npm test` — backend 104 passed, frontend 24 passed.
- `npm run typecheck` — backend, frontend, shared passed.
- `npm run build` — passed.
  - Main bundle: 453.53 kB (gzip 143.49 kB).
  - ELK worker asset: 1,631.86 kB, emitted separately.

Browser check against the cached depth-3 fixture:

- 200 cards, 255 edges, 510 handles.
- Layout completed in the worker with no console warnings or errors.
- Card-only graph bounds are about 3318 × 28030 px. This is expected before
  clustering; the clustered spike graph is 57 nodes and about 2760 × 4798 px.
- Save HTML was verified on a small depth-1/no-association view: 828 KB HTML
  containing a 2400 × 2604 PNG. The full card-only depth-3 view exceeds practical
  browser canvas size; the clustered Phase 4 view is within the raised 12000 px
  export bound.

## Known limitations carried into Phase 4

- The live canvas is card-only. Association-only targets are not yet rendered as
  chips or clusters, so the current depth-3 view is much larger than the target
  design.
- Card heights are estimated before first layout; measured-height re-layout is
  not implemented yet.
- Parallel edges are not merged in the live card-only path, to preserve existing
  selection and details behavior. Merged presentation edges arrive with the
  clustered view.
- `GraphCanvas` still remounts when the graph or association toggle changes.
  Viewport preservation without remounting is Phase 5.
- Save HTML re-runs the layout pipeline instead of reusing the last successful
  canvas layout. It is asynchronous and uses real node dimensions, but layout
  reuse is still to be added.
- Pins, expansion/collapse/remove, mode controls, focus/trace, re-root, and
  multi-root remain later phases.

## Next

Phase 4: switch the live canvas to the clustered presentation graph, add card /
chip / cluster components, render ELK paths with association halos and merged
edge badges, and add measured-height re-layout.
