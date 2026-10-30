# Task: Update backend tests after @abapify/acds 0.4.27 parser upgrade

## Context

The project has upgraded `@abapify/acds` from 0.4.23 to 0.4.27.

The upstream parser fixes merged in PR #264:
- Named function arguments using `name => expression`
- Namespace-qualified identifiers, including multisegment and digit-leading namespaces

The application typecheck and frontend production build both pass.

However, three backend tests still expect the old parser limitations.

## Failing tests

1. `packages/backend/test/extract-sources.test.ts`
   - Test: `still extracts FROM/JOIN sources when the projection uses unsupported named arguments`
   - Currently expects `parseErrors.length > 0`.
   - Update it to verify successful parsing and correct source extraction.

2. `packages/backend/test/collector.test.ts`
   - Test: `keeps dependencies when the projection has parse errors, and warns`
   - Currently expects a warning containing `partial AST`.
   - Update the test to reflect successful parsing where appropriate.
   - Preserve the dependency traversal and diagnostic assertions that remain relevant.

3. `packages/backend/test/real-cube.test.ts`
   - Test: `documents the named-argument parser gap`
   - This test documents a limitation that has now been fixed.
   - Replace it with a regression test confirming that `ZC_PurReqItemCube` parses successfully.

## Requirements

- Inspect the current implementation and test fixtures before making changes.
- Do not modify application/parser implementation code merely to satisfy outdated tests.
- Preserve tests for partial parsing and genuine parse failures where those scenarios are still relevant.
- Verify that the real CDS fixture has no parser errors and that its FROM/JOIN dependencies are extracted correctly.
- If any test reveals a genuine regression, investigate it rather than weakening the assertion.
- Do not remove useful test coverage.

## Validation

Run:

```powershell
npm test --workspace=@cds-visualiser/backend
npm run typecheck
npm run build
```

All three commands should pass.

## Final report

Summarise:
- Tests changed and why.
- Whether application code was modified.
- Final test count and results.
- Any remaining warnings or issues.