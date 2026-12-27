import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DefaultLoadingManager } from 'three';

const { collectModelStats, disposeObject } = await import('../../src/core/model.js');
const { loadFbxModel, parseFbxBytes } = await import('../../src/loaders/formats/fbx.js');

const sampleUrl = new URL('../../samples/PreviewSphere.fbx', import.meta.url);
if (!existsSync(fileURLToPath(sampleUrl))) {
  console.log('samples/PreviewSphere.fbx is missing; skipping the FBX parsing test.');
  process.exit(0);
}

const bytes = await readFile(sampleUrl);
const defaultOnError = DefaultLoadingManager.onError;
const object = parseFbxBytes(bytes);
assert.equal(
  DefaultLoadingManager.onError,
  defaultOnError,
  'parseFbxBytes must not mutate the global loading manager',
);
const stats = collectModelStats(object);
let cameras = 0;
let lights = 0;
object.traverse((child) => {
  if (child.isCamera === true) cameras += 1;
  if (child.isLight === true) lights += 1;
});

assert.ok(stats.meshes > 0, 'expected at least one mesh');
assert.ok(stats.vertices > 0, 'expected a non-empty vertex count');
assert.ok(stats.triangles > 0, 'expected a non-empty triangle count');
assert.ok(stats.maxDimension > 0, 'expected a positive bounding-box dimension');
assert.equal(Number.isFinite(stats.box.min.y), true, 'expected finite bounds');
assert.equal(cameras, 0, 'embedded cameras are skipped during parse');
assert.equal(lights, 0, 'embedded lights are skipped during parse');

console.log(JSON.stringify({
  meshes: stats.meshes,
  vertices: stats.vertices,
  triangles: stats.triangles,
  materials: stats.materials,
  dimensions: [stats.size.x, stats.size.y, stats.size.z].map((value) => Number(value.toFixed(3))),
  bounds: [stats.box.min.y, stats.box.max.y].map((value) => Number(value.toFixed(3))),
}, null, 2));

disposeObject(object);

// The preview pipeline uses the cooperative parser. It must produce the same
// graph, including when two previews ask for the same file at once.
const asyncLoaded = await loadFbxModel(bytes);
assert.deepEqual(
  collectModelStats(asyncLoaded.object).vertices,
  stats.vertices,
  'the cooperative parse must match the synchronous vertex count',
);
disposeObject(asyncLoaded.object);

const [first, second] = await Promise.all([loadFbxModel(bytes), loadFbxModel(bytes)]);
assert.equal(collectModelStats(first.object).vertices, stats.vertices);
assert.equal(collectModelStats(second.object).vertices, stats.vertices);
disposeObject(first.object);
disposeObject(second.object);
