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
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Node', window.Node);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
setGlobal('requestAnimationFrame', window.requestAnimationFrame.bind(window));
setGlobal('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const views = [];
const fakeRuntime = {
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
  createSceneView(_host, _object, _stats, options) {
    const view = {
      animations: [],
      environmentReady: Promise.resolve(),
      warmup: async () => {},
      paint: () => {},
      invalidate: () => {},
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
      options,
    };
    views.push(view);
    return view;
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

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const container = document.createElement('div');
document.body.append(container);
const root = ReactDOM.createRoot(container);
let currentPluginSettings = {
  renderQuality: 'custom',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  maxPixelRatio: 1.8,
  msaaSamples: 4,
  shadowMapSize: 4096,
};
const settingsListeners = new Set();
const subscribePluginSettings = (listener) => {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
};
let currentLocale = 'de-DE';
const localeListeners = new Set();
const subscribeLocale = (listener) => {
  localeListeners.add(listener);
  return () => localeListeners.delete(listener);
};
await act(async () => {
  root.render(React.createElement(FbxViewer, {
    content: { kind: 'bytes', data: new Uint8Array(1536) },
    getPluginSettings: () => currentPluginSettings,
    subscribePluginSettings,
    getLocale: () => currentLocale,
    subscribeLocale,
  }));
});
await flush();
await flush();
assert.equal(views.length, 1);
assert.equal(views[0].options.renderQuality, 'custom');
assert.equal(
  views[0].options.maxPixelRatio,
  undefined,
  'a legacy saved pixel ratio must not be forwarded to the renderer',
);
assert.equal(views[0].options.msaaSamples, 4);
assert.equal(views[0].options.shadowMapSize, 4096);
assert.equal(
  container.querySelector('[data-dsh3d-viewer]').getAttribute('data-dsh3d-appearance'),
  'dark',
);
assert.match(
  container.textContent,
  /1,50 KB/,
  'the model UI chunk must apply the DSH locale to its own formatter copy',
);
await act(async () => {
  currentPluginSettings = { ...currentPluginSettings, appearanceTheme: 'light' };
  for (const listener of [...settingsListeners]) listener();
});
assert.equal(
  container.querySelector('[data-dsh3d-viewer]').getAttribute('data-dsh3d-appearance'),
  'light',
  'an open model preview must follow configuration changes immediately',
);
await act(async () => {
  currentLocale = 'en-US';
  for (const listener of [...localeListeners]) listener();
});
assert.match(
  container.textContent,
  /1\.50 KB/,
  'a locale change must update numbers already rendered by the model UI chunk',
);

await act(async () => {
  views[0].options.onContextLost();
});
await flush();
await flush();
assert.equal(views.length, 2, 'the first context loss may retry automatically');

await act(async () => {
  views[1].options.onContextLost();
});
await flush();
await flush();
assert.equal(views.length, 3, 'the second context loss may retry automatically');

await act(async () => {
  views[2].options.onContextLost();
});
await flush();
await flush();
assert.equal(views.length, 3, 'the third loss must not create another renderer');
assert.ok(
  container.querySelector('.dsh3dv-panel--error'),
  'repeated context loss must enter the error state',
);
assert.match(container.textContent ?? '', /WebGL context was lost repeatedly/i);

await act(async () => {
  root.unmount();
});

console.log('Model viewer context-loss retry limit verified.');
