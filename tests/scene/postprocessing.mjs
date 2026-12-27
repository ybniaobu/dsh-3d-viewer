import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { createPostProcessing } from '../../src/scene/postprocessing.js';

const state = { target: null, compiledTarget: null, resolve: null };
const renderer = {
  capabilities: { maxSamples: 4 },
  toneMappingExposure: 1,
  getPixelRatio: () => 1,
  getSize: (target) => target.set(640, 360),
  getRenderTarget: () => state.target,
  setRenderTarget(target) {
    state.target = target;
  },
  compileAsync() {
    state.compiledTarget = state.target;
    return new Promise((resolve) => {
      state.resolve = resolve;
    });
  },
};
const post = createPostProcessing({
  renderer,
  scene: new Scene(),
  camera: new PerspectiveCamera(),
  width: 640,
  height: 360,
  pixelRatio: 1,
});
const previous = { marker: 'previous' };
renderer.setRenderTarget(previous);
const pending = post.compileScene();
assert.ok(pending instanceof Promise);
assert.equal(state.compiledTarget.isWebGLRenderTarget, true);
assert.equal(renderer.getRenderTarget(), previous, 'target must be restored before awaiting');
state.resolve();
await pending;
post.dispose();
console.log('Post-processing warmup target verified.');
