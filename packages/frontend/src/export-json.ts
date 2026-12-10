import type { AnalyzeResult, DependencyGraph } from "@cds-visualiser/shared";
import { fetchObjectSource } from "./api";
import { peekCachedSource } from "./components/ContentPanel";
import { DEFAULT_LAYOUT_DIRECTION, type LayoutDirection } from "./layout/to-elk-graph";

export interface ExportedNodeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Lossless, versioned export payload. Presentation data (`layout`) is kept
 * separate from the semantic graph (`graph`) so the format can evolve.
 */
export interface ExportedGraph {
  /** v2 adds `layoutDirection`; v1 payloads are read as `RIGHT`. */
  schemaVersion: 2;
  kind: "cds-visualiser-graph";
  exportedAt: string;
  systemKey?: string;
  fixtureMode?: boolean;
  cache?: AnalyzeResult["cache"];
  graph: DependencyGraph;
  /** Orientation of the `layout` boxes below. */
  layoutDirection: LayoutDirection;
  /** Laid-out node boxes, keyed by node id (matches the on-screen layout). */
  layout: Record<string, ExportedNodeBox>;
  /** Stored CDS source per canonical object name, where available. */
  sources: Record<string, string>;
}

export interface BuildExportOptions {
  result: AnalyzeResult;
  layout: Record<string, ExportedNodeBox>;
  /** Must describe the same completed layout as `layout`. */
  direction?: LayoutDirection;
  systemKey?: string;
  fixtureMode?: boolean;
  /** Fetch sources that are not already loaded in the inspector cache. */
  includeSources?: boolean;
}

/** Build the export payload, embedding stored sources where available. */
export async function buildExportedGraph(
  options: BuildExportOptions,
): Promise<ExportedGraph> {
  const { result, layout, direction = DEFAULT_LAYOUT_DIRECTION, systemKey, fixtureMode, includeSources = true } = options;

  const sources: Record<string, string> = {};
  const missing: string[] = [];
  for (const node of result.graph.nodes) {
    if (node.status !== "loaded" || node.kind !== "cds") continue;
    const cached = peekCachedSource(node.id);
    if (cached) {
      sources[node.id] = cached.source;
    } else if (includeSources) {
      missing.push(node.id);
    }
  }

  if (includeSources && missing.length > 0) {
    // Local repository reads only; failures simply omit the source.
    const settled = await Promise.allSettled(
      missing.map((name) => fetchObjectSource(name)),
    );
    settled.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") {
        sources[missing[index]!] = outcome.value.source;
      }
    });
  }

  return {
    schemaVersion: 2,
    kind: "cds-visualiser-graph",
    exportedAt: new Date().toISOString(),
    ...(systemKey ? { systemKey } : {}),
    ...(fixtureMode ? { fixtureMode: true } : {}),
    ...(result.cache ? { cache: result.cache } : {}),
    graph: result.graph,
    layoutDirection: direction,
    layout,
    sources,
  };
}

/** Read the orientation of an export payload; v1 (no field) was always RIGHT. */
export function exportedLayoutDirection(payload: {
  layoutDirection?: unknown;
}): LayoutDirection {
  return payload.layoutDirection === "DOWN" ? "DOWN" : DEFAULT_LAYOUT_DIRECTION;
}

/** Serialize with safe JSON escaping (no `</script>` or U+2028/2029 breakouts). */
export function serializeExport(data: ExportedGraph): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function downloadJson(data: ExportedGraph, rootId: string): string {
  const filename = `${safeFilename(rootId)}-graph.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return filename;
}

export function safeFilename(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "cds-graph";
}
