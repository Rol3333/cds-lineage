# Task 007 — report

Date: 3 November 2026

## What was built

`parse-cds.mts` — a single-file CLI at the repo root (`cds-lineage/`) that
parses ABAP CDS source with `@abapify/acds` (version **0.4.27**, resolved
dynamically from the installed package) and prints one JSON document.

No new dependencies: it uses only `node:fs`, `node:module`, `node:path`,
`node:url` and the hoisted `@abapify/acds`, run through `tsx` (already a
backend devDependency).

## Usage

```powershell
# parse a file (pretty JSON)
npx tsx parse-cds.mts ZC_PURREQITEMCUBE.asddls

# parse an inline source string
npx tsx parse-cds.mts -s "define view entity Z_T1 as select from I_Foo { key F }"

# parse from stdin (e.g. from the ADT cache)
Get-Content storage\sap\DS4-100\packages\ZMM006\objects\ZC_PURREQITEMCUBE\source.asddls -Raw |
  npx tsx parse-cds.mts

# single-line JSON (good for piping into jq / ConvertFrom-Json)
npx tsx parse-cds.mts --compact ZC_PURREQITEMCUBE.asddls

# include semantic checker diagnostics
npx tsx parse-cds.mts --validate ZC_PURREQITEMCUBE.asddls

# only the parse errors
npx tsx parse-cds.mts --errors-only ZC_PURREQITEMCUBE.asddls
```

Flags: `--compact`, `--validate`, `--errors-only`, `-s/--source "<source>"`,
`--help`. Exactly one of file / `-s` / stdin may be used.

## Output shape

```jsonc
{
  "parser": { "name": "@abapify/acds", "version": "0.4.27" },
  "input":  { "file": "…source.asddls", "bytes": 14163, "lines": 292 }, // "file" omitted for inline source; "<stdin>" for stdin
  "ast":    { "definitions": [ /* typed CDS AST, loc positions included */ ] },
  "errors": [ { "message": "unexpected character …", "line": 3, "column": 8, "offset": 84, "length": 1 } ],
  "semantic": /* [ { … } ] only with --validate */
}
```

Key entry points in the AST:

- `ast.definitions[0].name` / `.kind` — e.g. `"ZC_PurReqItemCube"`, `"viewEntity"`.
- `.members` (projection list), `.joins` (ordered join chain), `.fromAssociations`
  (association declarations), `.parameters`, `.source` (primary data source),
  `.annotations`.

Note: `@abapify/acds` uses Chevrotain error recovery — invalid input produces a
**partial AST plus structured errors** in the same document (mirrors the
backend's `extractSources` behaviour). The same partial-AST guarantee applies
to this CLI.

## Exit codes

| Code | Meaning                                                        |
| ---- | -------------------------------------------------------------- |
| 0    | Parsed, no errors (or `--help` shown)                           |
| 1    | Parsed, but recoverable parse errors exist (JSON still printed) |
| 2    | Usage / input error (no JSON) — bad flag, missing file, multiple files, empty input, unreadable file |

Messages and the Chevrotain `<line_breaks>` warning go to **stderr**; stdout is
always exactly one JSON document (or empty on exit code 2).

## Implementation notes

- `parseArgs` (exported) — argument parsing without dependencies.
- `stripBom` (exported) — BOM removal before parsing; the backend stores
  `source.asddls` as UTF-8 without BOM, but files from other sources may carry
  one.
- `installedParserVersion()` — walks up from `require.resolve("@abapify/acds")`
  to find `package.json` with the matching name (same approach as the backend's
  `parser/version.ts`), so the reported version can never drift from the real
  parser that ran.
- stdin is read synchronously via `readSync` on fd `0` (64 KiB chunks).
- `process.exit(main())` only fires when the file is executed directly
  (`import.meta.url` check), so importing `parseArgs`/`stripBom` elsewhere is
  safe.
- Type-checked clean with `npx tsc --noEmit --strict … parse-cds.mts`.

## Verification

| Case                                             | Result                                                                     |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| Real project fixture `ZC_PURREQITEMCUBE.asddls`  | exit 0; 1 definition `ZC_PurReqItemCube` (viewEntity); 98 members, 6 joins, 14 associations, 4 parameters; 0 errors; 14,163 bytes / 292 lines |
| Clean synthetic view (with association)          | exit 0; `Z_CLI_TEST`; 2 members; 1 fromAssociation; semantic 0              |
| Malformed source (`oops ! invalid`)              | exit 1; structured error `[3:8] unexpected character: ->!<- at offset: 84`; partial `viewEntity` AST preserved |
| stdin mode (`--compact`)                         | exit 0; `input.file` = `<stdin>`                                           |
| `--errors-only` + `--compact`                    | `{"errors":[…CE_testDetails…]}` single line                                 |
| unknown flag / missing file / two files          | exit 2, usage on stderr                                                    |
| empty input                                      | exit 2                                                                     |

PowerShell note: when piping output through `Select-Object -First N`, PowerShell
kills the native process and `$LASTEXITCODE` shows `-1`; redirect to a file or
use `ConvertFrom-Json` to inspect results without that artifact.

## Files

| Path                | Purpose                            |
| ------------------- | ---------------------------------- |
| `parse-cds.mts`     | The CLI (root, as requested).      |
| `tasks/007/*`       | Brief (`task.md`) and this report. |

## Next possible improvements (not in scope)

- In-process npm script entry (`npm run parse-cds -- <file>`) if the tool
  becomes routine.
- Option to accept two sources and emit a diff of their ASTs.
- Expose the backend's `extractSources` structural summary (sources/columns/
  associations) as a `--structure` flag, reusing `packages/backend` exports.
