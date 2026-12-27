import { PerspectiveCamera, Scene, Spherical, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeObject, limitModelTextureResolution, validateModelTextures } from '../core/model.js';
import { createAnimationController } from './animation.js';
import {
  enableReversedDepth,
  frameModel,
  isOrbitKey,
  orbitByKey,
  updateClipPlanes,
} from './camera.js';
import { DEFAULT_ENVIRONMENT, createEnvironment, normalizeEnvironmentId } from './environment.js';
import { GROUND_LAYER, createGround } from './ground.js';
import { createLighting } from './lighting.js';
import { createMaterialController } from './materials.js';
import { createPostProcessing } from './postprocessing.js';
import { pixelRatioFor, resolveQualityProfile } from './quality.js';
import { createRenderLoop } from './render-loop.js';
import {
  configureViewerRenderer,
  rendererPool,
} from './renderer-pool.js';
import { followViewportTone } from './theme-background.js';
import { ViewerError } from './viewer-error.js';

const AUTO_ROTATE_SECONDS = 15;
const ENVIRONMENT_READY_TIMEOUT_MS = 30_000;
// Positive theta moves the camera clockwise when viewed from above.
const AUTO_ROTATE_RADIANS_PER_SECOND = (Math.PI * 2) / AUTO_ROTATE_SECONDS;
const PERSPECTIVE_FOV = 38;
const VIEW_UP = Object.freeze(new Vector3(0, 1, 0));
const CAMERA_VIEWS = Object.freeze({
  isometric: Object.freeze({
    direction: new Vector3(1, 0.55, 1.3).normalize(),
    up: VIEW_UP,
  }),
  front: Object.freeze({ direction: new Vector3(0, 0, 1), up: VIEW_UP }),
  back: Object.freeze({ direction: new Vector3(0, 0, -1), up: VIEW_UP }),
  right: Object.freeze({ direction: new Vector3(1, 0, 0), up: VIEW_UP }),
  left: Object.freeze({ direction: new Vector3(-1, 0, 0), up: VIEW_UP }),
  top: Object.freeze({ direction: new Vector3(0, 1, 0), up: VIEW_UP }),
  bottom: Object.freeze({ direction: new Vector3(0, -1, 0), up: VIEW_UP }),
});
/**
 * Attach a disposable, orbitable Three.js view to a host element.
 *
 * The renderer is transparent so the host's themed background stays visible.
 * Frames render on demand; only auto-rotate or animation keeps a continuous
 * loop, and that loop pauses while the viewer is off-screen or the page is
 * hidden.
 *
 * @param {HTMLElement} host Element that will own the canvas.
 * @param {import('three').Object3D} object Parsed FBX graph.
 * @param {ReturnType<import('../core/model.js').collectModelStats>} stats Model bounds and counts.
 * @param {{
 *   ariaLabel?: string,
 *   environment?: string,
 *   renderQuality?: 'auto' | 'high' | 'balanced' | 'low' | 'custom',
 *   msaaSamples?: number,
 *   shadowMapSize?: number,
 *   toneMapping?: 'aces' | 'neutral' | 'agx' | 'reinhard',
 *   exposure?: number,
 *   ssao?: 'auto' | 'off' | 'low' | 'medium' | 'high',
 *   textureMemoryBytes?: number,
 *   textureMaxDimension?: number,
 *   onContextLost?: () => void,
 *   onEnvironmentApplied?: (id: string) => void,
 *   onEnvironmentError?: (id: string, error: unknown) => void,
 * }} [options] Localized accessibility text, initial IBL environment, and lifecycle callbacks.
 * Animation listeners receive a reused state object; read it synchronously.
 * Camera listeners likewise receive a reused quaternion object.
 * @returns {{
 *   animations: Array<{ name: string, duration: number }>,
 *   subscribeAnimation: (listener: (state: { time: number, duration: number, index: number, playing: boolean }) => void) => () => void,
 *   subscribeCamera: (listener: (quaternion: { x: number, y: number, z: number, w: number }) => void) => () => void,
 *   setAnimationPlaying: (enabled: boolean) => void,
 *   setAnimationClip: (index: number) => void,
 *   setAnimationSpeed: (rate: number) => void,
 *   seekAnimation: (seconds: number) => void,
 *   setAutoRotate: (enabled: boolean) => boolean,
 *   setGrid: (visible: boolean) => boolean,
 *   setEnvironment: (id: string) => boolean,
 *   setMaterialPreset: (id: string) => boolean,
 *   setWireframe: (enabled: boolean) => boolean,
 *   setCameraView: (name: 'isometric' | 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom') => boolean,
 *   reset: () => void,
 *   invalidate: () => void,
 *   paint: () => void,
 *   warmup: () => Promise<void>,
 *   attachHost: (host: HTMLElement) => boolean,
 *   detachHost: () => void,
 *   setRenderEffects: (effects: { toneMapping?: string, exposure?: number, ssao?: string }) => boolean,
 *   environmentReady: Promise<void>,
 *   dispose: () => void,
 * }} View controls.
 */
export function createSceneView(host, object, stats, options = {}) {
  const box = stats?.box;
  if (stats === null || stats === undefined
    || box?.isEmpty?.() === true
    || !Number.isFinite(stats.maxDimension)
    || [stats.center?.x, stats.center?.y, stats.center?.z,
      stats.size?.x, stats.size?.y, stats.size?.z].some((value) => !Number.isFinite(value))) {
    throw new ViewerError('scene', 'The model has no finite bounds.');
  }

  let currentHost = host;

  const poolEntry = rendererPool.acquire();
  const renderer = poolEntry.renderer;
  try {
    limitModelTextureResolution(object, options.textureMaxDimension ?? 0);
    validateModelTextures(
      object,
      renderer.capabilities.maxTextureSize,
      options.textureMemoryBytes,
    );
  } catch (error) {
    rendererPool.release(poolEntry);
    throw error;
  }
  const cleanups = [];
  cleanups.push(() => rendererPool.release(poolEntry));
  try {
    configureViewerRenderer(renderer);

  const canvas = renderer.domElement;
  canvas.className = 'dsh3dv-canvas';
  canvas.dataset.dsh3dCanvas = '';
  // A pooled renderer's canvas may still contain the previous model's last
  // composited frame. Keep it hidden until this view's first paint, then expose
  // the freshly rendered frame.
  canvas.style.visibility = 'hidden';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', options.ariaLabel ?? '3D model');
  canvas.style.touchAction = 'none';
  currentHost.appendChild(canvas);
  cleanups.push(() => canvas.remove());

  const initialWidth = Math.max(currentHost.clientWidth, 1);
  const initialHeight = Math.max(currentHost.clientHeight, 1);
  const quality = resolveQualityProfile(options);
  const maxTextureSize = Number.isFinite(renderer.capabilities.maxTextureSize)
    ? renderer.capabilities.maxTextureSize
    : quality.shadowMapSize;
  const shadowMapSize = quality.shadowMapSize > 0
    ? Math.min(quality.shadowMapSize, maxTextureSize)
    : 0;
  const shadowsEnabled = shadowMapSize > 0;
  renderer.shadowMap.enabled = shadowsEnabled;
  const initialPixelRatio = pixelRatioFor(
    quality,
    initialWidth,
    initialHeight,
    globalThis.devicePixelRatio,
  );

  renderer.setPixelRatio(initialPixelRatio);
  renderer.setSize(initialWidth, initialHeight, false);

  const scene = new Scene();
  cleanups.push(() => scene.clear());
  const camera = new PerspectiveCamera(
    PERSPECTIVE_FOV,
    initialWidth / initialHeight,
    0.1,
    1000,
  );
  enableReversedDepth(camera, renderer.capabilities.reversedDepthBuffer);
  const maxDimension = stats.maxDimension > 0 ? stats.maxDimension : 1;

  const lighting = createLighting({
    scene,
    center: stats.center,
    maxDimension,
    shadowMapSize,
  });
  cleanups.push(() => lighting.dispose());
  scene.add(object);

  const materials = createMaterialController(object);
  cleanups.push(() => materials.dispose());
  let loop = null;
  const ground = createGround({
    scene,
    stats,
    maxDimension,
    maxAnisotropy: Math.min(
      renderer.capabilities.getMaxAnisotropy(),
      quality.maxAnisotropy,
    ),
  });
  cleanups.push(() => ground.dispose());
  ground.setShadowVisible(shadowsEnabled);
  const handleTone = (tone) => {
    const dark = tone === 'dark';
    materials.setWireframeColor(dark ? 0xcfd3d6 : 0x4d5561);
    ground.setFogColor(dark ? 0x000000 : 0xffffff);
    loop?.invalidate();
  };
  let stopTheme = followViewportTone(
    currentHost.closest?.('.dsh3dv-root') ?? currentHost,
    currentHost,
    handleTone,
  );
  cleanups.push(() => stopTheme());

  const animationListeners = new Set();
  const cameraListeners = new Set();
  const cameraState = { x: 0, y: 0, z: 0, w: 1 };
  let animationTickState = null;
  const notifyListeners = (listeners, state, label) => {
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        console.error(`[dsh-3d-viewer] ${label} listener failed.`, error);
      }
    }
  };
  const animation = createAnimationController(object, {
    onTick(state) {
      animationTickState = state;
      notifyListeners(animationListeners, state, 'Animation');
    },
  });
  cleanups.push(() => animation.dispose());

  const post = createPostProcessing({
    renderer,
    scene,
    camera,
    width: initialWidth,
    height: initialHeight,
    pixelRatio: initialPixelRatio,
    modelSize: maxDimension,
    samples: quality.samples,
    toneMapping: options.toneMapping,
    exposure: options.exposure,
    ssao: options.ssao,
  });
  cleanups.push(() => post.dispose());

  const controls = new OrbitControls(camera, canvas);
  cleanups.push(() => controls.dispose());
  controls.enableDamping = false;
  controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.9;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.8;
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI * 0.98;

  let autoRotate = false;
  let interacting = false;
  let autoStartTime = 0;
  let autoStartTheta = 0;
  let autoRadius = 1;
  let autoPhi = Math.PI / 2;
  const autoOffset = new Vector3();
  const autoSpherical = new Spherical();
  const autoPosition = new Vector3();
  let disposed = false;
  let contextLost = false;
  let renderEnabled = false;
  let onScreen = true;
  let cameraFrame = 0;
  let lastWidth = initialWidth;
  let lastHeight = initialHeight;
  let lastPixelRatio = initialPixelRatio;
  let resizeObserver;
  let intersectionObserver;

  function beginAutoRotate() {
    autoOffset.copy(camera.position).sub(controls.target);
    autoSpherical.setFromVector3(autoOffset);
    autoStartTheta = autoSpherical.theta;
    autoPhi = autoSpherical.phi;
    autoRadius = autoSpherical.radius;
    autoStartTime = performance.now();
  }

  function updateAutoRotate(timestamp) {
    const elapsed = Math.max(0, (timestamp - autoStartTime) / 1000);
    const theta = autoStartTheta + elapsed * AUTO_ROTATE_RADIANS_PER_SECOND;
    autoPosition.setFromSphericalCoords(autoRadius, autoPhi, theta).add(controls.target);
    camera.position.copy(autoPosition);
    camera.lookAt(controls.target);
    scheduleCamera();
  }

  function emitCamera() {
    const quaternion = camera.quaternion;
    cameraState.x = quaternion.x;
    cameraState.y = quaternion.y;
    cameraState.z = quaternion.z;
    cameraState.w = quaternion.w;
    notifyListeners(cameraListeners, cameraState, 'Camera');
  }

  function scheduleCamera() {
    if (disposed || cameraFrame !== 0) return;
    cameraFrame = requestAnimationFrame(flushCamera);
  }

  function flushCamera() {
    cameraFrame = 0;
    if (!disposed) emitCamera();
  }

  /**
   * Draw unprocessed ground first, then let post-processing blend the processed
   * model over it. The output pass uses premultiplied alpha and the renderer
   * must not clear the canvas between the two draws.
   */
  function renderFrame(delta) {
    renderer.setRenderTarget(null);
    renderer.clear(true, true, true);
    const layers = camera.layers.mask;
    const autoClear = renderer.autoClear;
    camera.layers.set(GROUND_LAYER);
    renderer.autoClear = false;
    try {
      renderer.render(scene, camera);
      camera.layers.mask = layers;
      post.render(delta);
    } finally {
      camera.layers.mask = layers;
      renderer.autoClear = autoClear;
    }
  }

  loop = createRenderLoop((delta, timestamp) => {
    // The loading surface owns the panel until the first explicit paint, once
    // the environment and compiled programs are ready. In particular, the
    // environment-ready invalidation must not paint an early frame.
    if (!renderEnabled) return;
    animation.update(delta, timestamp);
    if (animation.isPlaying()) renderer.shadowMap.needsUpdate = true;
    if (autoRotate && !interacting) updateAutoRotate(timestamp);
    renderFrame(delta);
  });
  cleanups.push(() => loop.dispose());

  // The environment is fetched from the Host route, so the first selection
  // finishes after the model is already framed: PMREM leaves its own render
  // target bound, and the view repaints once the target is applied.
  let resolveEnvironmentReady;
  let environmentTimer = 0;
  const clearEnvironmentTimer = () => {
    if (environmentTimer !== 0) {
      clearTimeout(environmentTimer);
      environmentTimer = 0;
    }
  };
  const environmentReady = new Promise((resolve) => {
    resolveEnvironmentReady = resolve;
  });
  const initialEnvironment = normalizeEnvironmentId(options.environment ?? DEFAULT_ENVIRONMENT);
  environmentTimer = setTimeout(() => {
    environmentTimer = 0;
    if (disposed) return;
    resolveEnvironmentReady();
    options.onEnvironmentError?.(
      initialEnvironment,
      new Error(`The "${initialEnvironment}" environment did not finish loading in time.`),
    );
  }, ENVIRONMENT_READY_TIMEOUT_MS);
  cleanups.push(clearEnvironmentTimer);

  const environment = createEnvironment({
    renderer,
    scene,
    cache: poolEntry.environment,
    onReady: (id) => {
      clearEnvironmentTimer();
      resolveEnvironmentReady();
      renderer.setRenderTarget(null);
      loop.invalidate();
      options.onEnvironmentApplied?.(id);
    },
    onError: (error, id) => {
      // A failed HDRI must not keep the view on its loading overlay forever.
      clearEnvironmentTimer();
      resolveEnvironmentReady();
      options.onEnvironmentError?.(id ?? initialEnvironment, error);
    },
  });
  cleanups.push(() => environment.dispose());
  environment.set(options.environment ?? DEFAULT_ENVIRONMENT);

  // The grid follows the orbit target; world-space UV keeps its pattern fixed
  // to the world while the plane moves. Only a target or distance change needs
  // to refresh the grid and clip planes.
  let lastSyncDistance = Number.NaN;
  let lastTargetX = Number.NaN;
  let lastTargetZ = Number.NaN;

  function syncView() {
    const distance = Math.max(camera.position.distanceTo(controls.target), maxDimension * 0.05);
    const tolerance = Math.max(maxDimension * 1e-6, 1e-9);
    const targetMoved = !Number.isFinite(lastTargetX)
      || !Number.isFinite(lastTargetZ)
      || Math.hypot(controls.target.x - lastTargetX, controls.target.z - lastTargetZ) > tolerance;
    const distanceChanged = !Number.isFinite(lastSyncDistance)
      || Math.abs(distance - lastSyncDistance) > tolerance;
    if (!targetMoved && !distanceChanged) return;

    lastSyncDistance = distance;
    lastTargetX = controls.target.x;
    lastTargetZ = controls.target.z;
    updateClipPlanes(camera, distance, maxDimension);
    ground.update(controls.target, distance);
  }

  function updateLoop() {
    if (autoRotate || animation.isPlaying()) loop.start();
    else {
      loop.stop();
      loop.invalidate();
    }
  }

  function onControlsStart() {
    interacting = true;
  }

  function onControlsEnd() {
    interacting = false;
    if (autoRotate) beginAutoRotate();
    syncView();
    loop.invalidate();
  }

  function onControlsChange() {
    // Auto-rotate no longer goes through OrbitControls, so every change event
    // here comes from a user interaction (orbit, zoom, or pan).
    syncView();
    scheduleCamera();
    loop.invalidate();
  }

  function resize() {
    if (disposed) return;

    const width = Math.max(currentHost.clientWidth, 1);
    const height = Math.max(currentHost.clientHeight, 1);
    const pixelRatio = pixelRatioFor(
      quality,
      width,
      height,
      globalThis.devicePixelRatio,
    );
    if (width === lastWidth && height === lastHeight && pixelRatio === lastPixelRatio) return;

    const pixelRatioChanged = pixelRatio !== lastPixelRatio;
    const sizeChanged = width !== lastWidth || height !== lastHeight;
    lastWidth = width;
    lastHeight = height;
    lastPixelRatio = pixelRatio;

    if (pixelRatioChanged) renderer.setPixelRatio(pixelRatio);
    if (sizeChanged) renderer.setSize(width, height, false);
    post.setSize(width, height, pixelRatio);

    if (sizeChanged) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    loop.invalidate();
  }

  function onKeyDown(event) {
    if (!isOrbitKey(event.key)) return;
    event.preventDefault();
    orbitByKey(camera, controls, event.key);
    if (autoRotate) beginAutoRotate();
    emitCamera();
    loop.invalidate();
  }

  function onPointerDown() {
    canvas.focus({ preventScroll: true });
  }

  function onVisibilityChange() {
    const active = onScreen && !document.hidden;
    loop.setActive(active);
    if (active && autoRotate) beginAutoRotate();
  }

  function setAutoRotate(enabled) {
    const next = Boolean(enabled);
    if (next === autoRotate) return false;

    autoRotate = next;
    if (next) beginAutoRotate();
    updateLoop();
    if (!next) loop.invalidate();
    return true;
  }

  function setGrid(visible) {
    if (!ground.setGridVisible(visible)) return false;
    loop.invalidate();
    return true;
  }

  function setCameraView(name) {
    const preset = CAMERA_VIEWS[name];
    if (preset === undefined) return false;

    const distance = Math.max(
      camera.position.distanceTo(controls.target),
      maxDimension * 0.05,
    );
    camera.up.copy(preset.up);
    camera.position.copy(controls.target).addScaledVector(preset.direction, distance);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();

    const previousMinPolar = controls.minPolarAngle;
    const previousMaxPolar = controls.maxPolarAngle;
    if (name === 'top') controls.minPolarAngle = 0;
    if (name === 'bottom') controls.maxPolarAngle = Math.PI;
    controls.update();
    controls.minPolarAngle = previousMinPolar;
    controls.maxPolarAngle = previousMaxPolar;
    if (autoRotate) beginAutoRotate();
    emitCamera();
    loop.invalidate();
    return true;
  }

  function setEnvironment(id) {
    if (!environment.set(id)) return false;
    loop.invalidate();
    return true;
  }

  function setMaterialPreset(id) {
    if (!materials.setPreset(id)) return false;
    renderer.shadowMap.needsUpdate = true;
    loop.invalidate();
    return true;
  }

  function setWireframe(enabled) {
    if (!materials.setWireframe(enabled)) return false;
    ground.setShadowVisible(shadowsEnabled && !materials.wireframe);
    renderer.shadowMap.needsUpdate = true;
    loop.invalidate();
    return true;
  }

  function setAnimationPlaying(enabled) {
    if (!animation.setPlaying(enabled)) return;
    updateLoop();
  }

  function setAnimationClip(index) {
    if (!animation.setClip(index)) return;
    renderer.shadowMap.needsUpdate = true;
    updateLoop();
    loop.invalidate();
  }

  function setAnimationSpeed(rate) {
    animation.setSpeed(rate);
  }

  function seekAnimation(seconds) {
    if (animation.seek(seconds)) {
      renderer.shadowMap.needsUpdate = true;
      loop.invalidate();
    }
  }

  function subscribe(listeners, listener, announce) {
    if (typeof listener !== 'function' || disposed) return () => {};

    listeners.add(listener);
    announce();
    return () => {
      listeners.delete(listener);
    };
  }

  function subscribeAnimation(listener) {
    return subscribe(animationListeners, listener, () => listener(animation.snapshot()));
  }

  function subscribeCamera(listener) {
    return subscribe(cameraListeners, listener, emitCamera);
  }

  function reset() {
    camera.up.copy(VIEW_UP);
    frameModel(camera, controls, stats, maxDimension);
    lastSyncDistance = Number.NaN;
    lastTargetX = Number.NaN;
    lastTargetZ = Number.NaN;
    controls.update();
    if (autoRotate) beginAutoRotate();
    syncView();
    emitCamera();
    loop.invalidate();
  }

  function invalidate() {
    loop.invalidate();
  }

  function setRenderEffects(effects) {
    const changed = post.setRenderEffects(effects);
    if (changed) loop.invalidate();
    return changed;
  }

  function attachHost(nextHost) {
    // A retained view whose context was lost while detached cannot paint
    // again. Reject it so the caller can dispose it and build a fresh view.
    if (disposed || contextLost || nextHost === null || nextHost === undefined) return false;
    stopTheme();
    if (canvas.parentElement !== nextHost) {
      canvas.remove();
      nextHost.appendChild(canvas);
    }
    currentHost = nextHost;
    stopTheme = followViewportTone(
      currentHost.closest?.('.dsh3dv-root') ?? currentHost,
      currentHost,
      handleTone,
    );
    resizeObserver?.disconnect();
    resizeObserver?.observe(currentHost);
    intersectionObserver?.disconnect();
    intersectionObserver?.observe(currentHost);
    resize();
    onScreen = true;
    onVisibilityChange();
    loop.invalidate();
    return true;
  }

  function detachHost() {
    if (disposed) return;
    stopTheme();
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    onScreen = false;
    loop.setActive(false);
  }

  function paint() {
    if (disposed || contextLost) return;
    renderEnabled = true;
    renderer.shadowMap.needsUpdate = true;
    animation.update(0, performance.now());
    animation.prewarm();
    renderFrame(0);
    canvas.style.visibility = 'visible';
  }

  async function warmup() {
    if (disposed || contextLost) return;

    // Compile the scene materials and the post-processing pass before the
    // first visible frame. compileAsync keeps the loading surface responsive
    // while the driver links programs; the post pass is one small program.
    const pending = post.compileScene();
    if (pending !== null) {
      await pending;
      if (disposed || contextLost) return;
    }
    post.warmup(renderer);
  }

  function handleContextLost() {
    if (disposed || contextLost) return;

    contextLost = true;
    canvas.style.visibility = 'hidden';
    loop?.stop();
    options.onContextLost?.();
  }

  function detachView() {
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    controls.removeEventListener('change', onControlsChange);
    controls.removeEventListener('start', onControlsStart);
    controls.removeEventListener('end', onControlsEnd);
    canvas.removeEventListener('keydown', onKeyDown);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    animationListeners.clear();
    cameraListeners.clear();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (cameraFrame !== 0) {
      cancelAnimationFrame(cameraFrame);
      cameraFrame = 0;
    }
    clearEnvironmentTimer();
    resolveEnvironmentReady();

    loop.dispose();
    stopTheme();
    detachView();

    animation.dispose();
    materials.dispose();
    ground.dispose();
    lighting.dispose();
    environment.dispose();
    controls.dispose();
    post.dispose();
    disposeObject(scene);
    scene.clear();
    // A context-lost renderer must never return to the idle pool: its GPU
    // resources are gone and the replacement view will acquire a fresh one.
    if (contextLost) rendererPool.disposeEntry(poolEntry);
    else rendererPool.release(poolEntry);
  }

  cleanups.push(() => {
    if (cameraFrame !== 0) cancelAnimationFrame(cameraFrame);
    clearEnvironmentTimer();
    detachView();
  });

  controls.addEventListener('change', onControlsChange);
  controls.addEventListener('start', onControlsStart);
  controls.addEventListener('end', onControlsEnd);
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('webglcontextlost', handleContextLost);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(currentHost);
  }

  if (typeof IntersectionObserver === 'function') {
    intersectionObserver = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry === undefined) return;
      onScreen = entry.isIntersecting;
      onVisibilityChange();
    }, { threshold: 0.01 });
    intersectionObserver.observe(currentHost);
  }

  frameModel(camera, controls, stats, maxDimension);
  syncView();
  loop.setActive(onScreen && !document.hidden);
  loop.invalidate();

  return {
    animations: animation.animations,
    subscribeAnimation,
    subscribeCamera,
    setAnimationPlaying,
    setAnimationClip,
    setAnimationSpeed,
    seekAnimation,
    setAutoRotate,
    setGrid,
    setEnvironment,
    setMaterialPreset,
    setWireframe,
    setCameraView,
    reset,
    invalidate,
    attachHost,
    detachHost,
    setRenderEffects,
    paint,
    warmup,
    environmentReady,
    dispose,
  };
  } catch (error) {
    for (let index = cleanups.length - 1; index >= 0; index -= 1) {
      try {
        cleanups[index]();
      } catch (cleanupError) {
        console.warn('[dsh-3d-viewer] Could not clean up a partially initialized scene.', cleanupError);
      }
    }
    throw error;
  }
}
