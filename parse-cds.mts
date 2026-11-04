#!/usr/bin/env tsx
/**
 * parse-cds.mts — small command-line CDS parser built on `@abapify/acds`.
 *
 * Usage:
 *   npx tsx parse-cds.mts <file.asddls>        parse a file
 *   npx tsx parse-cds.mts -s "<cds source>"    parse an inline source string
 *   npx tsx parse-cds.mts < file.asddls        parse stdin
 *
 * Flags:
 *   --compact      single-line JSON (default is pretty-printed, 2 spaces)
 *   --validate     run the semantic checker and include `semantic` diagnostics
 *   --errors-only  print only the `errors` array (nothing else)
 *   --help         show this help
 *
 * Output (stdout) — one JSON document:
 *   {
 *     parser:  { name, version }        — parser identity, resolved from the
 *                                         installed `@abapify/acds` package.
 *     input:   { file?, bytes, lines }  — what was parsed.
 *     ast:     { definitions: [...] }   — the typed AST (may be partial when
 *                                         parse errors are present; Chevrotain
 *                                         error recovery keeps what's parseable).
 *     errors:  [ { message, line, column, offset, length } ]
 *     semantic?: [ { code, message, severity, ... } ]  — only with `--validate`.
 *
 * The file's definition name can be read from
 * `ast.definitions[0].name`, its kind from `ast.definitions[0].kind`.
 *
 * Exit codes:
 *   0 — parse succeeded without errors
 *   1 — parse ran but produced recoverable errors (JSON is still printed)
 *   2 — usage / input error (nothing parsed)
 *
 * Errors and usage messages go to stderr so stdout stays a valid JSON stream.
 */

import { existsSync, readFileSync, readSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, validate } from "@abapify/acds";
import type { CdsParseError, CdsSourceFile, SemanticDiagnostic, SourceLocation } from "@abapify/acds";

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

interface Options {
  file?: string;
  inlineSource?: string;
  useStdin: boolean;
  compact: boolean;
  runValidate: boolean;
  errorsOnly: boolean;
  help: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: string[]): Options {
  const options: Options = { useStdin: false, compact: false, runValidate: false, errorsOnly: false, help: false };
  const positional: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    switch (arg) {
      case "-s":
      case "--source": {
        if (!next) throw new UsageError(`Flag ${arg} requires a CDS source string.`);
        options.inlineSource = next;
        i++;
        break;
      }
      case "--compact":
        options.compact = true;
        break;
      case "--validate":
        options.runValidate = true;
        break;
      case "--errors-only":
        options.errorsOnly = true;
        break;
      case "-h":
      case "--help":
        options.help = true;
        return options;
      default:
        if (arg.startsWith("-")) throw new UsageError(`Unknown flag: ${arg}`);
        positional.push(arg);
    }
  }

  if (positional.length > 1) throw new UsageError(`Expected at most one input file, got: ${positional.join(", ")}`);
  options.file = positional[0];

  const sources = [options.inlineSource !== undefined, options.file !== undefined, options.useStdin].filter(Boolean);
  if (sources.length > 1) throw new UsageError("Choose one input: a file, --source \"...\", or stdin.");

  return options;
}

// ---------------------------------------------------------------------------
// Parser identity — resolved from the installed package so the version cannot
// drift from what actually parsed the source.
// ---------------------------------------------------------------------------

const PARSER_NAME = "@abapify/acds";

function installedParserVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    let dir = dirname(require.resolve(PARSER_NAME));
    for (let i = 0; i < 5; i++) {
      const pkgPath = join(dir, "package.json");
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; version?: string };
        if (pkg.name === PARSER_NAME && typeof pkg.version === "string") return pkg.version;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    /* fall through */
  }
  return "unknown";
}

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function readStdinSync(): string {
  const chunks: Buffer[] = [];
  while (true) {
    const chunk = Buffer.alloc(64 * 1024);
    let read = 0;
    try {
      read = readSync(0, chunk, 0, chunk.length, null); // fd 0 = stdin
    } catch {
      break;
    }
    if (read === 0) break;
    chunks.push(chunk.subarray(0, read));
  }
  return Buffer.concat(chunks).toString("utf8");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface Output {
  parser: { name: string; version: string };
  input: { file?: string; bytes: number; lines: number };
  ast: Pick<CdsSourceFile, "definitions"> & { loc?: SourceLocation };
  errors: CdsParseError[];
  semantic?: SemanticDiagnostic[];
}

function main(): number {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    printUsage(stderr);
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`${message}\n`);
    return 2;
  }

  if (options.help) {
    printUsage(stdout);
    return 0;
  }

  // ---- load source ---------------------------------------------------------
  let source: string;
  let inputFile: string | undefined;
  try {
    if (options.inlineSource !== undefined) {
      source = options.inlineSource;
    } else if (options.file) {
      inputFile = resolve(options.file);
      if (statSync(inputFile).isDirectory()) throw new Error(`Expected a file, got a directory: ${inputFile}`);
      source = stripBom(readFileSync(inputFile, "utf8"));
    } else {
      options.useStdin = true;
      source = stripBom(readStdinSync());
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`Cannot read input: ${message}\n`);
    return 2;
  }

  if (source.trim().length === 0) {
    stderr.write("Input is empty — nothing to parse.\n");
    return 2;
  }

  // ---- parse ---------------------------------------------------------------
  let result;
  try {
    result = parse(source);
  } catch (err) {
    // `@abapify/acds` normally returns errors in-band, but a hard crash is
    // still possible; surface it the same way so callers can rely on the shape.
    stderr.write(`Parser crashed: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  const output: Output = {
    parser: { name: PARSER_NAME, version: installedParserVersion() },
    input: {
      ...(inputFile !== undefined ? { file: inputFile } : options.useStdin ? { file: "<stdin>" } : {}),
      bytes: Buffer.byteLength(source, "utf8"),
      lines: source.split(/\r\n|\n|\r/).length,
    },
    ast: result.ast,
    errors: result.errors,
  };

  if (options.runValidate) output.semantic = validate(result.ast);

  const pretty = JSON.stringify(options.errorsOnly ? { errors: output.errors } : output, null, options.compact ? 0 : 2);
  stdout.write(pretty + "\n");

  return result.errors.length > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Tiny stdout/stderr helpers (kept injectable so the file can be unit-tested)
// ---------------------------------------------------------------------------

const stdout = process.stdout;
const stderr = process.stderr;

function printUsage(stream: NodeJS.WriteStream): void {
  stream.write(`Usage:
  npx tsx parse-cds.mts <file.asddls>        parse a CDS source file
  npx tsx parse-cds.mts -s "<cds source>"    parse an inline CDS source string
  npx tsx parse-cds.mts < file.asddls        parse CDS source from stdin

Flags:
  --compact      single-line JSON output (default: pretty)
  --validate     include semantic diagnostics from the checker
  --errors-only  print only { errors: [...] }
  --help         this text

Output: one JSON document on stdout; messages on stderr.
Exit codes: 0 = ok, 1 = parse errors (JSON still emitted), 2 = usage/input error.
`);
}

// Only auto-run when executed directly; importing the file (e.g. in tests)
// must not terminate the importing process.
const thisFile = fileURLToPath(import.meta.url);
const invokedFile = process.argv[1] ? resolve(process.argv[1]) : undefined;
if (invokedFile === thisFile) process.exit(main());

// Re-export for potential reuse in tests or other scripts.
export type { Options, Output };
export { parseArgs, stripBom };
