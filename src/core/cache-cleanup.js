const CACHE_CLEANUP_KEY = '__DSH3D_VIEWER_CACHE_CLEANUPS__';

/**
 * Register one lazy-chunk cache cleanup for plugin deactivation.
 *
 * @param {() => void} cleanup Cleanup callback.
 * @returns {void}
 */
export function registerCacheCleanup(cleanup) {
  let cleanups = globalThis[CACHE_CLEANUP_KEY];
  if (!(cleanups instanceof Set)) {
    cleanups = new Set();
    globalThis[CACHE_CLEANUP_KEY] = cleanups;
  }
  cleanups.add(cleanup);
}

/**
 * Release every cache registered by the always-loaded entry or lazy chunks.
 *
 * @returns {void}
 */
export function clearRegisteredCaches() {
  const cleanups = globalThis[CACHE_CLEANUP_KEY];
  if (!(cleanups instanceof Set)) return;
  for (const cleanup of cleanups) {
    try {
      cleanup();
    } catch {
      // A cache cleanup must not keep the plugin from deactivating.
    }
  }
}
