# Task 011 — CDS visualizer: switch graph layout orientation

**Date:** 10 December 2026  
**Status:** Proposed implementation task  
**Scope:** Frontend only; no backend, SAP, parser, or dependency-analysis changes  
**Default behaviour:** Preserve the current runtime default — left-to-right (`RIGHT`).

## 1. Objective

Add a user setting in the left-hand **Main** panel that switches the dependency graph between two layout directions:

- **Left to right** — the requested/root object is on the left and its dependencies are laid out to the right. This is the current runtime behaviour and remains the default.
- **Top to bottom** — the requested/root object is at the top and its dependencies are laid out below it.

Use a checkbox labelled **Vertical layout (top to bottom)**. Unchecked means left-to-right; checked means top-to-bottom. The setting must be remembered across browser reloads.

Changing the setting must re-run the frontend graph layout only. It must not repeat the SAP analysis, call the backend, or change which objects and relationships are present in the graph.

## 2. Current implementation findings

The repository already has the beginnings of direction support, but it is not wired through the application:

| Area | Verified current state | Required work |
| --- | --- | --- |
| `packages/frontend/src/layout/to-elk-graph.ts` | Exports `LayoutDirection = "RIGHT" \| "DOWN"`; `ElkGraphBuildOptions.direction` exists and the root ELK graph receives `elk.direction`. The default is `RIGHT`. Port creation is still hard-coded to `EAST`/`WEST`. | Keep and use the existing direction type; make port sides direction-aware. |
| `packages/frontend/src/graph-layout.ts` | `BuildFlowOptions` has no direction field. `buildFlow()` does not pass a direction to `buildElkGraph()`. | Add direction to the layout pipeline, defaulting to `RIGHT`. |
| `packages/frontend/src/layout/to-react-flow.ts` | `PortSpec.side` only supports `left`/`right`; port specs are created for right-side sources and left-side targets. Pinned-edge routing assumes a horizontal graph. | Make handle sides, offsets, and pinned-edge routing direction-aware. |
| `packages/frontend/src/components/DependencyNodeCard.tsx` | React Flow target/source handles use `Position.Left` and `Position.Right`; offsets are expressed using `top`. | Support top/bottom handles and position their offsets along the card's horizontal edge in vertical mode. |
| `packages/frontend/src/components/GraphCanvas.tsx` | `runLayout()` calls `buildFlow()` and re-runs when its dependencies change. The viewport normally centres the selected node after a relayout; `hasFitted` is reset for a new graph/root, not for orientation changes. | Pass direction into `buildFlow`; re-run on change; fit the full graph after an orientation switch while retaining selection and view state. |
| `packages/frontend/src/App.tsx` | Owns application state, Main-panel props, GraphCanvas props, and all export actions. The content-panel ratio already demonstrates localStorage persistence. | Own and persist orientation state, then pass it to the UI, canvas, and export functions. |
| `packages/frontend/src/components/Controls.tsx` and `MainPanel.tsx` | Main-panel controls are composed here. The Controls help text currently hard-codes left-to-right wording. | Add the checkbox and update the explanatory text to reflect the selected direction. |
| `packages/frontend/src/export-interactive-html.ts` | The standalone SVG viewer constructs every edge from the right-centre of the source to the left-centre of the target. | Include direction in the export payload and draw vertical edges from source bottom-centre to target top-centre in `DOWN` mode. |
| `packages/frontend/src/export-html.ts` | The legacy **Save graph / Save all** path calls `buildFlow()` itself to calculate graph bounds before capturing the PNG. | Pass direction through this path too, so its generated snapshot matches the live graph. |
| `packages/frontend/src/export-json.ts` | `ExportedGraph` is schema-versioned and currently stores graph data, node boxes, and sources, but not layout direction. | Store the direction alongside the exported layout and update the schema/version tests consistently. |
| `packages/frontend/src/graph-layout.test.ts` | Existing tests assert the current horizontal ordering and check pinned-node routing. | Preserve those assertions for `RIGHT`; add corresponding `DOWN` and orientation-specific tests. |

Useful source files:

- [`to-elk-graph.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/layout/to-elk-graph.ts)
- [`graph-layout.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/graph-layout.ts)
- [`to-react-flow.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/layout/to-react-flow.ts)
- [`DependencyNodeCard.tsx`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/components/DependencyNodeCard.tsx)
- [`GraphCanvas.tsx`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/components/GraphCanvas.tsx)
- [`App.tsx`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/App.tsx)
- [`Controls.tsx`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/components/Controls.tsx)
- [`MainPanel.tsx`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/components/MainPanel.tsx)
- [`export-interactive-html.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/export-interactive-html.ts)
- [`export-html.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/export-html.ts)
- [`export-json.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/export-json.ts)
- [`graph-layout.test.ts`](https://github.com/Rol3333/cds-lineage/blob/main/packages/frontend/src/graph-layout.test.ts)
- [`README.md`](https://github.com/Rol3333/cds-lineage/blob/main/README.md)

## 3. UI and user behaviour

### 3.1 Main-panel control

Add a checkbox to the existing Main-panel controls, preferably in a small **Graph layout** fieldset near the association-mode control:

```text
Graph layout
☐ Vertical layout (top to bottom)
```

Behaviour:

- Unchecked: `RIGHT` (left-to-right).
- Checked: `DOWN` (top-to-bottom).
- The initial value is unchecked unless a valid saved preference exists.
- The control is available even before an analysis has been run, so the user can choose the desired layout before loading a graph.
- Changing it while a graph is visible immediately triggers a local relayout. Do not call `handleAnalyze`, `POST /api/analyze`, or any SAP/ADT operation.
- Keep the checkbox accessible: use a real labelled checkbox with a stable `id`; do not implement it as a click-only decorative element.
- Update the explanatory text in `Controls.tsx` so it describes the selected direction instead of always claiming that the graph is left-to-right.

### 3.2 Persistence

Persist the preference in `window.localStorage`, following the existing namespaced-key pattern used by the content-panel ratio. Suggested key:

```text
cds-visualiser.layout-direction
```

Store only `RIGHT` or `DOWN`. Validate the stored value when reading it; missing or invalid values must fall back to `RIGHT`. Do not persist arbitrary strings or infer orientation from graph dimensions.

Keep this as a small UI preference. Do not add a settings framework or put orientation into the backend request model.

### 3.3 Switching an existing graph

When the checkbox changes:

- Re-layout the current graph using the selected orientation.
- Preserve the current graph data and the user's existing view state: selected object/edge, expanded nodes, removed/hidden nodes, root selections, association mode, and manually pinned node positions.
- Do not silently clear pins. Keep their saved coordinates and make custom edge routing work in the new orientation. Existing **Re-layout all** behaviour remains the way to discard manual pins.
- Refit the viewport to the complete newly oriented graph after the relayout. Do not leave the user zoomed into an arbitrary region from the previous orientation. Selection must remain selected even though the viewport is refitted.
- Handle rapid consecutive toggles safely. A stale asynchronous ELK result from an earlier orientation must not overwrite the latest selected orientation; reuse the existing request-id/stale-layout protection in `GraphCanvas`.
- If a relayout fails, show the existing layout error UI and do not leave the application reporting an orientation that does not match the displayed layout.

The orientation changes placement, not dependency meaning. An edge continues to mean that `from` depends on `to`; do not reverse graph edges to achieve the visual direction.

## 4. Layout pipeline changes

### 4.1 Direction plumbing

Use the existing `LayoutDirection` type from `to-elk-graph.ts` as the single source of truth (or re-export it from a suitable layout module). Add `direction?: LayoutDirection` to `BuildFlowOptions` and default it to `RIGHT`.

Pass the effective direction through this complete path:

```text
App orientation state
  -> MainPanel / Controls checkbox
  -> GraphCanvas prop
  -> buildFlow({ direction })
  -> buildElkGraph({ direction })
  -> toReactFlow(... direction-aware ports and pinned edges ...)
```

Add `direction` to the `GraphCanvas.runLayout` callback dependency list so switching the setting requests a fresh ELK layout. The backend graph result must remain untouched.

The current root/table layering constraints should continue to apply in both directions:

- Root objects remain in the first ELK layer: left-most for `RIGHT`, top-most for `DOWN`.
- Table nodes with the existing `LAST` constraint remain in the final layer: right-most for `RIGHT`, bottom-most for `DOWN`.
- Preserve the existing behaviour for multiple roots, cycles, and non-table nodes.

### 4.2 ELK port sides

Make port creation depend on direction:

| Direction | Source port side | Target port side |
| --- | --- | --- |
| `RIGHT` | `EAST` | `WEST` |
| `DOWN` | `SOUTH` | `NORTH` |

Keep deterministic port IDs and ordering. The existing `FIXED_SIDE` port constraint should remain in place unless testing demonstrates a concrete ELK requirement to change it.

Do not just change `elk.direction`: leaving ports fixed on east/west produces incorrect or awkward vertical connections.

### 4.3 React Flow handles and offsets

Extend the port description so it can represent all four card sides, not only `left` and `right`:

- `RIGHT`: target handles on the left edge; source handles on the right edge.
- `DOWN`: target handles on the top edge; source handles on the bottom edge.

For horizontal mode, distribute multiple handles along the vertical card edge and continue to use a top-based percentage offset. For vertical mode, distribute them along the horizontal card edge and use a left-based percentage offset. Keep offsets deterministic and avoid overlapping handles where possible.

Update `DependencyNodeCard.tsx` to map the port side to the matching React Flow `Position` and to apply the offset on the correct axis. Do not leave a vertical-mode handle positioned using a `top` percentage when it belongs on the top/bottom edge.

### 4.4 Pinned-edge custom routing

`to-react-flow.ts` has a custom route for edges adjacent to manually pinned nodes. It currently assumes a horizontal layout:

- Start at the source card's right-centre.
- End at the target card's left-centre.
- Use an X-axis midpoint for the cubic curve.

Make it direction-aware:

- `RIGHT`: preserve the current route and visual output.
- `DOWN`: start at the source card's bottom-centre, end at the target card's top-centre, and use a Y-axis midpoint for the cubic curve.

Keep edge labels and relationship-count badges readable and close to their corresponding path in both directions. The normal unpinned routes should continue to use ELK's edge sections.

Ensure the direction used for pinned routing is the same effective direction used to create the ELK ports. Avoid having separate, potentially inconsistent orientation defaults in different modules.

## 5. Canvas and viewport behaviour

Update `GraphCanvas` to accept the current layout direction and pass it to `buildFlow()`.

When direction changes:

1. Re-run ELK locally.
2. Apply the result only if it belongs to the most recent layout request.
3. Keep the existing selected node/edge and view-state filters.
4. Refit the complete graph after the new node positions are installed.

The current `hasFitted` logic resets on graph/root changes. Extend it (or use an equivalent explicit orientation-change path) so a direction change also causes a full fit. Avoid resetting it on unrelated selection changes.

Do not cause an unnecessary backend analysis or reset the selected node merely to force a layout refresh.

## 6. Export consistency

All graph export paths must describe and render the same orientation as the on-screen graph.

### 6.1 JSON export

Add a `layoutDirection: "RIGHT" | "DOWN"` property to `ExportedGraph`. Include the effective direction used to produce the exported `layout` positions. The graph data itself remains unchanged.

`ExportedGraph` is explicitly schema-versioned (`schemaVersion: 1` today). Treat this as a schema change deliberately: increment the schema version to `2`, update its TypeScript types and tests, and make consumers default a missing direction to `RIGHT` when reading legacy version-1 payloads. If repository inspection reveals a stricter compatibility contract, document the alternative clearly rather than silently changing the payload shape.

Ensure the JSON export cannot pair a new `layoutDirection` with stale node positions from the previous layout. Direction metadata and `layout` boxes must describe the same completed layout snapshot. While a new orientation is being laid out, either disable export actions or continue exporting the previous completed snapshot with its matching direction; do not mix the two.

### 6.2 Interactive HTML export

The standalone SVG renderer in `export-interactive-html.ts` currently draws all edges horizontally. Read `layoutDirection` from the embedded export data (defaulting to `RIGHT` for old payloads):

- `RIGHT`: source right-centre to target left-centre, as today.
- `DOWN`: source bottom-centre to target top-centre, using a vertical midpoint for the cubic curve.

Keep the current styling, arrow markers, edge selection, pan/zoom, node selection, inspector, and offline/self-contained behaviour. This task changes edge geometry, not the export viewer's feature set.

The embedded JSON must continue to be safely serialized using the existing escaping logic. Do not introduce `innerHTML` for dynamic graph/source content.

### 6.3 Legacy Save graph / Save all HTML

`export-html.ts` is a separate legacy export path: it captures a PNG and wraps it in HTML. Its `captureGraph()` function calls `buildFlow()` to calculate bounds and positions. Add the direction to `ExportHtmlOptions` and pass it through from `App.tsx` into that `buildFlow()` call, including the path that supplies the full `viewState`.

The resulting PNG snapshot and calculated bounds must match the direction currently displayed in the application. Do not assume that fixing the interactive HTML exporter also fixes this legacy path.

## 7. Documentation

Update the README graph description and relevant UI help text:

- State that the default is left-to-right.
- Explain that the Main-panel **Vertical layout (top to bottom)** checkbox switches to a top-to-bottom layout.
- Keep the graph semantics clear: `from` depends on `to`; only the visual placement changes.

The current README introduction describes the graph as top-to-bottom, while the actual runtime default in `to-elk-graph.ts` is `RIGHT` and the existing layout tests assert left-to-right. Correct this mismatch as part of the task; do not change the default merely to match the stale README wording.

## 8. Testing requirements

Add or update tests alongside the implementation. At minimum:

### Layout pipeline

- `buildFlow()` defaults to `RIGHT` and existing horizontal layout tests continue to pass unchanged.
- With `direction: "DOWN"`, the root is above its direct dependencies (root `y` is less than dependency `y`).
- In `DOWN`, table nodes with the existing last-layer constraint appear below the root/dependency layers.
- Vertical layout produces no overlapping node cards for the existing wide-fan fixture or an equivalent test graph.
- The direction is passed to the ELK graph and the created port sides are `SOUTH`/`NORTH` for `DOWN`, `EAST`/`WEST` for `RIGHT`.
- Multiple roots and existing edge/relationship semantics continue to work in both directions.

### React Flow node handles and edge routes

- `RIGHT` cards retain left/right handles and top-based offsets.
- `DOWN` cards expose top/bottom handles and left-based offsets.
- Pinned nodes remain at their saved coordinates after switching direction.
- Pinned-edge paths use horizontal geometry for `RIGHT` and vertical geometry for `DOWN`; labels and badges remain positioned sensibly.

### App preference and viewport

- The checkbox mapping is correct: unchecked = `RIGHT`; checked = `DOWN`.
- A valid saved preference is restored; missing/invalid localStorage values fall back to `RIGHT`.
- Changing orientation does not trigger a new analysis request and does not clear selection, pins, expanded nodes, removed nodes, roots, or association mode.
- A direction change refits the full graph.
- Rapid toggles cannot cause an earlier layout response to replace the latest layout.

### Exports

- JSON export contains the correct `layoutDirection` and matching node positions.
- Interactive HTML uses horizontal paths for `RIGHT` and vertical paths for `DOWN`.
- Legacy **Save graph / Save all** passes direction into its own layout calculation.
- Legacy version-1 JSON payloads, if read by any existing consumer, default to `RIGHT`.

Use existing testing conventions in the frontend package; add focused unit tests rather than introducing a new testing framework.

## 9. Scope boundaries / non-goals

- No backend or API changes.
- No additional SAP/ADT requests when toggling orientation.
- No changes to CDS parsing, dependency discovery, graph semantics, edge direction, or relationship classification.
- No new layout engine or graph-rendering dependency.
- No arbitrary-angle, radial, force-directed, or automatic graph orientation modes; only `RIGHT` and `DOWN` are required.
- No automatic orientation selection based on graph size.
- No redesign of the Main panel or its navigation.
- Do not remove or change the existing pinning, **Re-layout all**, association-mode, selection, or export features.

## 10. Suggested implementation order

1. Add the persisted orientation preference and checkbox in `App.tsx` / `MainPanel.tsx` / `Controls.tsx`.
2. Add direction to `BuildFlowOptions` and wire it through `GraphCanvas` to ELK.
3. Make ELK port sides and React Flow handles direction-aware.
4. Implement vertical pinned-edge routing and orientation-aware viewport fitting.
5. Update JSON, interactive HTML, and legacy PNG/HTML export paths.
6. Update the README and run the complete verification suite.

## 11. Acceptance criteria

Task 011 is complete when all of the following are true:

- The Main panel contains a **Vertical layout (top to bottom)** checkbox.
- Unchecked renders the existing left-to-right graph; checked renders root-at-top, dependencies-below.
- The selected preference survives browser reloads and invalid stored values safely fall back to the current default.
- Switching direction performs a frontend-only relayout without another analysis/SAP request.
- Existing view state, selection, and pinned positions are preserved; pinned edges route appropriately in both directions.
- The entire graph is fitted into the viewport after orientation changes.
- JSON, interactive HTML, and legacy Save graph/Save all exports preserve the selected direction and use matching node positions/edge routes.
- README/help text agrees with the actual default and available setting.
- `npm test`, `npm run typecheck`, and `npm run build` all pass.

## 12. Expected implementation report

When finished, provide a short report containing:

- Files changed and a one-line description of each change.
- How the orientation preference is stored and validated.
- Confirmation that switching orientation does not call the analysis/backend path.
- How pinned positions and pinned-edge routing behave after a switch.
- How each of the three export paths preserves orientation.
- Tests run and their results.
- Any known limitations or deviations from this specification.
