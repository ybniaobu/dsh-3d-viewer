import {
  DataTexture,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
} from 'three';
import { toArrayBuffer } from '../../core/bytes.js';
import { MAX_TEXTURE_BYTES, assertTextureDimensions } from '../../core/limits.js';
import { decodeRasterPreview } from '../../core/raster.js';
import { assertTextureHeaderDimensions } from '../../core/texture-header.js';
import { asyncChunk } from '../../core/chunk-require.js';

/** Lazily fetched TGA/EXR decoder chunks. */
const textureChunkPromises = new Map();
const TEXTURE_DECODER_NAMES = Object.freeze({
  tga: 'decodeTga',
  exr: 'decodeExr',
  hdr: 'decodeHdr',
});

/**
 * @param {string} format Texture format id.
 * @returns {Promise<Record<string, unknown>>} Decoder chunk exports.
 */
function loadTextureChunk(format) {
  const file = `./client.textures.${format}.js`;
  let promise = textureChunkPromises.get(file);
  if (promise === undefined) {
    promise = asyncChunk(file);
    textureChunkPromises.set(file, promise);
    promise.catch(() => textureChunkPromises.delete(file));
  }
  return promise;
}

/**
 * Decode a specialized texture through its lazy chunk on the main thread.
 *
 * @param {'tga' | 'exr' | 'hdr'} format Texture format.
 * @param {Uint8Array | ArrayBuffer} data Complete bytes.
 * @returns {Promise<Texture>} Decoded texture.
 */
async function decodeWorkspaceTextureOnMainThread(format, data) {
  const module = await loadTextureChunk(format);
  const decode = module[TEXTURE_DECODER_NAMES[format]];
  if (typeof decode !== 'function') {
    throw new Error(`The ${format.toUpperCase()} decoder chunk is unavailable.`);
  }
  assertTextureHeaderDimensions(format, data);
  const texture = decode(toArrayBuffer(data));
  validateDecodedTexture(texture);
  return texture;
}

/**
 * @param {Texture} texture Decoded texture.
 * @returns {void}
 */
export function validateDecodedTexture(texture) {
  const image = texture?.image;
  const width = Number(image?.width ?? image?.naturalWidth ?? 0);
  const height = Number(image?.height ?? image?.naturalHeight ?? 0);
  if (width > 0 && height > 0) assertTextureDimensions(width, height);
  const bytes = image?.data?.byteLength;
  if (typeof bytes === 'number' && bytes > MAX_TEXTURE_BYTES) {
    throw new Error('A decoded texture exceeds the preview byte limit.');
  }
}

/**
 * Decode a browser-supported raster image into a top-down RGBA DataTexture.
 * PNG and JPEG already have native decoders, so they do not need a format chunk.
 *
 * @param {'png' | 'jpeg'} format Raster format.
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @param {{ signal?: AbortSignal }} [options] Cancellation.
 * @returns {Promise<Texture>} Decoded texture.
 */
async function decodeRasterTexture(format, data, options = {}) {
  const preview = await decodeRasterPreview(format, data, options);
  const bitmap = preview.image;
  try {
    const canvas = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('The image preview canvas is unavailable.');
    context.drawImage(bitmap, 0, 0);

    const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const texture = new DataTexture(
      image.data,
      bitmap.width,
      bitmap.height,
      RGBAFormat,
      UnsignedByteType,
    );
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.userData.dsh3dHdr = false;
    texture.userData.dsh3dSourceBottomUp = false;
    texture.needsUpdate = true;
    return texture;
  } finally {
    bitmap.close?.();
  }
}

/**
 * Decode a specialized texture. EXR/HDR use the shared worker so large
 * sidecars do not block the model view; TGA and worker fallbacks stay local.
 *
 * @param {'tga' | 'exr' | 'hdr' | 'png' | 'jpeg'} format Texture format.
 * @param {Uint8Array | ArrayBuffer} data Complete bytes.
 * @param {{ signal?: AbortSignal, transfer?: boolean }} [options] Cancellation and buffer ownership.
 * @returns {Promise<Texture>} Decoded texture.
 */
export async function decodeWorkspaceTexture(format, data, options = {}) {
  if (format === 'png' || format === 'jpeg') {
    return decodeRasterTexture(format, data, options);
  }

  // The runtime chunk owns the worker client; format chunks and standalone
  // tests can still decode on the main thread when that service is absent.
  const decodeInWorker = globalThis.__DSH3DV_TEXTURE_WORKER__?.decodeTextureInWorker;
  if (typeof decodeInWorker === 'function') {
    return decodeInWorker(format, data, decodeWorkspaceTextureOnMainThread, options);
  }
  return decodeWorkspaceTextureOnMainThread(format, data, options);
}
