/**
 * Shared rendering-quality options for the Host Config schema and the browser
 * viewer. Kept in the published config directory so the Host entry can import
 * it at runtime while the package still excludes `src`.
 */

/** Supported rendering-quality selections, in settings order. */
export const QUALITY_MODES = Object.freeze(['auto', 'high', 'balanced', 'low', 'custom']);

/** Preview appearance themes. `follow` inherits DSH's active light/dark theme. */
export const APPEARANCE_THEMES = Object.freeze(['follow', 'light', 'dark']);

/** MSAA sample counts accepted by the custom quality mode. */
export const MSAA_OPTIONS = Object.freeze([0, 2, 4, 8]);

/** Shadow-map resolutions accepted by the custom quality mode. Zero disables shadows. */
export const SHADOW_MAP_SIZES = Object.freeze([0, 512, 1024, 2048, 4096]);

/** Fallback MSAA and shadow values for the custom quality mode. */
export const CUSTOM_QUALITY_DEFAULTS = Object.freeze({
  msaaSamples: 2,
  shadowMapSize: 1024,
});
