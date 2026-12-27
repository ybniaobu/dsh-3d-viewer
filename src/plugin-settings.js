import {
  APPEARANCE_THEMES,
  EXPOSURE_RANGE,
  RENDER_EFFECT_DEFAULTS,
  RENDER_EFFECT_LEVELS,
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
 * @returns {'off' | 'low' | 'medium' | 'high'} Normalized level.
 */
function normalizeEffectLevel(value, fallback) {
  if (RENDER_EFFECT_LEVELS.includes(value)) return value;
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
    toneMapping: TONE_MAPPING_MODES.includes(source.toneMapping)
      ? source.toneMapping
      : RENDER_EFFECT_DEFAULTS.toneMapping,
    exposure,
    ssao: normalizeEffectLevel(source.ssao, RENDER_EFFECT_DEFAULTS.ssao),
    bloom: normalizeEffectLevel(source.bloom, RENDER_EFFECT_DEFAULTS.bloom),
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
    && left.toneMapping === right.toneMapping
    && left.exposure === right.exposure
    && left.ssao === right.ssao
    && left.bloom === right.bloom;
}
