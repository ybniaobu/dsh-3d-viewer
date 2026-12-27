/**
 * Build a no-op scene view with optional observers overriding specific calls.
 *
 * @param {Record<string, unknown>} [overrides] Method or property overrides.
 * @returns {Record<string, any>} Scene view stub.
 */
export function createFakeView(overrides = {}) {
  return {
    animations: [],
    environmentReady: Promise.resolve(),
    warmup: async () => {},
    paint: () => {},
    invalidate: () => {},
    attachHost: () => true,
    detachHost: () => {},
    setRenderEffects: () => {},
    dispose: () => {},
    subscribeCamera: () => () => {},
    setGrid: () => {},
    setMaterialPreset: () => {},
    setEnvironment: () => {},
    setWireframe: () => {},
    setAutoRotate: () => {},
    setCameraView: () => {},
    reset: () => {},
    setAnimationPlaying: () => {},
    setAnimationClip: () => {},
    setAnimationSpeed: () => {},
    seekAnimation: () => {},
    subscribeAnimation: () => () => {},
    ...overrides,
  };
}

/**
 * Build the runtime bridge consumed by the lazy model viewer UI.
 *
 * @param {Record<string, unknown>} [overrides] Runtime method overrides.
 * @returns {Record<string, any>} Runtime stub.
 */
export function createFakeRuntime(overrides = {}) {
  return {
    configureTextureWorkerCount: () => {},
    preloadModelFormat: () => {},
    prefetchEnvironment: () => {},
    async loadModelBytes() {
      return { object: {}, assets: null };
    },
    collectModelStats: () => ({
      meshes: 1,
      renderables: 1,
      vertices: 3,
      triangles: 1,
      materials: 1,
      box: {
        min: { x: 0, y: 0, z: 0 },
        max: { x: 1, y: 1, z: 1 },
        isEmpty: () => false,
      },
      size: { x: 1, y: 1, z: 1 },
      center: { x: 0.5, y: 0.5, z: 0.5 },
      maxDimension: 1,
    }),
    createSceneView: () => createFakeView(),
    disposeObject: () => {},
    ...overrides,
  };
}

/**
 * Install one runtime stub behind DSH's lazy chunk loader.
 *
 * @param {object} runtime Runtime stub.
 * @returns {void}
 */
export function installFakeRuntime(runtime) {
  globalThis.__DSH3DV_REQUIRE__ = {
    async: async (spec) => {
      if (spec === './client.runtime.js') return runtime;
      throw new Error(`Unexpected chunk: ${spec}`);
    },
  };
}

/**
 * Load React and the model viewer after the DOM globals are installed.
 *
 * @returns {Promise<{ React: any, ReactDOM: any, act: Function, FbxViewer: Function, flush: () => Promise<void> }>} Viewer test API.
 */
export async function loadViewerTestApi() {
  const React = (await import('react')).default;
  const ReactDOM = await import('react-dom/client');
  const { act } = React;
  const { FbxViewer } = await import('../../src/ui/model/model-viewer.js');
  async function flush() {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return { React, ReactDOM, act, FbxViewer, flush };
}
