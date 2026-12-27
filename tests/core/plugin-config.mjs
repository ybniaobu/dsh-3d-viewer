import assert from 'node:assert/strict';
import { Config } from '../../config/index.js';
import {
  DEFAULT_PLUGIN_SETTINGS,
  SETTINGS_ENTRY_ID,
  normalizePluginSettings,
} from '../../src/plugin-settings.js';
import {
  APPEARANCE_THEMES,
  CUSTOM_QUALITY_DEFAULTS,
  MSAA_OPTIONS,
  QUALITY_MODES,
  SHADOW_MAP_SIZES,
} from '../../config/plugin-options.js';

assert.equal(SETTINGS_ENTRY_ID, 'dsh-3d-viewer');
assert.deepEqual(QUALITY_MODES, ['auto', 'high', 'balanced', 'low', 'custom']);
assert.deepEqual(APPEARANCE_THEMES, ['follow', 'light', 'dark']);
assert.deepEqual(MSAA_OPTIONS, [0, 2, 4, 8]);
assert.deepEqual(SHADOW_MAP_SIZES, [0, 512, 1024, 2048, 4096]);

const defaults = Config({});
assert.equal(defaults.renderQuality.get(), 'auto');
assert.equal(defaults.appearanceTheme.get(), 'follow');
assert.equal(defaults.rememberAppearance.get(), true);
assert.equal(defaults.maxPixelRatio, undefined, 'maximum pixel ratio must not be user-configurable');
assert.equal(defaults.msaaSamples.get(), CUSTOM_QUALITY_DEFAULTS.msaaSamples);
assert.equal(defaults.shadowMapSize.get(), CUSTOM_QUALITY_DEFAULTS.shadowMapSize);

const configured = Config({
  renderQuality: 'custom',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  msaaSamples: 8,
  shadowMapSize: 4096,
});
assert.equal(configured.renderQuality.get(), 'custom');
assert.equal(configured.appearanceTheme.get(), 'dark');
assert.equal(configured.rememberAppearance.get(), false);
assert.equal(configured.msaaSamples.get(), 8);
assert.equal(configured.shadowMapSize.get(), 4096);

assert.equal(
  (JSON.stringify(Config).match(/"volatile":true/g) ?? []).length,
  5,
  'every configurable field must be volatile so the DSH Settings form exposes it',
);

for (const value of [
  { renderQuality: 'ultra' },
  { appearanceTheme: 'midnight' },
  { rememberAppearance: 'yes' },
  { msaaSamples: 3 },
  { shadowMapSize: 3072 },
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
}), {
  renderQuality: 'custom',
  appearanceTheme: 'light',
  rememberAppearance: false,
  msaaSamples: CUSTOM_QUALITY_DEFAULTS.msaaSamples,
  shadowMapSize: CUSTOM_QUALITY_DEFAULTS.shadowMapSize,
});

console.log('DSH plugin configuration schema verified:', {
  defaults: normalizePluginSettings(null),
});
