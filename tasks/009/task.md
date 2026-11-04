# Task 009 — "Reload metadata" button

Date: 4 November 2026

## Request

Add a **Reload metadata** button on the left side in the **Main** tab, below
the **Analyse dependencies** button. When clicked it should:

1. Check the CDS and table objects currently present in the view.
2. Go to `/storage/` and re-check whether new object definitions are present —
   possibly created manually (files dropped into the repository tree).
3. Parse all stored source objects and include them into the document (the
   current graph) and the storage index.

Background on how storage works: `tasks/002/abapify-cds-visualiser-filesystem-repository-task.md`.
The repository is an ordinary-file cache under
`storage/sap/<systemKey>/` with a versioned `index.json` lookup index;
`metadata.json` per object is the durable source of truth and the index is
only an optimisation that can be rebuilt by scanning metadata files.

## Requirements / design decisions

- The button lives in `Controls` (Main tab), directly below
  **Analyse dependencies**, and is disabled until an analysis has produced a
  graph with loadable objects.
- The action must **never contact SAP** — it works purely on the local
  repository, so manually added definitions can be picked up offline.
- "New object definitions present — possibly created manually" is implemented
  as **adoption**, covering both manual layouts:
  - **Object directories** containing a source artifact but no
    `metadata.json` — the name comes from the directory name.
  - **Loose source files** placed directly under `packages/<pkg>/objects/`
    (e.g. `packages/SDIC/objects/source.table`) — the name is extracted from
    the source itself (`define table dd07l { … }`, `define view entity X …`),
    since we do not know in which package an object "should" be; every
    package directory is scanned.
  Adopted objects get synthesized metadata, are parsed (CDS) and persisted
  through the normal `saveObject` path. Names that cannot be recovered
  reliably (namespace `~`, hash-suffixed lossy directory names, unparseable
  sources) are skipped with a warning rather than guessed. Loose files stay
  in place and are skipped on later reloads once the object is indexed.
- After adoption the JSON index is rebuilt from per-object metadata files
  (the existing `rebuildIndex()` recovery path).
- All stored CDS sources whose derived artifacts (`parsed.json` /
  `dependencies.json`) are stale or missing are re-parsed and re-saved
  (bounded, default 500 objects per call).
- The frontend sends the names of the CDS / table / structure objects that are
  currently loaded in the view **plus unresolved (`unknown`) nodes** — a
  manually added definition may exist in storage for an object the graph
  currently shows as unknown; the response reports a per-object outcome
  (`adopted`, `reloaded`, `unchanged`, `not-in-cache`, `invalid-name`,
  `error`).
- After a successful reload the graph is refreshed with a **cache-only**
  re-analysis of the same root, so the document reflects exactly what storage
  now contains.
- Fixture mode has no repository; the endpoint reports `unavailable` there.

## Affected areas

- `packages/shared` — new request/response types.
- `packages/backend` — new endpoint `POST /api/reload-metadata`, orphan
  adoption in the repository, shared derive helper, reload service.
- `packages/frontend` — button in `Controls`, wiring in `MainPanel`/`App`,
  API client function.

## Documentation

- `tasks/009/task.md` — this brief.
- `tasks/009/report.md` — implementation report.
