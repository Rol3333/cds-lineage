import { DEFAULT_LAYOUT_DIRECTION, type LayoutDirection } from "./to-elk-graph";

/** Namespaced localStorage key for the user's layout orientation preference. */
export const LAYOUT_DIRECTION_STORAGE_KEY = "cds-visualiser.layout-direction";

/**
 * Read a stored orientation. Only the two canonical values are accepted;
 * missing, malformed or arbitrary values safely fall back to `RIGHT`.
 */
export function readLayoutDirection(raw: string | null): LayoutDirection {
  return raw === "RIGHT" || raw === "DOWN" ? raw : DEFAULT_LAYOUT_DIRECTION;
}
