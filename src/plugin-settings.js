import { APPEARANCE_THEMES } from '../plugin-options.js';
import { normalizeQualitySettings } from './scene/quality.js';

/** DSH patch row id and configuration namespace owned by this bundle. */
export const SETTINGS_ENTRY_ID = 'dsh-3d-viewer';

/** Defaults shared by Host config validation, the settings page, and previews. */
export const DEFAULT_PLUGIN_SETTINGS = Object.freeze({
  ...normalizeQualitySettings({}),
  appearanceTheme: 'follow',
  rememberAppearance: true,
});

/**
 * Normalize the plugin configuration used by both the settings page and the
 * model viewer. Invalid or missing fields fall back independently.
 *
 * @param {unknown} value Partial or untrusted plugin configuration.
 * @returns {{ renderQuality: 'auto' | 'high' | 'balanced' | 'low' | 'custom', maxPixelRatio: number, msaaSamples: number, shadowMapSize: number, appearanceTheme: 'follow' | 'light' | 'dark', rememberAppearance: boolean }} Normalized plugin settings.
 */
export function normalizePluginSettings(value) {
  const source = value !== null && typeof value === 'object' ? value : {};
  return {
    ...normalizeQualitySettings(source),
    appearanceTheme: APPEARANCE_THEMES.includes(source.appearanceTheme)
      ? source.appearanceTheme
      : DEFAULT_PLUGIN_SETTINGS.appearanceTheme,
    rememberAppearance: typeof source.rememberAppearance === 'boolean'
      ? source.rememberAppearance
      : DEFAULT_PLUGIN_SETTINGS.rememberAppearance,
  };
}
