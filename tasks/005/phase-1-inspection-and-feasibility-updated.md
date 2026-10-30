## Phase 1 review: decisions and additions

### Decisions
1. **Backbone levels.** Use component-local data-flow levels (level 0 = no incoming data-flow edge), root `FIRST`, database tables `LAST`.
   - Phase 3 starts with a spike on the `ZC_PURREQITEMCUBE` fixture, comparing two variants:
     (a) all visible edges given to ELK;
     (b) only data-flow and cluster edges given to ELK, with association edges between backbone cards drawn afterwards as lighter curves by our own code.
   - Choose by the resulting layering and the "tables last" lane, and record the result.
   - Fallback if both are poor: the root's data-flow chain as the main hierarchy, other components in separate lanes.
2. **Default association mode:** `all` (clusters, chips, merged edges). `firstLevel` stays the quick focus mode.
3. **Clusters:** expanded by default, with a collapse control on the header.
4. **Pins:** session-only. Re-routing after a drag is deferred. Edges attached to a moved node fall back to the existing smooth-step path between handles; "Re-layout all" clears pins and re-runs ELK.
5. **Multi-root:** stays in Phase 6, after the single-root layout is stable.

### Corrections
- Section 4.4: there are 6 shared association-only targets in the reference graph, not about 30. 154 of the 160 association-only targets are private and form 11 clusters.

### Additions
- **Export:** Save HTML must not call `buildFlow()` synchronously. It reuses the last successful layout (or awaits the same pipeline), and its bounds include clusters, chips, and real card heights.
- **No remounting:** `GraphCanvas` must not remount on mode, expansion, or removal changes, so the viewport is preserved.
- **Truncation:** the reference result has `truncated: true` and `limitReached: "max-objects"`. Section 5.3 is amended: Expand on an object whose dependencies were not loaded calls the backend (the same path as "add as another root") or shows a clear "not loaded" state. Expansion is not purely client-side.
- **Card height:** estimate height from content before the first layout, then re-layout only if a measured height differs by more than about 12 px. Use a generation counter and a maximum re-layout count to prevent loops.
