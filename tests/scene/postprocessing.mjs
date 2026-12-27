import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector2 } from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import {
  BLOOM_PARAMETERS,
  configureBloomHighPass,
  configureSsaoBlur,
  configureSsaoScale,
  createPostProcessing,
  shareBlueNoiseWithSsao,
  SSAO_BLUR_DEPTH_TOLERANCE_RATIO,
  SSAO_BLUR_RADII,
} from '../../src/scene/postprocessing.js';
import { createBlueNoiseTexture } from '../../src/scene/blue-noise.js';

assert.deepEqual(BLOOM_PARAMETERS, {
  strength: 0.5,
  radius: 0.5,
  threshold: 5,
  thresholdKnee: 0.5,
});
const bloomPass = new UnrealBloomPass(new Vector2(640, 360), 0.5, 0.5, 5);
assert.equal(configureBloomHighPass(bloomPass), true);
assert.equal(bloomPass.thresholdKnee, 0.5);
assert.equal(bloomPass.highPassUniforms.thresholdKnee.value, 0.5);
assert.match(
  bloomPass.materialHighPassFilter.fragmentShader,
  /smoothstep\(luminosityThreshold - thresholdKnee, luminosityThreshold \+ thresholdKnee, v\)/,
);
assert.equal(configureBloomHighPass(bloomPass, 0), true);
assert.equal(bloomPass.thresholdKnee, 0);
assert.equal(bloomPass.highPassUniforms.thresholdKnee.value, 0);
bloomPass.dispose();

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
  bloom: true,
  toneMapping: 'agx',
  exposure: 1.25,
});
assert.equal(typeof effects.render, 'function');
assert.equal(typeof effects.setRenderEffects, 'function');
effects.setRenderEffects({
  toneMapping: 'neutral',
  exposure: 1.5,
  ssao: 'low',
  bloom: true,
});
effects.setRenderEffects({ ssao: 'off', bloom: false });
effects.setRenderEffects({ ssao: 'auto', bloom: true });
effects.dispose();

const noise = createBlueNoiseTexture();
const ssao = new SSAOPass(new Scene(), new PerspectiveCamera(), 640, 360, 24);
assert.equal(shareBlueNoiseWithSsao(ssao, noise), true);
assert.equal(ssao.noiseTexture, noise);
assert.equal(ssao.ssaoMaterial.uniforms.tNoise.value, noise);
assert.match(ssao.ssaoMaterial.fragmentShader, /resolution\.x, resolution\.y \) \/ 64\.0/);
assert.match(ssao.ssaoMaterial.fragmentShader, /cos\( noiseAngle \)/);
assert.equal(SSAO_BLUR_RADII.low, 2);
assert.equal(SSAO_BLUR_RADII.medium, 3);
assert.equal(SSAO_BLUR_RADII.high, 4);
for (const radius of Object.values(SSAO_BLUR_RADII)) {
  assert.equal(configureSsaoBlur(ssao, radius), true);
  assert.equal(ssao.blurMaterial.uniforms.uBlurRadius.value, radius);
}
assert.equal(ssao.blurMaterial.uniforms.tDepth.value, ssao.normalRenderTarget.depthTexture);
assert.match(ssao.blurMaterial.fragmentShader, /getViewDepth/);
assert.match(ssao.blurMaterial.fragmentShader, /uDepthTolerance/);
assert.match(ssao.blurMaterial.fragmentShader, /uBlurDirection/);
assert.match(ssao.blurMaterial.fragmentShader, /i = -4; i <= 4/);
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

const blurCalls = [];
const blurRenderer = {
  autoClear: true,
  getClearColor(target) {
    return target;
  },
  getClearAlpha() {
    return 0;
  },
  setRenderTarget(target) {
    this.target = target;
  },
  setClearColor() {},
  setClearAlpha() {},
  clear() {},
  render(mesh) {
    const uniforms = mesh.material.uniforms;
    blurCalls.push({
      target: this.target,
      input: uniforms.tDiffuse.value,
      direction: [uniforms.uBlurDirection.value.x, uniforms.uBlurDirection.value.y],
    });
  },
};
ssao._renderPass(blurRenderer, ssao.blurMaterial, ssao.blurRenderTarget);
assert.equal(blurCalls.length, 2, 'the blur must run horizontal and vertical passes');
assert.equal(blurCalls[0].input, ssao.ssaoRenderTarget.texture);
assert.deepEqual(blurCalls[0].direction, [1, 0]);
assert.equal(blurCalls[1].target, ssao.blurRenderTarget);
assert.equal(blurCalls[1].input, blurCalls[0].target.texture);
assert.deepEqual(blurCalls[1].direction, [0, 1]);
const intermediate = blurCalls[0].target;
ssao.setSize(320, 180);
assert.deepEqual([intermediate.width, intermediate.height], [320, 180]);
let intermediateDisposed = 0;
const disposeIntermediate = intermediate.dispose.bind(intermediate);
intermediate.dispose = () => {
  intermediateDisposed += 1;
  disposeIntermediate();
};
ssao.dispose();
assert.equal(intermediateDisposed, 1, 'the intermediate blur target must be disposed with the pass');
noise.dispose();
console.log('Post-processing warmup target verified.');
