import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { decodeTiff } from './tex-tiff.js';
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

/**
 * Decode one EXR, HDR, TGA, or TIFF image off the main thread and transfer its pixel
 * buffer back.
 *
 * @param {MessageEvent<{ id: number, format: 'exr' | 'hdr' | 'tga' | 'tiff', bytes: ArrayBuffer }>} event Request.
 * @returns {void}
 */
self.onmessage = async (event) => {
  const { id, format, bytes } = event.data;
  try {
    if (format === 'tiff') {
      const texture = await decodeTiff(bytes);
      const { width, height, data } = texture.image;
      self.postMessage({
        id,
        ok: true,
        width,
        height,
        data: data.buffer,
        format: texture.format,
        type: texture.type,
        colorSpace: texture.colorSpace,
        flipY: texture.flipY,
        generateMipmaps: texture.generateMipmaps,
        minFilter: texture.minFilter,
        magFilter: texture.magFilter,
        unpackAlignment: texture.unpackAlignment,
      }, [data.buffer]);
      return;
    }
    const isTga = format === 'tga';
    const loader = isTga ? new TGALoader() : format === 'exr' ? new EXRLoader() : new HDRLoader();
    const texData = loader.parse(bytes);
    self.postMessage({
      id,
      ok: true,
      width: texData.width,
      height: texData.height,
      data: texData.data.buffer,
      format: texData.format ?? (isTga ? RGBAFormat : undefined),
      type: texData.type ?? (isTga ? UnsignedByteType : undefined),
      colorSpace: texData.colorSpace ?? (isTga ? NoColorSpace : undefined),
      flipY: texData.flipY ?? (isTga || format === 'hdr'),
      generateMipmaps: texData.generateMipmaps ?? isTga,
      minFilter: texData.minFilter ?? (isTga ? LinearMipmapLinearFilter : LinearFilter),
      magFilter: texData.magFilter ?? LinearFilter,
      unpackAlignment: texData.unpackAlignment ?? 1,
    }, [texData.data.buffer]);
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

// Imports and the message handler are ready; only now may the client transfer
// ownership of input bytes, so startup failures can still fall back.
self.postMessage({ ready: true });
