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

const webp = new Uint8Array(26);
webp.set([0x52, 0x49, 0x46, 0x46], 0);
webp.set([0x57, 0x45, 0x42, 0x50], 8);
webp.set([0x56, 0x50, 0x38, 0x4c], 12);
const webpView = new DataView(webp.buffer);
webpView.setUint32(4, webp.length - 8, true);
webpView.setUint32(16, 5, true);
webp[20] = 0x2f;
webpView.setUint32(21, (1 | (1 << 14)) >>> 0, true);

const bin = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const json = {
  asset: { version: '2.0' },
  extensionsUsed: ['EXT_texture_webp'],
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
  images: [{ uri: 'tex.webp', mimeType: 'image/webp' }],
  textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
};

try {
  const { loadGltfModel } = await import('../../src/loaders/formats/gltf.js');
  const loaded = await loadGltfModel(JSON.stringify(json), {
    resourceAddress: 'dsh-resource://file/session/s/C:/workspace/test/a.gltf',
    readWorkspaceFile: async (_address, path) => ({
      ok: true,
      value: { data: path === 'tex.webp' ? webp : bin },
    }),
  });
  assert.equal(calls.length, 1, 'local glTF WebP images should use the ImageBitmap loader');
  assert.equal(fetches, 1, 'only the buffer may use fetch; the prefetched WebP Blob must not');
  assert.equal(calls[0].type, 'image/webp');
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

console.log('glTF WebP ImageBitmap texture path verified.');
