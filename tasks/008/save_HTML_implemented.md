# Task 800 — implementation report: "Save graph" / "Save all"

Date: 4 November 2026

## What was built

The header now has two export buttons side by side:

| Button       | Export contents                                                                 | Filename                          |
| ------------ | -------------------------------------------------------------------------------- | --------------------------------- |
| **Save graph** | Header (title, fixture/system/depth badges) + the graph PNG only.                | `<root>-graph.html`               |
| **Save all**   | The previous full report, unchanged: header, summary tiles, graph image, **Objects** table, **Relationships** table, **Diagnostics**. | `<root>-dependency-graph.html`    |

The old single **Save HTML** button was renamed to **Save all** with identical
functionality; **Save graph** is the new, leaner export.

## Implementation

### `packages/frontend/src/export-html.ts`

- `ExportHtmlOptions` gained `mode?: "all" | "graph-only"` (default `"all"`,
  so existing callers behave exactly as before).
- [`exportGraphHtml()`](../../packages/frontend/src/export-html.ts:24) passes
  the mode through and picks the filename:
  - `graph-only` → `<root>-graph.html`
  - `all` → `<root>-dependency-graph.html` (unchanged)
- [`renderHtml()`](../../packages/frontend/src/export-html.ts:126) takes the
  mode and conditionally renders the body:
  - `graph-only`: header + `<div class="graph"><img …></div>`, then closes.
  - `all`: header + summary tiles + graph image + Objects + Relationships +
    Diagnostics — the same markup and section order as before the change.
- The graph capture (`captureGraph` → `html-to-image` `toPng`, honouring the
  current view state, association mode, expansion, removals, roots, pins) is
  shared by both modes and untouched.

### `packages/frontend/src/App.tsx`

- `exporting` state changed from `boolean` to `"all" | "graph" | null` so only
  the clicked button shows **Saving…** while both are disabled during an
  export.
- [`handleSaveHtml(mode)`](../../packages/frontend/src/App.tsx:384) now takes
  the mode and maps `"graph"` → `mode: "graph-only"` in the
  `exportGraphHtml` call; error handling and the `requestAnimationFrame` wait
  are unchanged.
- Header renders two `button.secondary` elements:
  - **Save graph** — tooltip "Save the graph image only as a self-contained
    HTML file".
  - **Save all** — tooltip "Save a self-contained HTML report (graph, objects,
    relationships, errors)".
  Both are disabled until an analysis has produced a graph (`hasGraph`).

No backend, CSS, layout, or analysis changes were needed — the existing
`.header` flex layout with `gap: 12px` already spaces the two buttons.

## Verification

- `npm run typecheck` — clean (backend, frontend, shared).
- `npm run build` — clean (vite production build, 212 modules).
- `npm test -w @cds-visualiser/frontend` — **40 / 40 passed**.
- Manual behaviour (from code inspection):
  - Fresh app (no analysis): both buttons disabled.
  - After an analysis: **Save graph** downloads `<root>-graph.html` containing
    only the header and the graph image; **Save all** downloads
    `<root>-dependency-graph.html` with the full inventory as before.
  - During export the clicked button reads "Saving…"; the other is disabled.

## Files

- `tasks/800/save_HTML_task.md` — the task brief.
- `tasks/800/save_HTML_implemented.md` — this report.
