import {
  APPEARANCE_THEMES,
  EXPOSURE_RANGE,
  RENDER_EFFECT_DEFAULTS,
  SSAO_LEVELS,
  TONE_MAPPING_MODES,
} from '../config/plugin-options.js';
import { normalizeQualitySettings, resolveQualityProfile } from './scene/quality.js';
import { normalizeMemoryBudgetSettings, resolveMemoryBudgetProfile } from './core/limits.js';

/** DSH patch row id and configuration namespace owned by this bundle. */
export const SETTINGS_ENTRY_ID = 'dsh-3d-viewer';

/** Defaults shared by Host config validation, the settings page, and previews. */
export const DEFAULT_PLUGIN_SETTINGS = Object.freeze({
  ...normalizeQualitySettings({}),
  ...normalizeMemoryBudgetSettings({}),
  appearanceTheme: 'follow',
  rememberAppearance: true,
  toneMapping: RENDER_EFFECT_DEFAULTS.toneMapping,
  exposure: RENDER_EFFECT_DEFAULTS.exposure,
  ssao: RENDER_EFFECT_DEFAULTS.ssao,
});
const SETTINGS_FIELDS = Object.freeze(Object.keys(DEFAULT_PLUGIN_SETTINGS));

/**
 * Normalize the plugin configuration used by both the settings page and the
 * model viewer. Invalid or missing fields fall back independently.
 *
 * @param {unknown} value Partial or untrusted plugin configuration.
 * @returns {object} Normalized plugin settings.
 */
export function normalizePluginSettings(value) {
  const source = value !== null && typeof value === 'object' ? value : {};
  const requestedExposure = Number(source.exposure);
  const exposure = Number.isFinite(requestedExposure)
    ? Number((
      Math.round(
        Math.min(EXPOSURE_RANGE.max, Math.max(EXPOSURE_RANGE.min, requestedExposure))
          / EXPOSURE_RANGE.step,
      ) * EXPOSURE_RANGE.step
    ).toFixed(2))
    : RENDER_EFFECT_DEFAULTS.exposure;
  return {
    ...normalizeQualitySettings(source),
    ...normalizeMemoryBudgetSettings(source),
    appearanceTheme: APPEARANCE_THEMES.includes(source.appearanceTheme)
      ? source.appearanceTheme
      : DEFAULT_PLUGIN_SETTINGS.appearanceTheme,
    rememberAppearance: typeof source.rememberAppearance === 'boolean'
      ? source.rememberAppearance
      : DEFAULT_PLUGIN_SETTINGS.rememberAppearance,
    toneMapping: TONE_MAPPING_MODES.includes(source.toneMapping)
      ? source.toneMapping
      : RENDER_EFFECT_DEFAULTS.toneMapping,
    exposure,
    ssao: SSAO_LEVELS.includes(source.ssao)
      ? source.ssao
      : RENDER_EFFECT_DEFAULTS.ssao,
  };
}

/**
 * Build a stable identity for creation-time settings that cannot be applied
 * to an existing model view in place. Live effects are intentionally omitted.
 *
 * @param {unknown} value Plugin configuration.
 * @returns {string} Effective creation-settings identity.
 */
export function modelViewCreationKey(value) {
  const settings = normalizePluginSettings(value);
  const quality = resolveQualityProfile(settings);
  const memory = resolveMemoryBudgetProfile(settings);
  return JSON.stringify([
    quality.maxPixelRatio,
    quality.samples,
    quality.shadowMapSize,
    quality.maxAnisotropy,
    quality.pixelBudget,
    memory.textureMemoryBytes,
    memory.textureMaxDimension,
    memory.modelFileBytes,
    memory.documentCacheBytes,
    memory.textureWorkers,
  ]);
}

/**
 * Resolve the image effects that should be applied to a preview.
 *
 * Custom rendering quality applies the configured tone mapping, exposure,
 * and SSAO. Other render-quality modes use the built-in look.
 * @param {unknown} value Plugin configuration.
 * @returns {{ toneMapping: 'aces' | 'neutral' | 'agx' | 'reinhard', exposure: number, ssao: 'auto' | 'off' | 'low' | 'medium' | 'high' }} Active image effects.
 */
export function resolveRenderEffects(value) {
  const settings = normalizePluginSettings(value);
  if (settings.renderQuality !== 'custom') return { ...RENDER_EFFECT_DEFAULTS };
  return {
    toneMapping: settings.toneMapping,
    exposure: settings.exposure,
    ssao: settings.ssao,
  };
}

/**
 * @param {ReturnType<typeof normalizePluginSettings>} left First settings.
 * @param {ReturnType<typeof normalizePluginSettings>} right Second settings.
 * @returns {boolean} Whether every normalized field matches.
 */
export function samePluginSettings(left, right) {
  return SETTINGS_FIELDS.every((field) => left[field] === right[field]);
}
