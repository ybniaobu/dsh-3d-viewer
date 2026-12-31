import { abortError, toBytes } from './bytes.js';
import { assertTextureDimensions } from './limits.js';
import { assertTextureHeaderDimensions } from './texture-header.js';
import { rasterMimeType } from './texture-formats.js';

/**
 * Decode a browser-supported raster image into a standalone ImageBitmap.
 *
 * This module deliberately has no Three.js dependency so a PNG/JPEG preview
 * does not need to load the full 3D runtime. Keeping the bitmap avoids a full
 * `getImageData()` readback; `drawImage()` can display it directly.
 *
 * @param {'png' | 'jpeg' | 'webp' | 'bmp'} format Raster format.
 * @param {Uint8Array | ArrayBuffer | string} data Complete image bytes.
 * @param {{
 *   signal?: AbortSignal,
 *   imageOrientation?: 'none' | 'flipY',
 *   premultiplyAlpha?: 'default' | 'none' | 'premultiply',
 *   colorSpaceConversion?: 'default' | 'none',
 * }} [options] Cancellation and ImageBitmap decode options.
 * @returns {Promise<{ image: ImageBitmap, width: number, height: number }>} Decoded bitmap.
 */
export async function decodeRasterPreview(format, data, options = {}) {
  if (options.signal?.aborted === true) throw abortError();
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot decode PNG, JPEG, WebP, or BMP textures.');
  }

  const bytes = toBytes(data);
  assertTextureHeaderDimensions(format, bytes);
  const mime = rasterMimeType(format);
  if (typeof mime !== 'string') {
    throw new Error(`Unsupported raster texture format: ${String(format)}.`);
  }
  const blob = new Blob(
    [bytes],
    { type: mime },
  );
  const bitmapOptions = {};
  let hasBitmapOptions = false;
  if (options.imageOrientation === 'flipY') {
    bitmapOptions.imageOrientation = 'flipY';
    hasBitmapOptions = true;
  }
  if (options.premultiplyAlpha !== undefined) {
    bitmapOptions.premultiplyAlpha = options.premultiplyAlpha;
    hasBitmapOptions = true;
  }
  if (options.colorSpaceConversion !== undefined) {
    bitmapOptions.colorSpaceConversion = options.colorSpaceConversion;
    hasBitmapOptions = true;
  }
  const image = hasBitmapOptions
    ? await createImageBitmap(blob, bitmapOptions)
    : await createImageBitmap(blob);
  try {
    assertTextureDimensions(image.width, image.height);
  } catch (error) {
    image.close?.();
    throw error;
  }
  if (options.signal?.aborted === true) {
    image.close?.();
    throw abortError();
  }
  return { image, width: image.width, height: image.height };
}
