import type {
  AnalyzeRequest,
  AnalyzeResult,
  CacheMode,
  ObjectSource,
  ReloadMetadataResult,
} from "@cds-visualiser/shared";

export async function analyzeCds(request: AnalyzeRequest): Promise<AnalyzeResult> {
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: { message?: string; code?: string } }
      | null;
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }

  return (await res.json()) as AnalyzeResult;
}

/** Thrown when the requested object has no source in the local repository. */
export class SourceNotCachedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceNotCachedError";
  }
}

/** Fetch one object's stored source from the local repository. */
export async function fetchObjectSource(name: string): Promise<ObjectSource> {
  const res = await fetch(`/api/source?name=${encodeURIComponent(name)}`);
  if (res.status === 404) {
    const body = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new SourceNotCachedError(body?.error?.message ?? `No stored source for ${name}.`);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(body?.error?.message ?? `Source request failed (${res.status})`);
  }
  return (await res.json()) as ObjectSource;
}

/**
 * Re-check the local repository for the given objects (including manually
 * added definitions), re-parse stored CDS sources and rebuild the index.
 */
export async function reloadMetadata(names: string[]): Promise<ReloadMetadataResult> {
  const res = await fetch("/api/reload-metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ names } satisfies { names: string[] }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: { message?: string; code?: string } }
      | null;
    throw new Error(body?.error?.message ?? `Metadata reload failed (${res.status})`);
  }
  return (await res.json()) as ReloadMetadataResult;
}

export interface Health {
  status: string;
  fixtureMode: boolean;
  cacheMode?: CacheMode;
  systemKey?: string;
}

export async function fetchHealth(): Promise<Health> {
  const res = await fetch("/api/health");
  return (await res.json()) as Health;
}
