import {
  Cache,
  DataTexture,
  ImageLoader,
  Loader,
  LoadingManager,
  RGBAFormat,
  Texture,
  UnsignedByteType,
} from 'three';
import {
  abortError,
  decodeLocalPath,
  isLocalPath,
  mimeOf,
} from '../../core/bytes.js';
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_COUNT,
  totalTextureBudget,
} from '../../core/limits.js';
import { decodeRasterPreview } from '../../core/raster.js';
import { resizeTextureImage } from '../../core/texture-image.js';
import { assertTextureHeaderDimensions } from '../../core/texture-header.js';
import { isRasterTextureFormat, textureFormatFromPath } from '../../core/texture-formats.js';
import { readWithBasenameFallback, WHITE_PIXEL } from './read.js';
import { decodeWorkspaceTexture, validateDecodedTexture } from './texture-decode.js';

/** Shared image decoder; a LoadingManager per texture would be wasteful. */
const IMAGE_LOADER = new ImageLoader(new LoadingManager());

const MAX_PREPARE_CONCURRENCY = 4;
const LOW_PREPARE_CONCURRENCY = 2;
const SPECIALIZED_TEXTURE_FORMATS = new Set(['tga', 'dds', 'exr', 'hdr', 'tiff']);

/**
 * Share texture source and decoded-byte accounting between loaders that belong
 * to the same model. Exceeding the limit records one error and aborts the
 * shared signal so every loader stops preparing further textures.
 *
 * @param {{ limit?: number }} [options] Aggregate byte limit.
 * @returns {{
 *   limit: number,
 *   sourceBytes: number,
 *   decodedBytes: number,
 *   error: Error | null,
 *   signal: AbortSignal,
 *   fail: (error: Error) => void,
 * }} Shared texture budget.
 */
export function createTextureLoadBudget({ limit = totalTextureBudget() } = {}) {
  const controller = new AbortController();
  const budget = {
    limit,
    sourceBytes: 0,
    decodedBytes: 0,
    error: null,
    signal: controller.signal,
    fail(error) {
      if (budget.error !== null) return;
      budget.error = error;
      controller.abort();
    },
  };
  return budget;
}

/**
 * Bound texture reads and decodes so a large model cannot start all of its
 * sidecars at once. Low-memory devices get a smaller working set.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {number} Concurrent prepare limit.
 */
function prepareConcurrency(navigatorLike = globalThis.navigator) {
  const memory = Number(navigatorLike?.deviceMemory);
  const cores = Number(navigatorLike?.hardwareConcurrency);
  if ((Number.isFinite(memory) && memory > 0 && memory <= 4)
    || (Number.isFinite(cores) && cores > 0 && cores <= 4)) {
    return LOW_PREPARE_CONCURRENCY;
  }
  return MAX_PREPARE_CONCURRENCY;
}

/**
 * Copy a decoded DataTexture's uploadable fields into the placeholder that is
 * already attached to a material.
 *
 * @param {Texture} target Placeholder texture.
 * @param {Texture} source Decoded texture.
 * @returns {void}
 */
function adoptTexture(target, source) {
  const hdr = source.userData?.dsh3dHdr === true;
  const placeholderColorSpace = target.colorSpace;
  target.image = source.image;
  target.mipmaps = source.mipmaps;
  target.mapping = source.mapping;
  target.channel = source.channel;
  target.format = source.format;
  target.internalFormat = source.internalFormat;
  target.type = source.type;
  // A late TGA load must not overwrite the sRGB color space the material
  // assigned to the placeholder. HDR/EXR, on the other hand, are linear.
  target.colorSpace = hdr ? source.colorSpace : placeholderColorSpace;
  target.flipY = source.flipY;
  target.unpackAlignment = source.unpackAlignment;
  target.minFilter = source.minFilter;
  target.magFilter = source.magFilter;
  target.generateMipmaps = source.generateMipmaps;
  target.anisotropy = source.anisotropy;
  target.userData = { ...source.userData };
  target.needsUpdate = true;
}

/**
 * Load one image URL into an HTML image element.
 *
 * @param {string} url Image URL.
 * @param {AbortSignal | undefined} signal Cancellation signal.
 * @returns {Promise<HTMLImageElement>} Decoded image.
 */
function loadImageElement(url, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortError('Texture loading was cancelled.'));
      return;
    }

    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, abortError('Texture loading was cancelled.'));
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted === true) {
      onAbort();
      return;
    }
    try {
      IMAGE_LOADER.load(
        url,
        (image) => finish(resolve, image),
        undefined,
        (error) => finish(reject, error),
      );
    } catch (error) {
      finish(reject, error);
    }
  });
}

/**
 * A Three.js loader that resolves MTL/OBJ/FBX texture paths through the DSH
 * workspace instead of HTTP.
 *
 * It returns a Texture immediately, like TextureLoader, and assigns the image
 * when the workspace read and browser decode finish. Missing files fall back
 * to a white pixel so the material color remains visible.
 */
export class WorkspaceTextureLoader extends Loader {
  constructor(manager, options) {
    super(manager);
    this.readFile = options.readFile;
    this.signal = options.signal;
    this.onWarn = options.onWarn;
    this.pending = options.pending;
    this.blobUrls = options.blobUrls;
    this.listeners = options.listeners;
    this.disposed = options.isDisposed;
    this.budget = options.textureBudget ?? createTextureLoadBudget({
      limit: options.textureMemoryBytes ?? totalTextureBudget(),
    });
    this.textureMaxDimension = options.textureMaxDimension ?? 0;
    this.prepareConcurrency = prepareConcurrency();
    this.activePrepares = 0;
    this.prepareQueue = [];
    this.requestedKeys = new Set();
    this.decodedKeys = new Set();
    this.cache = new Map();
    this.warned = new Set();
  }

  /**
   * Queue one shared source preparation behind the per-loader concurrency cap.
   *
   * @param {string} url Texture URL.
   * @param {string | null} localPath Normalized workspace path, if local.
 * @param {'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | null} localFormat Specialized decoder.
   * @returns {Promise<object>} Shared image source.
   */
  enqueuePrepare(url, localPath, localFormat) {
    return new Promise((resolve, reject) => {
      this.prepareQueue.push({ url, localPath, localFormat, resolve, reject });
      this.pumpPrepareQueue();
    });
  }

  pumpPrepareQueue() {
    while (this.activePrepares < this.prepareConcurrency && this.prepareQueue.length > 0) {
      const job = this.prepareQueue.shift();
      if (this.budget.error !== null) {
        job.reject(this.budget.error);
        continue;
      }
      if (this.signal?.aborted === true || this.disposed?.() === true) {
        job.reject(abortError('Texture loading was cancelled.'));
        continue;
      }
      this.activePrepares += 1;
      this.prepare(job.url, job.localPath, job.localFormat).then(
        (descriptor) => {
          this.activePrepares -= 1;
          job.resolve(descriptor);
          this.pumpPrepareQueue();
        },
        (error) => {
          this.activePrepares -= 1;
          job.reject(error);
          this.pumpPrepareQueue();
        },
      );
    }
  }

  /**
   * Load a shared image source once per workspace path. Every material gets
   * its own Texture sampler state, but the file read and pixel decode happen
   * only once for repeated references to the same path.
   *
   * @param {string} url Texture URL.
   * @param {string | null} localPath Normalized workspace path, if local.
 * @param {'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | null} localFormat Specialized decoder.
   * @returns {Promise<
   *   { kind: 'data', texture: Texture } |
   *   { kind: 'image', image: HTMLImageElement } |
   *   { kind: 'bitmap', image: ImageBitmap, unflipped: Promise<ImageBitmap> | null, localPath: string, rasterFormat: 'png' | 'jpeg' | 'webp' | 'bmp' }
   * >} Shared image source.
   */
  async prepare(url, localPath, localFormat) {
    let blobUrl = null;
    try {
      if (this.budget.error !== null) throw this.budget.error;
      if (this.signal?.aborted === true || this.disposed?.() === true) {
        throw abortError('Texture loading was cancelled.');
      }

      let imageUrl = url;
      if (localPath !== null) {
        const result = await readWithBasenameFallback(this.readFile, localPath);
        if (result === undefined || result.ok !== true) {
          throw new Error(result?.error?.message ?? `Could not read texture ${url}`);
        }
        if (result.value.data.byteLength > MAX_TEXTURE_BYTES) {
          throw new Error('A texture source exceeds the preview byte limit.');
        }
        this.budget.sourceBytes += result.value.data.byteLength;
        if (this.budget.sourceBytes > this.budget.limit) {
          const error = new Error('The texture source bytes exceed the preview total budget.');
          error.code = 'resource-limit';
          this.budget.fail(error);
          throw error;
        }
        const headerFormat = textureFormatFromPath(localPath);
        if (headerFormat !== null) {
          assertTextureHeaderDimensions(headerFormat, result.value.data);
        }
        if (this.signal?.aborted === true || this.disposed?.() === true) {
          throw abortError('Texture loading was cancelled.');
        }

        if (localFormat !== null) {
          const decoded = await decodeWorkspaceTexture(localFormat, result.value.data, {
            signal: this.signal,
            transfer: true,
          });
          if (this.signal?.aborted === true || this.disposed?.() === true) {
            decoded.dispose();
            throw abortError('Texture loading was cancelled.');
          }
          const limited = resizeTextureImage(decoded.image, this.textureMaxDimension);
          if (limited.resized) {
            decoded.image = limited.image;
            decoded.needsUpdate = true;
          }
          return { kind: 'data', texture: decoded };
        }

        const rasterFormat = headerFormat;
        if (isRasterTextureFormat(rasterFormat)
          && typeof createImageBitmap === 'function') {
          const preview = await decodeRasterPreview(rasterFormat, result.value.data, {
            signal: this.signal,
            imageOrientation: 'flipY',
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          });
          if (this.signal?.aborted === true || this.disposed?.() === true) {
            preview.image.close?.();
            throw abortError('Texture loading was cancelled.');
          }
          const limited = resizeTextureImage(preview.image, this.textureMaxDimension);
          if (limited.resized) {
            preview.image.close?.();
            preview.image = limited.image;
          }
          validateDecodedTexture({ image: preview.image });
          return {
            kind: 'bitmap',
            image: preview.image,
            unflipped: null,
            localPath,
            rasterFormat,
          };
        }

        blobUrl = URL.createObjectURL(new Blob([result.value.data], { type: mimeOf(localPath) }));
        this.blobUrls.add(blobUrl);
        imageUrl = blobUrl;
      }

      const image = await loadImageElement(imageUrl, this.signal);
      if (this.signal?.aborted === true || this.disposed?.() === true) {
        throw abortError('Texture loading was cancelled.');
      }
      validateDecodedTexture({ image });
      const limited = resizeTextureImage(image, this.textureMaxDimension);
      if (blobUrl !== null) {
        Cache.remove(`image:${blobUrl}`);
        URL.revokeObjectURL(blobUrl);
        this.blobUrls.delete(blobUrl);
      }
      return { kind: 'image', image: limited.image };
    } catch (error) {
      if (blobUrl !== null && this.blobUrls.has(blobUrl)) {
        Cache.remove(`image:${blobUrl}`);
        URL.revokeObjectURL(blobUrl);
        this.blobUrls.delete(blobUrl);
      }
      throw error;
    }
  }

  load(url, onLoad, onProgress, onError) {
    const resolvedUrl = this.manager.resolveURL(url);
    const localPath = isLocalPath(resolvedUrl) ? decodeLocalPath(resolvedUrl) : null;
    const pathFormat = localPath === null ? null : textureFormatFromPath(localPath);
    const localFormat = SPECIALIZED_TEXTURE_FORMATS.has(pathFormat) ? pathFormat : null;
    // TGA/EXR/HDR decode to raw pixel data; the uploader only takes the
    // DataTexture path for those, so the placeholder must be one from the start.
    const texture = localFormat === null
      ? new Texture()
      : new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat, UnsignedByteType);
    texture.name = url;

    const key = localPath ?? resolvedUrl;
    if (!this.requestedKeys.has(key)) {
      this.requestedKeys.add(key);
      if (this.requestedKeys.size > MAX_TEXTURE_COUNT) {
        const error = new Error('The model exceeds the preview texture count limit.');
        error.code = 'resource-limit';
        this.budget.fail(error);
        onError?.(error);
        return texture;
      }
    }
    let entry = this.cache.get(key);
    if (entry === undefined) {
      entry = this.enqueuePrepare(resolvedUrl, localPath, localFormat);
      this.cache.set(key, entry);
      entry.catch(() => {
        if (this.cache.get(key) === entry) this.cache.delete(key);
      });
    }

    const task = (async () => {
      try {
        const descriptor = await entry;
        if (this.signal?.aborted === true || this.disposed?.() === true) return;

        if (descriptor.kind === 'data') {
          adoptTexture(texture, descriptor.texture);
        } else if (descriptor.kind === 'bitmap') {
          let image = descriptor.image;
          if (texture.flipY === false) {
            if (descriptor.unflipped === null) {
              descriptor.unflipped = (async () => {
                const result = await readWithBasenameFallback(
                  this.readFile,
                  descriptor.localPath,
                );
                if (result === undefined || result.ok !== true) {
                  throw new Error(result?.error?.message ?? 'The texture source is unavailable.');
                }
                const preview = await decodeRasterPreview(
                  descriptor.rasterFormat,
                  result.value.data,
                  {
                    signal: this.signal,
                    imageOrientation: 'none',
                    premultiplyAlpha: 'none',
                    colorSpaceConversion: 'none',
                  },
                );
                if (this.signal?.aborted === true || this.disposed?.() === true) {
                  preview.image.close?.();
                  throw abortError('Texture loading was cancelled.');
                }
                const limited = resizeTextureImage(preview.image, this.textureMaxDimension);
                if (limited.resized) {
                  preview.image.close?.();
                  preview.image = limited.image;
                }
                return preview.image;
              })();
            }
            image = await descriptor.unflipped;
            if (this.signal?.aborted === true || this.disposed?.() === true) return;
          }
          texture.image = image;
          texture.flipY = false;
          texture.needsUpdate = true;
        } else {
          texture.image = descriptor.image;
          texture.needsUpdate = true;
        }
        const decodedBytes = descriptor.texture?.image?.data?.byteLength
          ?? (descriptor.image?.width ?? 0) * (descriptor.image?.height ?? 0) * 4;
        if (!this.decodedKeys.has(key)) {
          this.decodedKeys.add(key);
          this.budget.decodedBytes += decodedBytes;
          if (this.budget.decodedBytes > this.budget.limit) {
            const error = new Error('The decoded texture bytes exceed the preview total budget.');
            error.code = 'resource-limit';
            this.budget.fail(error);
            throw error;
          }
        }
        onLoad?.(texture);
      } catch (error) {
        if (error?.code === 'resource-limit') throw error;
        if (this.signal?.aborted !== true && this.disposed?.() !== true) {
          if (!this.warned.has(key)) {
            this.warned.add(key);
            this.onWarn?.(`[dsh-3d-viewer] Could not load texture "${url}": ${String(error)}`);
          }
          if (localFormat !== null) {
            texture.image = { data: new Uint8Array([255, 255, 255, 255]), width: 1, height: 1 };
            texture.needsUpdate = true;
          } else {
            try {
              texture.image = await loadImageElement(WHITE_PIXEL, this.signal);
              texture.needsUpdate = true;
            } catch {
              // Keep the empty placeholder when even the fallback cannot decode.
            }
          }
          onLoad?.(texture);
          onError?.(error);
        }
      } finally {
        for (const listener of this.listeners) {
          try {
            listener(texture);
          } catch {
            // A render request must never break texture loading.
          }
        }
      }
    })();

    this.pending.add(task);
    task.then(
      () => this.pending.delete(task),
      () => this.pending.delete(task),
    );
    return texture;
  }

  disposeCache() {
    while (this.prepareQueue.length > 0) {
      this.prepareQueue.shift().reject(abortError('Texture loading was cancelled.'));
    }
    for (const entry of this.cache.values()) {
      entry.then((descriptor) => {
        if (descriptor?.kind === 'data') descriptor.texture.dispose();
        else if (descriptor?.kind === 'bitmap') {
          descriptor.image.close?.();
          if (descriptor.unflipped !== null) {
            Promise.resolve(descriptor.unflipped).then(
              (image) => image?.close?.(),
              () => {},
            );
          }
        }
      }, () => {});
    }
    this.cache.clear();
    this.warned.clear();
  }
}
