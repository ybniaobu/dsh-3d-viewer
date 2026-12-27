import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';
import {
  createFakeRuntime,
  createFakeView,
  installFakeRuntime,
  loadViewerTestApi,
} from '../helpers/model-viewer.js';

installDom();

const runtimeState = { fail: null, hold: false, signal: null };
let customViewFactory = null;
let createdView = 0;
let disposedView = 0;
let painted = 0;
const workerLimits = [];
const loadOptions = [];
const viewOptions = [];

const fakeView = createFakeView({
  paint: () => { painted += 1; },
  dispose: () => { disposedView += 1; },
});

const fakeRuntime = createFakeRuntime({
  configureTextureWorkerCount: (count) => { workerLimits.push(count); },
  async loadModelBytes(_data, _format, options) {
    loadOptions.push(options);
    if (runtimeState.fail !== null) throw runtimeState.fail;
    if (runtimeState.hold) {
      runtimeState.signal = options.signal;
      await new Promise((_resolve, reject) => {
        if (options.signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        options.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    }
    return { object: {}, assets: null };
  },
  createSceneView: (_host, _object, _stats, options) => {
    viewOptions.push(options);
    createdView += 1;
    return customViewFactory === null ? fakeView : customViewFactory(options);
  },
});
installFakeRuntime(fakeRuntime);
const { React, ReactDOM, act, FbxViewer, flush } = await loadViewerTestApi();

function makeProps(extra = {}) {
  return {
    content: { kind: 'bytes', data: new Uint8Array([1, 2, 3]) },
    getPluginSettings: () => ({
      renderQuality: 'custom',
      memoryBudgetMode: 'custom',
      textureMemoryBudget: 1024,
      textureResolutionLimit: 2048,
      modelFileLimit: 512,
      documentCacheBudget: 0,
      textureWorkerCount: 1,
      toneMapping: 'agx',
      exposure: 1.25,
      ssao: 'high',
    }),
    t: undefined,
    fallbackT: undefined,
    ...extra,
  };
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
assert.equal(workerLimits[0], 1);
assert.equal(loadOptions[0].textureMemoryBytes, 1024 * 1024 * 1024);
assert.equal(loadOptions[0].textureMaxDimension, 2048);
assert.equal(viewOptions[0].textureMemoryBytes, 1024 * 1024 * 1024);
assert.equal(viewOptions[0].textureMaxDimension, 2048);
assert.equal(viewOptions[0].toneMapping, 'agx');
assert.equal(viewOptions[0].exposure, 1.25);
assert.equal(viewOptions[0].ssao, 'high');
assert.ok(container.querySelector('[data-dsh3d-viewer]'), 'the viewer root must render');
assert.ok(container.querySelector('.dsh3dv-stats'), 'the ready HUD must render');

await act(async () => {
  root.unmount();
});
assert.equal(disposedView, 1, 'unmounting the ready viewer must dispose the scene view once');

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

// Closing the preview while a large model is still loading must abort the
// loader immediately instead of waiting for it to finish.
runtimeState.fail = null;
runtimeState.hold = true;
const loadingContainer = document.createElement('div');
document.body.append(loadingContainer);
const loadingRoot = ReactDOM.createRoot(loadingContainer);
await act(async () => {
  loadingRoot.render(React.createElement(FbxViewer, makeProps()));
});
await flush();
await flush();
assert.equal(runtimeState.signal?.aborted, false, 'the load must be pending before close');
await act(async () => {
  loadingRoot.unmount();
});
assert.equal(runtimeState.signal?.aborted, true, 'closing the preview must abort the pending load');
loadingContainer.remove();
runtimeState.hold = false;

// Live render-effect changes made while the environment or shader warmup is
// still pending must be applied before the first visible frame.
let releaseEnvironmentReady = null;
let releaseWarmup = null;
const pendingEvents = [];
customViewFactory = () => createFakeView({
  environmentReady: new Promise((resolve) => {
    releaseEnvironmentReady = resolve;
  }),
  warmup: () => new Promise((resolve) => {
    releaseWarmup = resolve;
  }),
  paint: () => {
    pendingEvents.push('paint');
    painted += 1;
  },
  setRenderEffects: (effects) => {
    pendingEvents.push({ type: 'effects', ...effects });
  },
  dispose: () => {
    disposedView += 1;
  },
});
let pendingSettings = {
  renderQuality: 'custom',
  toneMapping: 'agx',
  exposure: 1.25,
  ssao: 'low',
};
const pendingListeners = new Set();
const pendingContainer = document.createElement('div');
document.body.append(pendingContainer);
const pendingRoot = ReactDOM.createRoot(pendingContainer);
const createdBeforePending = createdView;
await act(async () => {
  pendingRoot.render(React.createElement(FbxViewer, makeProps({
    content: { kind: 'bytes', data: new Uint8Array([7, 8, 9]), revision: 7 },
    getPluginSettings: () => pendingSettings,
    subscribePluginSettings: (listener) => {
      pendingListeners.add(listener);
      return () => pendingListeners.delete(listener);
    },
  })));
});
await flush();
await flush();
assert.equal(createdView, createdBeforePending + 1);
assert.equal(typeof releaseEnvironmentReady, 'function');

await act(async () => {
  pendingSettings = {
    ...pendingSettings,
    toneMapping: 'neutral',
    exposure: 1.6,
    ssao: 'high',
  };
  for (const listener of [...pendingListeners]) listener();
});
await flush();
await act(async () => {
  releaseEnvironmentReady();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await flush();
await act(async () => {
  releaseWarmup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await flush();
await flush();

const effectsIndex = pendingEvents.findIndex(
  (event) => typeof event === 'object' && event.type === 'effects',
);
const paintIndex = pendingEvents.indexOf('paint');
assert.ok(
  effectsIndex !== -1 && effectsIndex < paintIndex,
  'pending-view render effects must be applied before the first paint',
);
assert.deepEqual(
  {
    toneMapping: pendingEvents[effectsIndex].toneMapping,
    exposure: pendingEvents[effectsIndex].exposure,
    ssao: pendingEvents[effectsIndex].ssao,
  },
  { toneMapping: 'neutral', exposure: 1.6, ssao: 'high' },
  'the first paint must use the latest live render effects',
);
await act(async () => {
  pendingRoot.unmount();
});
pendingContainer.remove();

console.log('Model viewer effect verified:', {
  createdView,
  painted,
  disposedView,
});
