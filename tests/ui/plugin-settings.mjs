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
assert.equal(deviceCustomDraft.ssao, 'auto', 'entering custom mode must preserve automatic SSAO');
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

async function dispatchInput(element, value) {
  await act(async () => {
    const prototype = window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, String(value));
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
    element.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function choose(triggerOrId, value) {
  const trigger = typeof triggerOrId === 'string'
    ? container.querySelector(triggerOrId)
    : triggerOrId;
  assert.ok(trigger, 'the select trigger must exist');
  await act(async () => {
    trigger.click();
    await Promise.resolve();
  });
  const menu = document.getElementById(trigger.getAttribute('aria-controls'));
  const option = [...(menu?.querySelectorAll('[role="option"]') ?? [])]
    .find((item) => item.dataset.value === String(value));
  assert.ok(option, `the option ${value} must exist`);
  await act(async () => {
    option.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function optionValues(triggerOrId) {
  const trigger = typeof triggerOrId === 'string'
    ? container.querySelector(triggerOrId)
    : triggerOrId;
  await act(async () => {
    trigger.click();
    await Promise.resolve();
  });
  const menu = document.getElementById(trigger.getAttribute('aria-controls'));
  const values = [...(menu?.querySelectorAll('[role="option"]') ?? [])]
    .map((option) => option.dataset.value);
  await act(async () => {
    trigger.click();
    await Promise.resolve();
  });
  return values;
}

async function optionLabels(triggerOrId) {
  const trigger = typeof triggerOrId === 'string'
    ? container.querySelector(triggerOrId)
    : triggerOrId;
  await act(async () => {
    trigger.click();
    await Promise.resolve();
  });
  const menu = document.getElementById(trigger.getAttribute('aria-controls'));
  const labels = [...(menu?.querySelectorAll('[role="option"]') ?? [])]
    .map((option) => option.querySelector('.dsh3ds-select-option-label')?.textContent);
  await act(async () => {
    trigger.click();
    await Promise.resolve();
  });
  return labels;
}

await act(async () => {
  root.render(React.createElement(PluginSettingsPage, {
    view: 'page',
    pluginConfigForm,
    t,
  }));
});

const quality = container.querySelector('#dsh3ds-quality');
assert.equal(quality.dataset.value, 'auto');
assert.equal(quality.getAttribute('role'), 'combobox');
assert.equal(container.querySelector('select'), null, 'native square option menus must not be rendered');
const theme = container.querySelector('#dsh3ds-theme');
assert.equal(theme.dataset.value, 'follow');
assert.deepEqual(await optionValues(theme), ['follow', 'light', 'dark']);
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
assert.equal(quality.closest('fieldset'), null, 'rendering quality must be a top-level setting');
assert.equal(
  container.querySelector('#dsh3ds-post-processing'),
  null,
  'post-processing must no longer be a top-level setting',
);
assert.equal(container.querySelector('#dsh3ds-tone-mapping'), null);
assert.equal(container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').getAttribute('aria-checked'), 'true');
assert.equal(container.querySelector('.dsh3ds-save'), null, 'the save button must be removed');

await choose(quality, 'custom');
assert.ok(container.querySelector('[data-dsh3d-advanced]'), 'selecting Advanced must expose the custom fields');
for (const id of ['dsh3ds-tone-mapping', 'dsh3ds-exposure', 'dsh3ds-ssao']) {
  const control = container.querySelector(`#${id}`);
  assert.ok(control, `${id} must appear immediately inside custom rendering quality`);
  assert.ok(control.closest('[data-dsh3d-advanced]'), `${id} must stay inside rendering quality`);
}
assert.equal(calls.length, 1, 'changing the quality mode must save automatically');
assert.equal(calls[0].revision, 5);
assert.deepEqual(calls[0].operations, [
  { op: 'set', path: ['renderQuality'], value: 'custom' },
  { op: 'set', path: ['msaaSamples'], value: 4 },
]);
const msaa = container.querySelector('#dsh3ds-msaa');
const shadow = container.querySelector('#dsh3ds-shadow');
assert.equal(
  container.querySelector('#dsh3ds-ssao').dataset.value,
  'medium',
  'custom quality must display the concrete device-resolved SSAO tier',
);
assert.equal(
  container.querySelector('#dsh3ds-ssao').textContent,
  'settingsLevelMedium',
  'SSAO must display the concrete level like the other resolved custom controls',
);
assert.deepEqual(
  await optionLabels(container.querySelector('#dsh3ds-ssao')),
  [
    'settingsQualityAuto',
    'settingsOff',
    'settingsLevelLow',
    'settingsLevelMedium',
    'settingsLevelHigh',
  ],
  'the SSAO Auto option must use the same label as other automatic sub-settings',
);
assert.equal(
  container.querySelector('#dsh3ds-ratio'),
  null,
  'maximum pixel ratio must not be exposed as a user setting',
);
assert.deepEqual(await optionValues(msaa), ['auto', '0', '2', '4', '8']);
assert.deepEqual(await optionValues(shadow), ['auto', '0', '512', '1024', '2048', '4096']);

await choose(msaa, 'auto');
await choose(shadow, 'auto');
assert.equal(calls.length, 3, 'MSAA and shadow auto choices must save automatically');
assert.equal(normalizePluginSettings(snapshot.value).msaaSamples, 'auto');
assert.equal(normalizePluginSettings(snapshot.value).shadowMapSize, 'auto');
await choose(msaa, '8');
await choose(shadow, '4096');
await choose(theme, 'dark');
await act(async () => {
  container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(container.querySelector('[aria-labelledby="dsh3ds-remember-label"]').getAttribute('aria-checked'), 'false');
assert.equal(calls.length, 7, 'every quality and appearance edit must autosave');
assert.equal(container.querySelector('.dsh3ds-actions'), null, 'successful autosave must not show a status area');

await choose(container.querySelector('#dsh3ds-quality'), 'high');
assert.equal(container.querySelector('[data-dsh3d-advanced]'), null);
assert.equal(
  container.querySelector('#dsh3ds-tone-mapping'),
  null,
  'non-custom rendering quality must hide the post-processing controls',
);
const memoryMode = container.querySelector('#dsh3ds-memory-mode');
assert.equal(memoryMode.dataset.value, 'auto');
assert.equal(container.querySelector('[data-dsh3d-memory-advanced]'), null);
await choose(memoryMode, 'custom');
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
assert.deepEqual(await optionValues(textureMemory), ['auto', '512', '1024', '2048', '4096']);
assert.deepEqual(await optionValues(textureResolution), ['auto', '0', '8192', '4096', '2048', '1024']);
assert.deepEqual(await optionValues(previewCache), ['auto', 'off', '64', '128', '256', '512']);
assert.deepEqual(await optionValues(modelFile), ['auto', '512', '1024', '2048']);
assert.deepEqual(await optionValues(documentCache), ['auto', '0', '32', '64', '128']);
assert.deepEqual(await optionValues(textureWorkers), ['0', '1', '2', '3', '4']);
await choose(textureMemory, 'auto');
assert.equal(normalizePluginSettings(snapshot.value).textureMemoryBudget, 'auto');
await choose(textureMemory, '4096');
await choose(textureResolution, 'auto');
await choose(previewCache, 'off');
await choose(previewCache, '256');
await choose(modelFile, 'auto');
await choose(documentCache, 'auto');
await choose(textureWorkers, '1');
assert.equal(calls.length, 17, 'every memory edit must autosave');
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
  toneMapping: 'aces',
  exposure: 1,
  ssao: 'auto',
}, 'leaving custom mode must preserve the saved custom values');

const memoryReset = container.querySelector('[data-dsh3d-memory-advanced] .dsh3ds-reset');
assert.ok(memoryReset, 'advanced memory settings must expose a device-default reset');
await act(async () => {
  memoryReset.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 18);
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

await choose(container.querySelector('#dsh3ds-quality'), 'custom');
const qualityResetButton = container.querySelector('[data-dsh3d-quality-reset] .dsh3ds-reset');
assert.ok(qualityResetButton, 'custom rendering quality must expose one combined device-default reset');
assert.equal(container.querySelector('[data-dsh3d-post-processing-reset]'), null);
assert.equal(
  container.querySelectorAll('[data-dsh3d-advanced] .dsh3ds-reset').length,
  1,
  'the merged custom fieldset must have only one reset button',
);
await act(async () => {
  qualityResetButton.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 20);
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

const toneMapping = container.querySelector('#dsh3ds-tone-mapping');
const exposure = container.querySelector('#dsh3ds-exposure');
const ssao = container.querySelector('#dsh3ds-ssao');
for (const effect of [toneMapping, exposure, ssao]) {
  assert.ok(effect.closest('[data-dsh3d-advanced]'), 'render effects must stay inside custom rendering quality');
}
assert.equal(toneMapping.dataset.value, 'aces');
assert.deepEqual(await optionValues(toneMapping), ['aces', 'neutral', 'agx', 'reinhard']);
assert.deepEqual([exposure.min, exposure.max, exposure.step], ['0.5', '2', '0.05']);
assert.equal(exposure.value, '1');
assert.equal(ssao.dataset.value, 'medium');
assert.equal(ssao.textContent, 'settingsLevelMedium');
assert.deepEqual(await optionValues(ssao), ['auto', 'off', 'low', 'medium', 'high']);
await choose(toneMapping, 'agx');
await dispatchInput(exposure, '1.25');
await choose(ssao, 'high');
assert.equal(calls.length, 23);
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
  toneMapping: 'agx',
  exposure: 1.25,
  ssao: 'high',
}, 'image effect edits must autosave');

await act(async () => {
  qualityResetButton.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 24);
const combinedReset = normalizePluginSettings(snapshot.value);
assert.equal(combinedReset.msaaSamples, 4);
assert.equal(combinedReset.shadowMapSize, 1024);
assert.equal(combinedReset.toneMapping, 'aces');
assert.equal(combinedReset.exposure, 1);
assert.equal(combinedReset.ssao, 'auto');
assert.equal(
  container.querySelector('#dsh3ds-ssao').dataset.value,
  'medium',
  'the combined device reset must display the resolved SSAO tier',
);
assert.equal(
  container.querySelector('#dsh3ds-ssao').textContent,
  'settingsLevelMedium',
  'the reset control must use the same concrete level label as the other controls',
);

const overallReset = container.querySelector('[data-dsh3d-reset-all] .dsh3ds-reset');
assert.ok(overallReset, 'the settings page must expose an overall restore-defaults button');
await act(async () => {
  overallReset.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, 25);
assert.deepEqual(
  normalizePluginSettings(snapshot.value),
  DEFAULT_PLUGIN_SETTINGS,
  'overall reset must restore every setting to its default',
);

// Existing custom profiles may still store SSAO as Auto. Opening the page must
// preserve that value in the draft while still showing the resolved tier.
const customAutoSsao = normalizePluginSettings({
  ...DEFAULT_PLUGIN_SETTINGS,
  renderQuality: 'custom',
  ssao: 'auto',
});
await act(async () => {
  snapshot = {
    ...snapshot,
    value: customAutoSsao,
    base: customAutoSsao,
    user: customAutoSsao,
    revision: snapshot.revision + 1,
  };
  for (const listener of [...listeners]) listener();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(
  container.querySelector('#dsh3ds-ssao').dataset.value,
  'medium',
  'an existing custom profile must display the concrete device-resolved SSAO tier',
);
assert.equal(
  container.querySelector('#dsh3ds-ssao').textContent,
  'settingsLevelMedium',
  'an existing custom profile must use the same concrete level label as the other controls',
);
assert.equal(calls.length, 25, 'opening a saved profile must not autosave the draft');

await act(async () => {
  const externalUpdate = normalizePluginSettings({ ...customAutoSsao, exposure: 1.5 });
  snapshot = {
    ...snapshot,
    value: externalUpdate,
    base: externalUpdate,
    user: externalUpdate,
    revision: snapshot.revision + 1,
  };
  for (const listener of [...listeners]) listener();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(
  container.querySelector('#dsh3ds-exposure').value,
  '1.5',
  'an untouched Auto-SSAO draft must accept external settings updates',
);
assert.equal(calls.length, 25);

await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.25');
assert.equal(calls.length, 26, 'an unrelated edit must autosave');
assert.equal(
  calls[25].operations.some((operation) => operation.path[0] === 'ssao'),
  false,
  'an unrelated autosave must not replace automatic SSAO with a fixed tier',
);
assert.equal(
  normalizePluginSettings(snapshot.value).ssao,
  'auto',
  'automatic SSAO must remain stored after an unrelated autosave',
);

// A second edit queued behind an in-flight save must merge only its changed
// fields into the latest snapshot instead of reverting another client's theme.
const baseMutate = pluginConfigForm.mutate.bind(pluginConfigForm);
let releaseHeldMutation = null;
let held = false;
pluginConfigForm.mutate = async (operations, revision) => {
  if (!held) {
    held = true;
    await new Promise((resolve) => {
      releaseHeldMutation = resolve;
    });
  }
  return baseMutate(operations, revision);
};
const callsBeforeQueued = calls.length;
await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.3');
assert.equal(calls.length, callsBeforeQueued, 'the first queued save must still be in flight');

await act(async () => {
  const externalTheme = normalizePluginSettings({
    ...snapshot.value,
    appearanceTheme: 'dark',
  });
  snapshot = {
    ...snapshot,
    value: externalTheme,
    base: externalTheme,
    user: externalTheme,
    revision: snapshot.revision + 1,
  };
  for (const listener of [...listeners]) listener();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.35');
assert.equal(calls.length, callsBeforeQueued, 'the second edit must wait behind the first save');
await act(async () => {
  releaseHeldMutation();
  await new Promise((resolve) => setTimeout(resolve, 10));
});

assert.equal(calls.length, callsBeforeQueued + 2, 'both queued exposure edits must save');
assert.deepEqual(
  calls[callsBeforeQueued + 1].operations,
  [{ op: 'set', path: ['exposure'], value: 1.35 }],
  'the queued save must not include stale fields from the earlier draft',
);
const mergedQueued = normalizePluginSettings(snapshot.value);
assert.equal(mergedQueued.appearanceTheme, 'dark', 'the external theme change must survive');
assert.equal(mergedQueued.exposure, 1.35);
assert.equal(
  container.querySelector('#dsh3ds-theme').dataset.value,
  'dark',
  'the draft must refresh externally changed fields after a queued save',
);
assert.equal(
  container.querySelector('#dsh3ds-exposure').value,
  '1.35',
  'the most recent local edit must remain visible',
);

// A rejected save must preserve the edited fields and expose an explicit retry.
let failNextMutation = false;
pluginConfigForm.mutate = async (operations, revision) => {
  if (failNextMutation) {
    failNextMutation = false;
    calls.push({ operations, revision });
    return false;
  }
  return baseMutate(operations, revision);
};
const callsBeforeRejected = calls.length;
failNextMutation = true;
await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.4');
assert.equal(calls.length, callsBeforeRejected + 1);
assert.equal(
  normalizePluginSettings(snapshot.value).exposure,
  1.35,
  'a rejected mutation must not change the accepted snapshot',
);
assert.equal(
  container.querySelector('#dsh3ds-exposure').value,
  '1.4',
  'the failed edit must not silently disappear from the form',
);
assert.match(container.querySelector('[data-kind="error"]')?.textContent ?? '', /settingsSaveFailed/);
const retryButton = container.querySelector('.dsh3ds-actions .dsh3ds-reset');
assert.ok(retryButton, 'a failed autosave must expose an explicit retry action');
await act(async () => {
  retryButton.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(calls.length, callsBeforeRejected + 2, 'retrying must resend the rejected field');
assert.equal(normalizePluginSettings(snapshot.value).exposure, 1.4);
assert.equal(container.querySelector('[data-kind="error"]'), null);

// A later unrelated edit must retry the rejected field together with its own
// change rather than dropping the unsaved exposure edit.
failNextMutation = true;
const callsBeforeFailedThenNext = calls.length;
await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.45');
assert.equal(calls.length, callsBeforeFailedThenNext + 1);
await choose(container.querySelector('#dsh3ds-theme'), 'light');
assert.equal(calls.length, callsBeforeFailedThenNext + 2);
assert.deepEqual(
  calls[callsBeforeFailedThenNext + 1].operations,
  [
    { op: 'set', path: ['appearanceTheme'], value: 'light' },
    { op: 'set', path: ['exposure'], value: 1.45 },
  ],
  'the next successful save must include the previously rejected field',
);
const mergedAfterFailure = normalizePluginSettings(snapshot.value);
assert.equal(mergedAfterFailure.exposure, 1.45);
assert.equal(mergedAfterFailure.appearanceTheme, 'light');
assert.equal(container.querySelector('#dsh3ds-exposure').value, '1.45');
assert.equal(container.querySelector('#dsh3ds-theme').dataset.value, 'light');
assert.equal(container.querySelector('[data-kind="error"]'), null);

// Selecting Auto explicitly must show the same automatic label as the other
// subsettings while keeping the stored value automatic.
await choose(container.querySelector('#dsh3ds-ssao'), 'auto');
assert.equal(
  container.querySelector('#dsh3ds-ssao').dataset.value,
  'auto',
  'explicit Auto selection must remain visible like other settings',
);
assert.equal(
  container.querySelector('#dsh3ds-ssao').textContent,
  'settingsQualityAuto',
  'SSAO Auto must use the shared automatic label without extra suffixes',
);
assert.equal(normalizePluginSettings(snapshot.value).ssao, 'auto');

// A second edit queued while a save is in flight must still be persisted when
// the user leaves the settings page.
held = false;
releaseHeldMutation = null;
pluginConfigForm.mutate = async (operations, revision) => {
  if (!held) {
    held = true;
    await new Promise((resolve) => {
      releaseHeldMutation = resolve;
    });
  }
  return baseMutate(operations, revision);
};
const callsBeforeUnmountQueue = calls.length;
await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.5');
assert.equal(calls.length, callsBeforeUnmountQueue);
await dispatchInput(container.querySelector('#dsh3ds-exposure'), '1.55');
assert.equal(calls.length, callsBeforeUnmountQueue);
await act(async () => {
  root.unmount();
});
await new Promise((resolve) => setTimeout(resolve, 0));
releaseHeldMutation();
await new Promise((resolve) => setTimeout(resolve, 20));
assert.equal(
  calls.length,
  callsBeforeUnmountQueue + 2,
  'leaving the settings page must drain queued autosaves',
);
assert.deepEqual(
  calls[callsBeforeUnmountQueue + 1].operations,
  [{ op: 'set', path: ['exposure'], value: 1.55 }],
  'the queued post-unmount write must contain only the edited field',
);
const afterUnmount = normalizePluginSettings(snapshot.value);
assert.equal(afterUnmount.exposure, 1.55);
assert.equal(afterUnmount.appearanceTheme, 'light');
container.remove();

console.log('Plugin settings page verified.');
