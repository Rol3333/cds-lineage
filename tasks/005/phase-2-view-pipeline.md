# Phase 2 — pure view pipeline

Status: complete.

No UI or layout changes were made in this phase. The backend, parser, and
shared model are unchanged.

## Added modules

`packages/frontend/src/view-model/`:

- `types.ts` — `EdgeClass`, `AssociationMode`, `ClassifiedEdge`, `MergedEdge`,
  `ChipNode`, `AssociationCluster`, `ClassifiedGraph`, `FilteredGraph`,
  `MergedGraph`, `ClusteredGraph`, `ViewState`, cluster/chip dimensions.
- `classify.ts` — single classification and `usedInProjection` interpretation.
- `filter.ts` — association modes, expansion, removals, reachability.
- `merge-parallel.ts` — merges same source/target/class relationships while
  retaining members.
- `cluster-private.ts` — private association-target clusters, shared chips,
  cluster-edge construction, deterministic grid sizing.
- `index.ts` — barrel exports.

## Fixture

Saved the real cache-only depth-3 result:

`packages/frontend/src/fixtures/zc-purreqitemcube-depth3.json`

- source: cached `DS4-100`, no SAP calls;
- `ZC_PurReqItemCube`, `maxDepth: 3`;
- `truncated: true`, `limitReached: "max-objects"`;
- 200 nodes, 255 edges;
- file size: 1,773,003 bytes.

## Semantics implemented

### Classification

- `relationship.kind === "association"` is an association, including
  compositions.
- Otherwise `sourceRole === "association"` is an association.
- All other relationships are data-flow (`primary`, `join`, `set-operation`).
- `isAssociationUsed()` treats a missing flag as used.

### Filtering

- `all`: all reachable relationships and nodes.
- `used`: unused associations are removed before reachability is computed.
- `firstLevel`: roots are always expanded; other nodes expand only when present
  in `expanded`.
- Removed nodes and their edges are excluded before reachability. A descendant
  remains visible when another visible path reaches it.
- Cycles are safe (visited set).
- Edges are kept when both endpoints are visible. In `firstLevel`, this means
  relationships between already-visible direct dependencies are retained; they
  do not reveal additional nodes.

### Merging

- Parallel relationships merge only when source, target, and class match.
- Merged edges keep all members and member ids for the Details tab.
- Distinct join types are retained; `joinType` is left undefined when mixed.
- A merged association is marked unused only when every member is unused.

### Clustering

- Backbone cards are roots plus every node touched by a data-flow edge.
- Association-only targets with exactly one visible parent and a backbone parent
  become one cluster per parent.
- Shared association-only targets stay standalone chips.
- Private relationships are replaced by one cluster edge per parent. The edge
  keeps the member relationships and exposes `targetCount`.
- Cluster ids are stable (`cluster:<parentId>`), so collapse state can survive
  target changes.
- Grid sizing targets a roughly 3:2 cluster, capped at 8 columns.
- Clustered target ids are exposed in `hiddenNodeIds`; they remain available in
  the full graph for details.

## Fixture results

| Stage | Result |
| --- | --- |
| Raw graph | 200 nodes / 255 edges |
| Classified | 30 data-flow / 225 association |
| All-mode filter | 200 nodes / 255 edges |
| Merged | 30 data-flow + 191 association edges |
| Backbone cards | 40 |
| Association-only targets | 160 |
| Private clustered targets | 154 |
| Shared chips | 6 |
| Clusters | 11 |
| Largest cluster | `I_PRODUCT`, 72 chips |
| All-mode presentation | 57 nodes / 78 edges |
| `firstLevel` nodes | 17 |
| `firstLevel` visible edges | 28 (21 root edges + 7 between direct deps) |
| `used` association edges | 222 |

## Tests

Added `packages/frontend/src/view-model/view-model.test.ts`.

Coverage:

- classification of primary/join/set-operation/association/composition;
- missing `usedInProjection` semantics;
- all/used/firstLevel filtering;
- expansion and deeper-node reveal;
- removal with alternate paths;
- cycles;
- parallel merge, mixed join types, member preservation, unused status;
- private clusters, shared chips, cluster edges, deterministic grid sizing;
- reference fixture counts, including 57/78 all-mode presentation and 17-node
  `firstLevel`.

Results:

```text
npm test -w @cds-visualiser/frontend
Test Files  2 passed
Tests       22 passed

npm run typecheck -w @cds-visualiser/frontend
passed
```

## Notes for Phase 3

- The fixture is ready for the ELK spike.
- `ClusteredGraph` is intentionally layout-agnostic; Phase 3 can convert its
  cards, chips, clusters, and edges into an ELK graph without touching the
  filter/merge/cluster logic.
- The `firstLevel` edge count is 28 visible edges, not 21: the 21 root edges
  are all shown, and 7 relationships between direct dependencies also have both
  endpoints visible. This is consistent with “do not hide relationships between
  visible objects”.
- Nested association-only targets (a hidden target that is itself a parent) do
  not occur in the reference graph. The current implementation promotes such
  targets to standalone chips rather than creating an edge from a hidden parent.
