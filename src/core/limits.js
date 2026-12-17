/**
 * Resource ceilings for untrusted model content.
 *
 * These are deliberately high: they are safety ceilings, not quality targets.
 * A preview must still be allowed to open large production assets, while a
 * malformed file cannot exhaust the process without bound.
 */

/** Largest root model file read into memory. 1 GiB. */
export const MAX_MODEL_BYTES = 1 * 1024 * 1024 * 1024;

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
 * Pick a per-model aggregate decoded texture budget from the same device
 * hints used by the renderer quality profile. Unknown devices get the
 * balanced budget instead of the high ceiling.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {number} Aggregate decoded texture budget in bytes.
 */
export function totalTextureBudget(navigatorLike = globalThis.navigator) {
  const memory = Number(navigatorLike?.deviceMemory);
  const cores = Number(navigatorLike?.hardwareConcurrency);
  const knownMemory = Number.isFinite(memory) && memory > 0;
  const knownCores = Number.isFinite(cores) && cores > 0;

  if ((knownMemory && memory <= 4) || (knownCores && cores <= 2)) {
    return LOW_TOTAL_TEXTURE_BYTES;
  }
  if (knownCores && cores >= 8 && (!knownMemory || memory >= 8)) {
    return MAX_TOTAL_TEXTURE_BYTES;
  }
  return BALANCED_TOTAL_TEXTURE_BYTES;
}

/** Aggregate external buffer/image source budget for one glTF/DAE document. */
export const MAX_TOTAL_EXTERNAL_BYTES = 16 * 1024 * 1024 * 1024;

/** Largest number of unique textures in one model. */
export const MAX_TEXTURE_COUNT = 4096;

/** Largest number of image references discovered in one COLLADA file. */
export const MAX_DAE_IMAGE_REFS = 4096;

/** Largest number of external URI references discovered in one glTF file. */
export const MAX_GLTF_URI_REFS = 4096;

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
