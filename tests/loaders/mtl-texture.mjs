import assert from 'node:assert/strict';
import { loadModelBytes } from '../../src/loaders/model-loader.js';
import { loadObjModel } from '../../src/loaders/formats/obj.js';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';
import { WHITE_PIXEL } from '../../src/loaders/workspace/read.js';
import { disposeObject } from '../../src/core/model.js';
import { installImageElement } from '../helpers/browser.js';

globalThis.__DSH3DV_REQUIRE__ = {
  async: async () => ({ loadObjModel }),
};

installImageElement();

const encoder = new TextEncoder();
const obj = `# textured material test
mtllib textured.mtl
o triangle
v 0 0 0
v 1 0 0
v 0 1 0
usemtl red
f 1 2 3
`;
const mtl = `newmtl red
Kd 1 0 0
map_Kd texture.png
newmtl unused
Kd 0 0 1
map_Kd unused.png
`;
const textureBytes = new Uint8Array([137, 80, 78, 71]);

const reads = [];
const readWorkspaceFile = async (_address, path) => {
  reads.push(path);
  if (path === 'textured.mtl') {
    return {
      ok: true,
      value: { data: encoder.encode(mtl), absolutePath: 'F:/workspace/samples/textured.mtl' },
    };
  }
  if (path === 'texture.png') {
    return {
      ok: true,
      value: { data: textureBytes, absolutePath: 'F:/workspace/samples/texture.png' },
    };
  }
  return { ok: false, error: { message: `missing ${path}` } };
};

const loaded = await loadModelBytes(encoder.encode(obj), 'obj', {
  resourceAddress: 'dsh-resource://file/session/session-1/C:/workspace/samples/textured.obj',
  readWorkspaceFile,
});
const mesh = loaded.object.children.find((child) => child.isMesh);
assert.ok(mesh);
assert.ok(mesh.material.map, 'MTL diffuse map should be attached');
assert.ok(mesh.material.map.image, 'texture image should be loaded');
assert.equal(mesh.material.map.image.src.startsWith('blob:'), true);
assert.deepEqual(reads.sort(), ['texture.png', 'textured.mtl']);
assert.equal(reads.includes('unused.png'), false, 'unused MTL materials must not preload textures');

loaded.assets.dispose();
disposeObject(loaded.object);

const cumulativeObj = `# cumulative textured libraries
mtllib a.mtl b.mtl
v 0 0 0
v 1 0 0
v 0 1 0
o red
usemtl red
f 1 2 3
o blue
usemtl blue
f 1 2 3
`;
const mtlA = `newmtl red
Kd 1 0 0
map_Kd a.png
`;
const mtlB = `newmtl blue
Kd 0 0 1
map_Kd b.png
`;
const cumulativeReads = [];
const cumulativeReadWorkspaceFile = async (_address, path) => {
  cumulativeReads.push(path);
  if (path === 'a.mtl') {
    return {
      ok: true,
      value: { data: encoder.encode(mtlA), absolutePath: 'F:/workspace/samples/a.mtl' },
    };
  }
  if (path === 'b.mtl') {
    return {
      ok: true,
      value: { data: encoder.encode(mtlB), absolutePath: 'F:/workspace/samples/b.mtl' },
    };
  }
  if (path === 'a.png' || path === 'b.png') {
    return {
      ok: true,
      value: { data: textureBytes, absolutePath: `F:/workspace/samples/${path}` },
    };
  }
  return { ok: false, error: { message: `missing ${path}` } };
};

const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;
const createdObjectUrls = new Set();
const revokedObjectUrls = new Set();
URL.createObjectURL = (blob) => {
  const url = originalCreateObjectUrl.call(URL, blob);
  createdObjectUrls.add(url);
  return url;
};
URL.revokeObjectURL = (url) => {
  revokedObjectUrls.add(url);
  originalRevokeObjectUrl.call(URL, url);
};
try {
  const loadedCumulative = await loadModelBytes(encoder.encode(cumulativeObj), 'obj', {
    resourceAddress: 'dsh-resource://file/session/session-1/C:/workspace/samples/textured.obj',
    readWorkspaceFile: cumulativeReadWorkspaceFile,
  });
  assert.deepEqual(
    cumulativeReads.sort(),
    ['a.mtl', 'a.mtl b.mtl', 'a.png', 'b.mtl', 'b.png'],
    'textures from every successfully loaded MTL library must be read',
  );
  const texturedMeshes = [];
  loadedCumulative.object.traverse((node) => {
    if (node.isMesh !== true) return;
    texturedMeshes.push(node.material.name);
    assert.ok(node.material.map?.image, `${node.material.name} must keep its texture image`);
    assert.equal(node.material.map.image.src.startsWith('blob:'), true);
  });
  assert.deepEqual(texturedMeshes.sort(), ['blue', 'red']);
  assert.equal(typeof loadedCumulative.assets.settle, 'function');
  assert.equal(typeof loadedCumulative.assets.onTextureLoad, 'function');

  const textureUrls = [...createdObjectUrls];
  assert.equal(textureUrls.length >= 2, true, 'both MTL libraries must create texture URLs');
  loadedCumulative.assets.dispose();
  disposeObject(loadedCumulative.object);
  assert.equal(
    textureUrls.every((url) => revokedObjectUrls.has(url)),
    true,
    'disposing the combined asset controller must release every MTL library texture URL',
  );
} finally {
  URL.createObjectURL = originalCreateObjectUrl;
  URL.revokeObjectURL = originalRevokeObjectUrl;
}

// Libraries in one OBJ share source and decoded-byte accounting. Two small
// textures that would each fit a per-library budget must still fail together.
const sharedBudgetReads = [];
const sharedBudgetSignals = [];
const sharedBudgetRead = async (_address, path, options) => {
  sharedBudgetReads.push(path);
  if (path.endsWith('.png')) sharedBudgetSignals.push(options?.signal);
  if (path === 'a.mtl') {
    return {
      ok: true,
      value: { data: encoder.encode(mtlA), absolutePath: 'F:/workspace/samples/a.mtl' },
    };
  }
  if (path === 'b.mtl') {
    return {
      ok: true,
      value: { data: encoder.encode(mtlB), absolutePath: 'F:/workspace/samples/b.mtl' },
    };
  }
  if (path === 'a.png' || path === 'b.png') {
    return {
      ok: true,
      value: { data: textureBytes, absolutePath: `F:/workspace/samples/${path}` },
    };
  }
  return { ok: false, error: { message: `missing ${path}` } };
};
await assert.rejects(
  loadModelBytes(encoder.encode(cumulativeObj), 'obj', {
    resourceAddress: 'dsh-resource://file/session/session-1/C:/workspace/samples/textured.obj',
    readWorkspaceFile: sharedBudgetRead,
    textureMemoryBytes: textureBytes.byteLength + 1,
  }),
  (error) => error?.code === 'resource-limit',
  'OBJ material libraries must share one aggregate texture budget',
);
assert.ok(sharedBudgetSignals.length >= 1);
assert.equal(
  sharedBudgetSignals.every((signal) => signal?.aborted === true),
  true,
  'a shared budget failure must cancel texture reads from every MTL library',
);

const dedupeReads = [];
const dedupeAssets = createWorkspaceAssetLoader({
  readFile: async (path) => {
    dedupeReads.push(path);
    return { ok: true, value: { data: textureBytes } };
  },
  onWarn: () => {},
});
const dedupeHandler = dedupeAssets.manager.getHandler('texture.png');
const first = dedupeHandler.load('texture.png');
const second = dedupeHandler.load('texture.png');
await dedupeAssets.settle();
assert.equal(dedupeReads.length, 1, 'the same path must be read only once');
assert.notEqual(first, second, 'each material gets its own Texture object');
assert.ok(first.image && second.image);
dedupeAssets.dispose();

const externalReads = [];
const externalAssets = createWorkspaceAssetLoader({
  readFile: async (path) => {
    externalReads.push(path);
    return { ok: true, value: { data: textureBytes } };
  },
  onWarn: () => {},
});
const externalLoader = externalAssets.manager.getHandler('texture.png');
const externalTexture = externalLoader.load('https://example.com/remote.png');
await externalAssets.settle();
assert.equal(externalReads.length, 0, 'external image URLs must not be read from the workspace');
assert.equal(
  externalTexture.image.src,
  WHITE_PIXEL,
  'external image URLs must resolve to the inline placeholder before ImageLoader',
);
externalAssets.dispose();

console.log('OBJ MTL texture verified:', {
  reads,
  mapImage: mesh.material.map.image.src.startsWith('blob:'),
  dedupedReads: dedupeReads,
});
