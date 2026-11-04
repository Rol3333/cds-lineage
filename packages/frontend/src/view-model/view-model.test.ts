import { describe, expect, it } from "vitest";
import type {
  AnalyzeResult,
  DependencyEdge,
  DependencyGraph,
  DependencyNode,
  SourceKind,
} from "@cds-visualiser/shared";
import fixture from "../fixtures/zc-purreqitemcube-depth3.json";
import { classifyEdge, classifyGraph, isAssociationUsed } from "./classify";
import { filterGraph } from "./filter";
import { flattenGraph } from "./flatten";
import { mergeParallel } from "./merge-parallel";
import {
  createDefaultViewState,
  type AssociationMode,
  type ClassifiedGraph,
  type ViewState,
} from "./types";

function node(
  id: string,
  depth = 0,
  kind: SourceKind = "cds",
  status: DependencyNode["status"] = "loaded",
): DependencyNode {
  return {
    id,
    name: id,
    kind,
    depth,
    status,
    expandable: kind === "cds",
    dependencies: [],
  };
}

function edge(
  id: string,
  from: string,
  to: string,
  sourceRole: DependencyEdge["sourceRole"] = "primary",
  usedInProjection?: boolean,
): DependencyEdge {
  return {
    id,
    from,
    to,
    sourceRole,
    relationship:
      sourceRole === "association"
        ? { kind: "association", usedInProjection }
        : { kind: sourceRole === "join" ? "join" : "primary" },
  };
}

function graph(
  nodes: DependencyNode[],
  edges: DependencyEdge[],
  rootId = "A",
): DependencyGraph {
  return { rootId, maxDepth: 3, nodes, edges, warnings: [] };
}

function state(
  associationMode: AssociationMode,
  expanded: string[] = [],
  removed: string[] = [],
  roots: string[] = ["A"],
): ViewState {
  return {
    associationMode,
    expanded: new Set(expanded),
    removed: new Set(removed),
    roots,
    pinned: {},
  };
}

function ids(items: { id: string }[]): string[] {
  return items.map((item) => item.id).sort();
}

describe("classifyEdge", () => {
  it("classifies primary, join, set-operation, and association edges", () => {
    expect(classifyEdge(edge("a", "A", "B", "primary")).edgeClass).toBe("dataflow");
    expect(classifyEdge(edge("a", "A", "B", "join")).edgeClass).toBe("dataflow");
    expect(classifyEdge(edge("a", "A", "B", "set-operation")).edgeClass).toBe(
      "dataflow",
    );
    expect(classifyEdge(edge("a", "A", "B", "association")).edgeClass).toBe(
      "association",
    );
    expect(
      classifyEdge({
        id: "a",
        from: "A",
        to: "B",
        relationship: { kind: "association", associationKind: "composition" },
      }).edgeClass,
    ).toBe("association");
  });

  it("treats a missing used flag as used", () => {
    expect(isAssociationUsed(edge("a", "A", "B", "association"))).toBe(true);
    expect(
      isAssociationUsed(edge("a", "A", "B", "association", false)),
    ).toBe(false);
  });
});

describe("filterGraph", () => {
  const nodes = ["A", "B", "C", "D", "E", "F"].map((id, index) =>
    node(id, index, id === "F" ? "table" : "cds"),
  );
  const edges = [
    edge("A->B", "A", "B", "primary"),
    edge("A->C", "A", "C", "association", true),
    edge("A->D", "A", "D", "association", false),
    edge("B->E", "B", "E", "primary"),
    edge("C->E", "C", "E", "primary"),
    edge("E->F", "E", "F", "primary"),
  ];
  const classified = classifyGraph(graph(nodes, edges));

  it("keeps the whole reachable graph in all mode", () => {
    const filtered = filterGraph(classified, state("all"));
    expect(ids(filtered.nodes)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(filtered.edges).toHaveLength(6);
  });

  it("drops unused associations in used mode", () => {
    const filtered = filterGraph(classified, state("used"));
    expect(ids(filtered.nodes)).toEqual(["A", "B", "C", "E", "F"]);
    expect(filtered.edges.map((item) => item.id)).not.toContain("A->D");
  });

  it("shows root plus direct dependencies in firstLevel mode", () => {
    const filtered = filterGraph(classified, state("firstLevel"));
    expect(ids(filtered.nodes)).toEqual(["A", "B", "C", "D"]);
    expect(filtered.edges.map((item) => item.id).sort()).toEqual([
      "A->B",
      "A->C",
      "A->D",
    ]);
  });

  it("reveals deeper objects only for expanded nodes", () => {
    const direct = filterGraph(classified, state("firstLevel", ["C"]));
    expect(ids(direct.nodes)).toEqual(["A", "B", "C", "D", "E"]);

    const deeper = filterGraph(classified, state("firstLevel", ["C", "E"]));
    expect(ids(deeper.nodes)).toEqual(["A", "B", "C", "D", "E", "F"]);
  });

  it("keeps descendants reachable through another visible path after removal", () => {
    const filtered = filterGraph(classified, state("all", [], ["C"]));
    expect(ids(filtered.nodes)).toEqual(["A", "B", "D", "E", "F"]);
    expect(filtered.edges.map((item) => item.id).sort()).toEqual([
      "A->B",
      "A->D",
      "B->E",
      "E->F",
    ]);
  });

  it("handles cycles without looping", () => {
    const cyclic = classifyGraph(
      graph(
        [node("A"), node("B")],
        [edge("A->B", "A", "B"), edge("B->A", "B", "A")],
      ),
    );
    const filtered = filterGraph(cyclic, state("firstLevel", ["B"]));
    expect(ids(filtered.nodes)).toEqual(["A", "B"]);
  });
});

describe("mergeParallel", () => {
  it("merges same-class parallel edges and keeps their members", () => {
    const classified: ClassifiedGraph = classifyGraph(
      graph(
        [node("A"), node("B"), node("C")],
        [
          { id: "A->B#2", from: "A", to: "B", sourceRole: "join", joinType: "inner" },
          {
            id: "A->B#1",
            from: "A",
            to: "B",
            sourceRole: "join",
            joinType: "leftOuter",
          },
          edge("A->B#3", "A", "B", "association", false),
          edge("A->C", "A", "C", "primary"),
        ],
      ),
    );

    const merged = mergeParallel(filterGraph(classified, state("all")));
    const dataflow = merged.edges.find(
      (item) => item.from === "A" && item.to === "B" && item.edgeClass === "dataflow",
    )!;
    const association = merged.edges.find(
      (item) => item.from === "A" && item.to === "B" && item.edgeClass === "association",
    )!;

    expect(dataflow.count).toBe(2);
    expect(dataflow.memberIds).toEqual(["A->B#1", "A->B#2"]);
    expect(dataflow.joinTypes).toEqual(["inner", "leftOuter"]);
    expect(dataflow.joinType).toBeUndefined();
    expect(dataflow.unused).toBe(false);
    expect(association.count).toBe(1);
    expect(association.unused).toBe(true);
    expect(merged.edges).toHaveLength(3);
  });
});

describe("flattenGraph", () => {
  const nodes = ["A", "B", "C", "D", "E", "F"].map((id) =>
    node(id, id === "A" ? 0 : 1, id === "F" ? "table" : "cds"),
  );
  const edges = [
    edge("A->B", "A", "B", "primary"),
    edge("A->C", "A", "C", "association", true),
    edge("A->D", "A", "D", "association", false),
    edge("A->E", "A", "E", "association", true),
    edge("B->E", "B", "E", "association", true),
    edge("B->F", "B", "F", "association", true),
  ];
  const merged = mergeParallel(filterGraph(classifyGraph(graph(nodes, edges)), state("all")));
  const presentation = flattenGraph(merged);

  it("keeps every visible object as a first-class card", () => {
    expect(presentation.cards.map((item) => item.id)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
    ]);
  });

  it("keeps association relationships as direct edges", () => {
    expect(presentation.edges.map((item) => item.id)).toEqual([
      "merged:A->B:dataflow",
      "merged:A->C:association",
      "merged:A->D:association",
      "merged:A->E:association",
      "merged:B->E:association",
      "merged:B->F:association",
    ]);
    expect(presentation.edges.every((item) => !item.id.startsWith("cluster-edge:"))).toBe(
      true,
    );
  });
});

describe("reference fixture", () => {
  const result = fixture as unknown as AnalyzeResult;
  const classified = classifyGraph(result.graph);
  const all = filterGraph(classified, createDefaultViewState(result.graph));
  const merged = mergeParallel(all);
  const presentation = flattenGraph(merged);

  it("reproduces the cached depth-3 graph counts", () => {
    expect(result.graph.nodes).toHaveLength(200);
    expect(result.graph.edges).toHaveLength(255);
    expect(classified.edges.filter((item) => item.edgeClass === "dataflow")).toHaveLength(
      30,
    );
    expect(
      classified.edges.filter((item) => item.edgeClass === "association"),
    ).toHaveLength(225);
    expect(result.truncated).toBe(true);
    expect(result.limitReached).toBe("max-objects");
  });

  it("presents every reachable object as a card with direct edges", () => {
    expect(presentation.cards).toHaveLength(all.nodes.length);
    expect(presentation.edges).toHaveLength(merged.edges.length);
    expect(
      presentation.edges.every((item) => !item.id.startsWith("cluster-edge:")),
    ).toBe(true);
    // Association-only targets are first-class nodes now.
    const associationTargets = new Set(
      presentation.edges
        .filter((item) => item.edgeClass === "association")
        .map((item) => item.to),
    );
    expect(associationTargets.size).toBeGreaterThan(0);
    expect(
      [...associationTargets].every((id) =>
        presentation.cards.some((card) => card.id === id),
      ),
    ).toBe(true);
  });

  it("keeps the firstLevel view at 17 nodes and 28 visible edges", () => {
    const firstLevel = filterGraph(
      classified,
      state("firstLevel", [], [], [result.graph.rootId]),
    );
    expect(firstLevel.nodes).toHaveLength(17);
    // 21 root edges plus 7 relationships between direct dependencies.
    expect(firstLevel.edges).toHaveLength(28);
  });

  it("keeps 222 associations in used mode", () => {
    const used = filterGraph(
      classified,
      state("used", [], [], [result.graph.rootId]),
    );
    expect(
      used.edges.filter((item) => item.edgeClass === "association"),
    ).toHaveLength(222);
  });
});
