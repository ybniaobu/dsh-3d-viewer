import assert from 'node:assert/strict';
import { decodeTextureInWorker } from '../../src/core/workers/texture-worker-client.js';
import { installWorkerEnvironment } from '../helpers/worker.js';

class FailingWorker {
  constructor() {
    this.onmessage = null;
    this.onerror = null;
    this.onmessageerror = null;
    this.terminated = false;
    queueMicrotask(() => this.onerror?.({ message: 'worker startup failed' }));
  }

  postMessage() {
    throw new Error('input must not be transferred before the worker is ready');
  }

  terminate() {
    this.terminated = true;
  }
}

const restore = installWorkerEnvironment({
  WorkerClass: FailingWorker,
  workerSource: 'failing-worker-source',
  navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
  objectUrl: 'blob:failing-worker',
});

const bytes = new Uint8Array([7, 8, 9]);
let fallbackInput = null;
const result = await decodeTextureInWorker('exr', bytes, async (_format, data) => {
  fallbackInput = data;
  return { fallback: true };
}, { transfer: true });

assert.equal(result.fallback, true);
assert.equal(fallbackInput, bytes);
assert.deepEqual([...bytes], [7, 8, 9], 'startup failure must not detach the caller buffer');

restore();

console.log('Worker startup fallback verified:', { fallbackInput: fallbackInput.length });
