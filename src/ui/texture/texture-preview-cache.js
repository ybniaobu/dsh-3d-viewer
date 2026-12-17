const HIGH_MEMORY_BUDGET = 160 * 1024 * 1024;
const LOW_MEMORY_BUDGET = 64 * 1024 * 1024;
const MAX_ENTRIES = 4;

const entries = new Map();
let cachedBytes = 0;
const leases = new WeakMap();
const retained = new WeakSet();

/**
 * Release a preview only when it is no longer cached or leased by a viewer.
 *
 * @param {object} preview Preview entry.
 * @returns {void}
 */
function releaseIfUnused(preview) {
  if (!retained.has(preview) && !leases.has(preview)) preview.dispose?.();
}

/**
 * Keep preview results out of RAM on devices reporting 4 GB or less.
 *
 * @param {{ deviceMemory?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {number} Byte budget.
 */
export function previewCacheBudget(navigatorLike = globalThis.navigator) {
  const memory = Number(navigatorLike?.deviceMemory);
  return Number.isFinite(memory) && memory > 0 && memory <= 4
    ? LOW_MEMORY_BUDGET
    : HIGH_MEMORY_BUDGET;
}

/**
 * @param {string} address Resource address.
 * @param {unknown} version File version returned by the workspace reader.
 * @param {string} format Texture format.
 * @returns {string} Cache key.
 */
export function previewCacheKey(address, version, format) {
  return `${format}\u0000${String(version)}\u0000${address}`;
}

/**
 * @param {{ image?: ImageData | ImageBitmap, bytes?: number }} preview Preview result.
 * @returns {number} Approximate retained bytes.
 */
function previewBytes(preview) {
  const explicit = Number(preview?.bytes);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const size = preview?.image?.data?.byteLength;
  return Number.isFinite(size) ? size : 0;
}

/**
 * Read the most recently used cached preview.
 *
 * @param {string} key Cache key.
 * @returns {{ image: ImageData | ImageBitmap, width: number, height: number, bits: number, bytes?: number, dispose?: () => void } | null} Cached preview.
 */
export function getCachedPreview(key) {
  const entry = entries.get(key);
  if (entry === undefined) return null;
  // Refresh the LRU order.
  entries.delete(key);
  entries.set(key, entry);
  return entry;
}

/**
 * Borrow a cached preview for a viewer. The cache may evict its entry while
 * the viewer is using the bitmap, but it will not close the bitmap until the
 * last lease is released.
 *
 * @param {string} key Cache key.
 * @returns {object | null} Leased preview, or null when absent.
 */
export function acquireCachedPreview(key) {
  const preview = entries.get(key);
  if (preview === undefined) return null;
  entries.delete(key);
  entries.set(key, preview);
  leases.set(preview, (leases.get(preview) ?? 0) + 1);
  return preview;
}

/**
 * Return one lease previously taken with acquireCachedPreview().
 *
 * @param {object | null | undefined} preview Preview entry.
 * @returns {void}
 */
export function releaseCachedPreview(preview) {
  if (preview === null || preview === undefined) return;
  const remaining = (leases.get(preview) ?? 0) - 1;
  if (remaining > 0) {
    leases.set(preview, remaining);
    return;
  }
  leases.delete(preview);
  releaseIfUnused(preview);
}

/**
 * Cache one RGBA preview. Large images are skipped rather than evicting
 * everything only to exceed the same budget again.
 *
 * @param {string} key Cache key.
 * @param {{ image: ImageData | ImageBitmap, width: number, height: number, bits: number, bytes?: number, dispose?: () => void }} preview Preview result.
 * @returns {boolean} Whether the preview was retained.
 */
export function setCachedPreview(key, preview) {
  const size = previewBytes(preview);
  if (!Number.isFinite(size) || size <= 0 || size > previewCacheBudget()) return false;

  const previous = entries.get(key);
  if (previous !== undefined) {
    entries.delete(key);
    cachedBytes -= previewBytes(previous);
    retained.delete(previous);
    releaseIfUnused(previous);
  }

  while (entries.size > 0 && (entries.size >= MAX_ENTRIES || cachedBytes + size > previewCacheBudget())) {
    const oldestKey = entries.keys().next().value;
    const oldest = entries.get(oldestKey);
    entries.delete(oldestKey);
    cachedBytes -= previewBytes(oldest);
    retained.delete(oldest);
    releaseIfUnused(oldest);
  }

  entries.set(key, preview);
  retained.add(preview);
  cachedBytes += size;
  return true;
}

/** Release every cached texture preview, for example when the plugin deactivates. */
export function clearTexturePreviewCache() {
  for (const entry of entries.values()) {
    retained.delete(entry);
    releaseIfUnused(entry);
  }
  entries.clear();
  cachedBytes = 0;
}

const CACHE_CLEANUP_KEY = '__DSH3D_VIEWER_CACHE_CLEANUPS__';
const cacheCleanups = globalThis[CACHE_CLEANUP_KEY] ?? new Set();
globalThis[CACHE_CLEANUP_KEY] = cacheCleanups;
cacheCleanups.add(clearTexturePreviewCache);
