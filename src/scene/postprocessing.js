import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
} from 'three';
import { BLUE_NOISE_SIZE, createBlueNoiseTexture } from './blue-noise.js';
import { resolveSsaoLevel } from './quality.js';

const TONE_MAPPING_INDEX = Object.freeze({
  aces: 0,
  neutral: 1,
  agx: 2,
  reinhard: 3,
});

/** Blur radius in texels for each SSAO quality level. */
export const SSAO_BLUR_RADII = Object.freeze({ low: 2, medium: 3, high: 4 });

const SSAO_LEVELS = Object.freeze({
  low: Object.freeze({ kernelSize: 8, blurRadius: SSAO_BLUR_RADII.low }),
  medium: Object.freeze({ kernelSize: 16, blurRadius: SSAO_BLUR_RADII.medium }),
  high: Object.freeze({ kernelSize: 24, blurRadius: SSAO_BLUR_RADII.high }),
});

/** Fixed settings for the Bloom pass. */
export const BLOOM_PARAMETERS = Object.freeze({
  strength: 0.5,
  radius: 0.5,
  threshold: 5,
  thresholdKnee: 0.5,
});

const BLOOM_HIGH_PASS_FRAGMENT_SHADER = `
uniform sampler2D tDiffuse;
uniform vec3 defaultColor;
uniform float defaultOpacity;
uniform float luminosityThreshold;
uniform float thresholdKnee;

varying vec2 vUv;

void main() {
  vec4 texel = texture2D(tDiffuse, vUv);
  float v = luminance(texel.xyz);
  vec4 outputColor = vec4(defaultColor.rgb, defaultOpacity);
  float alpha = thresholdKnee > 0.0
    ? smoothstep(luminosityThreshold - thresholdKnee, luminosityThreshold + thresholdKnee, v)
    : step(luminosityThreshold, v);
  gl_FragColor = mix(outputColor, texel, alpha);
}
`;

/**
 * Replace UnrealBloomPass's narrow rising shoulder with a symmetric soft knee
 * centered on its luminance threshold.
 *
 * @param {import('three/addons/postprocessing/UnrealBloomPass.js').UnrealBloomPass} pass Active Bloom pass.
 * @param {number} [thresholdKnee] Half-width of the smoothstep transition in luminance units.
 * @returns {boolean} Whether the pass accepted the settings.
 */
export function configureBloomHighPass(pass, thresholdKnee = BLOOM_PARAMETERS.thresholdKnee) {
  if (!pass?.highPassUniforms || !pass?.materialHighPassFilter) return false;
  const knee = Number.isFinite(thresholdKnee) && thresholdKnee >= 0
    ? thresholdKnee
    : BLOOM_PARAMETERS.thresholdKnee;
  pass.thresholdKnee = knee;
  pass.highPassUniforms.thresholdKnee = { value: knee };
  pass.materialHighPassFilter.fragmentShader = BLOOM_HIGH_PASS_FRAGMENT_SHADER;
  pass.materialHighPassFilter.needsUpdate = true;
  return true;
}

const SSAO_RADIUS_RATIO = 0.1;
const SSAO_MIN_DISTANCE_RATIO = 0.05;
const SSAO_MAX_DISTANCE_RATIO = 1.25;
const SSAO_BLUR_MAX_RADIUS = 4;
export const SSAO_BLUR_DEPTH_TOLERANCE_RATIO = 0.35;
const SSAO_NOISE_SCALE_LINE = 'vec2 noiseScale = vec2( resolution.x / 4.0, resolution.y / 4.0 );';
const SSAO_NOISE_RANDOM_LINE = 'vec3 random = vec3( texture2D( tNoise, vUv * noiseScale ).r );';
const SSAO_BLUR_STATE = Symbol('dsh3d-ssao-blur');

/**
 * Derive SSAO distance thresholds from the model size and camera depth range.
 *
 * kernelRadius is a view-space distance. minDistance and maxDistance are
 * normalized depth differences in the SSAO shader, so world-space distances
 * are divided by the active camera depth range.
 *
 * @param {import('three/addons/postprocessing/SSAOPass.js').SSAOPass} ssaoPass Active pass.
 * @param {import('three').PerspectiveCamera} camera Active camera.
 * @param {number} modelSize Largest model dimension.
 * @returns {void}
 */
export function configureSsaoScale(ssaoPass, camera, modelSize) {
  const size = Number.isFinite(modelSize) && modelSize > 0 ? modelSize : 1;
  const range = camera.far - camera.near;
  if (!Number.isFinite(range) || range <= 0) return;
  const kernelRadius = size * SSAO_RADIUS_RATIO;
  const minDistance = (kernelRadius * SSAO_MIN_DISTANCE_RATIO) / range;
  const maxDistance = Math.min(1, (kernelRadius * SSAO_MAX_DISTANCE_RATIO) / range);
  if (!(minDistance > 0) || !(maxDistance > 0)) return;
  ssaoPass.kernelRadius = kernelRadius;
  ssaoPass.minDistance = Math.min(minDistance, maxDistance * 0.5);
  ssaoPass.maxDistance = maxDistance;
  const ssaoUniforms = ssaoPass.ssaoMaterial?.uniforms;
  if (ssaoUniforms !== undefined) {
    ssaoUniforms.cameraNear.value = camera.near;
    ssaoUniforms.cameraFar.value = camera.far;
    ssaoUniforms.cameraProjectionMatrix.value.copy(camera.projectionMatrix);
    ssaoUniforms.cameraInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);
  }
  const blurUniforms = ssaoPass.blurMaterial?.uniforms;
  if (blurUniforms?.cameraNear !== undefined
    && blurUniforms.cameraFar !== undefined
    && blurUniforms.uDepthTolerance !== undefined) {
    blurUniforms.cameraNear.value = camera.near;
    blurUniforms.cameraFar.value = camera.far;
    blurUniforms.uDepthTolerance.value = kernelRadius * SSAO_BLUR_DEPTH_TOLERANCE_RATIO;
  }
}

/**
 * Share the composer's blue-noise texture with SSAO instead of keeping the
 * pass's separate 4x4 random texture.
 *
 * @param {import('three/addons/postprocessing/SSAOPass.js').SSAOPass} ssaoPass Active pass.
 * @param {import('three').DataTexture} blueNoise Existing blue-noise texture.
 * @returns {boolean} Whether the pass shader accepted the shared texture.
 */
export function shareBlueNoiseWithSsao(ssaoPass, blueNoise) {
  const material = ssaoPass?.ssaoMaterial;
  const shader = material?.fragmentShader;
  if (
    typeof shader !== 'string'
    || !ssaoPass?.noiseTexture
    || !blueNoise
    || !shader.includes(SSAO_NOISE_SCALE_LINE)
    || !shader.includes(SSAO_NOISE_RANDOM_LINE)
  ) {
    return false;
  }
  const generatedNoise = ssaoPass.noiseTexture;
  material.fragmentShader = shader
    .replace(
      SSAO_NOISE_SCALE_LINE,
      `vec2 noiseScale = vec2( resolution.x, resolution.y ) / ${BLUE_NOISE_SIZE}.0;`,
    )
    .replace(
      SSAO_NOISE_RANDOM_LINE,
      'float noiseAngle = texture2D( tNoise, vUv * noiseScale ).r * 6.283185307179586;\n\t\t\t\tvec3 random = vec3( cos( noiseAngle ), sin( noiseAngle ), 0.0 );',
    );
  material.needsUpdate = true;
  material.uniforms.tNoise.value = blueNoise;
  ssaoPass.noiseTexture = blueNoise;
  if (generatedNoise !== blueNoise) generatedNoise.dispose?.();
  return true;
}

const SSAO_BLUR_FRAGMENT_SHADER = `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 resolution;
uniform float cameraNear;
uniform float cameraFar;
uniform float uBlurRadius;
uniform float uDepthTolerance;
uniform vec2 uBlurDirection;

varying vec2 vUv;

#include <packing>

float getViewDepth( const in vec2 uv ) {
  float fragCoordZ = texture2D( tDepth, uv ).x;
  return -perspectiveDepthToViewZ( fragCoordZ, cameraNear, cameraFar );
}

void main() {
  vec2 texelSize = 1.0 / resolution;
  float centerDepth = getViewDepth( vUv );
  float total = 0.0;
  float weightSum = 0.0;

  for ( int i = -4; i <= 4; i ++ ) {
    if ( abs( float( i ) ) > uBlurRadius ) continue;
    vec2 sampleUv = vUv + uBlurDirection * float( i ) * texelSize;
    float depthDelta = abs( getViewDepth( sampleUv ) - centerDepth );
    float weight = exp( - depthDelta / max( uDepthTolerance, 1e-6 ) );
    total += texture2D( tDiffuse, sampleUv ).r * weight;
    weightSum += weight;
  }

  float result = weightSum > 0.0 ? total / weightSum : texture2D( tDiffuse, vUv ).r;
  gl_FragColor = vec4( vec3( result ), 1.0 );
}
`;

/**
 * Replace SSAOPass's fixed box blur with a two-pass separable depth-aware
 * bilateral blur. One pass blurs horizontally into an intermediate target and
 * the second pass blurs vertically into the pass's blur target.
 *
 * The radius is clamped to the shader's fixed 9x9 loop and is varied by the
 * SSAO quality level: Low=2, Medium=3, High=4 texels.
 *
 * @param {import('three/addons/postprocessing/SSAOPass.js').SSAOPass} ssaoPass Active pass.
 * @param {number} radius Blur radius in texels.
 * @returns {boolean} Whether the pass accepted the custom blur shader.
 */
export function configureSsaoBlur(ssaoPass, radius) {
  const existing = ssaoPass?.[SSAO_BLUR_STATE];
  if (existing !== undefined) {
    existing.material.uniforms.uBlurRadius.value = Math.max(
      0,
      Math.min(SSAO_BLUR_MAX_RADIUS, Number.isFinite(radius) ? radius : SSAO_BLUR_RADII.medium),
    );
    return true;
  }
  const material = ssaoPass?.blurMaterial;
  const depthTexture = ssaoPass?.normalRenderTarget?.depthTexture
    ?? ssaoPass?.ssaoMaterial?.uniforms?.tDepth?.value
    ?? null;
  if (material?.uniforms === undefined
    || typeof material.fragmentShader !== 'string'
    || depthTexture === null) {
    return false;
  }
  const requested = Number.isFinite(radius) ? radius : SSAO_BLUR_RADII.medium;
  material.fragmentShader = SSAO_BLUR_FRAGMENT_SHADER;
  material.uniforms.tDepth = { value: depthTexture };
  material.uniforms.cameraNear = {
    value: Number.isFinite(ssaoPass.camera?.near) ? ssaoPass.camera.near : 0.1,
  };
  material.uniforms.cameraFar = {
    value: Number.isFinite(ssaoPass.camera?.far) ? ssaoPass.camera.far : 1000,
  };
  material.uniforms.uBlurRadius = {
    value: Math.max(0, Math.min(SSAO_BLUR_MAX_RADIUS, requested)),
  };
  material.uniforms.uDepthTolerance = { value: 1 };
  material.uniforms.uBlurDirection = { value: new Vector2(1, 0) };
  material.needsUpdate = true;

  const intermediate = ssaoPass.blurRenderTarget.clone();
  intermediate.texture.name = 'dsh3d-ssao-blur-intermediate';
  intermediate.setSize(ssaoPass.blurRenderTarget.width, ssaoPass.blurRenderTarget.height);
  const originalRenderPass = ssaoPass._renderPass.bind(ssaoPass);
  const originalSetSize = ssaoPass.setSize.bind(ssaoPass);
  const originalDispose = ssaoPass.dispose.bind(ssaoPass);
  ssaoPass._renderPass = (renderer, passMaterial, renderTarget, clearColor, clearAlpha) => {
    if (passMaterial !== material) {
      originalRenderPass(renderer, passMaterial, renderTarget, clearColor, clearAlpha);
      return;
    }
    material.uniforms.tDiffuse.value = ssaoPass.ssaoRenderTarget.texture;
    material.uniforms.uBlurDirection.value.set(1, 0);
    originalRenderPass(renderer, material, intermediate);
    material.uniforms.tDiffuse.value = intermediate.texture;
    material.uniforms.uBlurDirection.value.set(0, 1);
    originalRenderPass(renderer, material, renderTarget, clearColor, clearAlpha);
  };
  ssaoPass.setSize = (width, height) => {
    originalSetSize(width, height);
    intermediate.setSize(width, height);
  };
  ssaoPass.dispose = () => {
    intermediate.dispose();
    originalDispose();
  };
  ssaoPass[SSAO_BLUR_STATE] = { material, intermediate };
  return true;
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
uniform float uToneMapping;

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

vec3 reinhard(vec3 color) {
  return clamp(color / (vec3(1.0) + color), 0.0, 1.0);
}

vec3 neutral(vec3 color) {
  const float StartCompression = 0.8 - 0.04;
  const float Desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < StartCompression) return color;
  float d = 1.0 - StartCompression;
  float newPeak = 1.0 - d * d / (peak + d - StartCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (Desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
    - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 agx(vec3 color) {
  const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
    vec3(1.6605, -0.1246, -0.0182),
    vec3(-0.5876, 1.1329, -0.1006),
    vec3(-0.0728, -0.0083, 1.1187)
  );
  const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
    vec3(0.6274, 0.0691, 0.0164),
    vec3(0.3293, 0.9195, 0.0880),
    vec3(0.0433, 0.0113, 0.8956)
  );
  const mat3 AgXInsetMatrix = mat3(
    vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
    vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
    vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
  );
  const mat3 AgXOutsetMatrix = mat3(
    vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
    vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
    vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
  );
  const float AgxMinEv = -12.47393;
  const float AgxMaxEv = 4.026069;
  color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
  color = AgXInsetMatrix * color;
  color = max(color, 1e-10);
  color = log2(color);
  color = (color - AgxMinEv) / (AgxMaxEv - AgxMinEv);
  color = clamp(color, 0.0, 1.0);
  color = agxDefaultContrastApprox(color);
  color = AgXOutsetMatrix * color;
  color = pow(max(vec3(0.0), color), vec3(2.2));
  color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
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
  vec3 mapped;
  if (uToneMapping < 0.5) mapped = acesFilmic(linear);
  else if (uToneMapping < 1.5) mapped = neutral(linear);
  else if (uToneMapping < 2.5) mapped = agx(linear);
  else mapped = reinhard(linear);
  vec3 exposed = clamp(mapped * uExposure, 0.0, 1.0);
  vec3 color = sRGBTransferOETF(exposed);

  // Keep the canvas transparent so the themed host background shows through.
  // Dither only pixels that actually contain scene content.
  float ditherMask = smoothstep(0.0, 0.02, alpha);
  color += ditherNoise(gl_FragCoord.xy) * ditherMask;
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
}
`;

const warmupScene = new Scene();
const warmupGeometry = new PlaneGeometry(2, 2);
const warmupMesh = new Mesh(warmupGeometry, null);
const warmupCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
warmupScene.add(warmupMesh);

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
 *   modelSize?: number,
 *   samples?: number,
 *   toneMapping?: 'aces' | 'neutral' | 'agx' | 'reinhard',
 *   exposure?: number,
 *   ssao?: 'auto' | 'off' | 'low' | 'medium' | 'high' | boolean,
 *   bloom?: boolean,
 * }} options Renderer, scene, camera, initial surface size, and MSAA samples.
 * @returns {{
 *   render: (delta: number) => void,
 *   setSize: (width: number, height: number, pixelRatio: number) => boolean,
 *   setRenderEffects: (effects: { toneMapping?: string, exposure?: number, ssao?: string, bloom?: boolean }) => void,
 *   compileScene: () => Promise<void> | null,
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
  modelSize = 1,
  samples = 4,
  toneMapping = 'aces',
  exposure = 1,
  ssao = 'auto',
  bloom = false,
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
  const blueNoise = createBlueNoiseTexture();
  // ShaderPass clones plain shader uniforms (including Textures). Passing a
  // ShaderMaterial keeps ownership of blueNoise with this composer so dispose
  // can release the exact GPU texture that was rendered.
  const outputPass = new ShaderPass(new ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uBlueNoise: { value: blueNoise },
      uExposure: { value: Number.isFinite(exposure) ? exposure : 1 },
      uBlueNoiseScale: { value: 1 / BLUE_NOISE_SIZE },
      uToneMapping: { value: TONE_MAPPING_INDEX[toneMapping] ?? 0 },
    },
    vertexShader: POST_VERTEX_SHADER,
    fragmentShader: POST_FRAGMENT_SHADER,
    // The output is composited over the already rendered, unprocessed ground.
    // Its color is premultiplied by alpha, so use premultiplied normal blending
    // without writing depth or clearing the shared canvas.
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
  }));
  outputPass.material.toneMapped = false;
  outputPass.renderToScreen = true;

  let currentWidth = width;
  let currentHeight = height;
  let currentPixelRatio = pixelRatio;
  let ssaoPass = null;
  let bloomPass = null;
  let activeSsaoLevel = 'off';

  function effectSize() {
    return new Vector2(
      Math.max(1, Math.round(currentWidth * currentPixelRatio)),
      Math.max(1, Math.round(currentHeight * currentPixelRatio)),
    );
  }

  function removeSsao() {
    if (ssaoPass === null) return;
    composer.removePass(ssaoPass);
    ssaoPass.dispose?.();
    ssaoPass.ssaoMaterial?.dispose?.();
    ssaoPass = null;
  }

  function applySsaoLevel(value) {
    const level = resolveSsaoLevel(value);
    if (level === activeSsaoLevel && (level === 'off' ? ssaoPass === null : ssaoPass !== null)) return;
    removeSsao();
    activeSsaoLevel = level;
    if (level === 'off') return;
    const size = effectSize();
    const pass = new SSAOPass(
      scene,
      camera,
      size.x,
      size.y,
      SSAO_LEVELS[level].kernelSize,
    );
    configureSsaoBlur(pass, SSAO_LEVELS[level].blurRadius);
    shareBlueNoiseWithSsao(pass, blueNoise);
    ssaoPass = pass;
    composer.insertPass(pass, composer.passes.indexOf(bloomPass ?? outputPass));
  }

  function removeBloom() {
    if (bloomPass === null) return;
    composer.removePass(bloomPass);
    bloomPass.dispose?.();
    bloomPass = null;
  }

  function applyBloom(value) {
    const enabled = value === true;
    if (enabled === (bloomPass !== null)) return;
    removeBloom();
    if (!enabled) return;
    const pass = new UnrealBloomPass(
      effectSize(),
      BLOOM_PARAMETERS.strength,
      BLOOM_PARAMETERS.radius,
      BLOOM_PARAMETERS.threshold,
    );
    configureBloomHighPass(pass, BLOOM_PARAMETERS.thresholdKnee);
    bloomPass = pass;
    composer.insertPass(pass, composer.passes.indexOf(outputPass));
  }

  function setRenderEffects(effects = {}) {
    if (effects.toneMapping !== undefined) {
      outputPass.material.uniforms.uToneMapping.value = TONE_MAPPING_INDEX[effects.toneMapping] ?? 0;
    }
    if (Number.isFinite(effects.exposure)) {
      outputPass.material.uniforms.uExposure.value = effects.exposure;
    }
    if (effects.ssao !== undefined) applySsaoLevel(effects.ssao);
    if (effects.bloom !== undefined) applyBloom(effects.bloom);
    updateSsaoScale();
  }

  composer.addPass(renderPass);
  composer.addPass(outputPass);
  setRenderEffects({ toneMapping, exposure, ssao, bloom });
  composer.setSize(width, height);

  function updateSsaoScale() {
    if (ssaoPass !== null) configureSsaoScale(ssaoPass, camera, modelSize);
  }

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
    updateSsaoScale();
    composer.render(delta);
  }

  /**
   * Compile the scene against the target RenderPass actually writes to.
   *
   * @returns {Promise<void> | null} Pending parallel compile, or null.
   */
  function compileScene() {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer);
    try {
      if (typeof renderer.compileAsync === 'function') {
        return renderer.compileAsync(scene, camera);
      }
      renderer.compile(scene, camera);
      return null;
    } finally {
      renderer.setRenderTarget(previous);
    }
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
    warmupMesh.material = outputPass.material;
    renderer.compile(warmupScene, warmupCamera);
  }

  function dispose() {
    removeSsao();
    removeBloom();
    composer.dispose();
    outputPass.dispose();
    renderPass.dispose?.();
    blueNoise.dispose();
  }

  return { render, setSize, setRenderEffects, compileScene, warmup, dispose };
}
