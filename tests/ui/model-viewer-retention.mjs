import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';
import {
  createFakeRuntime,
  createFakeView,
  installFakeRuntime,
  loadViewerTestApi,
} from '../helpers/model-viewer.js';

installDom();

let createdView = 0;
let disposedView = 0;
let loadedModels = 0;
let attachedHosts = 0;
let detachedHosts = 0;
let painted = 0;
let attachAllowed = true;
const records = [];
const sceneOptions = [];
const loadedContents = [];

const fakeRuntime = createFakeRuntime({
  async loadModelBytes(content) {
    loadedModels += 1;
    loadedContents.push(content);
    return { object: {}, assets: null };
  },
  createSceneView: (_host, _object, _stats, options) => {
    sceneOptions.push(options);
    const record = {
      options,
      appliedEffects: [],
      disposed: 0,
      attached: 0,
      detached: 0,
      painted: 0,
    };
    record.view = createFakeView({
      paint: () => {
        record.painted += 1;
        painted += 1;
      },
      attachHost: () => {
        record.attached += 1;
        if (!attachAllowed) return false;
        attachedHosts += 1;
        return true;
      },
      detachHost: () => {
        record.detached += 1;
        detachedHosts += 1;
      },
      setRenderEffects: (effects) => {
        record.appliedEffects.push(effects);
      },
      dispose: () => {
        record.disposed += 1;
        disposedView += 1;
      },
    });
    records.push(record);
    createdView += 1;
    return record.view;
  },
});
installFakeRuntime(fakeRuntime);
const { React, ReactDOM, act, FbxViewer, flush } = await loadViewerTestApi();

const abort = new AbortController();
let pluginConfig = {
  renderQuality: 'custom',
  msaaSamples: 4,
  shadowMapSize: 2048,
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 1024,
  textureResolutionLimit: 2048,
  previewCacheBudget: 128,
  modelFileLimit: 512,
  documentCacheBudget: 32,
  textureWorkerCount: 1,
  toneMapping: 'aces',
  exposure: 1.25,
  ssao: 'auto',
};
let content = { kind: 'bytes', data: new Uint8Array([1, 2, 3]), revision: 1 };
const settingsListeners = new Set();
const subscribePluginSettings = (listener) => {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
};
function makeProps() {
  return {
    content,
    resourceAddress: 'dsh-resource://file/session/s1/PreviewSphere.fbx',
    useTabInfo: () => ({ tab: { id: 'tab-preview', signal: abort.signal } }),
    getPluginSettings: () => pluginConfig,
    subscribePluginSettings,
    t: undefined,
    fallbackT: undefined,
  };
}
async function flushView() {
  await flush();
  await flush();
}

let container = null;
let root = null;

async function mount() {
  container = document.createElement('div');
  document.body.append(container);
  root = ReactDOM.createRoot(container);
  await act(async () => {
    root.render(React.createElement(FbxViewer, makeProps()));
  });
  await flushView();
}

async function unmount() {
  await act(async () => {
    root.unmount();
  });
  container.remove();
}

async function updatePluginConfig(patch) {
  pluginConfig = { ...pluginConfig, ...patch };
  await act(async () => {
    for (const listener of [...settingsListeners]) listener();
  });
  await flushView();
}

await mount();
assert.equal(createdView, 1);
assert.equal(loadedModels, 1);
assert.equal(painted, 1);
assert.equal(sceneOptions[0].exposure, 1.25);
assert.equal(sceneOptions[0].msaaSamples, 4);
assert.equal(sceneOptions[0].shadowMapSize, 2048);
assert.equal(sceneOptions[0].textureMemoryBytes, 1024 * 1024 * 1024);
assert.equal(sceneOptions[0].textureMaxDimension, 2048);
assert.equal(loadedContents[0], content.data);

await updatePluginConfig({ exposure: 1.75 });
assert.equal(createdView, 1, 'live effect changes must not rebuild the scene view');
assert.equal(loadedModels, 1);
assert.ok(
  records[0].appliedEffects.some((effects) => effects.exposure === 1.75),
  'an open preview must apply live post-processing changes',
);

await updatePluginConfig({ msaaSamples: 8 });
assert.equal(createdView, 2, 'changing MSAA must rebuild an open model view');
assert.equal(loadedModels, 2, 'creating settings must reload the model');
assert.equal(records[0].disposed, 1, 'the superseded view must be disposed');
assert.equal(records[1].options.msaaSamples, 8);
assert.equal(records[1].disposed, 0);

await unmount();
assert.equal(disposedView, 1, 'hiding a document tab must retain the current view');
assert.equal(detachedHosts, 1);
assert.equal(createdView, 2);

// A creation-time setting can change while the tab is hidden. The retained
// view under the old profile must not be attached again.
pluginConfig = { ...pluginConfig, shadowMapSize: 1024 };
await mount();
assert.equal(createdView, 3, 'reduced shadows must build a fresh view after reattachment');
assert.equal(loadedModels, 3);
assert.equal(records[1].disposed, 1, 'the stale retained view must be disposed');
assert.equal(records[1].attached, 0, 'the stale view must not be attached first');
assert.equal(records[2].options.shadowMapSize, 1024);
assert.equal(records[2].disposed, 0);

await unmount();
assert.equal(detachedHosts, 2);
assert.equal(disposedView, 2);

// Live-only settings may still reuse the retained view without re-reading it.
pluginConfig = { ...pluginConfig, exposure: 1.5 };
await mount();
assert.equal(createdView, 3, 'live settings must not invalidate the retained view');
assert.equal(loadedModels, 3, 'reattachment must not read or parse the model again');
assert.equal(attachedHosts, 1, 'the matching retained view must attach to the new host');
assert.equal(records[2].attached, 1);
assert.ok(
  records[2].appliedEffects.some((effects) => effects.exposure === 1.5),
  'reattaching a retained view must apply the current post-processing settings',
);
assert.equal(records[2].painted, 2, 'the retained frame must be painted again after reattachment');

await unmount();
assert.equal(detachedHosts, 3);
assert.equal(disposedView, 2);

// Simulate a retained view whose WebGL context was lost while hidden. The view
// must reject reattachment and the caller must dispose it and load a new one.
attachAllowed = false;
await mount();
assert.equal(records[2].attached, 2);
assert.equal(records[2].disposed, 1, 'a rejected retained view must be disposed');
assert.equal(createdView, 4, 'a rejected retained view must be replaced');
assert.equal(loadedModels, 4);
assert.equal(records[3].disposed, 0);
attachAllowed = true;

// A new content revision in the same tab is a different cache identity even
// though the document still has the same address and format.
content = { kind: 'bytes', data: new Uint8Array([4, 5, 6]), revision: 2 };
await act(async () => {
  root.render(React.createElement(FbxViewer, makeProps()));
});
await flushView();
assert.equal(createdView, 5, 'a content revision change must rebuild the view');
assert.equal(loadedModels, 5);
assert.equal(loadedContents[4], content.data, 'the new content revision must be parsed');
assert.equal(records[3].disposed, 1, 'the old revision must not be retained under the new key');
assert.equal(records[4].disposed, 0);

// Replacing direct bytes in the same tab must invalidate the retained view even
// when the supplied revision does not change.
content = { kind: 'bytes', data: new Uint8Array([7, 8, 9]), revision: 2 };
await act(async () => {
  root.render(React.createElement(FbxViewer, makeProps()));
});
await flushView();
assert.equal(createdView, 6, 'replacing direct bytes must rebuild the view');
assert.equal(loadedModels, 6);
assert.equal(loadedContents[5], content.data, 'replacement bytes must be parsed');
assert.equal(records[4].disposed, 1, 'the old direct-content view must not be retained');
assert.equal(records[5].disposed, 0);

await unmount();
assert.equal(disposedView, 5);
abort.abort();
assert.equal(records[5].disposed, 1, 'closing the tab must dispose the retained view');
assert.equal(disposedView, 6);

console.log('Model viewer retention verified:', {
  createdView,
  loadedModels,
  attachedHosts,
  detachedHosts,
  disposedView,
});
