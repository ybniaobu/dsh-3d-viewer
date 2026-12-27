import assert from 'node:assert/strict';
import { decodeTextureInWorker } from '../../src/core/workers/texture-worker-client.js';
import { installWorkerEnvironment } from '../helpers/worker.js';

const workers = [];
class HoldWorker {
  constructor() {
    this.terminated = false;
    workers.push(this);
    queueMicrotask(() => {
      this.onmessage?.({ data: { ready: true } });
    });
  }

  postMessage() {}

  terminate() {
    this.terminated = true;
  }
}

const restore = installWorkerEnvironment({
  WorkerClass: HoldWorker,
  workerSource: 'cancel-worker-source',
  objectUrl: 'blob:cancel-worker',
});

const controller = new AbortController();
let fallbackCalled = false;
const task = decodeTextureInWorker('exr', new Uint8Array([1]), async () => {
  fallbackCalled = true;
  throw new Error('fallback should not run after cancellation');
}, { signal: controller.signal });

await new Promise((resolve) => setTimeout(resolve, 0));
controller.abort();

await assert.rejects(task, (error) => error.name === 'AbortError');
assert.equal(workers.length, 2);
assert.equal(workers[0].terminated, true, 'the idle/active worker is terminated');
assert.equal(fallbackCalled, false);

restore();

console.log('Texture worker cancellation verified:', { terminated: workers[0].terminated });
