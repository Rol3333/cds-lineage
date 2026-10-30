import { describe, expect, it } from "vitest";
import type { AnalyzeResult } from "@cds-visualiser/shared";
import type { ElkNode } from "elkjs/lib/elk-api";
import fixture from "../fixtures/zc-purreqitemcube-depth3.json";
import {
  classifyGraph,
  clusterPrivate,
  createDefaultViewState,
  filterGraph,
  mergeParallel,
  type ClusteredGraph,
  type MergedEdge,
} from "../view-model";
import { buildElkGraph, type ElkLayoutVariant } from "./to-elk-graph";
import { runElkLayout } from "./elk-layout";

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SpikeMetrics {
  variant: ElkLayoutVariant;
  nodes: number;
  edges: number;
  excludedEdges: number;
  width: number;
  height: number;
  layers: number;
  rootFirst: boolean;
  tablesLast: boolean;
  tableLayer: number | null;
  maxLayer: number;
  bends: number;
  overlaps: number;
  excludedCurveCardHits: number;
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

function layerOf(box: Box, all: Box[]): number {
  const xs = [...new Set(all.map((item) => Math.round(item.x)))].sort(
    (a, b) => a - b,
  );
  return xs.indexOf(Math.round(box.x));
}

function segmentHitsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: Box,
): boolean {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: [number, number][] = [
    [-dx, x1 - left],
    [dx, right - x1],
    [-dy, y1 - top],
    [dy, bottom - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

function excludedCurveCardHits(
  excluded: MergedEdge[],
  byId: Map<string, Box>,
  cards: Box[],
): number {
  let hits = 0;
  for (const edge of excluded) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    for (const card of cards) {
      if (card.id === edge.from || card.id === edge.to) continue;
      if (segmentHitsBox(x1, y1, x2, y2, card)) {
        hits += 1;
        break;
      }
    }
  }
  return hits;
}

function metricsFor(
  variant: ElkLayoutVariant,
  clustered: ClusteredGraph,
  laid: ElkNode,
  build: ReturnType<typeof buildElkGraph>,
): SpikeMetrics {
  const nodes = boxes(laid.children ?? []);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const cards = nodes.filter((node) => build.nodeKind.get(node.id) === "card");
  const rootBoxes = clustered.roots
    .map((id) => byId.get(id))
    .filter((item): item is Box => Boolean(item));
  const tableBoxes = clustered.cards
    .filter((node) => node.kind === "table")
    .map((node) => byId.get(node.id))
    .filter((item): item is Box => Boolean(item));
  const xs = [...new Set(nodes.map((node) => Math.round(node.x)))].sort(
    (a, b) => a - b,
  );
  const maxX = xs[xs.length - 1] ?? 0;
  const tableLayerValues = tableBoxes.map((box) => layerOf(box, nodes));

  return {
    variant,
    nodes: nodes.length,
    edges: (laid.edges ?? []).length,
    excludedEdges: build.excludedEdges.length,
    width: Math.max(...nodes.map((node) => node.x + node.width)) + 40,
    height: Math.max(...nodes.map((node) => node.y + node.height)) + 40,
    layers: xs.length,
    rootFirst: rootBoxes.every((box) => Math.round(box.x) === xs[0]),
    tablesLast:
      tableBoxes.length > 0 &&
      tableBoxes.every((box) => Math.round(box.x) === maxX),
    tableLayer:
      tableLayerValues.length > 0 ? Math.max(...tableLayerValues) : null,
    maxLayer: xs.length - 1,
    bends: (laid.edges ?? []).reduce(
      (sum, edge) =>
        sum +
        (edge.sections ?? []).reduce(
          (sectionSum, section) => sectionSum + (section.bendPoints?.length ?? 0),
          0,
        ),
      0,
    ),
    overlaps: overlapCount(nodes),
    excludedCurveCardHits: excludedCurveCardHits(build.excludedEdges, byId, cards),
  };
}

describe("ELK spike", () => {
  it("chooses all-edge layout over deferred association curves", async () => {
    const result = fixture as unknown as AnalyzeResult;
    const clustered = clusterPrivate(
      mergeParallel(
        filterGraph(
          classifyGraph(result.graph),
          createDefaultViewState(result.graph),
        ),
      ),
    );

    const rows: SpikeMetrics[] = [];
    for (const variant of ["all-edges", "backbone-edges"] as const) {
      const build = buildElkGraph(clustered, { variant });
      const laid = (await runElkLayout(build.graph)) as ElkNode;
      rows.push(metricsFor(variant, clustered, laid, build));
    }

    const [allEdges, backboneEdges] = rows;
    console.log(JSON.stringify(rows, null, 2));

    expect(allEdges).toMatchObject({
      nodes: 57,
      edges: 78,
      excludedEdges: 0,
      rootFirst: true,
      tablesLast: true,
      overlaps: 0,
    });
    expect(allEdges!.layers).toBeLessThan(backboneEdges!.layers);
    expect(backboneEdges).toMatchObject({
      excludedEdges: 23,
      rootFirst: true,
      tablesLast: false,
      overlaps: 0,
    });
    expect(backboneEdges!.excludedCurveCardHits).toBeGreaterThan(0);
  });
});
