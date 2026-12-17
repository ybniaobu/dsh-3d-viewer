import { asyncChunk } from '../core/chunk-require.js';

let runtimePromise = null;
let textureRuntimePromise = null;

/**
 * Load the shared Three/scene/texture runtime chunk once.
 *
 * @returns {Promise<Record<string, any>>} Runtime exports.
 */
export function loadViewerRuntime() {
  if (runtimePromise === null) {
    runtimePromise = asyncChunk('./client.runtime.js');
    runtimePromise.catch(() => {
      runtimePromise = null;
    });
  }
  return runtimePromise;
}

/**
 * Load the small texture-only runtime used by standalone TGA/EXR/HDR
 * previews. It contains decoders and the WebGL preview pass but no 3D scene
 * renderer or model runtime.
 *
 * @returns {Promise<Record<string, any>>} Texture runtime exports.
 */
export function loadTextureRuntime() {
  if (textureRuntimePromise === null) {
    textureRuntimePromise = asyncChunk('./client.texture-runtime.js');
    textureRuntimePromise.catch(() => {
      textureRuntimePromise = null;
    });
  }
  return textureRuntimePromise;
}
