import ELK from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import type { ElkNode } from "elkjs/lib/elk-api";

let instance: InstanceType<typeof ELK> | null = null;

function elk(): InstanceType<typeof ELK> {
  if (!instance) {
    instance = new ELK({ workerUrl });
  }
  return instance;
}

/**
 * Run ELK in its bundled web worker. The worker script is emitted as a separate
 * asset by Vite and is only requested when the first layout runs.
 */
export async function layoutWithWorker(graph: ElkNode): Promise<ElkNode> {
  return elk().layout(graph, { logging: false });
}

export function disposeElkWorker(): void {
  instance?.terminateWorker();
  instance = null;
}
