import assert from 'node:assert/strict';
import { Config } from '../../config/index.js';
import {
  DEFAULT_PLUGIN_SETTINGS,
  SETTINGS_ENTRY_ID,
  normalizePluginSettings,
  resolveRenderEffects,
} from '../../src/plugin-settings.js';
import {
  APPEARANCE_THEMES,
  CUSTOM_MEMORY_DEFAULTS,
  CUSTOM_QUALITY_DEFAULTS,
  EXPOSURE_RANGE,
  MEMORY_BUDGET_MODES,
  MSAA_OPTIONS,
  POST_PROCESSING_MODES,
  QUALITY_MODES,
  RENDER_EFFECT_DEFAULTS,
  RENDER_EFFECT_LEVELS,
  SSAO_LEVELS,
  SHADOW_MAP_SIZES,
  TEXTURE_MEMORY_BUDGETS,
  TONE_MAPPING_MODES,
} from '../../config/plugin-options.js';

assert.equal(SETTINGS_ENTRY_ID, 'dsh-3d-viewer');
assert.deepEqual(QUALITY_MODES, ['auto', 'high', 'balanced', 'low', 'custom']);
assert.deepEqual(APPEARANCE_THEMES, ['follow', 'light', 'dark']);
assert.deepEqual(MEMORY_BUDGET_MODES, ['auto', 'low', 'balanced', 'high', 'custom']);
assert.deepEqual(MSAA_OPTIONS, ['auto', 0, 2, 4, 8]);
assert.deepEqual(SHADOW_MAP_SIZES, ['auto', 0, 512, 1024, 2048, 4096]);
assert.deepEqual(TEXTURE_MEMORY_BUDGETS, ['auto', 512, 1024, 2048, 4096]);
assert.deepEqual(TONE_MAPPING_MODES, ['aces', 'neutral', 'agx', 'reinhard']);
assert.deepEqual(EXPOSURE_RANGE, { min: 0.5, max: 2, step: 0.05 });
assert.deepEqual(POST_PROCESSING_MODES, ['default', 'advanced']);
assert.deepEqual(RENDER_EFFECT_LEVELS, ['off', 'low', 'medium', 'high']);
assert.deepEqual(SSAO_LEVELS, ['auto', 'off', 'low', 'medium', 'high']);

const defaults = Config({});
assert.equal(defaults.renderQuality.get(), 'auto');
assert.equal(defaults.postProcessingMode.get(), 'default');
assert.equal(defaults.appearanceTheme.get(), 'follow');
assert.equal(defaults.rememberAppearance.get(), true);
assert.equal(defaults.maxPixelRatio, undefined, 'maximum pixel ratio must not be user-configurable');
assert.equal(defaults.msaaSamples.get(), CUSTOM_QUALITY_DEFAULTS.msaaSamples);
assert.equal(defaults.shadowMapSize.get(), CUSTOM_QUALITY_DEFAULTS.shadowMapSize);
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
assert.equal(defaults.bloom.get(), 'off');

const configured = Config({
  renderQuality: 'custom',
  postProcessingMode: 'advanced',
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
  bloom: 'low',
});
assert.equal(configured.renderQuality.get(), 'custom');
assert.equal(configured.postProcessingMode.get(), 'advanced');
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
assert.equal(configured.bloom.get(), 'low');

assert.equal(
  (JSON.stringify(Config).match(/"volatile":true/g) ?? []).length,
  18,
  'every configurable field must be volatile so the DSH Settings form exposes it',
);

for (const value of [
  { renderQuality: 'ultra' },
  { postProcessingMode: 'custom' },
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
  { bloom: 1 },
]) {
  assert.throws(() => Config(value), undefined, `invalid config must be rejected: ${JSON.stringify(value)}`);
}

assert.deepEqual(normalizePluginSettings(null), {
  ...DEFAULT_PLUGIN_SETTINGS,
});
assert.deepEqual(normalizePluginSettings({
  renderQuality: 'custom',
  postProcessingMode: 'advanced',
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
  bloom: 'low',
}), {
  renderQuality: 'custom',
  postProcessingMode: 'advanced',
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
  bloom: 'low',
});

const advancedEffects = {
  toneMapping: 'agx',
  exposure: 1.5,
  ssao: 'high',
  bloom: 'high',
};
assert.deepEqual(
  resolveRenderEffects({ renderQuality: 'auto', ...advancedEffects }),
  RENDER_EFFECT_DEFAULTS,
  'non-custom rendering quality must use the built-in image effects',
);
assert.deepEqual(
  resolveRenderEffects({
    renderQuality: 'high',
    postProcessingMode: 'advanced',
    ...advancedEffects,
  }),
  RENDER_EFFECT_DEFAULTS,
  'the legacy post-processing mode must not select effects outside custom rendering quality',
);
assert.deepEqual(
  resolveRenderEffects({ renderQuality: 'custom', ...advancedEffects }),
  advancedEffects,
  'custom rendering quality must use the configured image effects',
);

console.log('DSH plugin configuration schema verified:', {
  defaults: normalizePluginSettings(null),
});
