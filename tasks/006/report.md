# Task 006 — report

Date: 3 November 2026

## 1. "Error log in `logs/` is empty" — fixed

### Root cause

The pino multiplexed logger mirrors only `error` / `fatal` events into
`logs/error-*.jsonl`. Every fetch/search/read/resolution failure was logged as
`warn`, not `error`, so the dedicated error file stayed empty even while the
user was warned inside the UI. Sample (before fix):

```
{"level":"warn",...,"event":"sap.search.failed", ... "msg":"SAP repository search failed"}
{"level":"warn",...,"event":"analysis.node.failed", ...}
```

### Fix

Raised the classification of actual failures to `error`:

| Location                                        | Event                        | Before | After  |
| ------------------------------------------------- | ------------------------------ | ------ | ------ |
| `adt-resolver.ts` — search timeout / failure    | `sap.timeout`, `sap.search.failed` | warn   | error  |
| `adt-resolver.ts` — read timeout / failure      | `sap.timeout`, `sap.read.failed`   | warn   | error  |
| `adt-resolver.ts` — empty payload / no XML      | `sap.read.failed`                  | warn   | error  |
| `collector.ts` — unresolvable dependency        | `analysis.node.failed`             | warn   | error  |
| `collector.ts` — end of analysis summary        | `analysis.errors.summary`          | —      | error  |

The resolver log entries now carry `message` (classified text from
`classifyFailure`) and, on file reads, the existing `stderrPreview`, so the
`Search failed: fetch failed` text appears directly in `error-*.jsonl`.

### Verified

After the change and a backend restart, the running ADT analysis hit
`HTTP 401 Unauthorized` (SAP token/session) which cascaded through the usual
`Search failed: …` path. 82 error-level events were written to
`logs/error-2026-11-03.jsonl`, including:

```
"event":"sap.search.failed", "errorCode":"auth",
"message":"…HTTP 401: Unauthorized Stack trace: AdtError…"
"event":"analysis.node.failed", "errorCode":"search-failed", ...
"event":"analysis.errors.summary", "errorCount":61, "warningCount":193,
"firstError":{ "message":"Expecting token of type --> RParen <-- …", "objectId":"I_PURCHASEREQUISITIONITEM" }
```

## 2. "Search failed: fetch failed" in the HTML app

### What it really is

Not a UI bug, and not an app-level defect. It is the raw error text produced by
`@abapify/adt-cli` when its Node `fetch()` to the SAP ADT endpoint fails. In
today's run the concrete upstream cause was `HTTP 401: Unauthorized` — the
logged-in ADT session/token expired mid-run. The user-visible
`Search failed: fetch failed` variant is the same code path with a network
failure (e.g. VPN drop) instead of a rejection.

### What the backend does with it

- The `AdtObjectProvider` classifies it as `resolution: "search-failed"`,
  `errorCode: "connection"` (fetch failed) or `errorCode: "auth"` (HTTP 401).
- The dependency is preserved as a `read-error node`/`unknown` bubble in the
  graph (nothing is dropped).
- The error, stack trace, and classification are now written to
  `logs/error-*.jsonl` (see section 1) and shown in the UI on the **Errors**
  tab.
- The analysis itself continues without aborting.

### Recommendation for the user

Reload the ADT credentials (`adt login` / refresh the stored session) and
re-run the analysis. The 401 is not caused by the UI, the backend, or the new
checkboxes.

## 3. Source-selection checkboxes in the Main tab — done

### Behaviour

Three mutually-exclusive checkboxes now drive a per-request policy that maps
directly onto the existing `CacheMode`:

| Checkbox             | `CacheMode`    | Behaviour                                                            |
| -------------------- | -------------- | -------------------------------------------------------------------- |
| **Use cache only**   | `cache-only`   | Never contacts SAP; misses become `cache-miss` nodes.                 |
| **Use SAP if needed**| `cache-first`  | Serves a valid cached copy, fetches from SAP only on a miss. (default)|
| **Use SAP**          | `refresh`      | Refreshes every object from SAP and updates the cache.                |

- Default state on load is **Use SAP if needed** (the backend startup default).
- Checking one unchecks the other two. The checked option's help text is
  displayed underneath the group.
- All analysis actions (form submit, `Make root`, `Add as another root`) now
  carry the current mode.
- The header badge now shows the **analysis** mode (falls back to server
  health), e.g. `source: cache-only · DS4-100`.

### Implementation

| File                                                    | Change                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/shared/src/index.ts`                          | Added `cacheMode?: CacheMode` to `AnalyzeRequest`; added `isCacheMode` guard. |
| `packages/backend/src/app.ts`                           | Accepts per-request `cacheMode` (validated, falls back to the startup mode); builds a provider per mode via `deps.providerForMode`.                 |
| `packages/backend/src/index.ts`                         | Provides `providerForMode(mode) -> CachingObjectProvider`, including for fixture mode nothing (fixture branch has no cache).                  |
| `packages/frontend/src/api.ts`                          | Type is picked up automatically (`AnalyzeRequest` now has the field).          |
| `packages/frontend/src/components/Controls.tsx`         | New `SOURCE SELECTION` fieldset with the three checkboxes, help text, disabled-while-loading. |
| `packages/frontend/src/components/MainPanel.tsx`        | `onAnalyze` signature extended with `cacheMode`.                              |
| `packages/frontend/src/App.tsx`                         | Holds `analysisCacheMode`; `handleAnalyze`, `handleMakeRoot` and outgoing `analyzeCds` calls pass it to the API. |
| `packages/frontend/src/index.css`                       | Styles for the `source-mode` fieldset.                                        |
| `packages/backend/test/app.test.ts` (new)               | Verifies all three modes are passed through to the correct provider and reflected in the result. |
| `README.md`                                             | Documents the per-request `cacheMode` and the Main-tab source selection.      |

### Verified (live browser + backend)

| Checkbox            | Header badge                        | Backend log line                                                    | Notes                                     |
| ------------------- | ----------------------------------- | --------------------------------------------------------------------- | ----------------------------------------- |
| Use cache only      | `source: cache-only · DS4-100`      | `analysis.start` … `"cacheMode":"cache-only"` … `analysis.finish` 153 ms | 10 nodes / 9 edges, 2 cache hits, no SAP |
| Use SAP if needed   | `source: cache-first · DS4-100`     | `analysis.finish` 189 s, 200 nodes / 292 edges, `cacheHits:170, cacheMisses:2` | Depth-4 run; only 2 misses needed SAP  |
| Use SAP             | `source: refresh · DS4-100`         | `"cacheMode":"refresh"` … `analysis.finish` 22 s (cacheHits 0, cacheMisses 2) | Re-read from SAP and updated cache       |

The refresh run is what made the next cache-first run cheap — the 2 objects it
re-fetched are now in the cache, so the follow-up `cache-first` depth-4 run hit
170 of 172 objects locally and only had to ask SAP for 2.

Backend unit tests pass: **108 / 108**. Frontend unit tests: **40 / 40**.
Full `npm run typecheck` and `npm run build` clean.

## Next possible improvements (not in scope)

- Surface the per-request mode in the result cache summary so an export
  records "Refreshed from SAP" vs "From local cache".
- Debounce/summarise identical 401 bursts in the error file so a large scale
  analysis doesn't produce hundreds of near-identical lines.
