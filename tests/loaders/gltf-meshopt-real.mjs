import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { disposeObject } from '../../src/core/model.js';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';

const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.decoders.meshopt.js') return { MeshoptDecoder };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};

try {
  const bytes = await readFile(new URL('../fixtures/triangle-meshopt.glb', import.meta.url));
  const loaded = await loadGltfModel(new Uint8Array(bytes), {});
  try {
    let mesh = null;
    loaded.object.traverse((node) => {
      if (node.isMesh === true) mesh = node;
    });
    assert.ok(mesh, 'the Meshopt-compressed triangle must produce a mesh');
    const position = mesh.geometry.getAttribute('position');
    assert.equal(position.count, 3);
    assert.equal(mesh.geometry.getIndex().count, 3);

    // Meshopt quantization leaves the geometry in normalized coordinates and
    // restores the original placement through the node transform.
    mesh.updateWorldMatrix(true, false);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const point = new Vector3();
    for (let index = 0; index < position.count; index += 1) {
      point
        .set(position.getX(index), position.getY(index), position.getZ(index))
        .applyMatrix4(mesh.matrixWorld);
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], point.getComponent(axis));
        max[axis] = Math.max(max[axis], point.getComponent(axis));
      }
    }
    // Meshopt quantization may leave sub-percent rounding, so compare bounds.
    const expectedMin = [0, 0, 0];
    const expectedMax = [1, 1, 0];
    for (let axis = 0; axis < 3; axis += 1) {
      assert.ok(Math.abs(min[axis] - expectedMin[axis]) < 0.01, `min axis ${axis} is ${min[axis]}`);
      assert.ok(Math.abs(max[axis] - expectedMax[axis]) < 0.01, `max axis ${axis} is ${max[axis]}`);
    }
  } finally {
    loaded.assets.dispose();
    disposeObject(loaded.object);
  }
} finally {
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
}

console.log('Meshopt-compressed GLB decoded with the real decoder.');
