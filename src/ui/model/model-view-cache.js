/**
 * Retain ready model views while DSH hides a document tab.
 *
 * DSH unmounts ordinary file preview bodies when the right Sidebar leaves the
 * screen. Keeping the live view avoids re-reading and re-parsing the document
 * and preserves camera, animation, and material state until the tab closes.
 */

const CACHE_CLEANUP_KEY = '__DSH3D_VIEWER_CACHE_CLEANUPS__';
const MAX_RETAINED_VIEWS = 2;
const retained = new Map();
let suspended = false;

/**
 * Dispose one cached view and its shared assets.
 *
 * @param {{ view?: object | null, assets?: object | null, releaseSignal?: (() => void) | null }} entry Entry to dispose.
 * @returns {void}
 */
function disposeEntry(entry) {
  entry.releaseSignal?.();
  entry.releaseSignal = null;
  try {
    entry.view?.dispose?.();
  } catch (error) {
    console.warn('[dsh-3d-viewer] Could not dispose a retained model view.', error);
  }
  try {
    entry.assets?.dispose?.();
  } catch (error) {
    console.warn('[dsh-3d-viewer] Could not dispose retained model assets.', error);
  }
  entry.view = null;
  entry.assets = null;
}

/**
 * Build the cache identity for one tab and document revision.
 *
 * @param {{ tabId?: string, format: string, address?: string | null, revision?: number | string | null }} identity Document identity.
 * @returns {string | null} Cache key, or null when no tab identity exists.
 */
export function modelViewCacheKey(identity) {
  if (typeof identity.tabId !== 'string' || identity.tabId === '') return null;
  return [
    identity.tabId,
    identity.format,
    identity.address ?? '',
    identity.revision ?? '',
  ].join('\u0000');
}

/**
 * Check whether a retained view exists for an identity and tab lifetime.
 *
 * @param {string | null} key Cache key.
 * @param {AbortSignal | undefined} signal Tab lifetime signal.
 * @returns {object | null} Cached entry, when present.
 */
export function peekRetainedModelView(key, signal) {
  if (key === null || signal?.aborted) return null;
  const entry = retained.get(key);
  return entry !== undefined && entry.signal === signal ? entry : null;
}

/**
 * Take a retained view out of the cache for reattachment.
 *
 * @param {string | null} key Cache key.
 * @param {AbortSignal | undefined} signal Tab lifetime signal.
 * @returns {object | null} Cached entry, when present.
 */
export function takeRetainedModelView(key, signal) {
  if (key === null || signal?.aborted) return null;
  const entry = retained.get(key);
  if (entry === undefined) return null;
  retained.delete(key);
  entry.releaseSignal?.();
  entry.releaseSignal = null;
  if (entry.signal !== signal) {
    disposeEntry(entry);
    return null;
  }
  return entry;
}

/**
 * Keep a ready view for the next mount of the same hidden tab.
 *
 * @param {string | null} key Cache key.
 * @param {{
 *   view: object,
 *   assets?: object | null,
 *   settings: object,
 *   stats: object,
 *   fileSize?: number | null,
 *   signal?: AbortSignal,
 * }} entry Ready view state.
 * @returns {boolean} Whether the view was retained.
 */
export function retainModelView(key, entry) {
  if (key === null || entry.signal?.aborted || suspended) {
    disposeEntry(entry);
    return false;
  }
  const previous = retained.get(key);
  if (previous !== undefined) {
    retained.delete(key);
    disposeEntry(previous);
  }
  retained.set(key, entry);
  const remove = () => {
    if (retained.get(key) !== entry) return;
    retained.delete(key);
    disposeEntry(entry);
  };
  entry.signal?.addEventListener('abort', remove, { once: true });
  entry.releaseSignal = () => entry.signal?.removeEventListener('abort', remove);
  while (retained.size > MAX_RETAINED_VIEWS) {
    const oldestKey = retained.keys().next().value;
    const oldest = retained.get(oldestKey);
    retained.delete(oldestKey);
    disposeEntry(oldest);
  }
  return true;
}

/**
 * Re-enable retention after a viewer becomes active again.
 *
 * @returns {void}
 */
export function resumeModelViewRetention() {
  suspended = false;
}

/**
 * Dispose a cached entry that could not be reattached.
 *
 * @param {object} entry Cached entry.
 * @returns {void}
 */
export function disposeRetainedModelView(entry) {
  disposeEntry(entry);
}

/** Release every retained view, for example when the plugin deactivates. */
export function clearRetainedModelViews() {
  suspended = true;
  for (const entry of retained.values()) disposeEntry(entry);
  retained.clear();
}

const cacheCleanups = globalThis[CACHE_CLEANUP_KEY] ?? new Set();
globalThis[CACHE_CLEANUP_KEY] = cacheCleanups;
cacheCleanups.add(clearRetainedModelViews);
