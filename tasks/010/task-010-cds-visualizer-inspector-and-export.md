# Task 010 — CDS visualizer: object inspector, resizable layout and interactive export

**Date:** 4 November 2026  
**Status:** Proposed implementation task  
**Predecessor:** Task 008 — Content window for the selected CDS object (already implemented)

## 1. Objective

Extend the existing CDS dependency visualizer so that users can inspect a CDS object's public interface and implementation details without overcrowding the dependency canvas. Make the existing graph/content split resizable, simplify the graph's association presentation, and replace the PNG-only graph export with a self-contained interactive HTML export while preserving the graph's underlying JSON data.

The goal is a usable prototype. Prefer a small, coherent implementation over a broad redesign or a new window-management framework.

## 2. Existing functionality and constraints

Task 008 is already implemented:

- The main area contains the dependency graph and a right-hand `ContentPanel`.
- The panel displays the selected object's stored CDS source from the local repository.
- `GET /api/source?name=<object>` serves stored source from `storage/sap/<system>/…`.
- Existing graph selection state is wired to the content panel.

Build on this implementation. Do not recreate the content panel or the source endpoint unless repository inspection shows a concrete reason.

The current graph/export has a separate association-list box/card (for example, `Associations of I_COMPANYCODE (11)`) connected to a CDS node. This information belongs to the CDS object and should be shown in the ContentPanel instead. The current HTML export embeds a large PNG image; the exported graph is therefore not interactive and becomes difficult to read when scaled.

### Important boundaries

- Do not change CDS analysis semantics, dependency discovery, parser behavior, or the graph's underlying dependency data as part of this task.
- Do not change the ELK configuration or graph layout algorithm unless a small adjustment is strictly required to remove the association-list boxes or to support resizing. Explain any such adjustment.
- Do not introduce floating windows, docking, or a general-purpose window-management system.
- Do not implement a new CDS parser or attempt to derive missing semantic metadata with ad-hoc browser-side parsing. Use the parser/analysis data already stored by the application. Handle unavailable fields gracefully.
- Preserve existing Task 008 source-view behavior.

## 3. ContentPanel: add three tabs

Extend the existing right-side `ContentPanel` with these tabs:

1. **Interface** — what the CDS object exposes to consumers.
2. **Implementation** — how the CDS object obtains and constructs its data.
3. **Source** — the original stored CDS source code.

Make **Interface** the default tab when a CDS object is selected. Keep the selected object visible in the panel header. Keep the tabs inside the existing panel; do not add another top-level window or a separate full-page view.

### 3.1 Interface tab

Show the CDS object's public/output interface, using metadata already available in the local repository/parser result:

- Projected output elements/columns.
- Element name/alias.
- Key indicator.
- Data type, where available.
- Expression/definition, where available (for example, a direct column reference, `CAST`, or calculated expression).
- Relevant element annotations, where available.
- Associations declared by this CDS object, including association alias/name, target CDS object, and cardinality.

The association list belongs here because associations are part of the CDS object's exposed interface. Do **not** render the association list as a separate canvas object/card.

The association ON condition is implementation detail. It may be shown as an expandable summary within an association row, but the authoritative detailed condition should also be available in the Implementation tab.

For large interfaces, make the element and association lists independently scrollable or otherwise usable within the panel. Provide a simple filter/search for elements and associations if this can be added without making the prototype disproportionately complex. It is acceptable to defer filtering if the current panel layout does not support it cleanly.

### 3.2 Implementation tab

Show the implementation information represented by the existing stored parser/analysis result, where available:

- Main `FROM` source.
- Explicit `JOIN` sources, join types and aliases.
- JOIN `ON` conditions.
- Association declarations and their ON conditions.
- `WHERE` condition.
- `GROUP BY` and `HAVING`, when present.
- Parameters and other relevant source/query properties, when available.

Keep source/joins and associations distinct. An association is a CDS relationship declaration; it is not automatically an explicit SQL JOIN in the defining view. Do not label an association as an executed join merely because it has an ON condition.

Conditions may initially be displayed in the form already available from the parser (for example, source text and tokens). Do not wait for a future structured expression AST. Where structured expression nodes are not available, show the original condition text clearly and indicate no more semantic detail than the parser actually provides.

For each association, make it possible to identify:

- Owning/source CDS object.
- Association alias.
- Target CDS object.
- Cardinality.
- ON condition.

Where practical, make the target CDS name navigable/selectable so the user can inspect that target object in the same ContentPanel.

### 3.3 Source tab

Reuse the Task 008 source-loading behavior and endpoint. Show the original stored source in a read-only, syntax-highlighted code viewer if the project already has a suitable component. Do not add a large editor dependency solely for syntax highlighting; a readable read-only code block is acceptable for the prototype.

Switching tabs must not lose the currently selected CDS object. Switching between tabs must not trigger unnecessary reloading of the graph or rerun CDS analysis.

## 4. Resizable graph / ContentPanel layout

Make the existing graph + ContentPanel split resizable by dragging the vertical divider.

### Expected behavior

- Initial/default split: approximately **2/3 graph and 1/3 ContentPanel**.
- Dragging the splitter changes the width of both areas smoothly.
- Set sensible minimum widths so neither panel becomes unusable. Choose values based on the app's existing responsive layout rather than hardcoding desktop-only assumptions.
- Provide a way to collapse the ContentPanel and restore it.
- Provide a simple way to return to the default split (for example, double-clicking the divider or a reset control).
- Ensure the graph correctly resizes/reflows when its container width changes; the graph must not remain clipped or retain stale dimensions.
- Keep the layout usable on narrower screens. A stacked or collapsible layout is acceptable when side-by-side panes no longer fit.
- Make the splitter keyboard accessible where the selected implementation supports it (focusable separator, keyboard resizing, appropriate ARIA attributes).

Remember the user's panel width during the current session. Persisting the ratio across browser restarts is desirable if the application already has a suitable settings/local-storage pattern, but do not build a new persistence subsystem for this task.

### Technology choice

First inspect the existing frontend dependencies and layout components. Reuse an existing resizable split-pane component if one is already installed and compatible.

If no suitable component exists, evaluate a small React split-pane library such as `react-resizable-panels` or `allotment`, considering the repository's React version and build setup. A small custom splitter is also acceptable if that is simpler and can be implemented accessibly. Do not add a complex window/docking framework.

## 5. Simplify canvas objects and association presentation

Remove the separate association-list box/card from the dependency canvas (for example, `Associations of I_COMPANYCODE (11)`). The association information must instead be displayed in the selected CDS object's Interface/Implementation tabs.

Keep the canvas focused on the CDS dependency architecture:

- CDS objects/views as nodes.
- Dependency relationships as edges.
- Compact node metadata, such as object name, object kind, load/cache status, depth, element count, and association count, where these are already available and useful.

Do not put the full list of association names inside each node. An association count is enough for the compact node summary.

### Preserve relationship information

Removing the association-list box must **not** remove association relationships from the graph data or analysis.

- Keep association dependency edges between the owning CDS object and the association target, where the current graph model represents them.
- Keep the distinction between association edges and source/explicit-join dependencies (for example, different line styles or other existing visual conventions).
- If multiple associations connect the same pair of CDS objects, preserve their identities and details in the underlying graph data. The canvas may visually bundle overlapping edges if needed, but the association list and edge selection must remain unambiguous in the inspector.
- Selecting a CDS node should select that CDS object and show its own content in the ContentPanel.
- Selecting an association edge should identify the association owned by its source CDS object and show/highlight the corresponding association details in the ContentPanel. Provide a clear way to navigate to the target CDS object. Avoid silently treating the association as a separate CDS object.
- Selecting a listed association in the Interface tab should highlight its corresponding canvas edge where feasible.

Preserve existing node selection, graph navigation, filtering and dependency expansion behavior.

## 6. Export: interactive HTML plus preserved JSON data

Replace the current PNG-only graph export as the primary export experience with **Interactive HTML**. The HTML export should be a usable, self-contained copy of the graph, not an HTML page whose main content is a PNG screenshot.

### 6.1 Interactive HTML export

Provide a clearly named action such as **Export interactive HTML**.

The generated `.html` file should:

- Open locally in a normal modern browser without requiring the application backend to be running.
- Include the graph data needed to render the exported graph.
- Render graph objects and edges as scalable vector elements (prefer SVG if compatible with the current graph renderer), not as one large embedded PNG.
- Support basic zoom and pan.
- Support selecting a CDS node and viewing its available details in an embedded inspector.
- Support the Interface, Implementation and Source views for the exported objects, to the extent the required information is present in the exported data.
- Support selecting an association edge and inspecting its owning CDS object, target, cardinality and ON condition where available.
- Include a graph title/root object and useful export metadata (for example, export timestamp and system identifier if already safe/appropriate to display).
- Work offline: avoid dependencies on remote scripts, stylesheets, fonts, APIs or CDN resources. Bundle/embed what is necessary, or use a small self-contained export viewer.

Reuse the existing graph layout/renderer where practical. Do not create a second independent dependency-analysis implementation for the export. The export viewer may be a small standalone rendering layer that consumes the same serialized graph model.

The PNG snapshot may remain temporarily as an optional convenience/fallback during development, but it must no longer be the only or primary graph export.

### 6.2 Preserve and export JSON graph data

Keep the structured graph data as a first-class export, independently of the HTML presentation.

Provide a **Download JSON** action (or retain an existing JSON export action if present). The JSON should preserve, as available:

- Graph/root metadata.
- CDS nodes and stable object identifiers.
- Object type and status metadata.
- Output element/interface metadata.
- Association declarations, including owner, alias, target and cardinality.
- Dependency edges and edge types.
- Explicit source/JOIN details and conditions.
- Association ON conditions.
- Layout coordinates/positions if the graph engine exposes them and they are useful for restoring the same layout.
- Stored source references/content where appropriate and safe to include.

The HTML export should embed the JSON data (or a lossless export representation of it) so it is self-contained. Ideally expose a way to download the embedded graph data as JSON from the exported HTML as well.

Use stable identifiers and include a schema/version field in the exported JSON so the format can evolve. Keep presentation/layout data distinct from CDS semantic data where practical.

### 6.3 Export safety and correctness

- Escape/serialize embedded JSON safely; do not interpolate raw CDS source or user-controlled labels into executable JavaScript/HTML.
- Avoid executing source code or treating CDS text as HTML.
- Ensure special characters, quotes, Unicode identifiers/text and multiline source are preserved.
- Verify exported HTML and JSON against a graph containing nodes, ordinary dependency edges, multiple associations, and missing/partial metadata.

## 7. Suggested implementation sequence

1. Inspect the existing ContentPanel, source endpoint, parser-result/graph data model, graph renderer, current selection state, and export implementation.
2. Document the existing data available for Interface and Implementation views. Do not assume the parser contains fields it does not currently expose.
3. Extend ContentPanel with Interface / Implementation / Source tabs, reusing Task 008 source retrieval.
4. Move association-list presentation from the canvas into the Interface tab. Keep association graph edges and wire edge/list selection to the inspector.
5. Add the resizable splitter and ensure the graph responds to container resizing.
6. Implement interactive HTML export using the same graph model, and preserve/add JSON export.
7. Add focused tests and manually verify the prototype with a real, non-trivial CDS graph such as the existing `ZC_PURREQITEMCUBE` example.

The sequence can be adjusted to fit the repository architecture, but preserve the scope and acceptance criteria.

## 8. Acceptance criteria

### ContentPanel

- [ ] Existing Task 008 source display continues to work.
- [ ] ContentPanel has Interface, Implementation and Source tabs.
- [ ] Interface displays the CDS output elements and declared associations available in stored metadata.
- [ ] Implementation displays available FROM/JOIN information and conditions, keeping associations distinct from explicit JOINs.
- [ ] Source displays the original stored CDS source.
- [ ] Selecting another CDS object updates the panel without requiring a page reload or a new analysis run.
- [ ] Missing metadata is handled gracefully and is not invented.

### Layout and canvas

- [ ] Graph and ContentPanel widths can be changed with a splitter.
- [ ] The default split is approximately 2/3 graph and 1/3 ContentPanel.
- [ ] The ContentPanel can be collapsed and restored; the default ratio can be restored.
- [ ] The graph resizes correctly after splitter movement.
- [ ] The separate association-list box/card is removed from the canvas.
- [ ] Association edges and their underlying data remain available.
- [ ] Selecting an association edge/list item exposes the correct association details in the inspector.
- [ ] Existing graph analysis, dependency relationships, selection and expansion behavior are not unintentionally changed.

### Export

- [ ] Interactive HTML export creates a standalone `.html` file.
- [ ] The exported graph is rendered as scalable vector elements (prefer SVG), not as a single PNG image.
- [ ] The exported HTML works offline and does not require the backend.
- [ ] Basic pan, zoom and node selection work in the exported HTML.
- [ ] The exported inspector displays the information available in the serialized data.
- [ ] A separate JSON graph export is available and contains the underlying semantic graph data.
- [ ] HTML embeds the data it needs and can optionally offer that data as a JSON download.
- [ ] Unicode, multiline source, special characters and partial metadata do not break the export.

### Quality

- [ ] Relevant automated tests pass.
- [ ] A manual smoke test is performed with `ZC_PURREQITEMCUBE` or another comparably complex real graph.
- [ ] No unnecessary parser, backend, graph-analysis or ELK refactor is included.
- [ ] The agent reports changed files, dependencies added (if any), tests run, and any deferred limitations.

## 9. Explicitly out of scope for this prototype

- Implementing structured expression ASTs for ON/WHERE/HAVING (this is a separate parser enhancement).
- Resolving every expression to physical database columns or implementing complete field-level lineage.
- A full desktop-style docking/floating-window manager.
- A complete graph editor or arbitrary manual node positioning.
- A new CDS parser or a replacement of `@abapify/acds` / Chevrotain.
- Removing PNG export entirely before the interactive HTML export is verified.

## 10. Expected deliverable

A working prototype in the existing application with:

1. A resizable graph + ContentPanel layout.
2. Interface, Implementation and Source tabs in the existing ContentPanel.
3. A simplified dependency canvas without separate association-list boxes, while preserving association edges.
4. Interactive, standalone HTML graph export.
5. A separate, preserved JSON graph-data export.

Keep the implementation focused and consistent with the current application architecture. Prefer extending existing components and data structures over introducing parallel systems.
