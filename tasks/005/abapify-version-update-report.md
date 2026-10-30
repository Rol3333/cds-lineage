# @abapify/acds 0.4.27 test update

Date: 30 October 2026

Governing task: `tasks/005/abapify-version-update.md`

## Summary

The backend tests were updated for the `@abapify/acds` 0.4.27 parser upgrade.
No application or parser implementation code was changed.

The upgrade fixes named function arguments (`name => expression`) and
namespace-qualified identifiers. Three tests that documented the old parser
limitations were updated.

## Tests changed

### `packages/backend/test/extract-sources.test.ts`

- Renamed
  `still extracts FROM/JOIN sources when the projection uses unsupported named arguments`
  to
  `parses named arguments and still extracts FROM/JOIN sources`.
- Now expects `parseErrors` to be empty.
- Still expects the `B` primary source and `T1` left-outer join.
- Added an assertion that the `AmtEur` projection column is extracted with its
  full `currency_conversion(amount => …, target_currency => …)` expression.

### `packages/backend/test/collector.test.ts`

- Renamed
  `keeps dependencies when the projection has parse errors, and warns`
  to
  `parses named arguments and keeps dependencies without parser warnings`.
- Now expects:
  - `A` loaded with no parse errors
  - `A -> B`
  - `B` loaded with `B -> C`
  - no `partial AST` warning
  - the remaining relevant resolution diagnostic for the missing `C` fixture
- Dependency traversal coverage is preserved.

### `packages/backend/test/real-cube.test.ts`

- Replaced `documents the named-argument parser gap` with
  `parses the named-argument projection without parser errors`.
- Asserts `ZC_PurReqItemCube` has no parse errors, a `viewEntity` definition,
  extracted columns, and extracted sources.
- The existing primary/join source assertion is unchanged.

## Verification

Commands run:

- `npm test --workspace=@cds-visualiser/backend` — **104 passed**
- `npm test` — backend **104 passed**, frontend **40 passed**
- `npm run typecheck` — backend, frontend, shared passed
- `npm run build` — passed

## Remaining warning

The backend tests still print an upstream Chevrotain warning:

```
A Custom Token Pattern should specify the <line_breaks> option.
The problem is in the <NamespacedIdentifier> Token Type
```

This comes from `@abapify/acds` 0.4.27 and is non-fatal. It does not affect test
results and was not suppressed or patched locally.
