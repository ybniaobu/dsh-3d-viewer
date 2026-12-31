import assert from 'node:assert/strict';
import {
  configureTextureWorkerCount,
  decodeTextureInWorker,
  textureWorkerCount,
} from '../../src/core/workers/texture-worker-client.js';
import { makeHdrHeader } from '../helpers/fixtures.js';
import { makeTiff } from '../helpers/tiff.js';
import {
  createDecodeWorkerClass,
  installWorkerEnvironment,
} from '../helpers/worker.js';

assert.equal(textureWorkerCount({ hardwareConcurrency: 8, deviceMemory: 8 }), 4);
assert.equal(textureWorkerCount({ hardwareConcurrency: 8, deviceMemory: 4 }), 1);
assert.equal(textureWorkerCount({ hardwareConcurrency: 4 }), 2);
assert.equal(textureWorkerCount({}), 2);

const workers = [];
const restore = installWorkerEnvironment({
  WorkerClass: createDecodeWorkerClass(workers),
  workerSource: 'mock-worker-source',
});

const fallback = async () => {
  throw new Error('fallback must not run when workers are available');
};

const hdrHeader = makeHdrHeader();
const [first, second] = await Promise.all([
  decodeTextureInWorker('exr', new Uint8Array([1]), fallback),
  decodeTextureInWorker('hdr', hdrHeader, fallback),
]);

assert.equal(workers.length, 2, 'a small worker pair is created');
assert.equal(workers[0].posted, 1);
assert.equal(workers[1].posted, 1);
assert.equal(first.image.width, 1);
assert.equal(second.image.width, 1);
first.dispose();
second.dispose();

const transferredBytes = new Uint8Array([3]);
const transferred = await decodeTextureInWorker('exr', transferredBytes, fallback, { transfer: true });
assert.equal(workers[0].lastTransfer[0], transferredBytes.buffer, 'owned material buffers are transferred, not copied');
transferred.dispose();

const tga = await decodeTextureInWorker('tga', new Uint8Array(18), fallback);
assert.equal(workers[0].posted + workers[1].posted, 4, 'TGA must also be dispatched to a worker');
assert.equal(tga.image.width, 1);
assert.equal(tga.flipY, true);
tga.dispose();

const tiff = await decodeTextureInWorker('tiff', makeTiff({
  width: 1,
  height: 1,
  segments: [new Uint8Array(3)],
}), fallback);
assert.equal(workers[0].posted + workers[1].posted, 5, 'TIFF must also be dispatched to a worker');
assert.equal(tiff.image.width, 1);
assert.equal(tiff.flipY, true);
assert.equal(tiff.generateMipmaps, true);
tiff.dispose();

configureTextureWorkerCount(4);
const fourWorkers = await decodeTextureInWorker('tga', new Uint8Array(18), fallback);
assert.equal(workers.length, 4, 'explicit concurrency can grow the pool to four workers');
fourWorkers.dispose();

restore();

console.log('Texture worker pool verified:', { workers: workers.length });
