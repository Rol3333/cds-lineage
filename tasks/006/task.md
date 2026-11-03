# Task 006 — diagnostics, live errors, and source-selection checkboxes

Date: 3 November 2026

## Requests

1. **Empty error log.** The dedicated error log `logs/error-*.jsonl` files are
   always 0 bytes even when the app clearly reports failures to the user.
2. **Live errors in the HTML app** (`http://localhost:5173/`), e.g.
   `Search failed: fetch failed` with an `@abapify/adt-client` stack trace.
   They appear in the console but need to be understood and handled properly.
3. **Three source-selection checkboxes in the Main tab** with corresponding
   functionality:
   - **use cache only**
   - **use SAP if needed**
   - **use SAP**

## References

- `README.md` — environment variables, cache modes, and API endpoint doc.
- `packages/shared/src/index.ts` — `CacheMode`, `AnalyzeRequest`.
- `packages/backend/src/app.ts` — `/api/analyze` request handling.
- `packages/backend/src/adt/adt-resolver.ts` — SAP search/read + log levels.
- `packages/backend/src/collector/collector.ts` — dependency resolution
  logging.
- `packages/frontend/src/api.ts` — `analyzeCds` request shape.
- `packages/frontend/src/components/Controls.tsx` — form & source-mode UI.
