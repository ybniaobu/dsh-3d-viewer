import { decodeRasterPreview } from '../../core/raster.js';
import { loadViewerRuntime } from '../viewer-runtime.js';

/**
 * Read bytes for a texture document.
 *
 * @param {{
 *   directData: Uint8Array | ArrayBuffer | string | null | undefined,
 *   renderer: object | null,
 *   loadBytes: ((address: string, signal: AbortSignal) => Promise<object>) | null,
 *   address: string | null,
 *   signal: AbortSignal,
 * }} options Texture source inputs.
 * @returns {Promise<{ bytes: Uint8Array | ArrayBuffer | string, version: unknown }>} Source bytes and version.
 */
export async function readTextureSource({
  directData,
  renderer,
  loadBytes,
  address,
  signal,
}) {
  let bytes = directData;
  let version;
  if (renderer !== null) {
    if (loadBytes === null) {
      throw new Error('The workspace reader is unavailable.');
    }
    const result = await loadBytes(address, signal);
    if (result?.ok !== true) {
      throw new Error(result?.error?.message ?? 'The texture file could not be read.');
    }
    bytes = result.value.data;
    version = result.value.version;
  }
  if (bytes === undefined || bytes === null) {
    throw new Error('The texture file has no content.');
  }
  return { bytes, version };
}

/**
 * Clone a cached bitmap for one viewer.
 *
 * The cache owns its bitmap. A viewer must get its own copy so cache eviction
 * cannot close the image its canvas still uses.
 *
 * @param {'tga' | 'exr' | 'hdr' | 'png' | 'jpeg'} format Texture format.
 * @param {{ image?: ImageBitmap, width: number, height: number, bits: number }} cached Cached preview.
 * @param {AbortSignal} signal Cancellation signal.
 * @returns {Promise<{ image: ImageBitmap, owned: boolean } | null>} Viewer-owned bitmap.
 */
export async function copyCachedPreview(format, cached, signal) {
  let image = cached.image;
  let owned = false;
  if ((format === 'png' || format === 'jpeg')
    && typeof image?.close === 'function') {
    try {
      image = await createImageBitmap(cached.image);
      owned = true;
    } catch {
      return null;
    }
    if (signal.aborted) {
      image.close?.();
      return null;
    }
  }
  return image === null || image === undefined ? null : { image, owned };
}

/**
 * Decode a texture document into either a raster preview or a Three texture.
 *
 * @param {'tga' | 'exr' | 'hdr' | 'png' | 'jpeg'} format Texture format.
 * @param {Uint8Array | ArrayBuffer | string} bytes Complete bytes.
 * @param {AbortSignal} signal Cancellation signal.
 * @returns {Promise<
 *   { kind: 'raster', preview: { image: ImageBitmap, width: number, height: number } } |
 *   { kind: 'texture', texture: import('three').Texture, runtime: Record<string, any> }
 * >} Decoded result.
 */
export async function decodeTexturePreview(format, bytes, signal) {
  if (format === 'png' || format === 'jpeg') {
    return {
      kind: 'raster',
      preview: await decodeRasterPreview(format, bytes, { signal }),
    };
  }

  const runtime = await loadViewerRuntime();
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const texture = await runtime.decodeWorkspaceTexture(format, bytes, { signal });
  return { kind: 'texture', texture, runtime };
}
