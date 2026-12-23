/**
 * Ejecuta el Web Worker real (`src/worker/sim.worker.ts`) en un hilo de Node
 * (`worker_threads`), imitando `self.postMessage` / `self.onmessage`.
 */
import { parentPort } from 'node:worker_threads';

const port = parentPort!;
(globalThis as unknown as { self: unknown }).self = {
  postMessage: (msg: unknown, transfer?: readonly ArrayBuffer[]) => port.postMessage(msg, transfer as ArrayBuffer[] | undefined),
  set onmessage(fn: (e: { data: unknown }) => void) {
    port.on('message', (data) => fn({ data }));
  },
};
await import('../../src/worker/sim.worker.ts');
