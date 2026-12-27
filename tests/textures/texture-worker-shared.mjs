import assert from 'node:assert/strict';
import { makeHdrHeader } from '../helpers/fixtures.js';
import {
  createDecodeWorkerClass,
  installWorkerEnvironment,
} from '../helpers/worker.js';

const firstModule = await import('../../src/core/workers/texture-worker-client.js?shared=a');
const secondModule = await import('../../src/core/workers/texture-worker-client.js?shared=b');

const workers = [];
const restore = installWorkerEnvironment({
  WorkerClass: createDecodeWorkerClass(workers),
  workerSource: 'shared-worker-source',
});

const fallback = async () => {
  throw new Error('fallback must not run when workers are available');
};

const hdrHeader = makeHdrHeader();
const [first, second] = await Promise.all([
  firstModule.decodeTextureInWorker('exr', new Uint8Array([1]), fallback),
  secondModule.decodeTextureInWorker('hdr', hdrHeader, fallback),
]);

assert.equal(workers.length, 2, 'separate bundle copies must share one worker pool');
assert.equal(first.image.width, 1);
assert.equal(second.image.width, 1);
first.dispose();
second.dispose();

restore();

console.log('Shared texture worker pool verified:', { workers: workers.length });
