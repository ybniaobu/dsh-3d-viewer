import assert from 'node:assert/strict';
import {
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
} from 'three';
import {
  createPostProcessing,
  createPostProcessingCache,
  disposePostProcessingCache,
} from '../../src/scene/postprocessing.js';

function createFakeRenderer({ asyncCompile = false } = {}) {
  const state = {
    target: null,
    compiled: [],
    resolveCompile: null,
  };
  const renderer = {
    capabilities: { maxSamples: 4 },
    toneMappingExposure: 1,
    getPixelRatio() {
      return 1;
    },
    getSize(target) {
      target.set(640, 360);
      return target;
    },
    getRenderTarget() {
      return state.target;
    },
    setRenderTarget(target) {
      state.target = target;
    },
    compile(scene, camera) {
      state.compiled.push({
        scene,
        camera,
        target: state.target,
        material: scene.children[0]?.material ?? null,
      });
    },
  };
  if (asyncCompile) {
    renderer.compileAsync = (scene, camera) => {
      state.compiled.push({
        scene,
        camera,
        target: state.target,
        material: scene.children[0]?.material ?? null,
      });
      return new Promise((resolve) => {
        state.resolveCompile = resolve;
      });
    };
  }
  return { renderer, state };
}

const scene = new Scene();
const camera = new PerspectiveCamera();

{
  const { renderer, state } = createFakeRenderer();
  const post = createPostProcessing({
    renderer,
    scene,
    camera,
    width: 640,
    height: 360,
    pixelRatio: 1,
    samples: 2,
  });
  const previous = { marker: 'previous target' };
  renderer.setRenderTarget(previous);
  const pending = post.compileScene(renderer, scene, camera);
  assert.equal(pending, null, 'the synchronous compile path should not return a promise');
  assert.equal(state.compiled.length, 1);
  assert.equal(state.compiled[0].target.isWebGLRenderTarget, true);
  assert.notEqual(state.compiled[0].target, previous);
  assert.equal(renderer.getRenderTarget(), previous, 'the previous target must be restored');

  renderer.setRenderTarget(null);
  post.warmup(renderer);
  assert.equal(state.compiled.length, 2);
  assert.equal(state.compiled[1].target, null, 'the output pass must warm up on the screen target');
  assert.equal(state.compiled[1].material instanceof ShaderMaterial, true);
  post.dispose();
}

{
  const { renderer, state } = createFakeRenderer({ asyncCompile: true });
  const post = createPostProcessing({
    renderer,
    scene,
    camera,
    width: 640,
    height: 360,
    pixelRatio: 1,
  });
  const previous = { marker: 'previous target' };
  renderer.setRenderTarget(previous);
  const pending = post.compileScene(renderer, scene, camera);
  assert.ok(pending instanceof Promise);
  assert.equal(state.compiled[0].target.isWebGLRenderTarget, true);
  assert.equal(
    renderer.getRenderTarget(),
    previous,
    'the render target must be restored before awaiting parallel compilation',
  );
  state.resolveCompile();
  await pending;
  assert.equal(renderer.getRenderTarget(), previous);
  post.dispose();
}

{
  const { renderer, state } = createFakeRenderer();
  const cache = createPostProcessingCache();
  const first = createPostProcessing({
    renderer,
    scene,
    camera,
    width: 640,
    height: 360,
    pixelRatio: 1,
    cache,
  });
  const material = cache.material;
  const blueNoise = cache.blueNoise;
  let materialDisposals = 0;
  let noiseDisposals = 0;
  material.addEventListener('dispose', () => {
    materialDisposals += 1;
  });
  blueNoise.addEventListener('dispose', () => {
    noiseDisposals += 1;
  });
  first.compileScene(renderer, scene, camera);
  first.warmup(renderer);
  const compileCount = state.compiled.length;
  first.dispose();
  assert.equal(materialDisposals, 0, 'the view must not dispose the pooled output material');
  assert.equal(noiseDisposals, 0, 'the view must not dispose the pooled blue-noise texture');

  const second = createPostProcessing({
    renderer,
    scene,
    camera,
    width: 640,
    height: 360,
    pixelRatio: 1,
    cache,
  });
  assert.equal(cache.material, material, 'the next view must reuse the output material');
  assert.equal(cache.blueNoise, blueNoise, 'the next view must reuse the blue-noise texture');
  second.warmup(renderer);
  assert.equal(state.compiled.length, compileCount, 'a compiled output pass must not be warmed twice');
  second.dispose();

  disposePostProcessingCache(cache);
  assert.equal(materialDisposals, 1);
  assert.equal(noiseDisposals, 1);
  assert.equal(cache.material, null);
  assert.equal(cache.blueNoise, null);
  assert.equal(cache.compiled, false);
}

console.log('Post-processing warmup and renderer cache verified.');
