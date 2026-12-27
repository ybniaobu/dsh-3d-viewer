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
Object.defineProperty(window.navigator, 'hardwareConcurrency', { configurable: true, value: 4 });
Object.defineProperty(window.navigator, 'deviceMemory', { configurable: true, value: 8 });
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Node', window.Node);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
setGlobal('requestAnimationFrame', window.requestAnimationFrame.bind(window));
setGlobal('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = (await import('react')).default;
const ReactDOM = await import('react-dom/client');
const { act } = React;
const {
  PluginSettingsPage,
  buildSettingsOperations,
  changeMemoryBudgetMode,
  changeQualityMode,
} = await import('../../src/ui/settings/plugin-settings-page.js');
const { DEFAULT_PLUGIN_SETTINGS, normalizePluginSettings } = await import('../../src/plugin-settings.js');

assert.equal(
  PluginSettingsPage({ view: 'summary', t: (key) => key }),
  'settingsSummary',
);

const baseline = normalizePluginSettings(null);
assert.deepEqual(baseline, DEFAULT_PLUGIN_SETTINGS);
const customDraft = changeQualityMode(baseline, 'custom', baseline);
assert.equal(customDraft.renderQuality, 'custom');
assert.deepEqual(buildSettingsOperations(baseline, customDraft), [
  { op: 'set', path: ['renderQuality'], value: 'custom' },
]);
const deviceProfile = { samples: 8, shadowMapSize: 2048 };
const deviceCustomDraft = changeQualityMode(baseline, 'custom', baseline, deviceProfile);
assert.deepEqual(deviceCustomDraft, {
  ...baseline,
  renderQuality: 'custom',
  msaaSamples: 8,
  shadowMapSize: 2048,
});
const savedCustom = { ...baseline, msaaSamples: 4, shadowMapSize: 4096 };
assert.deepEqual(
  changeQualityMode(savedCustom, 'custom', savedCustom, deviceProfile),
  { ...savedCustom, renderQuality: 'custom' },
  'saved custom values must not be replaced by device defaults',
);
const backToHigh = changeQualityMode({
  ...baseline,
  renderQuality: 'custom',
  msaaSamples: 4,
  shadowMapSize: 4096,
}, 'high', baseline);
assert.deepEqual(backToHigh, { ...baseline, renderQuality: 'high' });
const customMemoryDraft = changeMemoryBudgetMode(baseline, 'custom', baseline);
assert.deepEqual(customMemoryDraft, { ...baseline, memoryBudgetMode: 'custom' });
Object.defineProperty(window.navigator, 'hardwareConcurrency', { configurable: true, value: 8 });
Object.defineProperty(window.navigator, 'deviceMemory', { configurable: true, value: 8 });
const staleMemoryBaseline = {
  ...baseline,
  memoryBudgetMode: 'auto',
  textureMemoryBudget: 4096,
};
assert.deepEqual(
  changeMemoryBudgetMode(staleMemoryBaseline, 'custom', staleMemoryBaseline),
  {
    ...staleMemoryBaseline,
    memoryBudgetMode: 'custom',
    textureResolutionLimit: 0,
    previewCacheBudget: 256,
    modelFileLimit: 2048,
    documentCacheBudget: 128,
    textureWorkerCount: 4,
  },
  'legacy partially saved defaults must reseed from the current device tier',
);
Object.defineProperty(window.navigator, 'hardwareConcurrency', { configurable: true, value: 4 });
Object.defineProperty(window.navigator, 'deviceMemory', { configurable: true, value: 8 });

let snapshot = {
  status: 'ready',
  value: baseline,
  base: baseline,
  user: undefined,
  revision: 5,
  writable: true,
};
const calls = [];
const listeners = new Set();
const pluginConfigForm = {
  getSnapshot: () => snapshot,
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async mutate(operations, revision) {
    calls.push({ operations, revision });
    const next = { ...snapshot.value };
    for (const operation of operations) {
      if (operation.op === 'set') next[operation.path[0]] = operation.value;
    }
    const normalized = normalizePluginSettings(next);
    snapshot = {
      ...snapshot,
      value: normalized,
      base: normalized,
      user: normalized,
      revision: (snapshot.revision ?? 0) + 1,
    };
    for (const listener of [...listeners]) listener();
    return true;
  },
};

const container = document.createElement('div');
document.body.append(container);
const root = ReactDOM.createRoot(container);
const t = (key) => key;

async function dispatchChange(element, value, type = 'change') {
  await act(async () => {
    const prototype = element instanceof window.HTMLSelectElement
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, String(value));
    element.dispatchEvent(new window.Event(type, { bubbles: true }));
    if (type === 'input') {
      element.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

await act(async () => {
  root.render(React.createElement(PluginSettingsPage, {
    view: 'page',
    pluginConfigForm,
    t,
  }));
});

const quality = container.querySelector('#dsh3ds-quality');
assert.equal(quality.value, 'auto');
const theme = container.querySelector('#dsh3ds-theme');
assert.equal(theme.value, 'follow');
assert.deepEqual([...theme.options].map((option) => option.value), ['follow', 'light', 'dark']);
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
assert.equal(container.querySelector('[role="switch"]').getAttribute('aria-checked'), 'true');
assert.equal(container.querySelector('.dsh3ds-save'), null, 'the save button must be removed');

await dispatchChange(quality, 'custom');
const advanced = container.querySelector('[data-dsh3d-advanced]');
assert.ok(advanced, 'selecting Advanced must expose the custom fields');
assert.equal(calls.length, 1, 'changing the quality mode must save automatically');
assert.equal(calls[0].revision, 5);
assert.deepEqual(calls[0].operations, [
  { op: 'set', path: ['renderQuality'], value: 'custom' },
  { op: 'set', path: ['msaaSamples'], value: 4 },
]);
const msaa = container.querySelector('#dsh3ds-msaa');
const shadow = container.querySelector('#dsh3ds-shadow');
assert.equal(
  container.querySelector('#dsh3ds-ratio'),
  null,
  'maximum pixel ratio must not be exposed as a user setting',
);
assert.deepEqual([...msaa.options].map((option) => option.value), ['0', '2', '4', '8']);
assert.deepEqual([...shadow.options].map((option) => option.value), ['0', '512', '1024', '2048', '4096']);

await dispatchChange(msaa, '8');
assert.equal(calls.length, 2);
assert.deepEqual(calls[1].operations, [
  { op: 'set', path: ['msaaSamples'], value: 8 },
]);
await dispatchChange(shadow, '4096');
assert.equal(calls.length, 3);
assert.deepEqual(calls[2].operations, [
  { op: 'set', path: ['shadowMapSize'], value: 4096 },
]);
await dispatchChange(theme, 'dark');
assert.equal(calls.length, 4);
assert.deepEqual(calls[3].operations, [
  { op: 'set', path: ['appearanceTheme'], value: 'dark' },
]);
await act(async () => {
  container.querySelector('[role="switch"]').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(container.querySelector('[role="switch"]').getAttribute('aria-checked'), 'false');
assert.equal(calls.length, 5);
assert.deepEqual(calls[4].operations, [
  { op: 'set', path: ['rememberAppearance'], value: false },
]);
assert.equal(container.querySelector('.dsh3ds-actions'), null, 'successful autosave must not show a status area');

await dispatchChange(container.querySelector('#dsh3ds-quality'), 'high');
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
assert.equal(calls.length, 6);
assert.deepEqual(calls[5].operations, [
  { op: 'set', path: ['renderQuality'], value: 'high' },
]);
const memoryMode = container.querySelector('#dsh3ds-memory-mode');
assert.equal(memoryMode.value, 'auto');
assert.equal(container.querySelector('[data-dsh3d-memory-advanced]'), null);
await dispatchChange(memoryMode, 'custom');
assert.ok(container.querySelector('[data-dsh3d-memory-advanced]'));
assert.deepEqual(
  [...container.querySelectorAll('.dsh3ds-group-title')].map((title) => title.textContent),
  ['settingsModelMemoryGroup', 'settingsTextureMemoryGroup'],
);
assert.equal(calls.length, 7);
assert.deepEqual(calls[6].operations, [
  { op: 'set', path: ['memoryBudgetMode'], value: 'custom' },
]);
const textureMemory = container.querySelector('#dsh3ds-texture-memory');
const textureResolution = container.querySelector('#dsh3ds-texture-resolution');
const previewCache = container.querySelector('#dsh3ds-preview-cache');
const modelFile = container.querySelector('#dsh3ds-model-file');
const documentCache = container.querySelector('#dsh3ds-document-cache');
const textureWorkers = container.querySelector('#dsh3ds-texture-workers');
assert.deepEqual([...textureMemory.options].map((option) => option.value), ['512', '1024', '2048', '4096']);
assert.deepEqual([...textureResolution.options].map((option) => option.value), ['auto', '0', '8192', '4096', '2048', '1024']);
assert.deepEqual([...previewCache.options].map((option) => option.value), ['auto', 'off', '64', '128', '256', '512']);
assert.deepEqual([...modelFile.options].map((option) => option.value), ['auto', '512', '1024', '2048']);
assert.deepEqual([...documentCache.options].map((option) => option.value), ['auto', '0', '32', '64', '128']);
assert.deepEqual([...textureWorkers.options].map((option) => option.value), ['0', '1', '2', '3', '4']);
await dispatchChange(textureMemory, '4096');
assert.equal(calls.length, 8);
assert.deepEqual(calls[7].operations, [
  { op: 'set', path: ['textureMemoryBudget'], value: 4096 },
]);
await dispatchChange(textureResolution, 'auto');
assert.equal(calls.length, 9);
assert.deepEqual(calls[8].operations, [
  { op: 'set', path: ['textureResolutionLimit'], value: 'auto' },
]);
await dispatchChange(previewCache, 'off');
assert.equal(calls.length, 10);
assert.deepEqual(calls[9].operations, [
  { op: 'set', path: ['previewCacheBudget'], value: 'off' },
]);
await dispatchChange(previewCache, '256');
assert.equal(calls.length, 11);
assert.deepEqual(calls[10].operations, [
  { op: 'set', path: ['previewCacheBudget'], value: 256 },
]);
await dispatchChange(modelFile, 'auto');
assert.equal(calls.length, 12);
assert.deepEqual(calls[11].operations, [
  { op: 'set', path: ['modelFileLimit'], value: 'auto' },
]);
await dispatchChange(documentCache, 'auto');
assert.equal(calls.length, 13);
assert.deepEqual(calls[12].operations, [
  { op: 'set', path: ['documentCacheBudget'], value: 'auto' },
]);
await dispatchChange(textureWorkers, '1');
assert.equal(calls.length, 14);
assert.deepEqual(calls[13].operations, [
  { op: 'set', path: ['textureWorkerCount'], value: 1 },
]);
assert.deepEqual(normalizePluginSettings(snapshot.value), {
  renderQuality: 'high',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  msaaSamples: 8,
  shadowMapSize: 4096,
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 4096,
  textureResolutionLimit: 'auto',
  previewCacheBudget: 256,
  modelFileLimit: 'auto',
  documentCacheBudget: 'auto',
  textureWorkerCount: 1,
}, 'leaving custom mode must preserve the saved custom values');

await act(async () => {
  root.unmount();
});
container.remove();

console.log('Plugin settings page verified.');
