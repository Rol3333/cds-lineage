import { describe, expect, it } from "vitest";
import {
  LAYOUT_DIRECTION_STORAGE_KEY,
  readLayoutDirection,
} from "./layout-preference";

describe("layout preference", () => {
  it("uses the namespaced storage key", () => {
    expect(LAYOUT_DIRECTION_STORAGE_KEY).toBe("cds-visualiser.layout-direction");
  });

  it("restores valid values only", () => {
    expect(readLayoutDirection("RIGHT")).toBe("RIGHT");
    expect(readLayoutDirection("DOWN")).toBe("DOWN");
  });

  it("falls back to RIGHT for missing or invalid values", () => {
    for (const raw of [null, "", "right", "down", "diagonal", "true", "42"]) {
      expect(readLayoutDirection(raw)).toBe("RIGHT");
    }
  });
});
