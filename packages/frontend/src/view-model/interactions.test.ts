import { describe, expect, it } from "vitest";
import type { ClassifiedEdge, ViewState } from "./types";
import {
  clearPins,
  collapseNode,
  descendantsOf,
  expandAllBelow,
  expandNode,
  focusGraph,
  pinNode,
  removeNode,
  resetView,
  restoreNodes,
  shortestBackbonePath,
  toggleCluster,
} from "./interactions";

function state(overrides: Partial<ViewState> = {}): ViewState {
  return {
    associationMode: "all",
    expanded: new Set<string>(),
    removed: new Set<string>(),
    roots: ["A"],
    pinned: {},
    collapsedClusters: new Set<string>(),
    ...overrides,
  };
}

function edge(
  id: string,
  from: string,
  to: string,
  edgeClass: ClassifiedEdge["edgeClass"] = "dataflow",
): ClassifiedEdge {
  return { id, from, to, edgeClass };
}

const diamond = {
  edges: [
    edge("A->B", "A", "B"),
    edge("A->C", "A", "C"),
    edge("B->D", "B", "D"),
    edge("C->D", "C", "D"),
  ],
};

describe("view interactions", () => {
  it("finds descendants once in a diamond and terminates on cycles", () => {
    expect([...descendantsOf(diamond, "A")].sort()).toEqual(["B", "C", "D"]);
    const cycle = {
      edges: [edge("A->B", "A", "B"), edge("B->C", "B", "C"), edge("C->A", "C", "A")],
    };
    expect([...descendantsOf(cycle, "A")].sort()).toEqual(["A", "B", "C"]);
  });

  it("expands one level, all below, and collapses without touching removed", () => {
    const one = expandNode(state(), "B");
    expect([...one.expanded]).toEqual(["B"]);
    const all = expandAllBelow(one, diamond, "A");
    expect([...all.expanded].sort()).toEqual(["A", "B", "C", "D"]);
    const collapsed = collapseNode(all, "B");
    expect(collapsed.expanded.has("B")).toBe(false);
    expect(collapsed.removed.size).toBe(0);
  });

  it("removes, restores, and resets view state", () => {
    const removed = removeNode(state({ expanded: new Set(["B"]) }), "B");
    expect(removed.removed.has("B")).toBe(true);
    expect(removed.expanded.has("B")).toBe(false);
    const restored = restoreNodes(removed, ["B"]);
    expect(restored.removed.size).toBe(0);
    const pinned = pinNode(state(), "A", { x: 10, y: 20 });
    expect(pinned.pinned.A).toEqual({ x: 10, y: 20 });
    expect(clearPins(pinned).pinned).toEqual({});
    const reset = resetView({
      ...pinned,
      expanded: new Set(["A"]),
      removed: new Set(["B"]),
      collapsedClusters: new Set(["cluster:A"]),
    });
    expect(reset.expanded.size).toBe(0);
    expect(reset.removed.size).toBe(0);
    expect(reset.collapsedClusters.size).toBe(0);
    expect(reset.pinned).toEqual({});
  });

  it("toggles cluster collapse", () => {
    const collapsed = toggleCluster(state(), "cluster:A");
    expect(collapsed.collapsedClusters.has("cluster:A")).toBe(true);
    expect(toggleCluster(collapsed, "cluster:A").collapsedClusters.size).toBe(0);
  });

  it("computes upstream and downstream focus sets", () => {
    const focus = focusGraph(diamond, "B");
    expect([...focus.upstream].sort()).toEqual(["D"]);
    expect([...focus.downstream].sort()).toEqual(["A"]);
    expect(focus.levels.get("A")).toBe(1);
    expect(focus.levels.get("D")).toBe(1);
  });

  it("traces a shortest backbone path and ignores association shortcuts", () => {
    const graph = {
      edges: [
        edge("A->B", "A", "B"),
        edge("B->D", "B", "D"),
        edge("A->D", "A", "D", "association"),
      ],
    };
    const path = shortestBackbonePath(graph, "A", "D");
    expect([...path.nodes].sort()).toEqual(["A", "B", "D"]);
    expect([...path.edges].sort()).toEqual(["A->B", "B->D"]);
  });
});
