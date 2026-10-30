# Task: Improve CDS Dependency Graph Layout with ELK.js

## Context

Abapify (`cds-lineage`) visualises SAP CDS dependency graphs using React Flow. The current exported graph for `ZC_PURREQITEMCUBE` contains roughly 200 objects and 255 relationships. In the current view, many edges overlap or run through crowded corridors, lower-level nodes become difficult to distinguish, and some cards are clipped or appear to overlap.

The primary goal is **better node positioning and graph readability**. Edge styling is secondary. Preserve the existing CDS dependency data and all relationships.

Repository areas identified for initial inspection:

- `packages/frontend/src/graph-layout.ts`
- `packages/frontend/src/components/GraphCanvas.tsx`
- `packages/frontend/src/components/RelationshipEdge.tsx`
- `packages/frontend/src/components/DependencyNodeCard.tsx`
- `packages/frontend/package.json`

The current implementation uses Dagre and custom depth/grid positioning. The graph uses React Flow (`@xyflow/react`) and has a custom relationship edge component. Verify the current source and package versions before making changes; this task description is not a substitute for inspecting the checked-out branch.

## Desired outcome

Implement a layout that produces a legible, non-overlapping layered graph for real CDS dependency data, including graphs with hundreds of nodes and many-to-many relationships.

Evaluate **ELK.js (`elkjs`) with its layered layout** as the candidate layout engine. ELK is intended to calculate graph geometry; it does not replace React Flow. React Flow must remain responsible for rendering, viewport interactions, node selection, and other existing UI behavior.

Do not rewrite the graph UI or lineage model unnecessarily.

## Scope

### 1. Inspect and document the current layout pipeline

Before editing code:

1. Trace how CDS objects and relationships become React Flow nodes and edges.
2. Identify where Dagre positions are generated and where custom depth/grid positioning overrides them.
3. Determine how node dimensions are specified and whether they reflect actual rendered card sizes.
4. Check how custom handles are assigned and how `RelationshipEdge` determines its endpoints and path.
5. Review existing layout tests, fixtures, scripts, and the UI upgrade task documents under `tasks/004/`.
6. Confirm the installed `@xyflow/react` version and the package manager/workspace conventions.

Summarise the root causes in the task notes or PR description. Do not assume all problems are caused by the layout engine alone.

### 2. Introduce ELK layered layout

If the inspection confirms ELK is a good fit:

- Add `elkjs` to the correct workspace package using the repository's package-manager conventions.
- Use ELK's layered algorithm and evaluate options for:
  - direction (`DOWN` initially, unless the existing graph semantics or UI make another direction more suitable);
  - layer and node spacing;
  - crossing minimisation;
  - orthogonal edge routing;
  - placement of nodes with multiple incoming/outgoing dependencies.
- Convert the existing graph into ELK nodes and edges, then map ELK output back to React Flow nodes and edges.
- Preserve stable node IDs, edge IDs, relationship metadata, selection behavior, and existing node/edge types.
- Keep the layout deterministic for identical input where practical.
- Handle disconnected components, cycles, parallel edges, missing endpoints, and empty graphs without crashing.
- Avoid blocking the UI unnecessarily. If layout is asynchronous, handle loading, errors, and stale results safely.

Do not add ELK and then continue to overwrite its calculated coordinates with the existing fixed grid. Remove or refactor the conflicting positioning stage.

### 3. Handle real node dimensions

The current layout code has been observed to use a fixed nominal size of approximately `240 × 108 px`; verify whether that remains true on the target branch.

Cards can grow because of status badges, parse issues, cache diagnostics, or longer error messages. The layout must not assume every rendered node has the same height unless the UI enforces a fixed card size.

Choose a reliable approach consistent with the existing UI, for example:

- calculate dimensions from the data and card layout, or
- measure rendered nodes and rerun layout when dimensions materially change.

Avoid an infinite resize/layout loop. Make sure the first layout does not leave nodes overlapping while measurements are pending. If dimensions are estimated, document the limitation and test tall cards.

### 4. Integrate ELK edge routes with React Flow

ELK's computed routes are not automatically used by React Flow.

- Inspect the current custom `RelationshipEdge.tsx` implementation and the relationship-specific handles in `DependencyNodeCard.tsx`.
- Decide how ELK edge sections and bend points will be represented in the React Flow edge data.
- Render the computed path using a custom edge component if necessary.
- Keep source and target endpoints connected to the correct handles.
- Preserve arrow direction and relationship semantics.
- Ensure edge paths do not visually pass through node cards where avoidable.
- Route parallel relationships so they are distinguishable when possible.
- Keep the interaction/hover hit area aligned with the visible path.
- Do not replace actual dependency edges with decorative, unattached lines.

If custom handles prevent ELK from assigning suitable endpoints, implement an explicit, deterministic mapping between relationship IDs and handle IDs. Do not silently change the meaning or endpoints of relationships.

### 5. Preserve useful graph exploration behavior

Keep React Flow features and existing application behavior, including zoom, pan, selection, fit-to-view, node/edge details.

For this task, prioritise layout and legibility. If selection highlighting is straightforward to implement without expanding scope significantly, highlight the selected edge and its two endpoint nodes and fade unrelated graph elements. Otherwise, record it as a follow-up rather than delaying the layout work.

Do not hide relationships by default just to make the graph appear cleaner. A focused-subgraph or relationship-filter mode may be proposed as a separate follow-up.

## Validation and tests

Add or update tests for the layout conversion and output mapping. At minimum, cover:

- a simple layered dependency chain;
- a branching node with multiple dependencies;
- multiple edges between the same pair of nodes;
- disconnected components;
- a cycle, if cycles are accepted by the current graph model;
- a node with a larger height due to diagnostics;
- empty input and missing/invalid edge endpoints;
- preservation of node IDs, edge IDs, metadata, and correct source/target mapping.

Tests should verify meaningful geometry properties, not just that the layout function returns. For example, assert that node bounding boxes do not overlap for representative acyclic fixtures and that all valid relationships remain represented.

Run the repository's relevant frontend type-check, lint, and test commands. Report exactly which commands passed and which could not be run.

## Visual acceptance test

Use the existing `ZC_PURREQITEMCUBE` graph export or an equivalent saved fixture with approximately 200 nodes and 255 relationships.

Compare before and after at the same viewport scale. Check:

1. No node cards overlap.
2. Cards are not clipped by the layout container or placed outside the computed graph bounds.
3. Layer order remains understandable from the root CDS entity to its dependencies.
4. Edge crossings are materially reduced where the layout can control them.
5. Routes avoid crossing through node cards.
6. Parallel edges and high-degree nodes remain understandable.
7. All original objects and relationships remain present.
8. Zoom, pan, fit-to-view, selection, and relationship details still work.

Do not claim that every node must be readable simultaneously on one screen. The overview should communicate structure; zooming and panning should reveal details. Do not make the canvas arbitrarily enormous just to separate every edge. Aim for a useful balance between readable spacing and graph size.

Capture a before/after screenshot or provide a concise visual comparison in the PR description if the development workflow supports it.

## Non-goals

- Changing SAP connectivity, repository crawling, CDS parsing, or lineage semantics.
- Removing edges or altering dependency direction to improve appearance.
- Replacing React Flow.
- Rewriting node cards or the whole UI.
- Adding a second graph library alongside ELK without a clear, tested reason.
- Broad unrelated refactoring.

## Implementation guidance

Work incrementally:

1. Inspect and describe the existing layout and edge pipeline.
2. Implement ELK-to-React-Flow layout mapping behind the existing layout interface, if one exists.
3. Remove the conflicting grid override.
4. Integrate edge sections/bend points with the custom edge renderer.
5. Fix dimension handling.
6. Add tests and run checks.
7. Validate against the large real graph and document trade-offs.

If ELK cannot work with the existing graph model or handle scheme without a disproportionate rewrite, stop and explain the blocker before implementing an alternative. Do not silently switch to a different engine.

## Completion report

At completion, report:

- files changed and why;
- layout options chosen and any important trade-offs;
- how node dimensions are handled;
- how ELK routes are rendered by React Flow;
- test/type-check/lint commands and results;
- before/after visual findings for the large graph;
- known limitations and follow-up recommendations.
