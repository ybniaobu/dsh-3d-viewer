import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BufferAttribute, BufferGeometry, LinearSRGBColorSpace } from 'three';
import { disposeObject } from '../../src/core/model.js';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';

let activeLoader = null;
class FakeDracoLoader {
  constructor() {
    activeLoader = this;
    this.paths = null;
    this.workerLimit = null;
    this.preloaded = false;
    this.disposed = false;
    this.decode = null;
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

  decodeDracoFile(buffer, callback, attributeIDs, attributeTypes, vertexColorSpace, onError) {
    try {
      this.decode = {
        byteLength: buffer.byteLength,
        attributeIDs,
        attributeTypes,
        vertexColorSpace,
      };
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        'position',
        new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
      );
      callback(geometry);
    } catch (error) {
      onError?.(error);
    }
  }
}

const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.decoders.draco.js') return { DRACOLoader: FakeDracoLoader };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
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
    assert.equal(mesh.geometry.getAttribute('position').count, 3);

    const loader = activeLoader;
    assert.ok(loader, 'GLTFLoader must use the DRACOLoader provided by the plugin');
    assert.equal(loader.preloaded, true);
    assert.equal(loader.workerLimit, 2);
    assert.deepEqual(loader.paths, {
      js: 'http://localhost/dsh-3d-viewer/decoders/draco/gltf/draco_wasm_wrapper.js?v=dev',
      wasm: 'http://localhost/dsh-3d-viewer/decoders/draco/gltf/draco_decoder.wasm?v=dev',
    });
    assert.ok(loader.decode.byteLength > 0, 'GLTFLoader must pass the compressed bufferView to Draco');
    assert.deepEqual(Object.keys(loader.decode.attributeIDs), ['position']);
    assert.equal(loader.decode.attributeTypes.position, 'Float32Array');
    assert.equal(loader.decode.vertexColorSpace, LinearSRGBColorSpace);
    assert.equal(loader.disposed, true, 'the decoder must be released after loading');
  } finally {
    loaded.assets.dispose();
    disposeObject(loaded.object);
  }
} finally {
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
}

console.log('Draco-compressed GLB wiring verified with the real compressed fixture.');
