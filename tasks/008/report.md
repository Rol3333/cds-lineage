# Task 008 — report

Date: 4 November 2026

## What was built

The main area is now split: the dependency graph keeps roughly **two thirds**
of the width and a new **Content** window takes the remaining **one third**
(measured live: 33% of the `.main-split` row). The content window shows the
CDS/DDIC source text stored in the local repository for the object the user
selects in the graph.

## Behaviour

| Selection in the graph                  | Content window shows                                        |
| --------------------------------------- | ------------------------------------------------------------ |
| CDS view card (`DependencyNodeCard`)    | That view's stored source.                                   |
| Association chip (cluster chip)         | The association **target** object's stored source.            |
| Association edge (`RelationshipEdge`)   | The edge **target** object's stored source.                   |
| Nothing selected (fresh app)            | Hint: “Select a CDS view or an association…”.                 |

Panel states:

- **ready** — metadata row (`NAME/subtype`, package, format badge, bytes,
  line count) + the full source with a line-number gutter.
- **loading** — “Loading source for X…”.
- **missing** (HTTP 404) — “X has no source in the local repository.” plus a
  hint to run an analysis with “Use SAP if needed” / “Use SAP”, then Reload.
- **error** — network/other failure message.
- `read-error` nodes skip the fetch entirely (no source can exist for them).
- A **⟳ Reload** button re-reads the current source from disk (cache-bust),
  useful after a “Use SAP” refresh re-stored the source.

Selection metadata: object name with ADT subtype (`ZC_PURREQITEMCUBE/DF`),
package (`ZMM006`), format badge (`asddls` / `table` / `structure` /
`view-metadata`), byte size, and line count.

## Implementation

### Backend — new endpoint `GET /api/source?name=<object>`

| File                              | Change                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `packages/shared/src/index.ts`    | New `ObjectSource` response type (`name`, `canonicalName`, `objectType`, `objectSubtype`, `packageName`, `sourceFormat`, `sourceBytes`, `source`, `retrievedAt`). |
| `packages/backend/src/app.ts`     | New `sourceReader?: (name) => Promise<ObjectSource | null>` dep; `GET /api/source` validates the name (400 on missing/invalid), returns 404 `{error:{code:"not-in-cache"}}` when absent, 200 with the source otherwise. |
| `packages/backend/src/index.ts`   | `buildProvider` exposes a `sourceReader` built on `FileSystemRepository.getObject(name)` (metadata + source artifact); metadata-only objects report as absent. Fixture mode omits it. |
| `packages/backend/test/app.test.ts` | 4 new tests: 200 with source (name normalised to canonical), 404 `not-in-cache`, 400 invalid name, 400 missing parameter. |

The endpoint reads only from the local repository — **it never contacts SAP**,
so clicking around the graph is cheap and works offline. The content panel
therefore works in every cache mode (`cache-only` included).

### Frontend

| File                                          | Change                                                                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `packages/frontend/src/api.ts`                | `fetchObjectSource(name)` + `SourceNotCachedError` (404 → friendly “missing” state). |
| `packages/frontend/src/components/ContentPanel.tsx` (new) | The content window: fetch state machine (`idle/loading/ready/missing/error`), module-level promise cache (re-selecting an object does not refetch; failures evict), `⟳ Reload` force-refetch, `SourceView` renderer with line-number gutter (plain `<pre>` fallback above 5 000 lines). |
| `packages/frontend/src/App.tsx`               | `contentNodeId` derived from `viewState.selectedNodeId`, or the selected edge's `to` node when only an edge is selected; `contentObjectName` (null for `read-error` nodes); `<ContentPanel>` rendered next to `<GraphCanvas>` inside the new `.main-split` container. |
| `packages/frontend/src/index.css`             | `.main-split` flex row, `.content-panel` (`flex: 0 0 33.333%`, min 280 px, max 50%), header, empty/error states, `.source-meta` badges, `.source-scroll` + `.source-pre` + line gutter/hover styles. |

Graph layout, ELK configuration, and analysis behaviour are untouched.

## Verification (live browser, cache-only depth-1 run of `ZC_PurReqItemQRY001`)

| Check                                                      | Result                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| Layout split                                               | `.main-split` 956 px → graph 637 px (67%) / content 319 px (33%).        |
| Root auto-selected after analysis                          | Content shows `ZC_PURREQITEMQRY001/DF`, ZMM006, asddls, 8,419 B, 242 lines. |
| Click view card `ZC_PURREQITEMCUBE`                        | Content switches to its source: 293 lines, 14,456 B.                     |
| Click association chip `I_COMPANYCODE`                     | Content shows target source: `I_COMPANYCODE/DF`, FINS_FIS_FICO, 163 lines. |
| Click association chip `E_PURCHASEREQUISITIONITEM`         | Content shows target source: 17 lines (was cached by an earlier SAP run). |
| Click association edge                                     | Edge highlights; content shows the edge target (`I_PURCHASEREQUISITIONITEM/DF`, 465 lines, 28,160 B). |
| Console                                                    | No errors.                                                              |
| API (curl/Invoke-RestMethod)                               | 200 with source; 404 `not-in-cache`; 400 `invalid-name`.                 |

Test suites: backend **112 / 112** (4 new), frontend **40 / 40**.
`npm run typecheck` and `npm run build` clean.

## Notes / design decisions

- The panel shows **stored** content only; it intentionally does not trigger
  SAP fetches on selection (keeps clicking free and offline-friendly). The
  “missing” state tells the user how to fetch the source via the analysis
  source-selection checkboxes from Task 006.
- The fetched sources are cached in memory per app session; `⟳ Reload`
  bypasses the cache after a refresh-mode analysis re-stored a source.
- `sourceBytes` in metadata counts the stored bytes (UTF-8); the UI line count
  counts logical lines, which can differ slightly after BOM/CRLF handling.

## Files

- `tasks/008/task.md` — brief.
- `tasks/008/report.md` — this report.

## Next possible improvements (not in scope)

- Basic CDS syntax highlighting (keywords, annotations, comments).
- “Open for association target” quick-jump from the panel header.
- Resize handle between graph and content (fixed 1/3 satisfies the current
  request).
- Link parse errors (Errors tab) to the corresponding source line in the panel.
