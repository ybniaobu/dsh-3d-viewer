import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';

const window = installDom();

let createdView = 0;
let disposedView = 0;
let loadedModels = 0;
let attachedHosts = 0;
let detachedHosts = 0;
let painted = 0;
const appliedEffects = [];
const sceneOptions = [];

const fakeView = {
  animations: [],
  environmentReady: Promise.resolve(),
  warmup: async () => {},
  paint: () => { painted += 1; },
  invalidate: () => {},
  attachHost: () => {
    attachedHosts += 1;
    return true;
  },
  detachHost: () => { detachedHosts += 1; },
  setRenderEffects: (effects) => { appliedEffects.push(effects); },
  dispose: () => { disposedView += 1; },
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
};

const fakeRuntime = {
  configureTextureWorkerCount: () => {},
  preloadModelFormat: () => {},
  prefetchEnvironment: () => {},
  async loadModelBytes() {
    loadedModels += 1;
    return { object: {}, assets: null };
  },
  collectModelStats: () => ({
    meshes: 1,
    renderables: 1,
    vertices: 3,
    triangles: 1,
    materials: 1,
    box: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    size: { x: 1, y: 1, z: 1 },
    center: { x: 0.5, y: 0.5, z: 0.5 },
    maxDimension: 1,
  }),
  createSceneView: (_host, _object, _stats, options) => {
    sceneOptions.push(options);
    createdView += 1;
    return fakeView;
  },
  collectModelVertices: () => 3,
  disposeObject: () => {},
};

globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.runtime.js') return fakeRuntime;
    throw new Error(`Unexpected chunk: ${spec}`);
  },
};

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

const abort = new AbortController();
let pluginConfig = {
  postProcessingMode: 'advanced',
  toneMapping: 'aces',
  exposure: 1.25,
  ssao: 'auto',
  bloom: 'off',
};
function makeProps() {
  return {
    content: { kind: 'bytes', data: new Uint8Array([1, 2, 3]), revision: 1 },
    resourceAddress: 'dsh-resource://file/session/s1/PreviewSphere.fbx',
    useTabInfo: () => ({ tab: { id: 'tab-preview', signal: abort.signal } }),
    getPluginSettings: () => pluginConfig,
    t: undefined,
    fallbackT: undefined,
  };
}

const container = document.createElement('div');
document.body.append(container);
let root = ReactDOM.createRoot(container);

await act(async () => {
  root.render(React.createElement(FbxViewer, makeProps()));
});
await flush();
await flush();
assert.equal(createdView, 1);
assert.equal(loadedModels, 1);
assert.equal(painted, 1);
assert.equal(sceneOptions[0].exposure, 1.25);

await act(async () => {
  root.unmount();
});
assert.equal(disposedView, 0, 'hiding a document tab must not dispose the live view');
assert.equal(detachedHosts, 1);

pluginConfig = { ...pluginConfig, exposure: 1.75 };
root = ReactDOM.createRoot(container);
await act(async () => {
  root.render(React.createElement(FbxViewer, makeProps()));
});
await flush();
assert.equal(createdView, 1, 'returning to the tab must reuse the existing view');
assert.equal(loadedModels, 1, 'returning to the tab must not read or parse the model again');
assert.equal(attachedHosts, 1, 'the existing view must attach to the new host');
assert.equal(painted, 2, 'the retained frame must be painted again after reattachment');
assert.ok(
  appliedEffects.some((effects) => effects.exposure === 1.75),
  'reattaching a retained view must apply the current post-processing settings',
);

await act(async () => {
  root.unmount();
});
assert.equal(disposedView, 0);
assert.equal(detachedHosts, 2);

abort.abort();
assert.equal(disposedView, 1, 'closing the tab must dispose the retained view');

console.log('Model viewer retention verified:', {
  createdView,
  loadedModels,
  attachedHosts,
  detachedHosts,
  disposedView,
});
