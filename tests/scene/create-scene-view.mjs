import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { createSceneView } from '../../src/scene/create-scene-view.js';
import { rendererPool } from '../../src/scene/renderer-pool.js';

const emptyBounds = {
  box: new Box3(),
  center: new Vector3(),
  size: new Vector3(),
  maxDimension: Number.NaN,
};
assert.throws(
  () => createSceneView({}, {}, emptyBounds),
  (error) => error.name === 'ViewerError' && error.code === 'scene',
  'empty bounds must fail before acquiring a renderer',
);

const nonFiniteBounds = {
  box: new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)),
  center: new Vector3(Number.NaN, 0, 0),
  size: new Vector3(1, 1, 1),
  maxDimension: 1,
};
assert.throws(
  () => createSceneView({}, {}, nonFiniteBounds),
  (error) => error.name === 'ViewerError' && error.code === 'scene',
  'non-finite camera targets must fail before acquiring a renderer',
);

const originalAcquire = rendererPool.acquire;
const originalRelease = rendererPool.release;
let released = 0;
const fakeCanvas = {
  dataset: {},
  style: {},
  setAttribute() {},
  remove() {},
};
const fakeRenderer = {
  domElement: fakeCanvas,
  shadowMap: {},
  capabilities: { maxTextureSize: 16384, reversedDepthBuffer: false },
  setClearColor() {},
};
rendererPool.acquire = () => ({
  renderer: fakeRenderer,
  canvas: fakeCanvas,
  environment: { targets: new Map(), pending: new Map(), disposed: false },
  inUse: true,
});
rendererPool.release = () => {
  released += 1;
};
try {
  assert.throws(
    () => createSceneView({
      appendChild() {
        throw new Error('synthetic host failure');
      },
    }, { traverse() {} }, {
      box: new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 1)),
      center: new Vector3(0.5, 0.5, 0.5),
      size: new Vector3(1, 1, 1),
      maxDimension: 1,
    }),
    /synthetic host failure/,
  );
} finally {
  rendererPool.acquire = originalAcquire;
  rendererPool.release = originalRelease;
}
assert.equal(released, 1, 'a failure after acquiring the renderer must release the pool entry');

console.log('Scene bounds validation verified.');
