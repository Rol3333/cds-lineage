import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";

/**
 * Main-thread ELK runner used by tests and as the fallback when a worker cannot
 * be created. Browser code should use `elk-worker-client.ts` so layout does not
 * block the UI.
 */
export async function runElkLayout(graph: ElkNode): Promise<ElkNode> {
  const elk = new ELK();
  return elk.layout(graph, { logging: false });
}
