# Task 009 — report: "Reload metadata" button

Date: 4 November 2026

## What was built

The **Main** tab now has a **Reload metadata** button directly below
**Analyse dependencies**. Clicking it:

1. Sends the names of the CDS / table / structure objects currently loaded in
   the graph view to the backend.
2. The backend **adopts** any object directories in
   `storage/sap/<systemKey>/packages/*/objects/*/` that contain a source
   artifact (`source.asddls`, `source.table`, `source.structure`) but no
   `metadata.json` — i.e. definitions created manually — synthesizes their
   metadata, parses CDS sources and persists them through the normal
   `saveObject` path.
3. **Rebuilds the JSON index** from per-object metadata files (the durable
   source of truth), so manually added and previously unknown objects become
   visible.
4. **Re-parses every stored CDS source** whose derived artifacts
   (`parsed.json` / `dependencies.json`) are stale or missing and regenerates
   them (bounded at 500 objects per call).
5. Returns a per-object outcome for the requested view objects, and the
   frontend **refreshes the graph with a cache-only re-analysis** of the same
   root, so the document reflects exactly what storage now contains.

The action never contacts SAP — it works entirely on the local repository and
works offline.

## Backend

| File | Change |
| --- | --- |
| `packages/shared/src/index.ts` | New `ReloadMetadataRequest`, `ReloadMetadataStatus`, `ReloadMetadataEntry`, `ReloadMetadataResult` types. |
| `packages/backend/src/parser/derive.ts` (new) | `buildDerivedArtifacts(source, canonicalName)` — single shared implementation for building `parsed.json` / `dependencies.json` from a CDS source. |
| `packages/backend/src/repository/caching-provider.ts` | `persist()` / `regenerate()` now use the shared derive helper (behaviour unchanged; removes duplication). |
| `packages/backend/src/repository/repository.ts` | New `adoptOrphanObjects()`: scans `packages/*/objects/*/` for source-artifact-only directories, adopts those whose directory name round-trips through `objectKey()` and matches the SAP name shape (`/^[A-Z][A-Z0-9_]{0,29}$/`), infers type from the artifact (`asddls`→DDLS, `table`→TABL, `structure`→TABL/DS), package from the parent directory (`_unassigned` → unassigned), `retrievalSource: "manual-import"`. Non-reversible names (namespace `~`, hash-suffixed) are skipped with a warning, never guessed. |
| `packages/backend/src/repository/reload-metadata.ts` (new) | `reloadMetadata(names, deps)`: adopt → `rebuildIndex()` → re-parse stale DDLS objects → per-name status report. |
| `packages/backend/src/app.ts` | New `reloadMetadata?` dep and `POST /api/reload-metadata` (400 `invalid-names` on a malformed body, 400 `unavailable` in fixture mode, names capped at 1000). |
| `packages/backend/src/index.ts` | Wires the reloader to the real `FileSystemRepository` + `validateObjectName`; fixture mode omits it. |
| `packages/backend/test/reload-metadata.test.ts` (new) | 6 tests: adoption of a manually dropped `source.asddls` (parsed + indexed + `manual-import` provenance), stale re-parse regenerates `parsed.json`, invalid-name reporting, endpoint 200/400-invalid/400-unavailable. |

## Frontend

| File | Change |
| --- | --- |
| `packages/frontend/src/api.ts` | `reloadMetadata(names)` → `POST /api/reload-metadata`. |
| `packages/frontend/src/components/Controls.tsx` | **Reload metadata** button below **Analyse dependencies** (`secondary` style); disabled until a graph with loadable objects exists; shows "Reloading…" while running; tooltip explains the behaviour. |
| `packages/frontend/src/components/MainPanel.tsx` | Pass-through of `onReloadMetadata` / `reloading` / `canReloadMetadata`. |
| `packages/frontend/src/App.tsx` | `reloadableNames` — loaded nodes of kind `cds` / `table` / `structure`; `handleReloadMetadata` calls the API, then re-analyses the same root with `maxDepth` and **`cache-only`** so the refreshed graph mirrors storage; status message like `Metadata reloaded: 1 adopted, 0 reparsed, 12 unchanged. Graph refreshed from the local repository.` |

## Behaviour notes

- Adoption is conservative: only directories whose name reversibly encodes a
  valid SAP object name are adopted; everything else is logged and skipped.
- Adopted CDS objects are parsed immediately during adoption, so they are not
  stale afterwards and are not double-parsed in step 4.
- The post-reload re-analysis uses `cache-only` on purpose: it guarantees the
  graph reflects exactly what the repository now contains and never triggers
  SAP calls. Objects that were never cached appear as explicit cache-miss
  nodes, which the existing UI already explains.
- Merged multi-root views are replaced by a single-root graph of the original
  root after the refresh (the same behaviour as re-running an analysis).

## Follow-up fix (same day): loose source files

Live testing showed a gap: a manually added `source.table` placed **directly
under** `packages/SDIC/objects/` (no per-object directory, e.g. the `DD07L`
table) was not adopted — the first implementation only scanned object
*directories*, and the object name was unknown because it only existed inside
the source (`define table dd07l { … }`).

Fixes:

- `FileSystemRepository.adoptOrphanObjects()` now also scans **loose
  `source.*` files** directly under `packages/<pkg>/objects/`. The object
  name is extracted from the source with the shared parser
  (`extractSources().objectName`), upper-cased, validated against the SAP
  name shape, and the object is persisted under
  `packages/<pkg>/objects/<OBJECT>/` with `manual-import` provenance. Every
  package directory is scanned — we never assume where an object "should"
  live.
- The loose file is **left in place** (non-destructive) and skipped on later
  reloads once the object is indexed (idempotent).
- The frontend now also sends **unresolved (`unknown`) node names** to the
  reload endpoint, so objects the graph currently shows as unknown (like
  `DD07L` before adoption) are re-checked and reported.
- New test: loose `source.table` with `define table dd07l` is adopted as
  `TABL` in package `SDIC`, indexed, and a second reload reports
  `unchanged` (0 adopted).

## Verification

- `npm run typecheck` — clean (backend, frontend, shared).
- `npm run build` — clean (vite production build).
- Backend tests **119 / 119** (7 new in `reload-metadata.test.ts`).
- Frontend tests **40 / 40**.
- Not verified against a live SAP system (not needed: the feature is
  repository-only by design). The `DD07L` loose-file layout from live testing
  is covered by the new test.

## Files

- `tasks/009/task.md` — the brief.
- `tasks/009/report.md` — this report.

## Next possible improvements (not in scope)

- Surface the per-object `results` list in the UI (currently summarised in a
  status line).
- Adopt namespace objects (`/NAMESPACE/NAME`) by reading the name from a
  sidecar file instead of the directory name.
- Watch the storage directory and auto-adopt new definitions without a button.
