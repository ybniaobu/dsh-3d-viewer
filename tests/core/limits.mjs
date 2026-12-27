import assert from 'node:assert/strict';
import {
  BufferGeometry,
  Cache,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  Sprite,
  SpriteMaterial,
  Texture,
} from 'three';
import {
  MAX_MODEL_BYTES,
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_DIMENSION,
  assertTextureDimensions,
  normalizeMemoryBudgetSettings,
  resolveMemoryBudgetProfile,
  totalTextureBudget,
} from '../../src/core/limits.js';
import {
  collectModelStats,
  limitModelTextureResolution,
  validateModelTextures,
} from '../../src/core/model.js';
import { resizeTextureImage } from '../../src/core/texture-image.js';

assert.doesNotThrow(() => assertTextureDimensions(1024, 1024));
assert.doesNotThrow(() => assertTextureDimensions(MAX_TEXTURE_DIMENSION, MAX_TEXTURE_DIMENSION));
assert.throws(() => assertTextureDimensions(MAX_TEXTURE_DIMENSION + 1, 1), /edge limit/);
assert.equal(MAX_MODEL_BYTES, 1024 * 1024 * 1024);
assert.equal(MAX_TEXTURE_BYTES, 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 4, hardwareConcurrency: 8 }), 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 8, hardwareConcurrency: 4 }), 2 * 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 8, hardwareConcurrency: 8 }), 4 * 1024 * 1024 * 1024);
assert.deepEqual(normalizeMemoryBudgetSettings({
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 1024,
  textureResolutionLimit: 2048,
  previewCacheBudget: 'off',
  modelFileLimit: 2048,
  documentCacheBudget: 0,
  textureWorkerCount: 1,
}), {
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 1024,
  textureResolutionLimit: 2048,
  previewCacheBudget: 'off',
  modelFileLimit: 2048,
  documentCacheBudget: 0,
  textureWorkerCount: 1,
  memoryCustomTouched: false,
});
assert.equal(
  normalizeMemoryBudgetSettings({ memoryBudgetMode: 'custom', textureMemoryBudget: 'auto' })
    .textureMemoryBudget,
  'auto',
);
assert.deepEqual(resolveMemoryBudgetProfile({ memoryBudgetMode: 'low' }, {}), {
  mode: 'low',
  textureMemoryBytes: 1024 * 1024 * 1024,
  textureMaxDimension: 2048,
  previewCacheBytes: 64 * 1024 * 1024,
  modelFileBytes: 512 * 1024 * 1024,
  documentCacheBytes: 32 * 1024 * 1024,
  textureWorkers: 1,
});
assert.deepEqual(
  resolveMemoryBudgetProfile(
    { memoryBudgetMode: 'auto' },
    { deviceMemory: 4, hardwareConcurrency: 8 },
  ),
  {
    mode: 'auto',
    textureMemoryBytes: 1024 * 1024 * 1024,
    textureMaxDimension: 2048,
    previewCacheBytes: 64 * 1024 * 1024,
    modelFileBytes: 512 * 1024 * 1024,
    documentCacheBytes: 32 * 1024 * 1024,
    textureWorkers: 1,
  },
  'automatic memory mode must use the low device tier on constrained devices',
);
assert.equal(
  resolveMemoryBudgetProfile({ memoryBudgetMode: 'custom', previewCacheBudget: 'off' }, {})
    .previewCacheBytes,
  0,
);
assert.deepEqual(
  resolveMemoryBudgetProfile({
    memoryBudgetMode: 'custom',
    textureMemoryBudget: 4096,
    textureResolutionLimit: 'auto',
    previewCacheBudget: 'auto',
    modelFileLimit: 'auto',
    documentCacheBudget: 'auto',
    textureWorkerCount: 0,
  }, { deviceMemory: 8, hardwareConcurrency: 8 }),
  {
    mode: 'custom',
    textureMemoryBytes: 4 * 1024 * 1024 * 1024,
    textureMaxDimension: 0,
    previewCacheBytes: 256 * 1024 * 1024,
    modelFileBytes: 2048 * 1024 * 1024,
    documentCacheBytes: 128 * 1024 * 1024,
    textureWorkers: 4,
  },
  'custom auto options and concurrency must follow the high device tier',
);
assert.equal(
  resolveMemoryBudgetProfile({
    memoryBudgetMode: 'custom',
    textureMemoryBudget: 'auto',
  }, { deviceMemory: 8, hardwareConcurrency: 8 }).textureMemoryBytes,
  4 * 1024 * 1024 * 1024,
  'automatic texture memory must follow the high device tier',
);
assert.equal(
  resolveMemoryBudgetProfile({
    memoryBudgetMode: 'custom',
    textureMemoryBudget: 'auto',
  }, { deviceMemory: 4, hardwareConcurrency: 8 }).textureMemoryBytes,
  1 * 1024 * 1024 * 1024,
  'automatic texture memory must follow the low device tier',
);

const texture = new Texture();
texture.image = { width: MAX_TEXTURE_DIMENSION + 1, height: 1 };
const material = new MeshStandardMaterial();
material.map = texture;
const mesh = new Mesh(new BufferGeometry(), material);
const group = new Group();
group.add(mesh);

assert.throws(() => validateModelTextures(group), /edge limit/);

texture.image = { width: 1024, height: 1024 };
assert.doesNotThrow(() => validateModelTextures(group));

const resizedTexture = new Texture();
resizedTexture.image = { data: new Uint8Array(1024 * 512 * 4), width: 1024, height: 512 };
const resizedMaterial = new MeshStandardMaterial();
resizedMaterial.map = resizedTexture;
const resizedGroup = new Group();
resizedGroup.add(new Mesh(new BufferGeometry(), resizedMaterial));
limitModelTextureResolution(resizedGroup, 256);
assert.deepEqual(
  [resizedTexture.image.width, resizedTexture.image.height],
  [256, 128],
  'texture resolution limits must preserve aspect ratio',
);
assert.equal(resizedTexture.image.data.byteLength, 256 * 128 * 4);

const originalOffscreenCanvas = globalThis.OffscreenCanvas;
const originalImageBitmap = globalThis.ImageBitmap;
const originalDocument = globalThis.document;
const originalRevokeObjectUrl = URL.revokeObjectURL;
let closedBitmaps = 0;
const revokedUrls = [];
class FakeImageBitmap {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }

  close() {
    closedBitmaps += 1;
  }
}
globalThis.document = undefined;
globalThis.ImageBitmap = FakeImageBitmap;
globalThis.OffscreenCanvas = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }

  getContext() {
    return {
      drawImage() {},
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    };
  }
};
URL.revokeObjectURL = (url) => {
  revokedUrls.push(url);
};
try {
  const sharedBitmap = new FakeImageBitmap(1024, 512);
  const bitmapMaterialA = new MeshStandardMaterial();
  const bitmapMaterialB = new MeshStandardMaterial();
  bitmapMaterialA.map = new Texture(sharedBitmap);
  bitmapMaterialB.map = new Texture(sharedBitmap);
  const bitmapGroup = new Group();
  bitmapGroup.add(
    new Mesh(new BufferGeometry(), bitmapMaterialA),
    new Mesh(new BufferGeometry(), bitmapMaterialB),
  );
  limitModelTextureResolution(bitmapGroup, 256);
  assert.deepEqual(
    [bitmapMaterialA.map.image.width, bitmapMaterialA.map.image.height],
    [256, 128],
  );
  assert.equal(closedBitmaps, 1, 'a replaced shared ImageBitmap must be closed exactly once');

  const retainedBitmap = new FakeImageBitmap(1024, 512);
  const regularMaterial = new MeshStandardMaterial();
  regularMaterial.map = new Texture(retainedBitmap);
  const compressedTexture = new Texture(retainedBitmap);
  compressedTexture.isCompressedTexture = true;
  const compressedMaterial = new MeshStandardMaterial();
  compressedMaterial.map = compressedTexture;
  const retainedGroup = new Group();
  retainedGroup.add(
    new Mesh(new BufferGeometry(), regularMaterial),
    new Mesh(new BufferGeometry(), compressedMaterial),
  );
  limitModelTextureResolution(retainedGroup, 256);
  assert.equal(
    closedBitmaps,
    1,
    'a resized bitmap must remain open while another texture still references it',
  );

  const embeddedBlob = { src: 'blob:resized-fbx-texture', width: 1024, height: 512 };
  const blobMaterial = new MeshStandardMaterial();
  blobMaterial.map = new Texture(embeddedBlob);
  const blobGroup = new Group();
  blobGroup.add(new Mesh(new BufferGeometry(), blobMaterial));
  Cache.add('image:blob:resized-fbx-texture', {});
  Cache.add('image-bitmap:blob:resized-fbx-texture', {});
  limitModelTextureResolution(blobGroup, 256);
  assert.deepEqual(
    revokedUrls,
    ['blob:resized-fbx-texture'],
    'a replaced embedded texture blob URL must be revoked',
  );
  assert.equal(Cache.get('image:blob:resized-fbx-texture'), undefined);
  assert.equal(Cache.get('image-bitmap:blob:resized-fbx-texture'), undefined);
  assert.equal(blobMaterial.map.image.width, 256);
} finally {
  if (originalOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = originalOffscreenCanvas;
  if (originalImageBitmap === undefined) delete globalThis.ImageBitmap;
  else globalThis.ImageBitmap = originalImageBitmap;
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
  URL.revokeObjectURL = originalRevokeObjectUrl;
}

const bilinear = resizeTextureImage({
  width: 2,
  height: 2,
  data: new Uint8Array([
    0, 0, 0, 255,
    100, 0, 0, 255,
    200, 0, 0, 255,
    40, 0, 0, 255,
  ]),
}, 1);
assert.deepEqual([...bilinear.image.data], [85, 0, 0, 255], 'raw texture buffers must use bilinear sampling');
resizedGroup.traverse((node) => {
  node.geometry?.dispose();
  node.material?.dispose();
});
resizedTexture.dispose();
assert.throws(
  () => validateModelTextures(group, undefined, 1024 * 1024),
  /total budget/,
  'an explicit aggregate texture budget must be enforced',
);

mesh.geometry.dispose();
material.dispose();
texture.dispose();

const renderables = [
  ['Points', () => new Points(new BufferGeometry(), new PointsMaterial())],
  ['Line', () => new Line(new BufferGeometry(), new LineBasicMaterial())],
  ['Sprite', () => new Sprite(new SpriteMaterial())],
];

for (const [label, create] of renderables) {
  const renderable = create();
  const renderableTexture = new Texture();
  renderableTexture.image = { width: MAX_TEXTURE_DIMENSION + 1, height: 1 };
  renderable.material.map = renderableTexture;
  const renderableGroup = new Group();
  renderableGroup.add(renderable);

  assert.throws(
    () => validateModelTextures(renderableGroup),
    /edge limit/,
    `${label} materials must be included in the texture budget`,
  );
  assert.equal(
    collectModelStats(renderableGroup).materials,
    1,
    `${label} materials must be counted in model stats`,
  );

  renderable.geometry?.dispose();
  renderable.material.dispose();
  renderableTexture.dispose();
}

console.log('Resource limits verified:', {
  maxDimension: MAX_TEXTURE_DIMENSION,
  maxPixels: MAX_TEXTURE_DIMENSION ** 2,
});
