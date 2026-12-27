/**
 * Resource ceilings for untrusted model content.
 *
 * These are deliberately high: they are safety ceilings, not quality targets.
 * A preview must still be allowed to open large production assets, while a
 * malformed file cannot exhaust the process without bound.
 */
import {
  CUSTOM_MEMORY_DEFAULTS,
  DOCUMENT_CACHE_BUDGETS,
  MEMORY_BUDGET_MODES,
  MODEL_FILE_LIMITS,
  PREVIEW_CACHE_BUDGETS,
  TEXTURE_MEMORY_BUDGETS,
  TEXTURE_RESOLUTION_LIMITS,
  TEXTURE_WORKER_COUNTS,
} from '../../config/plugin-options.js';

const MEBIBYTE = 1024 * 1024;

/** Largest root model file read into memory. 1 GiB. */
export const MAX_MODEL_BYTES = 1 * 1024 * 1024 * 1024;

/** Hard ceiling when the configurable model-file budget is raised to its high preset. */
export const MAX_MODEL_FILE_BYTES = 2 * 1024 * 1024 * 1024;

/** Largest texture edge. */
export const MAX_TEXTURE_DIMENSION = 16384;

/** Largest number of pixels in one texture (a full 16K square). */
export const MAX_TEXTURE_PIXELS = MAX_TEXTURE_DIMENSION * MAX_TEXTURE_DIMENSION;

/** Largest decoded bytes for one texture. 1 GiB. */
export const MAX_TEXTURE_BYTES = 1 * 1024 * 1024 * 1024;

/** Hard ceiling for the aggregate decoded texture budget. 4 GiB. */
export const MAX_TOTAL_TEXTURE_BYTES = 4 * 1024 * 1024 * 1024;

const BALANCED_TOTAL_TEXTURE_BYTES = 2 * 1024 * 1024 * 1024;
const LOW_TOTAL_TEXTURE_BYTES = 1 * 1024 * 1024 * 1024;

/**
 * Select the device tier used by automatic memory and texture defaults.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Device capability source.
 * @returns {'low' | 'balanced' | 'high'} Device tier.
 */
export function memoryDeviceTier(navigatorLike = globalThis.navigator) {
  const memory = Number(navigatorLike?.deviceMemory);
  const cores = Number(navigatorLike?.hardwareConcurrency);
  const knownMemory = Number.isFinite(memory) && memory > 0;
  const knownCores = Number.isFinite(cores) && cores > 0;

  if ((knownMemory && memory <= 4) || (knownCores && cores <= 2)) return 'low';
  if (knownCores && cores >= 8 && (!knownMemory || memory >= 8)) return 'high';
  return 'balanced';
}

/**
 * Pick a per-model aggregate decoded texture budget from the same device
 * hints used by the renderer quality profile. Unknown devices get the
 * balanced budget instead of the high ceiling.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {number} Aggregate decoded texture budget in bytes.
 */
export function totalTextureBudget(navigatorLike = globalThis.navigator) {
  const tier = memoryDeviceTier(navigatorLike);
  if (tier === 'low') return LOW_TOTAL_TEXTURE_BYTES;
  if (tier === 'high') return MAX_TOTAL_TEXTURE_BYTES;
  return BALANCED_TOTAL_TEXTURE_BYTES;
}

/**
 * Pick the automatic texture preview cache budget.
 *
 * @param {{ deviceMemory?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {number} Byte budget.
 */
export function autoPreviewCacheBytes(navigatorLike = globalThis.navigator) {
  const tier = memoryDeviceTier(navigatorLike);
  if (tier === 'low') return 64 * MEBIBYTE;
  if (tier === 'high') return 256 * MEBIBYTE;
  return 128 * MEBIBYTE;
}

/**
 * Pick the automatic texture decode worker count.
 *
 * @param {{ hardwareConcurrency?: number, deviceMemory?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {1 | 2} Worker count.
 */
export function autoTextureWorkerCount(navigatorLike = globalThis.navigator) {
  const tier = memoryDeviceTier(navigatorLike);
  if (tier === 'low') return 1;
  return tier === 'high' ? 4 : 2;
}

/**
 * Normalize the memory budget mode and its six custom controls.
 *
 * @param {unknown} value Partial or untrusted memory settings.
 * @returns {{ memoryBudgetMode: 'auto' | 'low' | 'balanced' | 'high' | 'custom', textureMemoryBudget: 'auto' | number, textureResolutionLimit: 'auto' | number, previewCacheBudget: 'auto' | 'off' | number, modelFileLimit: 'auto' | number, documentCacheBudget: 'auto' | number, textureWorkerCount: number, memoryCustomTouched: boolean }} Normalized fields.
 */
export function normalizeMemoryBudgetSettings(value) {
  const source = value !== null && typeof value === 'object' ? value : {};
  const pick = (key, options) => (
    options.includes(source[key]) ? source[key] : CUSTOM_MEMORY_DEFAULTS[key]
  );
  return {
    memoryBudgetMode: MEMORY_BUDGET_MODES.includes(source.memoryBudgetMode)
      ? source.memoryBudgetMode
      : 'auto',
    textureMemoryBudget: pick('textureMemoryBudget', TEXTURE_MEMORY_BUDGETS),
    textureResolutionLimit: pick('textureResolutionLimit', TEXTURE_RESOLUTION_LIMITS),
    previewCacheBudget: pick('previewCacheBudget', PREVIEW_CACHE_BUDGETS),
    modelFileLimit: pick('modelFileLimit', MODEL_FILE_LIMITS),
    documentCacheBudget: pick('documentCacheBudget', DOCUMENT_CACHE_BUDGETS),
    textureWorkerCount: pick('textureWorkerCount', TEXTURE_WORKER_COUNTS),
    memoryCustomTouched: source.memoryCustomTouched === true,
  };
}

/**
 * Return the custom-control values for a named memory mode.
 *
 * @param {'auto' | 'low' | 'balanced' | 'high' | 'custom'} [mode] Memory mode.
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Device capability source.
 * @returns {{ textureMemoryBudget: number, textureResolutionLimit: number, previewCacheBudget: 'auto' | 'off' | number, modelFileLimit: number, documentCacheBudget: number, textureWorkerCount: number }} Values shown after switching to custom.
 */
export function memoryPresetSettings(mode = 'auto', navigatorLike = globalThis.navigator) {
  const resolvedMode = mode === 'auto' ? memoryDeviceTier(navigatorLike) : mode;
  const preset = MEMORY_BUDGET_PRESETS[resolvedMode];
  return preset !== undefined ? { ...preset } : { ...CUSTOM_MEMORY_DEFAULTS };
}

/**
 * Resolve a memory mode into effective runtime budgets.
 *
 * @param {unknown} value Partial or untrusted memory settings.
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Device capability source.
 * @returns {{ mode: string, textureMemoryBytes: number, textureMaxDimension: number, previewCacheBytes: number, modelFileBytes: number, documentCacheBytes: number, textureWorkers: number }} Effective budgets.
 */
export function resolveMemoryBudgetProfile(value, navigatorLike = globalThis.navigator) {
  const normalized = normalizeMemoryBudgetSettings(value);
  const autoSettings = memoryPresetSettings('auto', navigatorLike);
  const settings = normalized.memoryBudgetMode === 'custom'
    ? {
      ...normalized,
      textureMemoryBudget: normalized.textureMemoryBudget === 'auto'
        ? autoSettings.textureMemoryBudget
        : normalized.textureMemoryBudget,
      textureResolutionLimit: normalized.textureResolutionLimit === 'auto'
        ? autoSettings.textureResolutionLimit
        : normalized.textureResolutionLimit,
      modelFileLimit: normalized.modelFileLimit === 'auto'
        ? autoSettings.modelFileLimit
        : normalized.modelFileLimit,
      documentCacheBudget: normalized.documentCacheBudget === 'auto'
        ? autoSettings.documentCacheBudget
        : normalized.documentCacheBudget,
    }
    : memoryPresetSettings(normalized.memoryBudgetMode, navigatorLike);
  const previewCacheBudget = settings.previewCacheBudget;
  return {
    mode: normalized.memoryBudgetMode,
    textureMemoryBytes: settings.textureMemoryBudget * MEBIBYTE,
    textureMaxDimension: settings.textureResolutionLimit,
    previewCacheBytes: previewCacheBudget === 'auto'
      ? autoPreviewCacheBytes(navigatorLike)
      : previewCacheBudget === 'off' ? 0 : previewCacheBudget * MEBIBYTE,
    modelFileBytes: settings.modelFileLimit * MEBIBYTE,
    documentCacheBytes: settings.documentCacheBudget * MEBIBYTE,
    textureWorkers: settings.textureWorkerCount === 0
      ? autoTextureWorkerCount(navigatorLike)
      : settings.textureWorkerCount,
  };
}

/** Aggregate external buffer/image source budget for one glTF/DAE document. */
export const MAX_TOTAL_EXTERNAL_BYTES = 16 * 1024 * 1024 * 1024;

/** Largest number of unique textures in one model. */
export const MAX_TEXTURE_COUNT = 4096;

/** Largest number of image references discovered in one COLLADA file. */
export const MAX_DAE_IMAGE_REFS = 4096;

/** Largest number of external URI references discovered in one glTF file. */
export const MAX_GLTF_URI_REFS = 4096;

/** Individual memory-budget fields exposed in the custom memory mode. */
export const MEMORY_BUDGET_FIELDS = Object.freeze([
  'textureMemoryBudget',
  'textureResolutionLimit',
  'previewCacheBudget',
  'modelFileLimit',
  'documentCacheBudget',
  'textureWorkerCount',
]);

const MEMORY_BUDGET_PRESETS = Object.freeze({
  low: Object.freeze({
    textureMemoryBudget: 1024,
    textureResolutionLimit: 2048,
    previewCacheBudget: 64,
    modelFileLimit: 512,
    documentCacheBudget: 32,
    textureWorkerCount: 1,
  }),
  balanced: CUSTOM_MEMORY_DEFAULTS,
  high: Object.freeze({
    textureMemoryBudget: 4096,
    textureResolutionLimit: 0,
    previewCacheBudget: 256,
    modelFileLimit: 2048,
    documentCacheBudget: 128,
    textureWorkerCount: 4,
  }),
});

/** Overall model/preview loading budget: 15 minutes. */
export const MODEL_LOAD_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * Format a byte count for diagnostics.
 *
 * @param {number} bytes Byte count.
 * @returns {string} Human-readable size.
 */
export function formatBytesLimit(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
  return `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;
}

/**
 * Validate one decoded texture's dimensions and pixel count.
 *
 * @param {unknown} width Texture width.
 * @param {unknown} height Texture height.
 * @returns {void}
 */
export function assertTextureDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('A texture has invalid dimensions.');
  }
  if (width > MAX_TEXTURE_DIMENSION || height > MAX_TEXTURE_DIMENSION) {
    throw new Error(
      `A texture exceeds the ${MAX_TEXTURE_DIMENSION}px edge limit (${width}x${height}).`,
    );
  }
  if (width * height > MAX_TEXTURE_PIXELS) {
    throw new Error(
      `A texture exceeds the ${MAX_TEXTURE_PIXELS} pixel limit (${width}x${height}).`,
    );
  }
}
