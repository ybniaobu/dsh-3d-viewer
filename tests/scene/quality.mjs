import assert from 'node:assert/strict';
import { CUSTOM_QUALITY_DEFAULTS } from '../../config/plugin-options.js';
import {
  QUALITY_PROFILES,
  detectQualityProfile,
  normalizeQualitySettings,
  pixelRatioFor,
  resolveQualityProfile,
  resolveSsaoLevel,
} from '../../src/scene/quality.js';

assert.equal(
  detectQualityProfile({ deviceMemory: 16, hardwareConcurrency: 12 }),
  QUALITY_PROFILES.high,
);
assert.equal(
  detectQualityProfile({ deviceMemory: 8, hardwareConcurrency: 8 }),
  QUALITY_PROFILES.high,
);
assert.equal(
  detectQualityProfile({ deviceMemory: 8, hardwareConcurrency: 4 }),
  QUALITY_PROFILES.balanced,
);
assert.equal(
  detectQualityProfile({ deviceMemory: 4, hardwareConcurrency: 8 }),
  QUALITY_PROFILES.low,
);
assert.equal(
  detectQualityProfile({ deviceMemory: 16, hardwareConcurrency: 2 }),
  QUALITY_PROFILES.low,
);
assert.equal(
  detectQualityProfile({}),
  QUALITY_PROFILES.balanced,
  'unknown device hints must not select the high profile',
);
assert.equal(resolveSsaoLevel('auto', { deviceMemory: 16, hardwareConcurrency: 12 }), 'high');
assert.equal(resolveSsaoLevel('auto', {}), 'medium');
assert.equal(resolveSsaoLevel('auto', { deviceMemory: 4, hardwareConcurrency: 8 }), 'low');
assert.equal(resolveSsaoLevel('high', { deviceMemory: 4, hardwareConcurrency: 8 }), 'high');
assert.equal(resolveSsaoLevel('off', { deviceMemory: 16, hardwareConcurrency: 12 }), 'off');
assert.equal(
  resolveSsaoLevel(true, { deviceMemory: 4, hardwareConcurrency: 8 }),
  'low',
  'removed boolean compatibility values must fall back to the device profile',
);

assert.equal(pixelRatioFor(QUALITY_PROFILES.high, 800, 600, 2), 2);
assert.equal(
  pixelRatioFor(QUALITY_PROFILES.high, 3840, 2160, 2),
  1,
  'a 4K surface stays at native resolution instead of 2x',
);
assert.ok(pixelRatioFor(QUALITY_PROFILES.high, 2560, 1440, 2) > 1);
assert.equal(pixelRatioFor(QUALITY_PROFILES.low, 1920, 1080, 2), 1);
assert.equal(pixelRatioFor(QUALITY_PROFILES.high, 0, 0, 2), 2);
assert.equal(
  pixelRatioFor(QUALITY_PROFILES.balanced, 1920, 1080, Number.NaN),
  1,
  'invalid DPR falls back to 1',
);

assert.deepEqual(
  Object.keys(QUALITY_PROFILES),
  ['high', 'balanced', 'low'],
);
assert.ok(QUALITY_PROFILES.high.samples > QUALITY_PROFILES.balanced.samples);
assert.ok(QUALITY_PROFILES.balanced.samples > QUALITY_PROFILES.low.samples);
assert.equal(QUALITY_PROFILES.high.samples, 8);
assert.equal(QUALITY_PROFILES.balanced.samples, 4);
assert.equal(QUALITY_PROFILES.low.samples, 2);
assert.ok(QUALITY_PROFILES.high.shadowMapSize > QUALITY_PROFILES.balanced.shadowMapSize);

assert.deepEqual(normalizeQualitySettings(null), {
  renderQuality: 'auto',
  msaaSamples: CUSTOM_QUALITY_DEFAULTS.msaaSamples,
  shadowMapSize: CUSTOM_QUALITY_DEFAULTS.shadowMapSize,
});
assert.deepEqual(normalizeQualitySettings({
  renderQuality: 'custom',
  maxPixelRatio: 9,
  msaaSamples: 3,
  shadowMapSize: 1234,
}), {
  renderQuality: 'custom',
  msaaSamples: CUSTOM_QUALITY_DEFAULTS.msaaSamples,
  shadowMapSize: CUSTOM_QUALITY_DEFAULTS.shadowMapSize,
});
assert.deepEqual(normalizeQualitySettings({
  renderQuality: 'custom',
  msaaSamples: 'auto',
  shadowMapSize: 'auto',
}), {
  renderQuality: 'custom',
  msaaSamples: 'auto',
  shadowMapSize: 'auto',
});
assert.equal(
  resolveQualityProfile({ renderQuality: 'auto' }, { deviceMemory: 8, hardwareConcurrency: 8 }),
  QUALITY_PROFILES.high,
);
assert.equal(resolveQualityProfile({ renderQuality: 'low' }, {}), QUALITY_PROFILES.low);
const customQuality = resolveQualityProfile({
  renderQuality: 'custom',
  maxPixelRatio: 1.8,
  msaaSamples: 4,
  shadowMapSize: 4096,
}, { deviceMemory: 8, hardwareConcurrency: 8 });
assert.equal(customQuality.name, 'custom');
assert.equal(
  customQuality.maxPixelRatio,
  QUALITY_PROFILES.high.maxPixelRatio,
  'the plugin must ignore legacy user pixel-ratio values and use the device profile',
);
assert.equal(customQuality.samples, 4);
assert.equal(customQuality.shadowMapSize, 4096);
const automaticCustomQuality = resolveQualityProfile({
  renderQuality: 'custom',
  msaaSamples: 'auto',
  shadowMapSize: 'auto',
}, { deviceMemory: 8, hardwareConcurrency: 8 });
assert.equal(automaticCustomQuality.samples, QUALITY_PROFILES.high.samples);
assert.equal(automaticCustomQuality.shadowMapSize, QUALITY_PROFILES.high.shadowMapSize);
const lowAutomaticCustomQuality = resolveQualityProfile({
  renderQuality: 'custom',
  msaaSamples: 'auto',
  shadowMapSize: 'auto',
}, { deviceMemory: 4, hardwareConcurrency: 8 });
assert.equal(lowAutomaticCustomQuality.samples, QUALITY_PROFILES.low.samples);
assert.equal(lowAutomaticCustomQuality.shadowMapSize, QUALITY_PROFILES.low.shadowMapSize);
assert.equal(customQuality.pixelBudget, QUALITY_PROFILES.high.pixelBudget);
assert.equal(
  resolveQualityProfile(
    { renderQuality: 'custom', maxPixelRatio: 2, msaaSamples: 2, shadowMapSize: 1024 },
    { deviceMemory: 4, hardwareConcurrency: 8 },
  ).maxPixelRatio,
  QUALITY_PROFILES.low.maxPixelRatio,
  'custom mode must follow the detected device profile for its pixel ratio',
);
const missingCustomFields = resolveQualityProfile(
  { renderQuality: 'custom' },
  { deviceMemory: 8, hardwareConcurrency: 8 },
);
assert.equal(missingCustomFields.maxPixelRatio, QUALITY_PROFILES.high.maxPixelRatio);
assert.equal(missingCustomFields.samples, QUALITY_PROFILES.high.samples);
assert.equal(missingCustomFields.shadowMapSize, QUALITY_PROFILES.high.shadowMapSize);
assert.equal(
  resolveQualityProfile({ renderQuality: 'custom', shadowMapSize: 0 }, {}).shadowMapSize,
  0,
  'zero shadow resolution disables shadows',
);

console.log('Adaptive quality profiles verified:', {
  high: QUALITY_PROFILES.high.name,
  balanced: QUALITY_PROFILES.balanced.name,
  low: QUALITY_PROFILES.low.name,
  custom: customQuality,
});
