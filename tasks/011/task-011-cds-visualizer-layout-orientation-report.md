# Task 011 — implementation report: switch graph layout orientation

Date: 10 December 2026

Brief: `tasks/011/task-011-cds-visualizer-layout-orientation.md`

## Outcome

The Main panel now has a **Graph layout → Vertical layout (top to bottom)**
checkbox directly below the *Maximum dependency depth* dropdown. Unchecked
keeps the existing left-to-right (`RIGHT`) default; checked renders
top-to-bottom (`DOWN`). Switching only re-runs the frontend ELK layout — no
backend request, no SAP/ADT access, and no change to graph data or edge meaning.

## Files changed

| File | Change |
| --- | --- |
| `packages/frontend/src/layout/to-elk-graph.ts` | Re-exported/kept `LayoutDirection` as the single source of truth; added `DEFAULT_LAYOUT_DIRECTION`, `ElkPortSide`, `elkPortSides()`; ELK ports are now `SOUTH`/`NORTH` in `DOWN`, `EAST`/`WEST` in `RIGHT`. |
| `packages/frontend/src/layout/layout-preference.ts` (new) | Namespaced key `cds-visualiser.layout-direction` + strict `readLayoutDirection()` (`RIGHT`/`DOWN` only). |
| `packages/frontend/src/graph-layout.ts` | `BuildFlowOptions.direction` (default `RIGHT`), passed to `buildElkGraph()` and `toReactFlow()`; re-exports `LayoutDirection`. |
| `packages/frontend/src/layout/to-react-flow.ts` | `PortSpec.side` extended to all four sides; handles distributed by `top` (RIGHT) or `left` (DOWN); pinned-edge path uses bottom→top with a Y midpoint in DOWN. |
| `packages/frontend/src/components/DependencyNodeCard.tsx` | Maps port side to React Flow `Position.Top/Bottom/Left/Right` and applies the offset on the matching axis. |
| `packages/frontend/src/components/GraphCanvas.tsx` | `direction` prop, included in `runLayout` dependencies; resets `hasFitted` on orientation change (full refit); stale-layout request guard reused; reports applied/failed layout directions back to the app. |
| `packages/frontend/src/components/Controls.tsx` | New labelled checkbox below the depth dropdown; help text reflects the selected direction. |
| `packages/frontend/src/components/MainPanel.tsx` | Passes direction and change handler through to `Controls`. |
| `packages/frontend/src/App.tsx` | Owns persisted orientation state; passes it to MainPanel, GraphCanvas, JSON/interactive HTML export and legacy PNG/HTML export; tracks the last completed layout direction for export consistency and restores it if a relayout fails. |
| `packages/frontend/src/index.css` | Styles for the `Graph layout` fieldset. |
| `packages/frontend/src/export-json.ts` | `ExportedGraph` schema **v2** with `layoutDirection`; `BuildExportOptions.direction`; `exportedLayoutDirection()` defaults legacy/missing/invalid values to `RIGHT`. |
| `packages/frontend/src/export-interactive-html.ts` | Standalone SVG viewer reads `layoutDirection` and draws bottom-centre → top-centre cubic paths in DOWN; header badge shows the orientation. |
| `packages/frontend/src/export-html.ts` | Legacy Save graph/Save all path passes direction into its own `buildFlow()` bounds calculation. |
| `README.md` | Corrected stale "top-to-bottom" wording; documented default, checkbox, persistence and export consistency. |
| Tests | `graph-layout.test.ts` (RIGHT + DOWN ordering, ports, handles, wide fan, tables last, multi-root, pinned routing), `export-json.test.ts` (v2 payload, direction, legacy fallback, interactive geometry), `layout/layout-preference.test.ts` (new, storage validation). |

## Preference storage and validation

`localStorage["cds-visualiser.layout-direction"]` holds only `"RIGHT"` or
`"DOWN"`. On startup `readLayoutDirection()` accepts only those two values;
anything else (missing, lowercase, arbitrary text) falls back to `RIGHT`. The
effect that writes the key runs on every change, so the invalid value is also
corrected in storage. Verified live: saved `DOWN` restored after reload;
`diagonal` fell back to unchecked/`RIGHT`.

## No backend analysis on switch

The checkbox calls only `setLayoutDirection`. `GraphCanvas.runLayout()` calls
`buildFlow()` (ELK in a worker); `handleAnalyze`, `/api/analyze` and the SAP/ADT
path are untouched. Browser verification: `performance` resource entries for
`/api/analyze` stayed at **1** across single toggles, rapid double toggles and
reload.

## Pins and view state

Pinned coordinates are passed through unchanged to `toReactFlow()` in both
orientations; only the custom edge route changes. In `RIGHT` it keeps the
source right-centre → target left-centre X-midpoint curve; in `DOWN` it uses
source bottom-centre → target top-centre with a Y midpoint, with label/badge
placed near the new path. Selection, expansion, removals, roots and association
mode are unaffected by the switch; the existing **Re-layout all** still clears
pins. Rapid toggles are protected by the existing request-id guard — the last
request wins (verified in-browser: two fast clicks ended with the checkbox and
displayed layout both `RIGHT`).

## Export consistency

- **JSON** (`export-json.ts`): schema v2 adds `layoutDirection`, built from
  `completedDirectionRef` — the direction of the same completed layout that
  produced the `layout` boxes. v1 payloads without the field are read as
  `RIGHT` via `exportedLayoutDirection()`. Live browser check: exported payload
  had `schemaVersion: 2`, `layoutDirection: "RIGHT"` and 200 matching boxes.
- **Interactive HTML**: the embedded data carries `layoutDirection`; the
  offline viewer draws vertical cubic edges in DOWN, horizontal in RIGHT
  (defaulting to RIGHT for old payloads). Live check: DOWN export contained the
  `"top to bottom"` badge, `"layoutDirection":"DOWN"` and the vertical geometry
  branch.
- **Legacy Save graph / Save all**: `exportGraphHtml()` receives the completed
  direction and forwards it to its own `buildFlow()` call so PNG bounds match
  the screen. Both buttons were clicked in the browser with no errors.

## Tests

- `npm test`: backend **119/119**, frontend **55/55** (was 112/40).
- `npm run typecheck`: clean in all three workspaces.
- `npm run build`: clean (only the pre-existing >500 kB chunk-size warning for
  the bundled ELK worker).
- `git diff --check`: no whitespace errors (only existing CRLF conversion
  warnings).

Live browser checks (cache-only analysis of `ZC_PurReqItemQRY001`):
RIGHT root x=24 < dep x=728 with `right` handles styled `top: 50%`; DOWN root
y=24 < dep y=418 with `bottom` handles styled `left: 50%`; selection preserved
in both; viewport refitted on switch; no console errors.

## Known limitations / deviations

- Preference validation is covered by a pure-function unit test and live
  browser checks; there is no jsdom component test harness in this repo, so the
  checkbox itself is verified in the browser rather than by unit test.
- Layout failure is handled by reporting the direction back from `GraphCanvas`:
  the app restores the last successfully displayed orientation, which triggers
  one relayout back to the old direction. The error UI remains visible if that
  also fails.
- Only `RIGHT` and `DOWN` are supported, as specified; no resizable splitter
  or automatic orientation was added.
- The JSON schema was bumped to `2` as the brief directs; consumers that
  require a strict schema version must accept `2` (legacy `1` data is still
  readable by the viewer as `RIGHT`).
