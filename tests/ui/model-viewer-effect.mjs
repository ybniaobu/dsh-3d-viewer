import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  pretendToBeVisual: true,
  url: 'http://localhost/',
});
const { window } = dom;
function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
}
setGlobal('window', window);
setGlobal('document', window.document);
setGlobal('navigator', window.navigator);
setGlobal('localStorage', window.localStorage);
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Node', window.Node);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
setGlobal('requestAnimationFrame', window.requestAnimationFrame.bind(window));
setGlobal('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const runtimeState = { fail: null };
let createdView = 0;
let disposedView = 0;
let painted = 0;
let deferredVertexCalls = 0;
const workerLimits = [];
const loadOptions = [];
const viewOptions = [];

const fakeView = {
  animations: [],
  environmentReady: Promise.resolve(),
  warmup: async () => {},
  paint: () => { painted += 1; },
  invalidate: () => {},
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
  configureTextureWorkerCount: (count) => { workerLimits.push(count); },
  preloadModelFormat: () => {},
  prefetchEnvironment: () => {},
  async loadModelBytes(_data, _format, options) {
    loadOptions.push(options);
    if (runtimeState.fail !== null) throw runtimeState.fail;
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
    viewOptions.push(options);
    createdView += 1;
    return fakeView;
  },
  collectModelVertices: () => {
    deferredVertexCalls += 1;
    return 3;
  },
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

function makeProps(extra = {}) {
  return {
    content: { kind: 'bytes', data: new Uint8Array([1, 2, 3]) },
    getPluginSettings: () => ({
      memoryBudgetMode: 'custom',
      textureMemoryBudget: 1024,
      textureResolutionLimit: 2048,
      modelFileLimit: 512,
      documentCacheBudget: 0,
      textureWorkerCount: 1,
    }),
    t: undefined,
    fallbackT: undefined,
    ...extra,
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const container = document.createElement('div');
document.body.append(container);
const root = ReactDOM.createRoot(container);

await act(async () => {
  root.render(React.createElement(FbxViewer, makeProps()));
});
await flush();
await flush();

assert.equal(createdView, 1, 'the effect should create exactly one scene view');
assert.equal(painted, 1, 'the first frame should be painted once');
assert.equal(deferredVertexCalls, 0, 'the HUD must not change vertices after the first frame');
assert.equal(workerLimits[0], 1);
assert.equal(loadOptions[0].textureMemoryBytes, 1024 * 1024 * 1024);
assert.equal(loadOptions[0].textureMaxDimension, 2048);
assert.equal(viewOptions[0].textureMemoryBytes, 1024 * 1024 * 1024);
assert.equal(viewOptions[0].textureMaxDimension, 2048);
assert.ok(container.querySelector('[data-dsh3d-viewer]'), 'the viewer root must render');
assert.ok(container.querySelector('.dsh3dv-stats'), 'the ready HUD must render');

await act(async () => {
  root.unmount();
});
assert.ok(disposedView >= 1, 'unmounting the ready viewer must dispose the scene view');

runtimeState.fail = new Error('synthetic parse failure');
const errorContainer = document.createElement('div');
document.body.append(errorContainer);
const errorRoot = ReactDOM.createRoot(errorContainer);
await act(async () => {
  errorRoot.render(React.createElement(FbxViewer, makeProps()));
});
await flush();
await flush();
assert.ok(
  errorContainer.querySelector('.dsh3dv-panel--error'),
  'the effect must render the error overlay when loading fails',
);
assert.match(errorContainer.textContent, /could not be parsed/i);

await act(async () => {
  errorRoot.unmount();
});
assert.ok(createdView === 1, 'a failed load must not create a scene view');

const rendererLoads = [];
const rendererContainer = document.createElement('div');
document.body.append(rendererContainer);
const rendererRoot = ReactDOM.createRoot(rendererContainer);
await act(async () => {
  rendererRoot.render(React.createElement(FbxViewer, makeProps({
    content: { kind: 'renderer', revision: 1 },
    resourceAddress: 'dsh-resource://file/session/s1/C:/workspace/model.fbx',
    loadBytes: async (_address, _signal, options) => {
      rendererLoads.push(options);
      return { ok: true, value: { data: new Uint8Array([1, 2, 3]), version: 'v1' } };
    },
  })));
});
await flush();
await flush();
assert.deepEqual(rendererLoads[0], {
  maxBytes: 512 * 1024 * 1024,
  cacheBytes: 0,
});
await act(async () => {
  rendererRoot.unmount();
});
rendererContainer.remove();

console.log('Model viewer effect verified:', {
  createdView,
  painted,
  disposedView,
});
