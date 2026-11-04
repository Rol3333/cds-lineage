# Task 800 — Save HTML: split into "Save graph" and "Save all"

Date: 4 November 2026

## Background

The header had a single **Save HTML** button. It exported a self-contained
HTML file containing the graph image **plus** the full inventory: the summary
tiles, the **Objects** table, the **Relationships** table, and the
**Diagnostics** (errors) section. When the user only wants to share or archive
the picture of the graph, the extra tables make the file larger and noisier.

## Request

1. Keep the existing full export, but rename its button from **Save HTML** to
   **Save all** — functionality unchanged.
2. Add a second button next to it, **Save graph**, that exports the graph view
   only (no objects, relationships, or errors).

## Requirements

- Both buttons live in the header, side by side, and are disabled until an
  analysis has produced a graph.
- While an export runs, only the clicked button shows "Saving…"; both are
  disabled so two concurrent downloads cannot interleave.
- **Save all** output is byte-for-byte the same structure as before: header,
  summary tiles, graph image, Objects, Relationships, Diagnostics.
- **Save graph** output: header (title, fixture/system/depth badges) and the
  graph image only.
- Distinct filenames so the two exports do not overwrite each other:
  - Save all → `<root>-dependency-graph.html` (unchanged)
  - Save graph → `<root>-graph.html`
- The graph capture itself (PNG via `html-to-image`, current view state,
  association mode, expansion, pins) is identical for both buttons.
- No backend changes; no changes to graph layout or analysis behaviour.

## Affected files

- `packages/frontend/src/export-html.ts` — new `mode` option
  (`"all" | "graph-only"`), conditional HTML body, conditional filename.
- `packages/frontend/src/App.tsx` — second button, per-button exporting state.
