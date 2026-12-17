import {
  DataTexture,
  ImageLoader,
  Loader,
  LoadingManager,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
} from 'three';
import {
  abortError,
  decodeLocalPath,
  isLocalPath,
  mimeOf,
  toArrayBuffer,
} from '../../core/bytes.js';
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_COUNT,
  assertTextureDimensions,
  totalTextureBudget,
} from '../../core/limits.js';
import { decodeRasterPreview } from '../../core/raster.js';
import { assertTextureHeaderDimensions } from '../../core/texture-header.js';
import { textureFormatFromPath } from '../../core/texture-formats.js';
import { asyncChunk } from '../../core/chunk-require.js';
import { readWithBasenameFallback, WHITE_PIXEL } from './read.js';

/** Shared image decoder; a LoadingManager per texture would be wasteful. */
const IMAGE_LOADER = new ImageLoader(new LoadingManager());

/** Lazily fetched TGA/EXR decoder chunks. */
const textureChunkPromises = new Map();

const MAX_PREPARE_CONCURRENCY = 4;
const LOW_PREPARE_CONCURRENCY = 2;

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
 * @param {string} path Texture path.
 * @returns {'tga' | 'exr' | 'hdr' | null} Specialized decoder, if any.
 */
function textureFormatOf(path) {
  const format = textureFormatFromPath(path);
  return format === 'tga' || format === 'exr' || format === 'hdr' ? format : null;
}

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
  const decoders = { tga: 'decodeTga', exr: 'decodeExr', hdr: 'decodeHdr' };
  const decode = module[decoders[format]];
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
function validateDecodedTexture(texture) {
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

/**
 * Copy a decoded DataTexture's uploadable fields into the placeholder that is
 * already attached to a material.
 *
 * @param {Texture} target Placeholder texture.
 * @param {Texture} source Decoded texture.
 * @returns {void}
 */
function adoptTexture(target, source, disposeSource = true) {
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
  if (disposeSource) source.dispose();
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
 * Load one image URL into a Texture placeholder.
 *
 * @param {Texture} texture Placeholder returned synchronously to Three.js.
 * @param {string} url Image URL.
 * @param {AbortSignal | undefined} signal Cancellation signal.
 * @returns {Promise<void>} Resolves when the image is assigned.
 */
async function loadImage(texture, url, signal) {
  texture.image = await loadImageElement(url, signal);
  texture.needsUpdate = true;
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
    this.onLimit = options.onLimit;
    this.totalSourceBytes = 0;
    this.totalDecodedBytes = 0;
    this.totalTextureBudget = totalTextureBudget();
    this.prepareConcurrency = prepareConcurrency();
    this.activePrepares = 0;
    this.prepareQueue = [];
    this.limitReached = false;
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
   * @param {'tga' | 'exr' | 'hdr' | null} localFormat Specialized decoder.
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
      if (this.signal?.aborted === true || this.disposed?.() === true) {
        job.reject(abortError('Texture loading was cancelled.'));
        continue;
      }
      if (this.limitReached) {
        const error = new Error('Texture loading stopped after exceeding the preview budget.');
        error.code = 'resource-limit';
        job.reject(error);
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
   * @param {'tga' | 'exr' | 'hdr' | null} localFormat Specialized decoder.
   * @returns {Promise<
   *   { kind: 'data', texture: Texture } |
   *   { kind: 'image', image: HTMLImageElement } |
   *   { kind: 'bitmap', image: ImageBitmap, unflipped: Promise<ImageBitmap> | null, localPath: string, rasterFormat: 'png' | 'jpeg' }
   * >} Shared image source.
   */
  async prepare(url, localPath, localFormat) {
    let blobUrl = null;
    try {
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
        this.totalSourceBytes += result.value.data.byteLength;
        if (this.totalSourceBytes > this.totalTextureBudget) {
          const error = new Error('The texture source bytes exceed the preview total budget.');
          error.code = 'resource-limit';
          this.limitReached = true;
          this.onLimit?.(error);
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
          return { kind: 'data', texture: decoded };
        }

        const rasterFormat = textureFormatFromPath(localPath);
        if ((rasterFormat === 'png' || rasterFormat === 'jpeg')
          && typeof createImageBitmap === 'function') {
          const preview = await decodeRasterPreview(rasterFormat, result.value.data, {
            signal: this.signal,
            imageOrientation: 'flipY',
          });
          if (this.signal?.aborted === true || this.disposed?.() === true) {
            preview.image.close?.();
            throw abortError('Texture loading was cancelled.');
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
      return { kind: 'image', image };
    } catch (error) {
      if (blobUrl !== null && this.blobUrls.has(blobUrl)) {
        URL.revokeObjectURL(blobUrl);
        this.blobUrls.delete(blobUrl);
      }
      throw error;
    }
  }

  load(url, onLoad, onProgress, onError) {
    const resolvedUrl = this.manager.resolveURL(url);
    const localPath = isLocalPath(resolvedUrl) ? decodeLocalPath(resolvedUrl) : null;
    const localFormat = localPath === null ? null : textureFormatOf(localPath);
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
        this.onLimit?.(error);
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
          adoptTexture(texture, descriptor.texture, false);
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
                  { signal: this.signal, imageOrientation: 'none' },
                );
                if (this.signal?.aborted === true || this.disposed?.() === true) {
                  preview.image.close?.();
                  throw abortError('Texture loading was cancelled.');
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
          this.totalDecodedBytes += decodedBytes;
          if (this.totalDecodedBytes > this.totalTextureBudget) {
            const error = new Error('The decoded texture bytes exceed the preview total budget.');
            error.code = 'resource-limit';
            this.limitReached = true;
            this.onLimit?.(error);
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
              await loadImage(texture, WHITE_PIXEL, this.signal);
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
