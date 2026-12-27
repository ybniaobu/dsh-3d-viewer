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

/** Memory-budget presets. `custom` reveals the individual budget controls. */
export const MEMORY_BUDGET_MODES = Object.freeze(['auto', 'low', 'balanced', 'high', 'custom']);

/** Aggregate decoded-texture budgets in MiB accepted by custom mode. */
export const TEXTURE_MEMORY_BUDGETS = Object.freeze([512, 1024, 2048, 4096]);

/** Maximum texture edge in pixels. `auto` follows the device, zero keeps the original texture size. */
export const TEXTURE_RESOLUTION_LIMITS = Object.freeze(['auto', 0, 8192, 4096, 2048, 1024]);

/** Texture preview cache limits in MiB. `auto` follows device memory and `off` disables caching. */
export const PREVIEW_CACHE_BUDGETS = Object.freeze(['auto', 'off', 64, 128, 256, 512]);

/** Root model file size limits in MiB. `auto` follows the device. */
export const MODEL_FILE_LIMITS = Object.freeze(['auto', 512, 1024, 2048]);

/** Root model byte cache limits in MiB. `auto` follows the device and zero disables caching. */
export const DOCUMENT_CACHE_BUDGETS = Object.freeze(['auto', 0, 32, 64, 128]);

/** Parallel texture decode workers. Zero follows device capability. */
export const TEXTURE_WORKER_COUNTS = Object.freeze([0, 1, 2, 3, 4]);

/** Fallback values for the memory-budget controls in custom mode. */
export const CUSTOM_MEMORY_DEFAULTS = Object.freeze({
  textureMemoryBudget: 2048,
  textureResolutionLimit: 4096,
  previewCacheBudget: 128,
  modelFileLimit: 1024,
  documentCacheBudget: 64,
  textureWorkerCount: 2,
});

/** Tone-mapping operators available to the post-processing output pass. */
export const TONE_MAPPING_MODES = Object.freeze(['aces', 'neutral', 'agx', 'reinhard']);

/** Bounds for the final image exposure multiplier. */
export const EXPOSURE_RANGE = Object.freeze({ min: 0.5, max: 2, step: 0.05 });

/** Post-processing modes. Advanced reveals the individual effect controls. */
export const POST_PROCESSING_MODES = Object.freeze(['default', 'advanced']);

/** Quality levels for Bloom, in settings order. */
export const RENDER_EFFECT_LEVELS = Object.freeze(['off', 'low', 'medium', 'high']);

/** SSAO levels. Auto follows the detected device profile. */
export const SSAO_LEVELS = Object.freeze(['auto', 'off', 'low', 'medium', 'high']);

/** Defaults for the render effect settings. SSAO is automatic, Bloom is off. */
export const RENDER_EFFECT_DEFAULTS = Object.freeze({
  toneMapping: 'aces',
  exposure: 1,
  ssao: 'auto',
  bloom: 'off',
});
