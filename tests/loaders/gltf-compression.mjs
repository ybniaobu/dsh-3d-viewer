import assert from 'node:assert/strict';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeObject } from '../../src/core/model.js';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';

const dracoInstances = [];
class FakeDracoLoader {
  constructor() {
    this.paths = null;
    this.workerLimit = null;
    this.preloaded = false;
    this.disposed = false;
    dracoInstances.push(this);
  }

  setDecoderPath(paths) {
    this.paths = paths;
    return this;
  }

  setWorkerLimit(limit) {
    this.workerLimit = limit;
    return this;
  }

  preload() {
    this.preloaded = true;
    return this;
  }

  dispose() {
    this.disposed = true;
    return this;
  }
}
const fakeMeshopt = { ready: Promise.resolve(), supported: true };
const decoderRequests = [];

const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    decoderRequests.push(spec);
    if (spec === './client.decoders.draco.js') return { DRACOLoader: FakeDracoLoader };
    if (spec === './client.decoders.meshopt.js') return { MeshoptDecoder: fakeMeshopt };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};

const meshoptCalls = [];
const originalSetMeshopt = GLTFLoader.prototype.setMeshoptDecoder;
GLTFLoader.prototype.setMeshoptDecoder = function setMeshoptDecoder(decoder) {
  meshoptCalls.push(decoder);
  return originalSetMeshopt.call(this, decoder);
};

function documentWith(extensionsUsed = []) {
  return {
    asset: { version: '2.0' },
    ...(extensionsUsed.length > 0 ? { extensionsUsed } : {}),
    scene: 0,
    scenes: [{ nodes: [] }],
  };
}

function glbOf(json) {
  let jsonBytes = Buffer.from(JSON.stringify(json));
  while (jsonBytes.length % 4 !== 0) jsonBytes = Buffer.concat([jsonBytes, Buffer.from(' ')]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBytes.length, 8);
  const chunk = Buffer.alloc(8);
  chunk.writeUInt32LE(jsonBytes.length, 0);
  chunk.writeUInt32LE(0x4e4f534a, 4);
  return new Uint8Array(Buffer.concat([header, chunk, jsonBytes]));
}

async function loadAndRelease(data) {
  const loaded = await loadGltfModel(data, {});
  loaded.assets.dispose();
  disposeObject(loaded.object);
}

try {
  // 1. Uncompressed glTF and GLB must not fetch a decoder chunk.
  await loadAndRelease(JSON.stringify(documentWith()));
  await loadAndRelease(glbOf(documentWith()));
  assert.deepEqual(decoderRequests, [], 'ordinary glTF files must not load any decoder');

  // 2. A Draco glTF configures the decoder with the Host route URLs.
  await loadAndRelease(JSON.stringify(documentWith(['KHR_draco_mesh_compression'])));
  assert.deepEqual(decoderRequests, ['./client.decoders.draco.js']);
  assert.equal(dracoInstances.length, 1);
  const draco = dracoInstances[0];
  assert.deepEqual(draco.paths, {
    js: 'http://localhost/dsh-3d-viewer/decoders/draco/gltf/draco_wasm_wrapper.js?v=dev',
    wasm: 'http://localhost/dsh-3d-viewer/decoders/draco/gltf/draco_decoder.wasm?v=dev',
  });
  assert.equal(draco.workerLimit, 2);
  assert.equal(draco.preloaded, true);
  assert.equal(draco.disposed, true, 'a finished load must release its Draco workers');

  // 3. GLB detection works too, and the decoder chunk is fetched only once.
  await loadAndRelease(glbOf(documentWith(['KHR_draco_mesh_compression'])));
  assert.deepEqual(decoderRequests, ['./client.decoders.draco.js'], 'the decoder chunk is cached');
  assert.equal(dracoInstances.length, 2);
  assert.equal(dracoInstances[1].disposed, true);
  assert.deepEqual(dracoInstances[1].paths, draco.paths);

  // 4. Meshopt uses the inline-WASM decoder and requests only its own chunk.
  await loadAndRelease(JSON.stringify(documentWith(['EXT_meshopt_compression'])));
  assert.deepEqual(decoderRequests, [
    './client.decoders.draco.js',
    './client.decoders.meshopt.js',
  ]);
  assert.deepEqual(meshoptCalls, [fakeMeshopt]);

  // 5. KHR_meshopt_compression (supported by Three.js) triggers the same decoder.
  await loadAndRelease(JSON.stringify(documentWith(['KHR_meshopt_compression'])));
  assert.deepEqual(decoderRequests, [
    './client.decoders.draco.js',
    './client.decoders.meshopt.js',
  ]);
  assert.deepEqual(meshoptCalls, [fakeMeshopt, fakeMeshopt]);

  // 6. Both extensions in one file configure both decoders.
  await loadAndRelease(JSON.stringify(documentWith([
    'EXT_meshopt_compression',
    'KHR_draco_mesh_compression',
  ])));
  assert.equal(dracoInstances.length, 3);
  assert.equal(dracoInstances[2].disposed, true);
  assert.deepEqual(meshoptCalls, [fakeMeshopt, fakeMeshopt, fakeMeshopt]);
} finally {
  GLTFLoader.prototype.setMeshoptDecoder = originalSetMeshopt;
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
}

console.log('glTF compression decoder selection verified:', {
  chunks: decoderRequests,
  checks: ['no decoder for plain glTF', 'Draco URLs and worker limit', 'GLB detection', 'Meshopt', 'chunk caching'],
});
