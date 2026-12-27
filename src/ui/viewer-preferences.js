import { normalizePluginSettings } from '../plugin-settings.js';

export const MATERIAL_OPTIONS = Object.freeze([
  { id: 'original', labelKey: 'materialOriginal', className: 'dsh3dv-ball--original' },
  { id: 'diffuse', labelKey: 'materialDiffuse', className: 'dsh3dv-ball--diffuse' },
  { id: 'plastic', labelKey: 'materialPlastic', className: 'dsh3dv-ball--plastic' },
  { id: 'metal', labelKey: 'materialMetal', className: 'dsh3dv-ball--metal' },
  { id: 'metal-polished', labelKey: 'materialMetalPolished', className: 'dsh3dv-ball--polished' },
  { id: 'clay', labelKey: 'materialClay', className: 'dsh3dv-ball--clay' },
]);

export const ENVIRONMENT_OPTIONS = Object.freeze([
  { id: 'nature', labelKey: 'envNature', className: 'dsh3dv-env--nature' },
  { id: 'city', labelKey: 'envCity', className: 'dsh3dv-env--city' },
  { id: 'indoor', labelKey: 'envIndoor', className: 'dsh3dv-env--indoor' },
  { id: 'studio', labelKey: 'envStudio', className: 'dsh3dv-env--studio' },
]);

export const DEFAULT_SETTINGS = Object.freeze({
  grid: true,
  autoRotate: false,
  wireframe: false,
  material: 'original',
  environment: 'nature',
});

/** Versioned localStorage key for cross-preview viewer preferences. */
export const VIEWER_PREFERENCES_KEY = 'dsh3d-viewer:preferences:v1';

const MATERIAL_IDS = new Set(MATERIAL_OPTIONS.map((option) => option.id));
const ENVIRONMENT_IDS = new Set(ENVIRONMENT_OPTIONS.map((option) => option.id));

/**
 * @returns {Storage | null} Local storage when the browser makes it available.
 */
function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Privacy modes can throw merely by reading the property.
    return null;
  }
}

/**
 * Keep only the two preferences this plugin remembers across model previews.
 *
 * @param {unknown} value Parsed or partial preference object.
 * @returns {{ material: string, environment: string }} Normalized preferences.
 */
export function normalizeViewerPreferences(value) {
  const source = value !== null && typeof value === 'object' ? value : {};
  return {
    material: MATERIAL_IDS.has(source.material) ? source.material : DEFAULT_SETTINGS.material,
    environment: ENVIRONMENT_IDS.has(source.environment)
      ? source.environment
      : DEFAULT_SETTINGS.environment,
  };
}

/**
 * Read the last material preset and environment.
 *
 * Any storage or JSON failure falls back to defaults; a malformed or partial
 * value keeps the valid field and restores the other.
 *
 * @param {Storage | null} [storage] Storage override for tests.
 * @returns {{ material: string, environment: string }} Preferences for a new preview.
 */
export function loadViewerPreferences(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(VIEWER_PREFERENCES_KEY);
    if (raw === null || raw === undefined) return normalizeViewerPreferences(null);
    return normalizeViewerPreferences(JSON.parse(raw));
  } catch {
    return normalizeViewerPreferences(null);
  }
}

/**
 * Remember the material preset and environment for the next preview.
 *
 * @param {{ material?: unknown, environment?: unknown }} settings Current settings.
 * @param {Storage | null} [storage] Storage override for tests.
 * @returns {{ material: string, environment: string }} Stored preferences.
 */
export function saveViewerPreferences(settings, storage = defaultStorage()) {
  const preferences = normalizeViewerPreferences(settings);
  try {
    storage?.setItem(VIEWER_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // Storage can be full or disabled; the current preview still works.
  }
  return preferences;
}

/**
 * Build the initial viewer state for one model preview. When the plugin's
 * "remember material and environment" option is off, stored preferences are ignored.
 *
 * @param {unknown} pluginSettings Plugin configuration from DSH.
 * @param {Storage | null} [storage] Storage override for tests.
 * @returns {{ grid: boolean, autoRotate: boolean, wireframe: boolean, material: string, environment: string }} Initial viewer settings.
 */
export function initialViewerSettings(pluginSettings, storage = defaultStorage()) {
  const { rememberAppearance } = normalizePluginSettings(pluginSettings);
  return {
    ...DEFAULT_SETTINGS,
    ...(rememberAppearance ? loadViewerPreferences(storage) : {}),
  };
}

/**
 * Save material and environment changes only when the plugin's
 * "remember material and environment" option is on.
 *
 * @param {unknown} pluginSettings Plugin configuration from DSH.
 * @param {{ material?: unknown, environment?: unknown }} settings Current viewer settings.
 * @param {Storage | null} [storage] Storage override for tests.
 * @returns {boolean} Whether the preferences were written.
 */
export function persistViewerPreferences(pluginSettings, settings, storage = defaultStorage()) {
  const { rememberAppearance } = normalizePluginSettings(pluginSettings);
  if (!rememberAppearance) return false;
  saveViewerPreferences(settings, storage);
  return true;
}
