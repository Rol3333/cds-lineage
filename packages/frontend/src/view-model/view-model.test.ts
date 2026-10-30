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
import { mergeParallel } from "./merge-parallel";
import { clusterGrid, clusterPrivate } from "./cluster-private";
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
    collapsedClusters: new Set<string>(),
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

describe("clusterPrivate", () => {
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
  const clustered = clusterPrivate(
    mergeParallel(filterGraph(classifyGraph(graph(nodes, edges)), state("all"))),
  );

  it("clusters private targets and keeps shared targets as chips", () => {
    expect(clustered.cards.map((item) => item.id)).toEqual(["A", "B"]);
    expect(clustered.clusters.map((item) => item.id).sort()).toEqual([
      "cluster:A",
      "cluster:B",
    ]);
    expect(
      clustered.clusters.find((item) => item.parentId === "A")?.targetIds,
    ).toEqual(["C", "D"]);
    expect(clustered.chips.map((item) => item.nodeId)).toEqual(["E"]);
    expect(clustered.hiddenNodeIds).toEqual(["C", "D", "F"]);
  });

  it("replaces private relationships with one cluster edge", () => {
    const clusterEdge = clustered.edges.find(
      (item) => item.id === "cluster-edge:cluster:A",
    )!;
    expect(clusterEdge.from).toBe("A");
    expect(clusterEdge.to).toBe("cluster:A");
    expect(clusterEdge.count).toBe(2);
    expect(clusterEdge.targetCount).toBe(2);
    expect(clusterEdge.members.map((item) => item.id).sort()).toEqual([
      "merged:A->C:association",
      "merged:A->D:association",
    ]);
    expect(
      clustered.edges.find(
        (item) => item.from === "A" && item.to === "E",
      ),
    ).toBeDefined();
  });

  it("uses a deterministic roughly 3:2 grid", () => {
    expect(clusterGrid(1)).toMatchObject({ columns: 1, rows: 1 });
    expect(clusterGrid(29)).toMatchObject({ columns: 3, rows: 10 });
    expect(clusterGrid(72)).toMatchObject({ columns: 5, rows: 15 });
    expect(clusterGrid(72).width / clusterGrid(72).height).toBeGreaterThan(1.3);
  });
});

describe("reference fixture", () => {
  const result = fixture as unknown as AnalyzeResult;
  const classified = classifyGraph(result.graph);
  const all = filterGraph(classified, createDefaultViewState(result.graph));
  const merged = mergeParallel(all);
  const clustered = clusterPrivate(merged);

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

  it("reduces the all-mode view to 57 nodes and 78 edges", () => {
    expect(clustered.cards).toHaveLength(40);
    expect(clustered.chips).toHaveLength(6);
    expect(clustered.clusters).toHaveLength(11);
    expect(clustered.hiddenNodeIds).toHaveLength(154);
    expect(clustered.cards.length + clustered.chips.length + clustered.clusters.length).toBe(
      57,
    );
    expect(clustered.edges).toHaveLength(78);
    expect(
      clustered.clusters.find((item) => item.parentId === "I_PRODUCT")?.targetIds,
    ).toHaveLength(72);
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
