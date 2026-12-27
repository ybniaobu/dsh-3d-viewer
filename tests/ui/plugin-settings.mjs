import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';

const window = installDom();
Object.defineProperty(window.navigator, 'hardwareConcurrency', { configurable: true, value: 4 });
Object.defineProperty(window.navigator, 'deviceMemory', { configurable: true, value: 8 });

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
const touchedMemoryBaseline = {
  ...staleMemoryBaseline,
  memoryCustomTouched: true,
  textureResolutionLimit: 2048,
};
assert.deepEqual(
  changeMemoryBudgetMode(touchedMemoryBaseline, 'custom', touchedMemoryBaseline),
  { ...touchedMemoryBaseline, memoryBudgetMode: 'custom' },
  'explicitly customized memory controls must be preserved',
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
assert.equal(container.querySelector('[data-dsh3d-post-processing-advanced]'), null);
assert.equal(quality.closest('fieldset'), null, 'rendering quality must be a top-level setting');
assert.equal(
  container.querySelector('#dsh3ds-post-processing').closest('fieldset'),
  null,
  'post-processing must be a top-level setting',
);
assert.equal(container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').getAttribute('aria-checked'), 'true');
assert.equal(container.querySelector('.dsh3ds-save'), null, 'the save button must be removed');

await dispatchChange(quality, 'custom');
assert.ok(container.querySelector('[data-dsh3d-advanced]'), 'selecting Advanced must expose the custom fields');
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
await dispatchChange(shadow, '4096');
await dispatchChange(theme, 'dark');
await act(async () => {
  container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').getAttribute('aria-checked'), 'false');
assert.equal(calls.length, 5, 'every quality and appearance edit must autosave');
assert.equal(container.querySelector('.dsh3ds-actions'), null, 'successful autosave must not show a status area');

await dispatchChange(container.querySelector('#dsh3ds-quality'), 'high');
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
const memoryMode = container.querySelector('#dsh3ds-memory-mode');
assert.equal(memoryMode.value, 'auto');
assert.equal(container.querySelector('[data-dsh3d-memory-advanced]'), null);
await dispatchChange(memoryMode, 'custom');
assert.ok(container.querySelector('[data-dsh3d-memory-advanced]'));
assert.deepEqual(
  [...container.querySelectorAll('[data-dsh3d-memory-advanced] .dsh3ds-group-title')].map((title) => title.textContent),
  ['settingsModelMemoryGroup', 'settingsTextureMemoryGroup'],
);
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
await dispatchChange(textureResolution, 'auto');
await dispatchChange(previewCache, 'off');
await dispatchChange(previewCache, '256');
await dispatchChange(modelFile, 'auto');
await dispatchChange(documentCache, 'auto');
await dispatchChange(textureWorkers, '1');
assert.equal(calls.length, 14, 'every memory edit must autosave');
const saved = normalizePluginSettings(snapshot.value);
assert.deepEqual(saved, {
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
  memoryCustomTouched: true,
  postProcessingMode: 'default',
  toneMapping: 'aces',
  exposure: 1,
  ssao: 'medium',
  bloom: 'off',
}, 'leaving custom mode must preserve the saved custom values');

const memoryReset = container.querySelector('[data-dsh3d-memory-advanced] .dsh3ds-reset');
assert.ok(memoryReset, 'advanced memory settings must expose a device-default reset');
await act(async () => {
  memoryReset.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 15);
assert.deepEqual(normalizePluginSettings(snapshot.value), {
  ...saved,
  textureMemoryBudget: 2048,
  textureResolutionLimit: 4096,
  previewCacheBudget: 128,
  modelFileLimit: 1024,
  documentCacheBudget: 64,
  textureWorkerCount: 2,
  memoryCustomTouched: false,
}, 'reset must restore the current device memory tier and clear the touched flag');

await dispatchChange(container.querySelector('#dsh3ds-quality'), 'custom');
const qualityReset = container.querySelector('[data-dsh3d-advanced] .dsh3ds-reset');
assert.ok(qualityReset, 'advanced render quality must expose a device-default reset');
await act(async () => {
  qualityReset.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 17);
assert.deepEqual(normalizePluginSettings(snapshot.value), {
  ...saved,
  renderQuality: 'custom',
  msaaSamples: 4,
  shadowMapSize: 1024,
  textureMemoryBudget: 2048,
  textureResolutionLimit: 4096,
  previewCacheBudget: 128,
  modelFileLimit: 1024,
  documentCacheBudget: 64,
  textureWorkerCount: 2,
  memoryCustomTouched: false,
}, 'render quality reset must restore the device MSAA and shadow profile');

assert.equal(
  container.querySelector('#dsh3ds-tone-mapping'),
  null,
  'default post-processing mode must hide the advanced effect controls',
);
const postProcessing = container.querySelector('#dsh3ds-post-processing');
assert.equal(postProcessing.value, 'default');
assert.deepEqual([...postProcessing.options].map((option) => option.value), ['default', 'advanced']);
await dispatchChange(postProcessing, 'advanced');
assert.equal(calls.length, 18);
const postProcessingPanel = container.querySelector('[data-dsh3d-post-processing-advanced]');
assert.equal(postProcessingPanel.tagName, 'FIELDSET');
const toneMapping = container.querySelector('#dsh3ds-tone-mapping');
const exposure = container.querySelector('#dsh3ds-exposure');
const ssao = container.querySelector('#dsh3ds-ssao');
const bloom = container.querySelector('#dsh3ds-bloom');
for (const effect of [toneMapping, exposure, ssao, bloom]) {
  assert.ok(effect.closest('[data-dsh3d-post-processing-advanced]'), 'render effects must stay inside post-processing');
}
assert.equal(toneMapping.value, 'aces');
assert.deepEqual([...toneMapping.options].map((option) => option.value), ['aces', 'neutral', 'agx', 'reinhard']);
assert.deepEqual([exposure.min, exposure.max, exposure.step], ['0.5', '2', '0.05']);
assert.equal(exposure.value, '1');
assert.equal(ssao.value, 'medium');
assert.equal(bloom.value, 'off');
assert.deepEqual([...ssao.options].map((option) => option.value), ['off', 'low', 'medium', 'high']);
assert.deepEqual([...bloom.options].map((option) => option.value), ['off', 'low', 'medium', 'high']);
await dispatchChange(toneMapping, 'agx');
await dispatchChange(exposure, '1.25', 'input');
await dispatchChange(ssao, 'high');
await dispatchChange(bloom, 'low');
assert.equal(calls.length, 22);
assert.deepEqual(normalizePluginSettings(snapshot.value), {
  ...saved,
  renderQuality: 'custom',
  msaaSamples: 4,
  shadowMapSize: 1024,
  textureMemoryBudget: 2048,
  textureResolutionLimit: 4096,
  previewCacheBudget: 128,
  modelFileLimit: 1024,
  documentCacheBudget: 64,
  textureWorkerCount: 2,
  memoryCustomTouched: false,
  postProcessingMode: 'advanced',
  toneMapping: 'agx',
  exposure: 1.25,
  ssao: 'high',
  bloom: 'low',
}, 'image effect edits must autosave');

await act(async () => {
  root.unmount();
});
container.remove();

console.log('Plugin settings page verified.');
