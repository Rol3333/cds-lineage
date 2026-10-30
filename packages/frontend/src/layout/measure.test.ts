import { describe, expect, it } from "vitest";
import type { DependencyNode } from "@cds-visualiser/shared";
import { CARD_MAX_HEIGHT, CARD_MIN_HEIGHT, estimateCardHeight } from "./measure";

function node(overrides: Partial<DependencyNode> = {}): DependencyNode {
  return {
    id: "A",
    name: "A",
    kind: "cds",
    depth: 0,
    status: "loaded",
    expandable: true,
    dependencies: [],
    ...overrides,
  };
}

describe("estimateCardHeight", () => {
  it("returns a minimum height for a short card", () => {
    expect(estimateCardHeight(node())).toBe(CARD_MIN_HEIGHT);
  });

  it("grows for a long wrapping title, many tags, and an error message", () => {
    const height = estimateCardHeight(
      node({
        name: "A_VERY_LONG_CDS_ENTITY_NAME_THAT_WRAPS_ACROSS_LINES",
        cacheHit: true,
        usedInProjection: false,
        columns: [{ name: "C", isKey: false, kind: "field" }],
        associations: [],
        parseErrors: [{ message: "bad", line: 1, column: 1 }],
        errorMessage: "A long error message that wraps onto several lines in the card.",
      }),
    );
    expect(height).toBeGreaterThan(CARD_MIN_HEIGHT + 30);
    expect(height).toBeLessThanOrEqual(CARD_MAX_HEIGHT);
  });
});
