import { describe, expect, it } from "vitest";
import type { DependencyGraph } from "@cds-visualiser/shared";
import { buildFlow } from "./graph-layout";
import { runElkLayout } from "./layout/elk-layout";

const graph: DependencyGraph = {
  rootId: "A",
  maxDepth: 3,
  nodes: [
    { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B"] },
    { id: "B", name: "B", kind: "cds", depth: 1, status: "loaded", expandable: true, dependencies: [] },
  ],
  edges: [{ id: "A->B", from: "A", to: "B" }],
  warnings: [],
};

async function flow(input: DependencyGraph, options: Parameters<typeof buildFlow>[1] = {}) {
  return buildFlow(input, { ...options, layout: runElkLayout });
}

describe("buildFlow", () => {
  it("maps the dependent left of its dependency (left-to-right)", async () => {
    const { nodes, edges } = await flow(graph);
    const a = nodes.find((node) => node.id === "A")!;
    const b = nodes.find((node) => node.id === "B")!;
    expect(a.position.x).toBeLessThan(b.position.x);
    expect(edges[0]).toMatchObject({ source: "A", target: "B" });
  });

  it("preserves node identities and member relationship ids", async () => {
    const { nodes, edges, viewEdges } = await flow(graph);
    expect(nodes.map((node) => node.id).sort()).toEqual(["A", "B"]);
    expect(edges).toHaveLength(1);
    expect(viewEdges[0]?.memberIds).toEqual(["A->B"]);
    expect(viewEdges[0]?.id).toBe(edges[0]?.id);
  });

  it("merges parallel edges and preserves their members", async () => {
    const parallel: DependencyGraph = {
      rootId: "A",
      maxDepth: 3,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B"] },
        { id: "B", name: "B", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
      ],
      edges: [
        { id: "A->B", from: "A", to: "B", sourceRole: "join", joinType: "leftOuter" },
        { id: "A->B#2", from: "A", to: "B", sourceRole: "join", joinType: "inner" },
      ],
      warnings: [],
    };
    const { nodes, edges, viewEdges } = await flow(parallel);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.data).toMatchObject({ count: 2, label: "2 join types" });
    expect(viewEdges[0]?.memberIds).toEqual(["A->B", "A->B#2"]);
    const sourcePorts = (nodes.find((node) => node.id === "A")?.data as { sourcePorts: unknown[] }).sourcePorts;
    expect(sourcePorts).toHaveLength(1);
  });

  it("uses measured card heights for re-layout", async () => {
    const { nodes } = await flow(graph, {
      cardHeights: new Map([["A", 150]]),
    });
    expect(nodes.find((node) => node.id === "A")?.height).toBe(150);
  });

  it("applies session pins and re-routes the affected edge", async () => {
    const { nodes, edges } = await flow(graph, {
      pinnedPositions: { A: { x: 500, y: 700 } },
    });
    expect(nodes.find((node) => node.id === "A")?.position).toEqual({
      x: 500,
      y: 700,
    });
    expect((edges[0]?.data as { path?: string }).path).toContain("M 740");
  });

  it("hides association edges and association-only nodes when disabled", async () => {
    const withAssociation: DependencyGraph = {
      rootId: "A",
      maxDepth: 3,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B", "C"] },
        { id: "B", name: "B", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
        { id: "C", name: "C", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
      ],
      edges: [
        { id: "A->B", from: "A", to: "B", sourceRole: "primary" },
        { id: "A->C", from: "A", to: "C", sourceRole: "association" },
      ],
      warnings: [],
    };
    const filtered = await flow(withAssociation, { showAssociations: false });
    expect(filtered.nodes.map((node) => node.id).sort()).toEqual(["A", "B"]);
    expect(filtered.viewEdges).toHaveLength(1);
    expect(filtered.viewEdges[0]?.memberIds).toEqual(["A->B"]);
    expect((await flow(withAssociation, { showAssociations: true })).edges).toHaveLength(2);
  });

  it("clusters private association targets and keeps shared targets as chips", async () => {
    const associations: DependencyGraph = {
      rootId: "A",
      maxDepth: 3,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B", "C", "D"] },
        { id: "B", name: "B", kind: "cds", depth: 1, status: "loaded", expandable: true, dependencies: ["D"] },
        { id: "C", name: "C", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
        { id: "D", name: "D", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
      ],
      edges: [
        { id: "A->B", from: "A", to: "B", sourceRole: "primary" },
        { id: "A->C", from: "A", to: "C", sourceRole: "association" },
        { id: "A->D", from: "A", to: "D", sourceRole: "association" },
        { id: "B->D", from: "B", to: "D", sourceRole: "association" },
      ],
      warnings: [],
    };

    const { nodes, edges } = await flow(associations);
    const cluster = nodes.find((node) => node.id === "cluster:A");
    const chip = nodes.find((node) => node.id === "chip:D");
    expect(cluster?.type).toBe("cluster");
    expect(chip?.type).toBe("chip");
    expect(nodes.some((node) => node.id === "C")).toBe(false);
    expect((cluster?.data as { cluster: { targetIds: string[] } }).cluster.targetIds).toEqual(["C"]);
    expect(edges).toHaveLength(4);
    expect(edges.map((edge) => edge.target)).toEqual(
      expect.arrayContaining(["B", "cluster:A", "chip:D"]),
    );

    const collapsed = await flow(associations, {
      collapsedClusterIds: new Set(["cluster:A"]),
    });
    const collapsedCluster = collapsed.nodes.find((node) => node.id === "cluster:A");
    expect(collapsedCluster?.height).toBeLessThan(cluster?.height ?? 0);
    expect((collapsedCluster?.data as { collapsed: boolean }).collapsed).toBe(true);
  });

  it("lays out a wide fan without overlapping cards", async () => {
    const leaves = Array.from({ length: 20 }, (_, index) => `L${index}`);
    const wide: DependencyGraph = {
      rootId: "A",
      maxDepth: 2,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: leaves },
        ...leaves.map((id) => ({
          id,
          name: id,
          kind: "table" as const,
          depth: 1,
          status: "loaded" as const,
          expandable: false,
          dependencies: [],
        })),
      ],
      edges: leaves.map((id) => ({ id: `A->${id}`, from: "A", to: id, sourceRole: "primary" as const })),
      warnings: [],
    };

    const { nodes } = await flow(wide);
    const root = nodes.find((node) => node.id === "A")!;
    expect(root.position.x).toBeLessThan(Math.min(...nodes.filter((node) => node.id !== "A").map((node) => node.position.x)));
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        const overlap =
          a.position.x < b.position.x + (b.width ?? 0) &&
          a.position.x + (a.width ?? 0) > b.position.x &&
          a.position.y < b.position.y + (b.height ?? 0) &&
          a.position.y + (a.height ?? 0) > b.position.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it("lays out multiple roots when one root is a dependency of another", async () => {
    const multiRoot: DependencyGraph = {
      rootId: "A",
      maxDepth: 3,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B", "C"] },
        { id: "B", name: "B", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
        { id: "C", name: "C", kind: "cds", depth: 1, status: "loaded", expandable: true, dependencies: ["B"] },
      ],
      edges: [
        { id: "A->B", from: "A", to: "B", sourceRole: "primary" },
        { id: "A->C", from: "A", to: "C", sourceRole: "primary" },
        { id: "C->B", from: "C", to: "B", sourceRole: "primary" },
      ],
      warnings: [],
    };
    const { nodes } = await flow(multiRoot, { roots: ["A", "C"] });
    expect(nodes.map((node) => node.id).sort()).toEqual(["A", "B", "C"]);
    expect(nodes.find((node) => node.id === "A")?.position.x).toBeLessThan(
      nodes.find((node) => node.id === "C")?.position.x ?? 0,
    );
  });

  it("puts database tables in the last layer", async () => {
    const tables: DependencyGraph = {
      rootId: "A",
      maxDepth: 2,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B", "C"] },
        { id: "B", name: "B", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
        { id: "C", name: "C", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
      ],
      edges: [
        { id: "A->B", from: "A", to: "B", sourceRole: "primary" },
        { id: "A->C", from: "A", to: "C", sourceRole: "primary" },
      ],
      warnings: [],
    };
    const { nodes } = await flow(tables);
    const root = nodes.find((node) => node.id === "A")!;
    const tableXs = nodes.filter((node) => node.id !== "A").map((node) => node.position.x);
    expect(tableXs.every((x) => x > root.position.x)).toBe(true);
  });

  it("labels relationships for hover and marks unused edges", async () => {
    const relationshipGraph: DependencyGraph = {
      rootId: "A",
      maxDepth: 3,
      nodes: [
        { id: "A", name: "A", kind: "cds", depth: 0, status: "loaded", expandable: true, dependencies: ["B"] },
        { id: "B", name: "B", kind: "table", depth: 1, status: "loaded", expandable: false, dependencies: [] },
      ],
      edges: [
        {
          id: "A->B",
          from: "A",
          to: "B",
          sourceRole: "join",
          joinType: "leftOuter",
          relationship: {
            kind: "join",
            joinType: "leftOuter",
            alias: "_B",
            usedInProjection: false,
          },
        },
      ],
      warnings: [],
    };
    const { edges } = await flow(relationshipGraph);
    expect(edges[0]?.data).toMatchObject({
      label: "Left outer join · _B · unused",
      unused: true,
      path: expect.any(String),
    });
    expect(edges[0]?.style).toMatchObject({ strokeDasharray: "3 4" });
  });
});
