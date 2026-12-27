import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import {
  configureSsaoBlur,
  configureSsaoScale,
  createPostProcessing,
  shareBlueNoiseWithSsao,
  SSAO_BLUR_DEPTH_TOLERANCE_RATIO,
  SSAO_BLUR_RADII,
} from '../../src/scene/postprocessing.js';
import { createBlueNoiseTexture } from '../../src/scene/blue-noise.js';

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

const effects = createPostProcessing({
  renderer,
  scene: new Scene(),
  camera: new PerspectiveCamera(),
  width: 640,
  height: 360,
  pixelRatio: 1,
  ssao: 'high',
  bloom: 'low',
  toneMapping: 'agx',
  exposure: 1.25,
});
assert.equal(typeof effects.render, 'function');
assert.equal(typeof effects.setRenderEffects, 'function');
effects.setRenderEffects({
  toneMapping: 'neutral',
  exposure: 1.5,
  ssao: 'low',
  bloom: 'high',
});
effects.setRenderEffects({ ssao: 'off', bloom: 'off' });
effects.setRenderEffects({ ssao: 'auto', bloom: 'medium' });
effects.dispose();

const noise = createBlueNoiseTexture();
const ssao = new SSAOPass(new Scene(), new PerspectiveCamera(), 640, 360, 24);
assert.equal(shareBlueNoiseWithSsao(ssao, noise), true);
assert.equal(ssao.noiseTexture, noise);
assert.equal(ssao.ssaoMaterial.uniforms.tNoise.value, noise);
assert.match(ssao.ssaoMaterial.fragmentShader, /resolution\.x, resolution\.y \) \/ 64\.0/);
assert.match(ssao.ssaoMaterial.fragmentShader, /cos\( noiseAngle \)/);
assert.equal(SSAO_BLUR_RADII.low, 1);
assert.equal(SSAO_BLUR_RADII.medium, 2);
assert.equal(SSAO_BLUR_RADII.high, 3);
for (const radius of Object.values(SSAO_BLUR_RADII)) {
  assert.equal(configureSsaoBlur(ssao, radius), true);
  assert.equal(ssao.blurMaterial.uniforms.uBlurRadius.value, radius);
}
assert.equal(ssao.blurMaterial.uniforms.tDepth.value, ssao.normalRenderTarget.depthTexture);
assert.match(ssao.blurMaterial.fragmentShader, /getViewDepth/);
assert.match(ssao.blurMaterial.fragmentShader, /uDepthTolerance/);
assert.match(ssao.blurMaterial.fragmentShader, /weightSum/);
const scaleCamera = new PerspectiveCamera();
scaleCamera.near = 0.1;
scaleCamera.far = 100.1;
configureSsaoScale(ssao, scaleCamera, 10);
assert.ok(Math.abs(ssao.kernelRadius - 1) < 1e-9);
assert.ok(Math.abs(ssao.maxDistance - 0.0125) < 1e-9);
assert.ok(Math.abs(ssao.minDistance - 0.0005) < 1e-9);
assert.ok(Math.abs(
  ssao.blurMaterial.uniforms.uDepthTolerance.value - SSAO_BLUR_DEPTH_TOLERANCE_RATIO,
) < 1e-9);
assert.equal(ssao.blurMaterial.uniforms.cameraNear.value, 0.1);
assert.equal(ssao.blurMaterial.uniforms.cameraFar.value, 100.1);
assert.equal(ssao.ssaoMaterial.uniforms.cameraNear.value, 0.1);
assert.equal(ssao.ssaoMaterial.uniforms.cameraFar.value, 100.1);
ssao.dispose();
noise.dispose();
console.log('Post-processing warmup target verified.');
