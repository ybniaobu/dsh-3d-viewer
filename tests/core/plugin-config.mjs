import assert from 'node:assert/strict';
import { Config } from '../../config/index.js';
import {
  DEFAULT_PLUGIN_SETTINGS,
  normalizePluginSettings,
  resolveRenderEffects,
} from '../../src/plugin-settings.js';
import {
  CUSTOM_MEMORY_DEFAULTS,
  CUSTOM_QUALITY_DEFAULTS,
  MEMORY_BUDGET_MODES,
  QUALITY_MODES,
  RENDER_EFFECT_DEFAULTS,
} from '../../config/plugin-options.js';

assert.deepEqual(QUALITY_MODES, ['auto', 'high', 'balanced', 'low', 'custom']);
assert.deepEqual(MEMORY_BUDGET_MODES, ['auto', 'low', 'balanced', 'high', 'custom']);

const defaults = Config({});
assert.equal(defaults.renderQuality.get(), 'auto');
assert.equal(defaults.appearanceTheme.get(), 'follow');
assert.equal(defaults.rememberAppearance.get(), true);
assert.equal(defaults.maxPixelRatio, undefined, 'maximum pixel ratio must not be user-configurable');
assert.equal(defaults.msaaSamples.get(), 2);
assert.equal(defaults.shadowMapSize.get(), 1024);
assert.equal(defaults.memoryBudgetMode.get(), 'auto');
assert.equal(defaults.textureMemoryBudget.get(), CUSTOM_MEMORY_DEFAULTS.textureMemoryBudget);
assert.equal(defaults.textureResolutionLimit.get(), CUSTOM_MEMORY_DEFAULTS.textureResolutionLimit);
assert.equal(defaults.previewCacheBudget.get(), CUSTOM_MEMORY_DEFAULTS.previewCacheBudget);
assert.equal(defaults.modelFileLimit.get(), CUSTOM_MEMORY_DEFAULTS.modelFileLimit);
assert.equal(defaults.documentCacheBudget.get(), CUSTOM_MEMORY_DEFAULTS.documentCacheBudget);
assert.equal(defaults.textureWorkerCount.get(), CUSTOM_MEMORY_DEFAULTS.textureWorkerCount);
assert.equal(defaults.memoryCustomTouched.get(), false);
assert.equal(defaults.toneMapping.get(), RENDER_EFFECT_DEFAULTS.toneMapping);
assert.equal(defaults.exposure.get(), RENDER_EFFECT_DEFAULTS.exposure);
assert.equal(defaults.ssao.get(), 'auto');

const configured = Config({
  renderQuality: 'custom',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  msaaSamples: 8,
  shadowMapSize: 4096,
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 4096,
  textureResolutionLimit: 4096,
  previewCacheBudget: 128,
  modelFileLimit: 2048,
  documentCacheBudget: 0,
  textureWorkerCount: 1,
  memoryCustomTouched: true,
  toneMapping: 'agx',
  exposure: 1.5,
  ssao: 'high',
});
assert.equal(configured.renderQuality.get(), 'custom');
assert.equal(configured.appearanceTheme.get(), 'dark');
assert.equal(configured.rememberAppearance.get(), false);
assert.equal(configured.msaaSamples.get(), 8);
assert.equal(configured.shadowMapSize.get(), 4096);
assert.equal(configured.memoryBudgetMode.get(), 'custom');
assert.equal(configured.textureMemoryBudget.get(), 4096);
assert.equal(configured.textureResolutionLimit.get(), 4096);
assert.equal(configured.previewCacheBudget.get(), 128);
assert.equal(configured.modelFileLimit.get(), 2048);
assert.equal(configured.documentCacheBudget.get(), 0);
assert.equal(configured.textureWorkerCount.get(), 1);
assert.equal(configured.memoryCustomTouched.get(), true);
assert.equal(configured.toneMapping.get(), 'agx');
assert.equal(configured.exposure.get(), 1.5);
assert.equal(configured.ssao.get(), 'high');

assert.equal(
  (JSON.stringify(Config).match(/"volatile":true/g) ?? []).length,
  Object.keys(Config({})).length,
  'every configurable field must be volatile so the DSH Settings form exposes it',
);

for (const value of [
  { renderQuality: 'ultra' },
  { appearanceTheme: 'midnight' },
  { rememberAppearance: 'yes' },
  { msaaSamples: 3 },
  { shadowMapSize: 3072 },
  { memoryBudgetMode: 'ultra' },
  { textureMemoryBudget: 256 },
  { textureResolutionLimit: 777 },
  { previewCacheBudget: 160 },
  { modelFileLimit: 900 },
  { documentCacheBudget: 16 },
  { textureWorkerCount: 5 },
  { toneMapping: 'linear' },
  { exposure: 0.4 },
  { ssao: 'yes' },
  { ssao: true },
]) {
  assert.throws(() => Config(value), undefined, `invalid config must be rejected: ${JSON.stringify(value)}`);
}

assert.deepEqual(normalizePluginSettings(null), {
  ...DEFAULT_PLUGIN_SETTINGS,
});
assert.deepEqual(normalizePluginSettings({
  renderQuality: 'custom',
  appearanceTheme: 'light',
  rememberAppearance: false,
  maxPixelRatio: 3,
  msaaSamples: 99,
  shadowMapSize: 3072,
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 999,
  textureResolutionLimit: 777,
  previewCacheBudget: 160,
  modelFileLimit: 900,
  documentCacheBudget: 16,
  textureWorkerCount: 5,
  memoryCustomTouched: true,
  toneMapping: 'reinhard',
  exposure: 1.25,
  ssao: 'high',
}), {
  renderQuality: 'custom',
  appearanceTheme: 'light',
  rememberAppearance: false,
  msaaSamples: CUSTOM_QUALITY_DEFAULTS.msaaSamples,
  shadowMapSize: CUSTOM_QUALITY_DEFAULTS.shadowMapSize,
  memoryBudgetMode: 'custom',
  textureMemoryBudget: CUSTOM_MEMORY_DEFAULTS.textureMemoryBudget,
  textureResolutionLimit: CUSTOM_MEMORY_DEFAULTS.textureResolutionLimit,
  previewCacheBudget: CUSTOM_MEMORY_DEFAULTS.previewCacheBudget,
  modelFileLimit: CUSTOM_MEMORY_DEFAULTS.modelFileLimit,
  documentCacheBudget: CUSTOM_MEMORY_DEFAULTS.documentCacheBudget,
  textureWorkerCount: CUSTOM_MEMORY_DEFAULTS.textureWorkerCount,
  memoryCustomTouched: true,
  toneMapping: 'reinhard',
  exposure: 1.25,
  ssao: 'high',
});

const advancedEffects = {
  toneMapping: 'agx',
  exposure: 1.5,
  ssao: 'high',
};
assert.deepEqual(
  resolveRenderEffects({ renderQuality: 'auto', ...advancedEffects }),
  RENDER_EFFECT_DEFAULTS,
  'non-custom rendering quality must use the built-in image effects',
);
assert.deepEqual(
  resolveRenderEffects({
    renderQuality: 'high',
    ...advancedEffects,
  }),
  RENDER_EFFECT_DEFAULTS,
  'non-custom rendering quality must ignore configured image effects',
);
assert.deepEqual(
  resolveRenderEffects({ renderQuality: 'custom', ...advancedEffects }),
  advancedEffects,
  'custom rendering quality must use the configured image effects',
);

console.log('DSH plugin configuration schema verified:', {
  defaults: normalizePluginSettings(null),
});
