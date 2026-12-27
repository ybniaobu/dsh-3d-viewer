import { Cache, LoadingManager } from 'three';
import { isExternalAssetUrl, raceAbort, warn } from '../../core/bytes.js';
import { WHITE_PIXEL } from './read.js';
import { WorkspaceTextureLoader, createTextureLoadBudget } from './texture-loader.js';

// Any relative/absolute local path can be an MTL/FBX texture. Inline data/blob
// URLs keep using Three's normal loaders; external http/file URLs are replaced
// by the manager's URL modifier below and never reach the network.
const WORKSPACE_TEXTURE_PATH = /^(?!data:|blob:|https?:|file:|\/\/).+$/i;

/**
 * Create a workspace-backed asset loader and its Three.js LoadingManager.
 *
 * @param {{
 *   readFile: (path: string) => Promise<object | undefined>,
 *   signal?: AbortSignal,
 *   onWarn?: (message: string) => void,
 *   textureMemoryBytes?: number,
 *   textureMaxDimension?: number,
 *   textureBudget?: ReturnType<typeof createTextureLoadBudget>,
 * }} options Workspace reader, cancellation, and diagnostics.
 * @returns {{
 *   manager: LoadingManager,
 *   settle: () => Promise<void>,
 *   onTextureLoad: (listener: (texture?: import('three').Texture) => void) => () => void,
 *   notifyTextureLoad: () => void,
 *   trackBlobUrl: (url: string) => void,
 *   releaseBlobUrls: () => void,
 *   dispose: () => void,
 * }} Asset loader controls.
 */
export function createWorkspaceAssetLoader({
  readFile,
  signal: parentSignal,
  onWarn = warn,
  textureMemoryBytes,
  textureMaxDimension,
  textureBudget,
}) {
  const pending = new Set();
  const blobUrls = new Set();
  const listeners = new Set();
  let disposed = false;
  const budget = textureBudget ?? createTextureLoadBudget({ limit: textureMemoryBytes });
  const signal = parentSignal === undefined
    ? budget.signal
    : parentSignal === budget.signal
      ? parentSignal
      : AbortSignal.any([parentSignal, budget.signal]);

  const manager = new LoadingManager();
  let managerStarted = false;
  let resolveManagerLoaded;
  const managerLoaded = new Promise((resolve) => {
    resolveManagerLoaded = resolve;
  });
  const previousManagerStart = manager.onStart;
  const previousManagerLoad = manager.onLoad;
  manager.onStart = (...args) => {
    managerStarted = true;
    previousManagerStart?.(...args);
  };
  manager.onLoad = (...args) => {
    try {
      previousManagerLoad?.(...args);
    } finally {
      resolveManagerLoaded();
    }
  };
  manager.setURLModifier((url) => (
    isExternalAssetUrl(url) ? WHITE_PIXEL : url
  ));
  const textureLoader = new WorkspaceTextureLoader(manager, {
    readFile,
    signal,
    onWarn,
    textureMemoryBytes,
    textureMaxDimension,
    pending,
    blobUrls,
    listeners,
    isDisposed: () => disposed,
    textureBudget: budget,
  });
  manager.addHandler(WORKSPACE_TEXTURE_PATH, textureLoader);

  async function settle() {
    if (budget.error !== null) throw budget.error;
    try {
      while (pending.size > 0 && signal?.aborted !== true) {
        await raceAbort(Promise.allSettled(pending), signal);
      }
      if (budget.error !== null) throw budget.error;

      // WorkspaceTextureLoader waits for its own reads above. Other resource
      // loads (embedded images, blocked placeholders, and Collada's own texture
      // loader) report through the LoadingManager instead. Only wait when the
      // manager actually started an item; otherwise its onLoad would never fire.
      if (!managerStarted || signal?.aborted === true) {
        if (budget.error !== null) throw budget.error;
        return;
      }
      await raceAbort(managerLoaded, signal);
      if (budget.error !== null) throw budget.error;
    } catch (error) {
      if (budget.error !== null) throw budget.error;
      throw error;
    }
  }

  function onTextureLoad(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function notifyTextureLoad() {
    if (disposed) return;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // A render request must never break a texture load.
      }
    }
  }

  function releaseBlobUrls() {
    for (const url of blobUrls) {
      Cache.remove(`image:${url}`);
      URL.revokeObjectURL(url);
    }
    blobUrls.clear();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    textureLoader.disposeCache();
    releaseBlobUrls();
    listeners.clear();
  }

  return {
    manager,
    settle,
    onTextureLoad,
    notifyTextureLoad,
    releaseBlobUrls,
    trackBlobUrl(url) {
      if (disposed) {
        URL.revokeObjectURL(url);
        return;
      }
      blobUrls.add(url);
    },
    dispose,
  };
}
