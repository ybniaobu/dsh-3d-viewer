/**
 * Device- and surface-based render quality.
 *
 * The profile is chosen from stable device hints and never changes during a
 * view's lifetime. Pixel ratio is recalculated from the host size so a large
 * surface does not allocate an excessive drawing buffer.
 */
import {
  CUSTOM_QUALITY_DEFAULTS,
  MSAA_OPTIONS,
  QUALITY_MODES,
  SSAO_LEVELS,
  SHADOW_MAP_SIZES,
} from '../../config/plugin-options.js';

export {
  CUSTOM_QUALITY_DEFAULTS,
  MSAA_OPTIONS,
  QUALITY_MODES,
  SSAO_LEVELS,
  SHADOW_MAP_SIZES,
};

/**
 * @typedef {{
 *   name: 'high' | 'balanced' | 'low',
 *   maxPixelRatio: number,
 *   samples: number,
 *   shadowMapSize: number,
 *   maxAnisotropy: number,
 *   pixelBudget: number,
 * }} QualityProfile
 */

/** @type {Readonly<Record<'high' | 'balanced' | 'low', QualityProfile>>} */
export const QUALITY_PROFILES = Object.freeze({
  high: Object.freeze({
    name: 'high',
    maxPixelRatio: 2,
    samples: 8,
    shadowMapSize: 2048,
    maxAnisotropy: 8,
    pixelBudget: 3840 * 2160,
  }),
  balanced: Object.freeze({
    name: 'balanced',
    maxPixelRatio: 1.5,
    samples: 4,
    shadowMapSize: 1024,
    maxAnisotropy: 4,
    pixelBudget: 1920 * 1080,
  }),
  low: Object.freeze({
    name: 'low',
    maxPixelRatio: 1,
    samples: 2,
    shadowMapSize: 1024,
    maxAnisotropy: 2,
    pixelBudget: 1280 * 720,
  }),
});

/**
 * Validate rendering-quality settings without touching browser globals.
 *
 * @param {unknown} value Partial or untrusted settings.
 * @param {{ msaaSamples: 'auto' | number, shadowMapSize: 'auto' | number }} [defaults] Fallback values for missing or invalid fields.
 * @returns {{ renderQuality: 'auto' | 'high' | 'balanced' | 'low' | 'custom', msaaSamples: 'auto' | number, shadowMapSize: 'auto' | number }} Normalized quality settings.
 */
export function normalizeQualitySettings(value, defaults = CUSTOM_QUALITY_DEFAULTS) {
  const source = value !== null && typeof value === 'object' ? value : {};
  const renderQuality = QUALITY_MODES.includes(source.renderQuality) ? source.renderQuality : 'auto';
  return {
    renderQuality,
    msaaSamples: MSAA_OPTIONS.includes(source.msaaSamples)
      ? source.msaaSamples
      : defaults.msaaSamples,
    shadowMapSize: SHADOW_MAP_SIZES.includes(source.shadowMapSize)
      ? source.shadowMapSize
      : defaults.shadowMapSize,
  };
}

/**
 * Pick a stable device profile.
 *
 * deviceMemory is Chromium-only, so core count is the fallback. Unknown
 * values select the balanced profile rather than assuming a high-end device.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Capability source.
 * @returns {QualityProfile} Selected profile.
 */
export function detectQualityProfile(navigatorLike = globalThis.navigator) {
  const memory = Number(navigatorLike?.deviceMemory);
  const cores = Number(navigatorLike?.hardwareConcurrency);
  const knownMemory = Number.isFinite(memory) && memory > 0;
  const knownCores = Number.isFinite(cores) && cores > 0;

  if ((knownMemory && memory <= 4) || (knownCores && cores <= 2)) {
    return QUALITY_PROFILES.low;
  }

  if (knownCores && cores >= 8 && (!knownMemory || memory >= 8)) {
    return QUALITY_PROFILES.high;
  }

  return QUALITY_PROFILES.balanced;
}

/**
 * Resolve an SSAO level. Auto, missing, and invalid values follow the detected
 * device profile; explicit levels remain under user control.
 *
 * @param {unknown} value Configured SSAO level.
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Capability source.
 * @returns {'off' | 'low' | 'medium' | 'high'} Effective SSAO level.
 */
export function resolveSsaoLevel(value, navigatorLike = globalThis.navigator) {
  if (value === true) return 'medium';
  if (value === false) return 'off';
  if (SSAO_LEVELS.includes(value) && value !== 'auto') return value;
  const profile = detectQualityProfile(navigatorLike);
  if (profile.name === 'high') return 'high';
  if (profile.name === 'low') return 'low';
  return 'medium';
}

/**
 * Resolve the configured quality mode into one immutable renderer profile.
 *
 * Named modes use the shipped profiles. Custom mode keeps the detected device
 * profile's resolution limits and anisotropy, then applies its MSAA and shadow
 * controls. `auto` selects a profile from the same device hints as before.
 * The maximum pixel ratio is always controlled by the plugin, never persisted
 * as user configuration.
 *
 * @param {unknown} settings Rendering-quality settings.
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Device capability source.
 * @returns {QualityProfile} Renderer quality profile.
 */
export function resolveQualityProfile(settings, navigatorLike = globalThis.navigator) {
  const deviceProfile = detectQualityProfile(navigatorLike);
  const normalized = normalizeQualitySettings(settings, {
    msaaSamples: deviceProfile.samples,
    shadowMapSize: deviceProfile.shadowMapSize,
  });
  if (normalized.renderQuality === 'auto') {
    return deviceProfile;
  }
  const preset = QUALITY_PROFILES[normalized.renderQuality];
  if (preset !== undefined) return preset;
  return Object.freeze({
    ...deviceProfile,
    name: 'custom',
    samples: normalized.msaaSamples === 'auto' ? deviceProfile.samples : normalized.msaaSamples,
    shadowMapSize: normalized.shadowMapSize === 'auto'
      ? deviceProfile.shadowMapSize
      : normalized.shadowMapSize,
  });
}

/**
 * Clamp the renderer pixel ratio to both the profile and a surface budget.
 *
 * The ratio never goes below 1: rendering below CSS resolution would blur the
 * whole viewer. Large surfaces therefore cap at native resolution instead.
 *
 * @param {QualityProfile} profile Selected quality profile.
 * @param {number} width CSS width.
 * @param {number} height CSS height.
 * @param {number} [devicePixelRatio] Current device pixel ratio.
 * @returns {number} Pixel ratio for the renderer and composer.
 */
export function pixelRatioFor(profile, width, height, devicePixelRatio = globalThis.devicePixelRatio) {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const pixels = Math.max(Number(width) || 1, 1) * Math.max(Number(height) || 1, 1);
  const budgetRatio = Math.sqrt(profile.pixelBudget / pixels);
  return Math.max(1, Math.min(dpr, profile.maxPixelRatio, budgetRatio));
}
