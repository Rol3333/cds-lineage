import { describe, expect, it } from "vitest";
import type { AnalyzeResult, DependencyGraph } from "@cds-visualiser/shared";
import { mergeAnalyzeResults, mergeGraphs } from "./merge-graphs";

function graph(
  rootId: string,
  nodes: DependencyGraph["nodes"],
  edges: DependencyGraph["edges"],
  warnings: string[] = [],
): DependencyGraph {
  return { rootId, maxDepth: 3, nodes, edges, warnings };
}

function node(id: string, status: "loaded" | "read-error" = "loaded") {
  return {
    id,
    name: id,
    kind: "cds" as const,
    depth: 0,
    status,
    expandable: true,
    dependencies: [],
  };
}

describe("mergeGraphs", () => {
  it("deduplicates nodes and edges while keeping the base root", () => {
    const base = graph(
      "A",
      [node("A"), node("B")],
      [{ id: "A->B", from: "A", to: "B" }],
      ["base warning"],
    );
    const incoming = graph(
      "C",
      [node("C"), node("B")],
      [
        { id: "C->B", from: "C", to: "B" },
        { id: "A->B", from: "A", to: "B" },
      ],
      ["incoming warning"],
    );

    const merged = mergeGraphs(base, incoming);
    expect(merged.rootId).toBe("A");
    expect(merged.nodes.map((item) => item.id)).toEqual(["A", "B", "C"]);
    expect(merged.edges.map((edge) => edge.id)).toEqual(["A->B", "C->B"]);
    expect(merged.warnings).toEqual(["base warning", "incoming warning"]);
  });

  it("prefers a freshly loaded node over a previous error", () => {
    const merged = mergeGraphs(
      graph("A", [node("B", "read-error")], []),
      graph("C", [node("B", "loaded")], []),
    );
    expect(merged.nodes.find((item) => item.id === "B")?.status).toBe("loaded");
  });

  it("deduplicates diagnostics and renames colliding ids", () => {
    const base = graph("A", [node("A")], []);
    base.diagnostics = [
      { id: "diag-1", severity: "error", category: "resolution", message: "same" },
    ];
    const incoming = graph("C", [node("C")], []);
    incoming.diagnostics = [
      { id: "diag-1", severity: "error", category: "resolution", message: "same" },
      { id: "diag-1", severity: "warning", category: "cache", message: "other" },
    ];

    const merged = mergeGraphs(base, incoming);
    expect(merged.diagnostics).toHaveLength(2);
    expect(merged.diagnostics?.map((item) => item.message)).toEqual(["same", "other"]);
    expect(new Set(merged.diagnostics?.map((item) => item.id)).size).toBe(2);
  });
});

describe("mergeAnalyzeResults", () => {
  it("combines truncation and cache counters", () => {
    const base: AnalyzeResult = {
      graph: graph("A", [node("A")], []),
      truncated: false,
      cache: { mode: "cache-only", systemKey: "DS4", hits: 2, misses: 1 },
    };
    const incoming: AnalyzeResult = {
      graph: graph("C", [node("C")], []),
      truncated: true,
      limitReached: "max-depth",
      cache: { mode: "cache-only", systemKey: "DS4", hits: 3, misses: 0 },
    };
    const merged = mergeAnalyzeResults(base, incoming);
    expect(merged.truncated).toBe(true);
    expect(merged.limitReached).toBe("max-depth");
    expect(merged.cache).toMatchObject({ hits: 5, misses: 1 });
  });
});
