import { describe, expect, it } from "vitest";
import type { DependencyGraph } from "@cds-visualiser/shared";
import { buildFlow } from "./graph-layout";
import { buildElkGraph } from "./layout/to-elk-graph";
import { runElkLayout } from "./layout/elk-layout";
import {
  classifyGraph,
  filterGraph,
  flattenGraph,
  mergeParallel,
} from "./view-model";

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

  it("maps the dependent above its dependency (top-to-bottom)", async () => {
    const { nodes, edges } = await flow(graph, { direction: "DOWN" });
    const a = nodes.find((node) => node.id === "A")!;
    const b = nodes.find((node) => node.id === "B")!;
    expect(a.position.y).toBeLessThan(b.position.y);
    // Direction is visual only: from -> to is preserved.
    expect(edges[0]).toMatchObject({ source: "A", target: "B" });
  });

  it("uses EAST/WEST ports for RIGHT and SOUTH/NORTH ports for DOWN", () => {
    const presentation = flattenGraph(
      mergeParallel(
        filterGraph(classifyGraph(graph), {
          associationMode: "all",
          expanded: new Set(),
          removed: new Set(),
          roots: [graph.rootId],
          pinned: {},
        }),
      ),
    );
    const horizontal = buildElkGraph(presentation, { direction: "RIGHT" });
    const vertical = buildElkGraph(presentation, { direction: "DOWN" });
    const sides = (build: typeof horizontal) =>
      [...build.graph.children!].flatMap((node) =>
        (node.ports ?? []).map((port) => port.layoutOptions!["elk.port.side"]),
      );
    expect(horizontal.graph.layoutOptions!["elk.direction"]).toBe("RIGHT");
    expect(vertical.graph.layoutOptions!["elk.direction"]).toBe("DOWN");
    expect(new Set(sides(horizontal))).toEqual(new Set(["EAST", "WEST"]));
    expect(new Set(sides(vertical))).toEqual(new Set(["SOUTH", "NORTH"]));
  });

  it("exposes left/right handles in RIGHT and top/bottom handles in DOWN", async () => {
    const horizontal = await flow(graph);
    const vertical = await flow(graph, { direction: "DOWN" });
    const ports = (result: typeof horizontal, id: string) =>
      result.nodes.find((node) => node.id === id)!.data as {
        sourcePorts: { side: string; offset: number }[];
        targetPorts: { side: string; offset: number }[];
      };
    const hSource = ports(horizontal, "A").sourcePorts[0]!;
    const hTarget = ports(horizontal, "B").targetPorts[0]!;
    const vSource = ports(vertical, "A").sourcePorts[0]!;
    const vTarget = ports(vertical, "B").targetPorts[0]!;
    expect([hSource.side, hTarget.side]).toEqual(["right", "left"]);
    expect([vSource.side, vTarget.side]).toEqual(["bottom", "top"]);
    for (const port of [hSource, hTarget, vSource, vTarget]) {
      expect(port.offset).toBeGreaterThan(0);
      expect(port.offset).toBeLessThan(100);
    }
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

  it("renders association targets as first-class cards with direct edges", async () => {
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
    // No cluster/chip pseudo-nodes remain on the canvas.
    expect(nodes.some((node) => node.id.startsWith("cluster:"))).toBe(false);
    expect(nodes.some((node) => node.id.startsWith("chip:"))).toBe(false);
    // Every object is a card, including association-only targets.
    expect(nodes.map((node) => node.id).sort()).toEqual(["A", "B", "C", "D"]);
    expect(nodes.every((node) => node.type === "card")).toBe(true);
    // Association relationships stay as direct edges.
    expect(edges).toHaveLength(4);
    expect(edges.map((edge) => edge.target).sort()).toEqual(["B", "C", "D", "D"]);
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

  describe("vertical (DOWN) layout", () => {
    it("puts database tables below the root/dependency layers", async () => {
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
      const { nodes } = await flow(tables, { direction: "DOWN" });
      const root = nodes.find((node) => node.id === "A")!;
      const tableYs = nodes.filter((node) => node.id !== "A").map((node) => node.position.y);
      expect(tableYs.every((y) => y > root.position.y)).toBe(true);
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
      const { nodes } = await flow(wide, { direction: "DOWN" });
      const root = nodes.find((node) => node.id === "A")!;
      expect(root.position.y).toBeLessThan(
        Math.min(...nodes.filter((node) => node.id !== "A").map((node) => node.position.y)),
      );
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

    it("keeps pinned coordinates and routes the affected edge vertically", async () => {
      const { nodes, edges } = await flow(graph, {
        direction: "DOWN",
        pinnedPositions: { A: { x: 500, y: 700 } },
      });
      expect(nodes.find((node) => node.id === "A")?.position).toEqual({ x: 500, y: 700 });
      const path = (edges[0]?.data as { path?: string }).path ?? "";
      // Source bottom-centre: x = 500 + CARD_WIDTH/2, curve control points share x.
      expect(path).toMatch(/^M 620 \d+ C 620 /);
    });

    it("keeps multiple roots and relationship members intact", async () => {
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
      const { nodes, edges, viewEdges } = await flow(multiRoot, {
        direction: "DOWN",
        roots: ["A", "C"],
      });
      expect(nodes.map((node) => node.id).sort()).toEqual(["A", "B", "C"]);
      expect(edges.map((edge) => edge.target).sort()).toEqual(["B", "C", "B"].sort());
      expect(viewEdges[0]?.memberIds).toEqual(["A->B"]);
    });
  });
});
