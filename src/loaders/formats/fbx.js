import { LoadingManager } from 'three';
import { abortError, toArrayBuffer, warn } from '../../core/bytes.js';
import { MAX_TEXTURE_BYTES } from '../../core/limits.js';
import { disposeObject } from '../../core/model.js';
import { FBXLoader } from '../../vendor/fbx-loader-pbr.js';
import { createWorkspaceAssetLoader } from '../workspace/assets.js';
import { inlineAssetOrPlaceholder } from '../workspace/read.js';

/**
 * Parse one complete FBX file with Three.js.
 *
 * Texture loads are asynchronous and optional. A missing sidecar texture
 * must not reject a model whose geometry is perfectly readable, so the
 * loading manager only logs those failures and the scene is returned as
 * soon as its graph exists.
 *
 * @param {Uint8Array | ArrayBuffer} data Complete file bytes.
 * @returns {import('three').Object3D} The parsed FBX scene graph.
 */
export function parseFbxBytes(data) {
  const loader = new FBXLoader(new LoadingManager());
  loader.manager.setURLModifier((url) => inlineAssetOrPlaceholder(url));
  loader.manager.onError = (url) => {
    // Deliberately non-fatal: embedded materials and geometry still render.
    warn(`[dsh-3d-viewer] Could not load a referenced FBX texture: ${url}`);
  };
  return loader.parse(toArrayBuffer(data), '');
}

/**
 * Load an FBX scene. Embedded textures keep using the loader's blob/data
 * paths; external texture references are resolved through the workspace.
 *
 * @param {Uint8Array | ArrayBuffer} data FBX bytes.
 * @param {{
 *   readWorkspaceFile?: Function,
 *   resourceAddress?: string,
 *   signal?: AbortSignal,
 *   onWarn?: (message: string) => void,
 *   textureMemoryBytes?: number,
 *   textureMaxDimension?: number,
 * }} [options] Workspace reader, address, and cancellation.
 * @returns {Promise<{ object: import('three').Object3D, assets: object | null }>} Scene and asset controls.
 */
export async function loadFbxModel(data, options = {}) {
  const onWarn = options.onWarn ?? warn;
  const hasWorkspace = typeof options.readWorkspaceFile === 'function'
    && typeof options.resourceAddress === 'string';
  const assets = hasWorkspace
    ? createWorkspaceAssetLoader({
      readFile: (path) => options.readWorkspaceFile(options.resourceAddress, path, {
        signal: options.signal,
        maxBytes: MAX_TEXTURE_BYTES,
      }),
      signal: options.signal,
      onWarn,
      textureMemoryBytes: options.textureMemoryBytes,
      textureMaxDimension: options.textureMaxDimension,
    })
    : null;
  const manager = assets?.manager ?? new LoadingManager();
  if (assets === null) manager.setURLModifier((url) => inlineAssetOrPlaceholder(url));
  manager.onError = (url) => {
    onWarn(`[dsh-3d-viewer] Could not load a referenced FBX resource: ${url}`);
  };

  let object = null;
  try {
    const loader = new FBXLoader(manager);
    // Parsing large FBX files is CPU-heavy; the cooperative path yields to the
    // page so closing the preview aborts promptly instead of waiting it out.
    object = await loader.parseAsync(toArrayBuffer(data), '', { signal: options.signal });
    if (assets !== null) {
      await assets.settle();
      if (options.signal?.aborted === true) throw abortError();
      assets.releaseBlobUrls();
    }
    return { object, assets };
  } catch (error) {
    if (object !== null) disposeObject(object);
    assets?.dispose();
    throw error;
  }
}
