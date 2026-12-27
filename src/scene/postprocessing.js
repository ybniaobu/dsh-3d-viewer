import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
} from 'three';
import { BLUE_NOISE_SIZE, createBlueNoiseTexture } from './blue-noise.js';

/**
 * Create the renderer-owned cache for the final output pass.
 *
 * The scene materials belong to a document and are released with it. The
 * output material and blue-noise texture only depend on the renderer, so a
 * pooled renderer keeps them compiled and uploaded between views.
 *
 * @returns {{ material: ShaderMaterial | null, blueNoise: import('three').DataTexture | null, compiled: boolean }} Cache.
 */
export function createPostProcessingCache() {
  return { material: null, blueNoise: null, compiled: false };
}

/**
 * Release the resources retained by a post-processing cache.
 *
 * @param {ReturnType<typeof createPostProcessingCache> | null | undefined} cache Cache to dispose.
 * @returns {void}
 */
export function disposePostProcessingCache(cache) {
  if (cache === null || cache === undefined) return;
  cache.material?.dispose();
  cache.blueNoise?.dispose();
  cache.material = null;
  cache.blueNoise = null;
  cache.compiled = false;
}

const POST_VERTEX_SHADER = `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const POST_FRAGMENT_SHADER = `
uniform sampler2D tDiffuse;
uniform sampler2D uBlueNoise;
uniform float uExposure;
uniform float uBlueNoiseScale;

varying vec2 vUv;

vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}

vec3 acesFilmic(vec3 color) {
  const mat3 ACESInputMat = mat3(
    vec3(0.59719, 0.07600, 0.02840),
    vec3(0.35458, 0.90834, 0.13383),
    vec3(0.04823, 0.01566, 0.83777)
  );
  const mat3 ACESOutputMat = mat3(
    vec3(1.60475, -0.10208, -0.00327),
    vec3(-0.53108, 1.10813, -0.07276),
    vec3(-0.07367, -0.00605, 1.07602)
  );
  color = ACESInputMat * color;
  color = RRTAndODTFit(color);
  color = ACESOutputMat * color;
  return clamp(color, 0.0, 1.0);
}

vec3 sRGBTransferOETF(vec3 value) {
  return mix(
    pow(value, vec3(0.41666)) * 1.055 - 0.055,
    value * 12.92,
    lessThanEqual(value, vec3(0.0031308))
  );
}

float ditherNoise(vec2 p) {
  // Blue-noise mask, sampled at native pixel coordinates. The amplitude is
  // +/- 1.5 8-bit display steps; the alpha mask below keeps white clean.
  float noise = texture2D(uBlueNoise, p * uBlueNoiseScale).r;
  return (noise - 0.5) * (3.0 / 255.0);
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float alpha = clamp(base.a, 0.0, 1.0);
  vec3 linear = base.rgb / max(alpha, 1e-4);

  linear *= uExposure;
  linear = acesFilmic(linear);
  vec3 color = sRGBTransferOETF(linear);

  // Keep the canvas transparent so the themed host background shows through.
  // Dither only pixels that actually contain scene content.
  float ditherMask = smoothstep(0.0, 0.02, alpha);
  color += ditherNoise(gl_FragCoord.xy) * ditherMask;
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
}
`;

/**
 * Render the transparent scene into an MSAA target, then tone-map it and keep
 * the result transparent so the themed host background remains visible.
 *
 * @param {{
 *   renderer: import('three').WebGLRenderer,
 *   scene: import('three').Scene,
 *   camera: import('three').Camera,
 *   width: number,
 *   height: number,
 *   pixelRatio: number,
 *   samples?: number,
 *   cache?: ReturnType<typeof createPostProcessingCache> | null,
 * }} options Renderer, scene, camera, initial surface size, and MSAA samples.
 * @returns {{
 *   render: (delta: number) => void,
 *   setSize: (width: number, height: number, pixelRatio: number) => boolean,
 *   compileScene: (renderer: import('three').WebGLRenderer, scene: Scene, camera: import('three').Camera) => Promise<void> | null,
 *   warmup: (renderer: import('three').WebGLRenderer) => void,
 *   dispose: () => void,
 * }} Post-processing controls.
 */
export function createPostProcessing({
  renderer,
  scene,
  camera,
  width,
  height,
  pixelRatio,
  samples = 4,
  cache = null,
}) {
  const composer = new EffectComposer(renderer);
  const maxSamples = renderer.capabilities.maxSamples || 0;
  const activeSamples = Math.min(Math.max(Math.floor(samples), 0), maxSamples);
  if (activeSamples > 0) {
    composer.renderTarget1.samples = activeSamples;
    composer.renderTarget2.samples = activeSamples;
  }
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  const blueNoise = cache?.blueNoise ?? createBlueNoiseTexture();
  if (cache !== null) cache.blueNoise = blueNoise;
  // ShaderPass clones plain shader uniforms (including Textures). Passing a
  // ShaderMaterial keeps the exact blue-noise texture and program in the
  // renderer cache, so a pooled renderer can reuse them for the next view.
  let outputMaterial = cache?.material ?? null;
  if (outputMaterial === null) {
    outputMaterial = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uBlueNoise: { value: blueNoise },
        uExposure: { value: renderer.toneMappingExposure },
        uBlueNoiseScale: { value: 1 / BLUE_NOISE_SIZE },
      },
      vertexShader: POST_VERTEX_SHADER,
      fragmentShader: POST_FRAGMENT_SHADER,
    });
    if (cache !== null) cache.material = outputMaterial;
  } else {
    outputMaterial.uniforms.uExposure.value = renderer.toneMappingExposure;
  }
  const outputPass = new ShaderPass(outputMaterial);
  outputPass.material.toneMapped = false;
  outputPass.renderToScreen = true;

  composer.addPass(renderPass);
  composer.addPass(outputPass);

  let currentWidth = width;
  let currentHeight = height;
  let currentPixelRatio = pixelRatio;

  function setSize(nextWidth, nextHeight, nextPixelRatio) {
    const sizeChanged = nextWidth !== currentWidth || nextHeight !== currentHeight;
    const ratioChanged = nextPixelRatio !== currentPixelRatio;
    if (!sizeChanged && !ratioChanged) return false;

    if (ratioChanged) composer.setPixelRatio(nextPixelRatio);
    if (sizeChanged) composer.setSize(nextWidth, nextHeight);

    currentWidth = nextWidth;
    currentHeight = nextHeight;
    currentPixelRatio = nextPixelRatio;
    return true;
  }

  function render(delta) {
    composer.render(delta);
  }

  /**
   * Compile the scene for the target the RenderPass actually writes to.
   *
   * The default framebuffer uses the renderer's display color space and tone
   * mapping, while the composer target uses working linear color. Compiling
   * without binding the target would cache a program variant the first real
   * frame never uses.
   *
   * @param {import('three').WebGLRenderer} renderer Active renderer.
   * @param {Scene} scene Scene to compile.
   * @param {import('three').Camera} camera Scene camera.
   * @returns {Promise<void> | null} Pending parallel compile, or null when compiled synchronously.
   */
  function compileScene(renderer, scene, camera) {
    const previousTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer);
    let pending = null;
    try {
      if (typeof renderer.compileAsync === 'function') {
        pending = renderer.compileAsync(scene, camera);
      } else {
        renderer.compile(scene, camera);
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
    }
    return pending;
  }

  /**
   * Compile the tone-mapping pass before the first visible frame.
   *
   * The pass has its own ShaderMaterial, which the scene compile cannot reach.
   * A tiny full-screen quad shares the material so Three caches the same
   * program the composer will use.
   *
   * @param {import('three').WebGLRenderer} renderer Active renderer.
   * @returns {void}
   */
  function warmup(renderer) {
    if (cache?.compiled === true) return;
    const scene = new Scene();
    const geometry = new PlaneGeometry(2, 2);
    const mesh = new Mesh(geometry, outputPass.material);
    scene.add(mesh);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    try {
      renderer.compile(scene, camera);
      if (cache !== null) cache.compiled = true;
    } finally {
      scene.remove(mesh);
      geometry.dispose();
    }
  }

  function dispose() {
    composer.dispose();
    if (cache === null) {
      outputPass.dispose();
      blueNoise.dispose();
    }
    renderPass.dispose?.();
  }

  return { render, setSize, compileScene, warmup, dispose };
}
