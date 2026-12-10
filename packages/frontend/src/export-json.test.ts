import { describe, expect, it } from "vitest";
import type { AnalyzeResult } from "@cds-visualiser/shared";
import { buildExportedGraph, exportedLayoutDirection, serializeExport, type ExportedGraph } from "./export-json";
import { renderInteractiveHtml } from "./export-interactive-html";

function makeResult(): AnalyzeResult {
  return {
    graph: {
      rootId: "ZTEST",
      maxDepth: 2,
      nodes: [
        {
          id: "ZTEST",
          name: "ZTEST",
          kind: "cds",
          depth: 0,
          status: "loaded",
          expandable: true,
          dependencies: ["I_TABLE"],
          columns: [
            { name: "ClientKey", isKey: true, kind: "projection", type: "abap.clnt" },
            {
              name: "Derived",
              isKey: false,
              kind: "projection",
              expression: "concat(a, b) <with> & special „chars”",
            },
          ],
          associations: [
            {
              name: "_ToTable",
              target: "I_TABLE",
              associationKind: "association",
              cardinality: "[0..1]",
              condition: "$projection.ClientKey = _ToTable.Client",
              usedInProjection: true,
            },
          ],
        },
        {
          id: "I_TABLE",
          name: "I_TABLE",
          kind: "table",
          depth: 1,
          status: "loaded",
          expandable: false,
          dependencies: [],
        },
      ],
      edges: [
        {
          id: "ZTEST->I_TABLE",
          from: "ZTEST",
          to: "I_TABLE",
          sourceRole: "association",
          relationship: {
            kind: "association",
            alias: "_ToTable",
            cardinality: "[0..1]",
            condition: "$projection.ClientKey = _ToTable.Client",
          },
        },
      ],
      warnings: [],
      diagnostics: [],
    },
    truncated: false,
  };
}

function makeExport(): ExportedGraph {
  return {
    schemaVersion: 2,
    kind: "cds-visualiser-graph",
    exportedAt: "2026-11-04T12:00:00.000Z",
    layoutDirection: "RIGHT",
    systemKey: "DS4-100",
    graph: makeResult().graph,
    layout: {
      ZTEST: { x: 0, y: 0, width: 240, height: 90 },
      I_TABLE: { x: 340, y: 20, width: 240, height: 70 },
    },
    sources: {
      ZTEST: "define view entity ZTEST as select from I_TABLE\n{ key Client }\n/* „lietuviška” <annotacija> */",
    },
  };
}

describe("buildExportedGraph", () => {
  it("builds a versioned payload with graph and layout", async () => {
    const data = await buildExportedGraph({
      result: makeResult(),
      layout: { ZTEST: { x: 0, y: 0, width: 240, height: 90 } },
      systemKey: "DS4-100",
      includeSources: false,
    });
    expect(data.schemaVersion).toBe(2);
    expect(data.kind).toBe("cds-visualiser-graph");
    expect(data.graph.nodes).toHaveLength(2);
    expect(data.layout.ZTEST).toBeDefined();
    expect(data.systemKey).toBe("DS4-100");
    expect(data.layoutDirection).toBe("RIGHT");
  });

  it("records the completed layout direction alongside matching boxes", async () => {
    const layout = { ZTEST: { x: 0, y: 0, width: 240, height: 90 } };
    const vertical = await buildExportedGraph({
      result: makeResult(),
      layout,
      direction: "DOWN",
      includeSources: false,
    });
    expect(vertical.schemaVersion).toBe(2);
    expect(vertical.layoutDirection).toBe("DOWN");
    expect(vertical.layout).toEqual(layout);
  });
});

describe("exportedLayoutDirection", () => {
  it("defaults to RIGHT for legacy v1 payloads and invalid values", () => {
    expect(exportedLayoutDirection({})).toBe("RIGHT");
    expect(exportedLayoutDirection({ layoutDirection: "DOWN" })).toBe("DOWN");
    expect(exportedLayoutDirection({ layoutDirection: "RIGHT" })).toBe("RIGHT");
    expect(exportedLayoutDirection({ layoutDirection: "diagonal" })).toBe("RIGHT");
  });
});

describe("serializeExport", () => {
  it("escapes characters that could break out of script/JSON contexts", () => {
    const serialized = serializeExport(makeExport());
    expect(serialized).not.toContain("</script");
    expect(serialized).not.toMatch(/\u2028|\u2029/);
    const parsed = JSON.parse(serialized) as ExportedGraph;
    expect(parsed.sources.ZTEST).toContain("„lietuviška”");
    expect(parsed.graph.nodes[0]!.columns![1]!.expression).toContain("<with> & special");
  });
});

describe("renderInteractiveHtml", () => {
  it("embeds the serialized data and the standalone viewer", () => {
    const html = renderInteractiveHtml(makeExport());
    expect(html).toContain('type="application/json" id="export-data"');
    expect(html).toContain("Download JSON");
    expect(html).toContain("ZTEST");
    // The embedded payload must not terminate the script tag early.
    const scriptStart = html.indexOf('id="export-data">');
    const scriptEnd = html.indexOf("</script>", scriptStart);
    expect(scriptEnd).toBeGreaterThan(scriptStart);
    const payload = html.slice(
      scriptStart + 'id="export-data">'.length,
      scriptEnd,
    );
    expect(() => JSON.parse(payload)).not.toThrow();
    // No remote resources (the only http:// occurrences are the SVG
    // namespace URIs, which are identifiers, not fetched resources).
    const remote = html.match(/https?:\/\/[^"'\s]+/g) ?? [];
    expect(
      remote.every((url) => url.startsWith("http://www.w3.org/")),
    ).toBe(true);
    expect(html).not.toMatch(/\ssrc=/);
  });

  it("embeds the direction and vertical edge geometry for DOWN", () => {
    const data = makeExport();
    data.layoutDirection = "DOWN";
    const html = renderInteractiveHtml(data);
    expect(html).toContain("top to bottom");
    expect(html).toContain('"layoutDirection":"DOWN"');
    expect(html).toContain("var vertical = data.layoutDirection === \"DOWN\"");
    expect(html).toContain("var midY = (sy + ty) / 2");
  });

  it("escapes the header title", () => {
    const data = makeExport();
    data.graph.rootId = 'Z<"X">';
    const html = renderInteractiveHtml(data);
    const escaped =
      "Z" + "&" + "lt;" + "&" + "quot;" + "X" + "&" + "quot;" + "&" + "gt;";
    expect(html).toContain(escaped);
  });
});
