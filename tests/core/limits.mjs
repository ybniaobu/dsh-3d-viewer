import assert from 'node:assert/strict';
import {
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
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
  MAX_TEXTURE_PIXELS,
  MAX_TOTAL_TEXTURE_BYTES,
  assertTextureDimensions,
  totalTextureBudget,
} from '../../src/core/limits.js';
import { collectModelStats, validateModelTextures } from '../../src/core/model.js';

assert.doesNotThrow(() => assertTextureDimensions(1024, 1024));
assert.doesNotThrow(() => assertTextureDimensions(MAX_TEXTURE_DIMENSION, MAX_TEXTURE_DIMENSION));
assert.throws(() => assertTextureDimensions(MAX_TEXTURE_DIMENSION + 1, 1), /edge limit/);
assert.equal(MAX_TEXTURE_PIXELS, MAX_TEXTURE_DIMENSION * MAX_TEXTURE_DIMENSION);
assert.equal(MAX_MODEL_BYTES, 1024 * 1024 * 1024);
assert.equal(MAX_TEXTURE_BYTES, 1024 * 1024 * 1024);
assert.equal(MAX_TOTAL_TEXTURE_BYTES, 4 * 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 4, hardwareConcurrency: 8 }), 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 8, hardwareConcurrency: 4 }), 2 * 1024 * 1024 * 1024);
assert.equal(totalTextureBudget({ deviceMemory: 8, hardwareConcurrency: 8 }), 4 * 1024 * 1024 * 1024);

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
  ['LineSegments', () => new LineSegments(new BufferGeometry(), new LineBasicMaterial())],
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
  maxPixels: MAX_TEXTURE_PIXELS,
});
