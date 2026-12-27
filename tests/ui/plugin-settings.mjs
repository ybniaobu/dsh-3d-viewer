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

const React = (await import('react')).default;
const ReactDOM = await import('react-dom/client');
const { act } = React;
const {
  PluginSettingsPage,
  buildSettingsOperations,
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
const deviceProfile = { maxPixelRatio: 2, samples: 8, shadowMapSize: 2048 };
const deviceCustomDraft = changeQualityMode(baseline, 'custom', baseline, deviceProfile);
assert.deepEqual(deviceCustomDraft, {
  ...baseline,
  renderQuality: 'custom',
  maxPixelRatio: 2,
  msaaSamples: 8,
  shadowMapSize: 2048,
});
const savedCustom = { ...baseline, maxPixelRatio: 1.8, msaaSamples: 4, shadowMapSize: 4096 };
assert.deepEqual(
  changeQualityMode(savedCustom, 'custom', savedCustom, deviceProfile),
  { ...savedCustom, renderQuality: 'custom' },
  'saved custom values must not be replaced by device defaults',
);
const backToHigh = changeQualityMode({
  ...baseline,
  renderQuality: 'custom',
  maxPixelRatio: 1.8,
  msaaSamples: 4,
  shadowMapSize: 4096,
}, 'high', baseline);
assert.deepEqual(backToHigh, { ...baseline, renderQuality: 'high' });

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
assert.equal(container.querySelector('.dsh3ds-save').disabled, true);

await dispatchChange(quality, 'custom');
const advanced = container.querySelector('[data-dsh3d-advanced]');
assert.ok(advanced, 'selecting Advanced must expose the custom fields');
const ratio = container.querySelector('#dsh3ds-ratio');
const msaa = container.querySelector('#dsh3ds-msaa');
const shadow = container.querySelector('#dsh3ds-shadow');
assert.equal(ratio.type, 'range');
assert.deepEqual([ratio.min, ratio.max, ratio.step], ['1', '2', '0.1']);
assert.deepEqual([...msaa.options].map((option) => option.value), ['0', '2', '4', '8']);
assert.deepEqual([...shadow.options].map((option) => option.value), ['0', '512', '1024', '2048', '4096']);

await dispatchChange(ratio, '1.8', 'input');
await dispatchChange(msaa, '8');
await dispatchChange(shadow, '4096');
await dispatchChange(theme, 'dark');
await act(async () => {
  container.querySelector('[role="switch"]').click();
});
assert.equal(container.querySelector('output').textContent, '1.8');
assert.equal(container.querySelector('[role="switch"]').getAttribute('aria-checked'), 'false');
const save = container.querySelector('.dsh3ds-save');
assert.equal(save.disabled, false);
assert.equal(calls.length, 0, 'editing must remain a draft until Save is pressed');

await act(async () => {
  save.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

assert.equal(calls.length, 1);
assert.equal(calls[0].revision, 5);
assert.deepEqual(calls[0].operations, [
  { op: 'set', path: ['renderQuality'], value: 'custom' },
  { op: 'set', path: ['appearanceTheme'], value: 'dark' },
  { op: 'set', path: ['rememberAppearance'], value: false },
  { op: 'set', path: ['maxPixelRatio'], value: 1.8 },
  { op: 'set', path: ['msaaSamples'], value: 8 },
  { op: 'set', path: ['shadowMapSize'], value: 4096 },
]);
assert.equal(container.querySelector('[data-kind="success"]').textContent, 'settingsSaved');
assert.equal(container.querySelector('.dsh3ds-save').disabled, true);

await dispatchChange(container.querySelector('#dsh3ds-quality'), 'high');
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
assert.equal(container.querySelector('.dsh3ds-save').disabled, false);
await act(async () => {
  container.querySelector('.dsh3ds-save').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 2);
assert.deepEqual(calls[1].operations, [
  { op: 'set', path: ['renderQuality'], value: 'high' },
]);
assert.deepEqual(normalizePluginSettings(snapshot.value), {
  renderQuality: 'high',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  maxPixelRatio: 1.8,
  msaaSamples: 8,
  shadowMapSize: 4096,
}, 'leaving custom mode must preserve the saved custom values');

await act(async () => {
  root.unmount();
});
container.remove();

console.log('Plugin settings page verified.');
