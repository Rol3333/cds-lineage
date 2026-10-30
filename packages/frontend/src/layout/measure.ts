import type { DependencyNode } from "@cds-visualiser/shared";

export const CARD_WIDTH = 240;
export const CARD_MIN_HEIGHT = 86;
export const CARD_MAX_HEIGHT = 190;

/**
 * Estimate the rendered card height before the first layout.
 *
 * The card CSS fixes the width at 240px, but its height depends on the title,
 * wrapped meta tags, and an optional error message. These numbers are
 * deliberately generous: the first layout only needs to avoid overlaps, and a
 * later measured-size pass corrects any remaining difference.
 */
export function estimateCardHeight(node: DependencyNode): number {
  const nameLines = Math.max(1, Math.ceil(node.name.length / 28));
  const tagCount =
    3 +
    (node.cacheHit ? 1 : 0) +
    (node.usedInProjection === false ? 1 : 0) +
    ((node.columns?.length ?? 0) > 0 ? 1 : 0) +
    ((node.associations?.length ?? 0) > 0 ? 1 : 0) +
    ((node.parseErrors?.length ?? 0) > 0 ? 1 : 0);
  const tagRows = Math.max(1, Math.ceil(tagCount / 3));

  let height = CARD_MIN_HEIGHT + (nameLines - 1) * 18 + (tagRows - 1) * 18;

  if (node.errorMessage && node.status !== "parse-error") {
    height += 6 + Math.max(1, Math.ceil(node.errorMessage.length / 34)) * 15;
  } else if (node.status === "parse-error") {
    height += 21;
  }

  return Math.min(CARD_MAX_HEIGHT, Math.max(CARD_MIN_HEIGHT, Math.round(height)));
}
