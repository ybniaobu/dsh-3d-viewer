import assert from 'node:assert/strict';
import { Config } from '../../config/index.js';
import {
  DEFAULT_PLUGIN_SETTINGS,
  SETTINGS_ENTRY_ID,
  normalizePluginSettings,
} from '../../src/plugin-settings.js';
import {
  APPEARANCE_THEMES,
  CUSTOM_MEMORY_DEFAULTS,
  CUSTOM_QUALITY_DEFAULTS,
  MEMORY_BUDGET_MODES,
  MSAA_OPTIONS,
  QUALITY_MODES,
  SHADOW_MAP_SIZES,
} from '../../config/plugin-options.js';

assert.equal(SETTINGS_ENTRY_ID, 'dsh-3d-viewer');
assert.deepEqual(QUALITY_MODES, ['auto', 'high', 'balanced', 'low', 'custom']);
assert.deepEqual(APPEARANCE_THEMES, ['follow', 'light', 'dark']);
assert.deepEqual(MEMORY_BUDGET_MODES, ['auto', 'low', 'balanced', 'high', 'custom']);
assert.deepEqual(MSAA_OPTIONS, [0, 2, 4, 8]);
assert.deepEqual(SHADOW_MAP_SIZES, [0, 512, 1024, 2048, 4096]);

const defaults = Config({});
assert.equal(defaults.renderQuality.get(), 'auto');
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

assert.equal(
  (JSON.stringify(Config).match(/"volatile":true/g) ?? []).length,
  13,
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
});

console.log('DSH plugin configuration schema verified:', {
  defaults: normalizePluginSettings(null),
});
