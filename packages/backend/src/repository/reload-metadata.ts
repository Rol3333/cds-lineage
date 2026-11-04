import type { ReloadMetadataEntry, ReloadMetadataResult } from "@cds-visualiser/shared";
import { normalizeLogger, type Logger } from "../logging/logger.js";
import { buildDerivedArtifacts } from "../parser/derive.js";
import type { NameValidator } from "../collector/collector.js";
import type { FileSystemRepository } from "./repository.js";

export interface ReloadMetadataDeps {
  repository: FileSystemRepository;
  validate: NameValidator;
  logger?: Partial<Logger>;
  /** Upper bound on how many objects are re-parsed in one call. */
  maxObjects?: number;
}

/**
 * Re-check the local repository for object definitions — including ones added
 * manually to the storage tree — and make sure every stored CDS source is
 * parsed into the derived artifacts and the JSON index.
 *
 * Steps:
 * 1. Adopt object directories that contain a source artifact but no
 *    `metadata.json` (manually added definitions).
 * 2. Rebuild the JSON index from per-object metadata files.
 * 3. Re-parse every stored CDS source whose derived artifacts are stale or
 *    missing (bounded by `maxObjects`).
 * 4. Report the outcome for the object names the caller asked about (the
 *    objects currently visible in the graph view).
 *
 * No SAP contact is made; this works entirely on the local repository.
 */
export async function reloadMetadata(
  names: readonly string[],
  deps: ReloadMetadataDeps,
): Promise<ReloadMetadataResult> {
  const log = normalizeLogger(deps.logger);
  const repository = deps.repository;
  const maxObjects = deps.maxObjects ?? 500;

  log.info("Metadata reload started", {
    event: "repo.reload.start",
    systemKey: repository.systemKey,
    requestedNames: names.length,
  });

  // 1. Adopt manually added object directories.
  const adoptedEntries = await repository.adoptOrphanObjects();
  const adoptedNames = new Set(adoptedEntries.map((entry) => entry.canonicalName));

  // 2. Rebuild the index from per-object metadata (source of truth).
  const index = await repository.rebuildIndex();

  // 3. Re-parse stored CDS sources whose derived artifacts are stale/missing.
  const reparsedNames = new Set<string>();
  let parseFailures = 0;
  for (const entry of index.objects) {
    if (reparsedNames.size >= maxObjects) {
      log.warn("Metadata reload reached the re-parse limit; remaining objects left untouched.", {
        event: "repo.reload.limit",
        systemKey: repository.systemKey,
        limit: maxObjects,
      });
      break;
    }
    if (entry.objectType.toUpperCase() !== "DDLS") continue;
    if (entry.metadataOnly) continue;

    try {
      const cached = await repository.getObject(entry.canonicalName);
      if (!cached || cached.source === undefined) continue;
      if (!cached.stale) continue;

      const { parsed, dependencies } = buildDerivedArtifacts(
        cached.source,
        cached.metadata.object.canonicalName,
      );
      await repository.saveDerived(cached.metadata.object.canonicalName, parsed, dependencies);
      reparsedNames.add(cached.metadata.object.canonicalName);
    } catch (err) {
      parseFailures += 1;
      log.warn(
        `Could not re-parse stored source for ${entry.canonicalName}: ${errorMessage(err)}`,
        {
          event: "repo.reload.parse-failed",
          object: entry.canonicalName,
          systemKey: repository.systemKey,
          err,
        },
      );
    }
  }

  // 4. Report per-name outcomes for the objects the caller asked about.
  const results: ReloadMetadataEntry[] = [];
  const seen = new Set<string>();
  let unchanged = 0;
  let missing = 0;

  for (const raw of names) {
    const name = raw.trim().toUpperCase();
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const validation = deps.validate(raw.trim());
    if (!validation.ok) {
      results.push({
        name: raw.trim(),
        status: "invalid-name",
        message: validation.error?.message ?? "Invalid object name.",
      });
      continue;
    }

    if (adoptedNames.has(name)) {
      results.push({
        name,
        status: "adopted",
        message: "Manually added definition was adopted into the repository.",
      });
      continue;
    }

    try {
      const cached = await repository.getObject(name);
      if (!cached) {
        missing += 1;
        results.push({
          name,
          status: "not-in-cache",
          message: "No stored definition for this object in the local repository.",
        });
        continue;
      }
      if (reparsedNames.has(name)) {
        results.push({ name, status: "reloaded", objectType: cached.metadata.object.type });
      } else {
        unchanged += 1;
        results.push({ name, status: "unchanged", objectType: cached.metadata.object.type });
      }
    } catch (err) {
      results.push({
        name,
        status: "error",
        message: errorMessage(err),
      });
    }
  }

  const result: ReloadMetadataResult = {
    systemKey: repository.systemKey,
    indexObjectCount: index.objects.length,
    adopted: adoptedEntries.length,
    reparsed: reparsedNames.size,
    unchanged,
    missing,
    results,
  };

  log.info("Metadata reload finished", {
    event: "repo.reload.finish",
    systemKey: repository.systemKey,
    indexObjectCount: result.indexObjectCount,
    adopted: result.adopted,
    reparsed: result.reparsed,
    unchanged: result.unchanged,
    missing: result.missing,
    parseFailures,
  });

  return result;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
