import {
  APPEARANCE_THEMES,
  EXPOSURE_RANGE,
  POST_PROCESSING_MODES,
  RENDER_EFFECT_DEFAULTS,
  RENDER_EFFECT_LEVELS,
  SSAO_LEVELS,
  TONE_MAPPING_MODES,
} from '../config/plugin-options.js';
import { normalizeQualitySettings } from './scene/quality.js';
import { MEMORY_BUDGET_FIELDS, normalizeMemoryBudgetSettings } from './core/limits.js';

/** DSH patch row id and configuration namespace owned by this bundle. */
export const SETTINGS_ENTRY_ID = 'dsh-3d-viewer';

/** Defaults shared by Host config validation, the settings page, and previews. */
export const DEFAULT_PLUGIN_SETTINGS = Object.freeze({
  ...normalizeQualitySettings({}),
  ...normalizeMemoryBudgetSettings({}),
  appearanceTheme: 'follow',
  rememberAppearance: true,
  postProcessingMode: 'default',
  toneMapping: RENDER_EFFECT_DEFAULTS.toneMapping,
  exposure: RENDER_EFFECT_DEFAULTS.exposure,
  ssao: RENDER_EFFECT_DEFAULTS.ssao,
  bloom: RENDER_EFFECT_DEFAULTS.bloom,
});

/**
 * Normalize an effect quality level, including legacy on/off booleans.
 *
 * @param {unknown} value Requested level.
 * @param {'off' | 'low' | 'medium' | 'high'} fallback Default when invalid.
 * @param {readonly string[]} [levels] Accepted levels.
 * @returns {'auto' | 'off' | 'low' | 'medium' | 'high'} Normalized level.
 */
function normalizeEffectLevel(value, fallback, levels = RENDER_EFFECT_LEVELS) {
  if (levels.includes(value)) return value;
  if (value === true) return 'medium';
  if (value === false) return 'off';
  return fallback;
}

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
    postProcessingMode: POST_PROCESSING_MODES.includes(source.postProcessingMode)
      ? source.postProcessingMode
      : DEFAULT_PLUGIN_SETTINGS.postProcessingMode,
    toneMapping: TONE_MAPPING_MODES.includes(source.toneMapping)
      ? source.toneMapping
      : RENDER_EFFECT_DEFAULTS.toneMapping,
    exposure,
    ssao: normalizeEffectLevel(source.ssao, RENDER_EFFECT_DEFAULTS.ssao, SSAO_LEVELS),
    bloom: normalizeEffectLevel(source.bloom, RENDER_EFFECT_DEFAULTS.bloom),
  };
}

/**
 * Resolve the image effects that should be applied to a preview.
 *
 * Custom rendering quality applies the configured tone mapping, exposure,
 * SSAO, and Bloom levels. Other render-quality modes use the built-in look.
 * The legacy postProcessingMode field is retained for configuration
 * compatibility but no longer selects effects on its own.
 *
 * @param {unknown} value Plugin configuration.
 * @returns {{ toneMapping: 'aces' | 'neutral' | 'agx' | 'reinhard', exposure: number, ssao: 'auto' | 'off' | 'low' | 'medium' | 'high', bloom: 'off' | 'low' | 'medium' | 'high' }} Active image effects.
 */
export function resolveRenderEffects(value) {
  const settings = normalizePluginSettings(value);
  if (settings.renderQuality !== 'custom') return { ...RENDER_EFFECT_DEFAULTS };
  return {
    toneMapping: settings.toneMapping,
    exposure: settings.exposure,
    ssao: settings.ssao,
    bloom: settings.bloom,
  };
}

/**
 * @param {ReturnType<typeof normalizePluginSettings>} left First settings.
 * @param {ReturnType<typeof normalizePluginSettings>} right Second settings.
 * @returns {boolean} Whether every normalized field matches.
 */
export function samePluginSettings(left, right) {
  return left.renderQuality === right.renderQuality
    && left.msaaSamples === right.msaaSamples
    && left.shadowMapSize === right.shadowMapSize
    && MEMORY_BUDGET_FIELDS.every((field) => left[field] === right[field])
    && left.memoryBudgetMode === right.memoryBudgetMode
    && left.memoryCustomTouched === right.memoryCustomTouched
    && left.appearanceTheme === right.appearanceTheme
    && left.rememberAppearance === right.rememberAppearance
    && left.postProcessingMode === right.postProcessingMode
    && left.toneMapping === right.toneMapping
    && left.exposure === right.exposure
    && left.ssao === right.ssao
    && left.bloom === right.bloom;
}
