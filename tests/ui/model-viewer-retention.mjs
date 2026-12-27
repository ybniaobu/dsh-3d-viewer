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
const appliedEffects = [];
const sceneOptions = [];

const fakeView = createFakeView({
  paint: () => { painted += 1; },
  attachHost: () => {
    attachedHosts += 1;
    return true;
  },
  detachHost: () => { detachedHosts += 1; },
  setRenderEffects: (effects) => { appliedEffects.push(effects); },
  dispose: () => { disposedView += 1; },
});

const fakeRuntime = createFakeRuntime({
  async loadModelBytes() {
    loadedModels += 1;
    return { object: {}, assets: null };
  },
  createSceneView: (_host, _object, _stats, options) => {
    sceneOptions.push(options);
    createdView += 1;
    return fakeView;
  },
});
installFakeRuntime(fakeRuntime);
const { React, ReactDOM, act, FbxViewer, flush } = await loadViewerTestApi();

const abort = new AbortController();
let pluginConfig = {
  renderQuality: 'custom',
  toneMapping: 'aces',
  exposure: 1.25,
  ssao: 'auto',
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
