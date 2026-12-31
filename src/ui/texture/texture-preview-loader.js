import { decodeRasterPreview } from '../../core/raster.js';
import { isRasterTextureFormat } from '../../core/texture-formats.js';
import { loadTextureRuntime } from '../lazy.js';

/**
 * Read bytes for a texture document.
 *
 * @param {{
 *   directData: Uint8Array | ArrayBuffer | string | null | undefined,
 *   renderer: object | null,
 *   loadBytes: ((address: string, signal: AbortSignal, options?: object) => Promise<object>) | null,
 *   address: string | null,
 *   signal: AbortSignal,
 *   loadOptions?: object,
 * }} options Texture source inputs.
 * @returns {Promise<{ bytes: Uint8Array | ArrayBuffer | string, version: unknown, transferable: boolean }>} Source bytes, version, and safe transfer ownership.
 */
export async function readTextureSource({
  directData,
  renderer,
  loadBytes,
  address,
  signal,
  loadOptions,
}) {
  let bytes = directData;
  let version;
  let transferable = false;
  if (renderer !== null) {
    if (loadBytes === null) {
      throw new Error('The workspace reader is unavailable.');
    }
    const result = await loadBytes(address, signal, loadOptions);
    if (result?.ok !== true) {
      throw new Error(result?.error?.message ?? 'The texture file could not be read.');
    }
    bytes = result.value.data;
    version = result.value.version;
    transferable = result.value.transferable === true;
  }
  if (bytes === undefined || bytes === null) {
    throw new Error('The texture file has no content.');
  }
  return { bytes, version, transferable };
}

/**
 * Ask the workspace for a texture's current version without reading its
 * complete bytes. This lets a cached preview answer from metadata alone.
 *
 * @param {{
 *   renderer: object | null,
 *   loadBytes: ((address: string, signal: AbortSignal, options?: object) => Promise<object>) | null,
 *   address: string | null,
 *   signal: AbortSignal,
 *   loadOptions?: object,
 * }} options Texture source inputs.
 * @returns {Promise<unknown>} Version when the probe is available, otherwise undefined.
 */
export async function readTextureVersion({ renderer, loadBytes, address, signal, loadOptions }) {
  if (renderer === null || typeof loadBytes !== 'function' || typeof address !== 'string') {
    return undefined;
  }
  try {
    const result = await loadBytes(address, signal, { ...loadOptions, versionOnly: true });
    return result?.ok === true ? result.value?.version : undefined;
  } catch (error) {
    if (signal?.aborted === true) throw error;
    return undefined;
  }
}

/**
 * Decode a texture document into either a raster preview or a Three texture.
 *
 * @param {'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | 'png' | 'jpeg' | 'webp' | 'bmp'} format Texture format.
 * @param {Uint8Array | ArrayBuffer | string} bytes Complete bytes.
 * @param {AbortSignal} signal Cancellation signal.
 * @param {{ transfer?: boolean, workers?: number }} [options] Safe ownership transfer and worker count.
 * @returns {Promise<
 *   { kind: 'raster', preview: { image: ImageBitmap, width: number, height: number } } |
 *   { kind: 'texture', texture: import('three').Texture, runtime: Record<string, any> }
 * >} Decoded result.
 */
export async function decodeTexturePreview(format, bytes, signal, options = {}) {
  if (isRasterTextureFormat(format)) {
    return {
      kind: 'raster',
      preview: await decodeRasterPreview(format, bytes, { signal }),
    };
  }

  const runtime = await loadTextureRuntime();
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  runtime.configureTextureWorkerCount?.(options.workers);
  const texture = await runtime.decodeWorkspaceTexture(format, bytes, {
    signal,
    transfer: options.transfer === true,
  });
  return { kind: 'texture', texture, runtime };
}
