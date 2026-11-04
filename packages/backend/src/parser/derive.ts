import { sha256 } from "../repository/hash.js";
import { extractSources } from "./extract-sources.js";
import { EXTRACTOR_VERSION, PARSER_NAME, PARSER_VERSION } from "./version.js";
import type { DependenciesArtifact, ParsedArtifact } from "../repository/types.js";

export interface DerivedArtifacts {
  parsed: ParsedArtifact;
  dependencies: DependenciesArtifact;
}

/**
 * Build the derived `parsed.json` / `dependencies.json` artifacts for a CDS
 * source. Shared by the caching provider (SAP retrieval path) and the
 * metadata-reload path so both persist identical artifacts.
 */
export function buildDerivedArtifacts(source: string, canonicalName: string): DerivedArtifacts {
  const extracted = extractSources(source);
  const sourceHash = sha256(source);
  const parsed: ParsedArtifact = {
    schemaVersion: 1,
    object: { name: canonicalName, type: "DDLS" },
    sourceHash,
    parser: { name: PARSER_NAME, version: PARSER_VERSION, extractorVersion: EXTRACTOR_VERSION },
    definitionKinds: extracted.definitionKinds,
    sources: extracted.sources,
    columns: extracted.columns,
    associations: extracted.associations,
    parseErrors: extracted.parseErrors,
  };
  const dependencies: DependenciesArtifact = {
    schemaVersion: 1,
    sourceHash,
    extractorVersion: EXTRACTOR_VERSION,
    dependencies: extracted.sources.map((source) => ({
      name: source.name,
      canonicalName: source.name.toUpperCase(),
      role: source.role,
      joinType: source.joinType,
      alias: source.alias,
      usedInProjection: source.relationship?.usedInProjection,
      // Types are confirmed later by the resolver; the graph carries them.
      objectType: null,
      resolution: "unknown" as const,
    })),
  };
  return { parsed, dependencies };
}
