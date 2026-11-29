import assert from 'node:assert/strict';
import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import {
  MAX_TEXTURE_DIMENSION,
  MAX_TEXTURE_PIXELS,
  assertTextureDimensions,
} from '../../src/core/limits.js';
import { validateModelTextures } from '../../src/core/model.js';

assert.doesNotThrow(() => assertTextureDimensions(1024, 1024));
assert.throws(() => assertTextureDimensions(MAX_TEXTURE_DIMENSION + 1, 1), /edge limit/);
const tallHeight = Math.ceil(MAX_TEXTURE_PIXELS / MAX_TEXTURE_DIMENSION) + 1;
assert.throws(
  () => assertTextureDimensions(MAX_TEXTURE_DIMENSION, tallHeight),
  /pixel limit/,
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

mesh.geometry.dispose();
material.dispose();
texture.dispose();

console.log('Resource limits verified:', {
  maxDimension: MAX_TEXTURE_DIMENSION,
  maxPixels: MAX_TEXTURE_PIXELS,
});
