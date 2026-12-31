import assert from 'node:assert/strict';
import { installProgressEvent } from '../helpers/browser.js';

globalThis.self = globalThis;
installProgressEvent();

const originalCreateImageBitmap = globalThis.createImageBitmap;
const originalFetch = globalThis.fetch;
const calls = [];
let fetches = 0;
globalThis.createImageBitmap = async (blob, options) => {
  calls.push({ type: blob.type, options });
  return { width: 2, height: 2, close() {} };
};
globalThis.fetch = async (...args) => {
  fetches += 1;
  return originalFetch(...args);
};

const bmp = new Uint8Array(54);
const bmpView = new DataView(bmp.buffer);
bmp[0] = 0x42;
bmp[1] = 0x4d;
bmpView.setUint32(2, bmp.length, true);
bmpView.setUint32(10, bmp.length, true);
bmpView.setUint32(14, 40, true);
bmpView.setInt32(18, 2, true);
bmpView.setInt32(22, 2, true);

const bin = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const json = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'Tri', mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  accessors: [{
    bufferView: 0,
    componentType: 5126,
    count: 3,
    type: 'VEC3',
    min: [0, 0, 0],
    max: [1, 1, 0],
  }],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 }],
  buffers: [{ uri: 'tri.bin', byteLength: 36 }],
  images: [{ uri: 'tex.bmp', mimeType: 'image/bmp' }],
  textures: [{ source: 0 }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
};

try {
  const { loadGltfModel } = await import('../../src/loaders/formats/gltf.js');
  const loaded = await loadGltfModel(JSON.stringify(json), {
    resourceAddress: 'dsh-resource://file/session/s/C:/workspace/test/a.gltf',
    readWorkspaceFile: async (_address, path) => ({
      ok: true,
      value: { data: path === 'tex.bmp' ? bmp : bin },
    }),
  });
  assert.equal(calls.length, 1, 'local glTF BMP images should use the ImageBitmap loader');
  assert.equal(fetches, 1, 'only the buffer may use fetch; the prefetched BMP Blob must not');
  assert.equal(calls[0].type, 'image/bmp');
  assert.equal(calls[0].options?.imageOrientation ?? 'none', 'none');
  const materials = [];
  loaded.object.traverse((node) => {
    if (node.material !== undefined) materials.push(node.material);
  });
  assert.equal(materials[0].map.image.width, 2);
  loaded.assets.dispose();
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
  if (originalFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = originalFetch;
}

console.log('glTF BMP ImageBitmap texture path verified.');
