import assert from 'node:assert/strict';

globalThis.self = globalThis;
if (typeof globalThis.ProgressEvent === 'undefined') {
  globalThis.ProgressEvent = class ProgressEvent extends Event {
    constructor(type, init = {}) {
      super(type);
      this.lengthComputable = Boolean(init.lengthComputable);
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  };
}

const originalCreateImageBitmap = globalThis.createImageBitmap;
const originalFetch = globalThis.fetch;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;
const createdUrls = new Set();
const revokedUrls = new Set();
URL.createObjectURL = (blob) => {
  const url = originalCreateObjectURL.call(URL, blob);
  createdUrls.add(url);
  return url;
};
URL.revokeObjectURL = (url) => {
  revokedUrls.add(url);
  originalRevokeObjectURL.call(URL, url);
};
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

const png = new Uint8Array(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
png.set([0x49, 0x48, 0x44, 0x52], 12);
const view = new DataView(png.buffer);
view.setUint32(16, 2);
view.setUint32(20, 2);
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
  images: [{ uri: 'tex.png' }],
  textures: [{ source: 0 }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
};

try {
  const { loadGltfModel } = await import('../../src/loaders/formats/gltf.js');
  const loaded = await loadGltfModel(JSON.stringify(json), {
    resourceAddress: 'dsh-resource://file/session/s/C:/workspace/test/a.gltf',
    readWorkspaceFile: async (_address, path) => ({
      ok: true,
      value: { data: path === 'tex.png' ? png : bin },
    }),
  });
  assert.equal(calls.length, 1, 'local glTF PNG images should use the ImageBitmap loader');
  assert.equal(fetches, 1, 'only the buffer may use fetch; the prefetched image Blob must not');
  assert.equal(calls[0].type, 'image/png');
  assert.equal(calls[0].options?.imageOrientation ?? 'none', 'none');
  const materials = [];
  loaded.object.traverse((node) => {
    if (node.material !== undefined) materials.push(node.material);
  });
  assert.equal(materials[0].map.image.width, 2);
  assert.equal(
    createdUrls.size >= 2
      && [...createdUrls].every((url) => revokedUrls.has(url)),
    true,
    'glTF buffer and image blob URLs must be revoked as soon as parsing finishes',
  );
  loaded.assets.dispose();
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
  if (originalFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = originalFetch;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
}

console.log('glTF ImageBitmap texture path verified.');
