/**
/**
 * @returns {boolean} Whether DSH's lazy chunk loader is available.
 */
export function hasAsyncLoader() {
  const loader = globalThis.__DSH3DV_REQUIRE__;
  return loader !== undefined && typeof loader.async === 'function';
}

/**
 * Fetch one package-local loader chunk through DSH's module system.
 *
 * The entry wrapper installs the factory's `require` on `globalThis` so this
 * module can reach `require.async` without importing a browser global into the
 * source. A missing loader means the plugin is being exercised outside DSH
 * (e.g. a unit test that should import the format module directly).
 *
 * @param {string} spec Relative chunk spec, e.g. `./client.formats.fbx.js`.
 * @returns {Promise<Record<string, unknown>>} Chunk exports.
 */
export function asyncChunk(spec) {
  if (!hasAsyncLoader()) {
    return Promise.reject(new Error('The DSH module loader is unavailable for lazy chunks.'));
  }
  return globalThis.__DSH3DV_REQUIRE__.async(spec);
}

/**
 * Create a cached chunk loader that retries after a failed request.
 *
 * @param {string} [defaultSpec] Fixed chunk spec when the loader takes no argument.
 * @returns {(spec?: string) => Promise<Record<string, unknown>>} Cached loader.
 */
export function createChunkLoader(defaultSpec) {
  const pending = new Map();
  return (spec = defaultSpec) => {
    let promise = pending.get(spec);
    if (promise === undefined) {
      promise = asyncChunk(spec);
      pending.set(spec, promise);
      promise.catch(() => {
        if (pending.get(spec) === promise) pending.delete(spec);
      });
    }
    return promise;
  };
}
