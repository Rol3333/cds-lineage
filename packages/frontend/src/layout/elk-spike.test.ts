import { describe, expect, it } from "vitest";
import type { AnalyzeResult } from "@cds-visualiser/shared";
import type { ElkNode } from "elkjs/lib/elk-api";
import fixture from "../fixtures/zc-purreqitemcube-depth3.json";
import {
  classifyGraph,
  createDefaultViewState,
  filterGraph,
  flattenGraph,
  mergeParallel,
} from "../view-model";
import { buildElkGraph } from "./to-elk-graph";
import { runElkLayout } from "./elk-layout";

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxes(nodes: ElkNode[]): Box[] {
  return nodes.map((node) => ({
    id: node.id,
    x: node.x ?? 0,
    y: node.y ?? 0,
    width: node.width ?? 0,
    height: node.height ?? 0,
  }));
}

function overlapCount(items: Box[]): number {
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i]!;
      const b = items[j]!;
      if (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
      ) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Layout sanity for the flat presentation graph (Task 010 removed the
 * association cluster boxes; every object is a card laid out by ELK).
 */
describe("ELK flat layout", () => {
  it("lays out every object as a card without overlaps", async () => {
    const result = fixture as unknown as AnalyzeResult;
    const presentation = flattenGraph(
      mergeParallel(
        filterGraph(classifyGraph(result.graph), createDefaultViewState(result.graph)),
      ),
    );

    const build = buildElkGraph(presentation, { variant: "all-edges" });
    const laid = (await runElkLayout(build.graph)) as ElkNode;
    const nodes = boxes(laid.children ?? []);

    // No pseudo-nodes: one box per visible object.
    expect(nodes).toHaveLength(presentation.cards.length);
    expect(nodes.some((node) => node.id.startsWith("cluster:"))).toBe(false);
    expect(nodes.some((node) => node.id.startsWith("chip:"))).toBe(false);

    // All merged edges are included and routed.
    expect(build.excludedEdges).toHaveLength(0);
    expect((laid.edges ?? []).length).toBe(presentation.edges.length);

    // No overlapping cards.
    expect(overlapCount(nodes)).toBe(0);

    // The root sits in the leftmost layer.
    const minX = Math.min(...nodes.map((node) => node.x));
    const rootBox = nodes.find((node) => node.id === presentation.roots[0]);
    expect(rootBox).toBeDefined();
    expect(rootBox!.x).toBe(minX);
  });
});
