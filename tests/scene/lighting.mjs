import assert from 'node:assert/strict';
import { Scene, Vector3 } from 'three';
import { createLighting } from '../../src/scene/lighting.js';
import { GROUND_LAYER } from '../../src/scene/ground.js';

const scene = new Scene();
const center = new Vector3(0, 0, 0);

const shadowed = createLighting({
  scene,
  center,
  maxDimension: 1,
  shadowMapSize: 2048,
});
const key = scene.children.find((child) => child.isDirectionalLight);
assert.ok(key, 'the preview must add its directional key light');
assert.equal(key.castShadow, true);
assert.deepEqual([key.shadow.mapSize.x, key.shadow.mapSize.y], [2048, 2048]);
assert.equal(key.layers.isEnabled(GROUND_LAYER), true, 'the ground pass must see the key light');
assert.equal(key.layers.isEnabled(0), true, 'the model pass must keep the key light');
assert.equal(
  key.shadow.camera.layers.isEnabled(0),
  true,
  'ground rendering must keep model shadow casters',
);
shadowed.dispose();
assert.equal(scene.children.length, 0, 'lighting disposal must remove the light and its target');

const unshadowed = createLighting({
  scene,
  center,
  maxDimension: 1,
  shadowMapSize: 0,
});
const shadowOff = scene.children.find((child) => child.isDirectionalLight);
assert.ok(shadowOff);
assert.equal(shadowOff.castShadow, false, 'zero shadow resolution must disable shadow casting');
unshadowed.dispose();
assert.equal(scene.children.length, 0);

console.log('Scene shadow configuration verified.');
