import assert from 'node:assert/strict';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';

const dracoDocument = JSON.stringify({
  asset: { version: '2.0' },
  extensionsUsed: ['KHR_draco_mesh_compression'],
  scene: 0,
  scenes: [{ nodes: [] }],
});

let dracoCreated = 0;
let dracoDisposed = false;
class FakeDracoLoader {
  constructor() {
    dracoCreated += 1;
    this.disposed = false;
  }

  setDecoderPath() {
    return this;
  }

  setWorkerLimit() {
    return this;
  }

  preload() {
    return this;
  }

  dispose() {
    this.disposed = true;
    dracoDisposed = true;
    return this;
  }
}

let failure = null;
let pending = null;
let onRequest = null;

const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    onRequest?.(spec);
    if (failure !== null) throw failure;
    if (pending !== null) return pending.promise;
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};

try {
  // 1. A decoder chunk that cannot be fetched rejects the model load.
  failure = new Error('decoder chunk unavailable');
  await assert.rejects(
    loadGltfModel(dracoDocument, {}),
    /decoder chunk unavailable/,
  );
  assert.equal(dracoCreated, 0);
  failure = null;

  // 2. Cancelling while the decoder chunk is in flight releases the loader
  //    that was created once the chunk finally arrives, and does not parse.
  let releaseModule;
  pending = {
    promise: new Promise((resolve) => {
      releaseModule = resolve;
    }),
  };
  let requested;
  const requestedPromise = new Promise((resolve) => {
    requested = resolve;
  });
  onRequest = () => requested();

  const controller = new AbortController();
  const task = loadGltfModel(dracoDocument, { signal: controller.signal });
  await requestedPromise;
  controller.abort();
  releaseModule({ DRACOLoader: FakeDracoLoader });
  pending = null;
  onRequest = null;

  await assert.rejects(task, (error) => {
    assert.equal(error?.name, 'AbortError');
    return true;
  });
  assert.equal(dracoCreated, 1);
  assert.equal(dracoDisposed, true, 'cancellation must release the created Draco loader');
} finally {
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
}

console.log('glTF decoder failure handling verified:', {
  checks: ['decoder chunk rejection', 'AbortSignal during decoder loading'],
});
