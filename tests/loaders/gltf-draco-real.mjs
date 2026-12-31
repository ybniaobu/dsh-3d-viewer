import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Worker as NodeWorker } from 'node:worker_threads';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { createDecoderRoute } from '../../config/index.js';
import { disposeObject } from '../../src/core/model.js';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';
import { installProgressEvent } from '../helpers/browser.js';

installProgressEvent();

// DRACOLoader turns its concatenated decoder source into a Blob URL and runs it
// in a Worker. Node has no DOM Worker, so map Blob URLs ourselves and run the
// source in a worker_threads worker with the small worker globals Emscripten
// and DRACOLoader expect.
const blobs = new Map();
let blobId = 0;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');

URL.createObjectURL = (blob) => {
  const url = `blob:gltf-draco-test-${blobId++}`;
  blobs.set(url, blob);
  return url;
};
URL.revokeObjectURL = (url) => {
  blobs.delete(url);
};

class TestWorker {
  constructor(url) {
    this.onmessage = null;
    this.worker = null;
    this.queue = [];
    this.ready = blobs.get(url).text().then((source) => {
      const prelude = [
        "const { parentPort } = require('node:worker_threads');",
        'globalThis.self = globalThis;',
        'globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);',
        "parentPort.on('message', (data) => { if (typeof globalThis.onmessage === 'function') globalThis.onmessage({ data }); });",
      ].join('\n');
      this.worker = new NodeWorker(`${prelude}\n${source}`, { eval: true });
      this.worker.on('message', (data) => this.onmessage?.({ data }));
      this.worker.on('error', (error) => {
        throw error;
      });
      for (const [message, transfer] of this.queue) this.worker.postMessage(message, transfer);
      this.queue = [];
      return this.worker;
    });
  }

  postMessage(message, transfer) {
    if (this.worker !== null) this.worker.postMessage(message, transfer);
    else this.queue.push([message, transfer]);
  }

  terminate() {
    return this.ready.then(() => this.worker?.terminate());
  }
}
globalThis.Worker = TestWorker;

const route = createDecoderRoute();
const server = createServer((request, response) => {
  void route.handler(request, response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address();
globalThis.location = { origin: `http://127.0.0.1:${port}` };
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.decoders.draco.js') return { DRACOLoader };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};

const originalDispose = DRACOLoader.prototype.dispose;
let disposeCalls = 0;
DRACOLoader.prototype.dispose = function dispose() {
  disposeCalls += 1;
  return originalDispose.call(this);
};

try {
  const bytes = await readFile(new URL('../fixtures/triangle-draco.glb', import.meta.url));
  const loaded = await loadGltfModel(new Uint8Array(bytes), {});
  try {
    let mesh = null;
    loaded.object.traverse((node) => {
      if (node.isMesh === true) mesh = node;
    });
    assert.ok(mesh, 'the Draco-compressed triangle must produce a mesh');
    const position = mesh.geometry.getAttribute('position');
    assert.equal(position.count, 3);
    assert.equal(mesh.geometry.getIndex().count, 3);

    mesh.updateWorldMatrix(true, false);
    const points = [];
    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index);
      const y = position.getY(index);
      const z = position.getZ(index);
      const e = mesh.matrixWorld.elements;
      points.push([
        e[0] * x + e[4] * y + e[8] * z + e[12],
        e[1] * x + e[5] * y + e[9] * z + e[13],
        e[2] * x + e[6] * y + e[10] * z + e[14],
      ].map((value) => Math.round(value * 1000) / 1000));
    }
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    assert.deepEqual(points, [[0, 0, 0], [0, 1, 0], [1, 0, 0]]);
  } finally {
    loaded.assets.dispose();
    disposeObject(loaded.object);
  }
  assert.equal(disposeCalls, 1, 'the real DRACOLoader must be disposed after the load');
} finally {
  DRACOLoader.prototype.dispose = originalDispose;
  server.closeAllConnections?.();
  await new Promise((done) => server.close(done));
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  if (originalWorker === undefined) delete globalThis.Worker;
  else Object.defineProperty(globalThis, 'Worker', originalWorker);
  if (originalLocation === undefined) delete globalThis.location;
  else Object.defineProperty(globalThis, 'location', originalLocation);
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
}

console.log('Draco-compressed GLB decoded with the real decoder through the Host route.');
