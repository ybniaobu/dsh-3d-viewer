import {
  DataTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RGBAFormat,
  RGFormat,
  UnsignedByteType,
} from 'three';
import {
  MAX_TEXTURE_BYTES,
  assertTextureDimensions,
  autoTextureWorkerCount,
} from '../limits.js';
import { assertTextureHeaderDimensions } from '../texture-header.js';
import { asyncChunk } from '../chunk-require.js';

const WORKER_CHUNK = './client.textures.worker.js';
const MAX_WORKER_COUNT = 4;
const SHARED_STATE_KEY = Symbol.for('dsh3d.texture-worker-pool.v1');
const TEXTURE_CHANNELS = new Map([
  [RGBAFormat, 4],
  [RGFormat, 2],
  [RedFormat, 1],
]);
const TEXTURE_TYPES = new Map([
  [FloatType, { bytes: 4, ArrayType: Float32Array }],
  [HalfFloatType, { bytes: 2, ArrayType: Uint16Array }],
  [UnsignedByteType, { bytes: 1, ArrayType: Uint8Array }],
]);

/**
 * The host and each lazy format bundle contain their own copy of this module.
 * Keep the pool on a symbol so all copies still share the same workers.
 *
 * @returns {{ workerPoolPromise: Promise<any[]> | null, workerPool: any[], workerIndex: number, nextRequestId: number, pendingRequests: Map<number, any> }} Shared pool state.
 */
function getSharedState() {
  let state = globalThis[SHARED_STATE_KEY];
  if (state === undefined) {
    state = {
      workerPoolPromise: null,
      workerPool: [],
      workerIndex: 0,
      nextRequestId: 0,
      pendingRequests: new Map(),
    };
    Object.defineProperty(globalThis, SHARED_STATE_KEY, {
      value: state,
      configurable: true,
    });
  }
  return state;
}

const state = getSharedState();

/**
 * Keep one worker on low-memory or low-core devices; two workers otherwise.
 * deviceMemory is only available in some Chromium browsers, so hardware
 * concurrency is the fallback signal.
 *
 * @param {{ hardwareConcurrency?: number, deviceMemory?: number }} [navigatorLike] Navigator-like capability source.
 * @returns {1 | 2} Worker count.
 */
export function textureWorkerCount(navigatorLike = globalThis.navigator) {
  return autoTextureWorkerCount(navigatorLike);
}

/**
 * Limit the shared texture worker pool for subsequent decodes. Zero restores
 * automatic device selection.
 *
 * @param {number} count Requested worker count.
 * @returns {void}
 */
export function configureTextureWorkerCount(count) {
  const value = Number(count);
  state.workerLimit = Number.isInteger(value) && value > 0
    ? Math.min(value, MAX_WORKER_COUNT)
    : 0;
}

/**
 * @param {unknown} cause Worker startup failure.
 * @returns {Error} Error tagged so the caller can fall back to main-thread decode.
 */
function workerUnavailable(cause) {
  const error = new Error('The texture worker is unavailable.');
  error.code = 'worker-unavailable';
  error.cause = cause;
  return error;
}

/**
 * @returns {Error} Cancellation error.
 */
function abortError() {
  const error = new Error('Texture decoding was cancelled.');
  error.name = 'AbortError';
  error.code = 'abort';
  return error;
}

/**
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @returns {ArrayBuffer} Transferable copy.
 */
function copyBuffer(data) {
  if (data instanceof ArrayBuffer) return data.slice(0);
  if (ArrayBuffer.isView(data)) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  }
  throw new Error('The texture bytes are not an ArrayBuffer or typed array.');
}

/**
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @returns {ArrayBuffer} Buffer that can be transferred without copying.
 */
function ownedBuffer(data) {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)
    && data.byteOffset === 0
    && data.byteLength === data.buffer.byteLength) {
    return data.buffer;
  }
  return copyBuffer(data);
}

/**
 * @param {{ entry: object, onAbort: () => void } | undefined} request Pending request.
 * @returns {void}
 */
function cleanupRequest(request) {
  if (request === undefined) return;
  request.signal?.removeEventListener('abort', request.onAbort);
}

/**
 * @param {{ worker: Worker, url: string, pending: Set<number> }} entry Worker entry.
 * @returns {void}
 */
function releaseWorker(entry) {
  entry.worker.terminate();
  if (entry.url !== '') {
    URL.revokeObjectURL(entry.url);
    entry.url = '';
  }
  const index = state.workerPool.indexOf(entry);
  if (index !== -1) state.workerPool.splice(index, 1);
  state.workerIndex = 0;
  if (state.workerPool.length === 0) state.workerPoolPromise = null;
}

/**
 * @param {{ worker: Worker, url: string, pending: Set<number> }} entry Worker entry.
 * @param {Error} error Failure to deliver to its pending requests.
 * @returns {void}
 */
function rejectEntryRequests(entry, error) {
  for (const id of entry.pending) {
    const request = state.pendingRequests.get(id);
    state.pendingRequests.delete(id);
    cleanupRequest(request);
    request?.reject(error);
  }
  entry.pending.clear();
}

/**
 * @param {{ worker: Worker, url: string, pending: Set<number> }} entry Worker entry.
 * @param {MessageEvent} event Worker response.
 * @returns {void}
 */
function settleRequest(entry, event) {
  if (entry.url !== '') {
    URL.revokeObjectURL(entry.url);
    entry.url = '';
  }
  const id = event.data?.id;
  const request = state.pendingRequests.get(id);
  if (request === undefined) return;
  state.pendingRequests.delete(id);
  entry.pending.delete(id);
  cleanupRequest(request);
  if (event.data.ok === true) {
    request.resolve(event.data);
  } else {
    request.reject(new Error(event.data.error ?? 'The texture worker failed.'));
  }
}

/**
 * Drop one broken worker and fail only the requests assigned to it. The other
 * worker can continue; when the last worker is gone the next decode starts a
 * fresh pool.
 *
 * @param {{ worker: Worker, url: string, pending: Set<number> }} entry Worker entry.
 * @param {ErrorEvent} event Worker failure.
 * @returns {void}
 */
function failWorker(entry, event) {
  const error = workerUnavailable(new Error(event.message || 'The texture worker failed.'));
  entry.rejectReady?.(error);
  rejectEntryRequests(entry, error);
  releaseWorker(entry);
}

/**
 * @param {number} id Request id.
 * @returns {void}
 */
function cancelRequest(id) {
  const request = state.pendingRequests.get(id);
  if (request === undefined) return;
  state.pendingRequests.delete(id);
  request.entry.pending.delete(id);
  cleanupRequest(request);
  request.reject(abortError());
  if (request.entry.pending.size === 0) releaseWorker(request.entry);
}

/**
 * Start one Blob worker from a source string.
 *
 * @param {string} source Compiled worker source.
 * @returns {{ worker: Worker, url: string, pending: Set<number> }} Worker entry.
 */
function createWorker(source) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  let resolveReady;
  let rejectReady;
  const readyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const entry = {
    worker,
    url,
    pending: new Set(),
    ready: false,
    readyPromise,
    rejectReady,
  };
  worker.onmessage = (event) => {
    if (event.data?.ready === true) {
      if (!entry.ready) {
        entry.ready = true;
        resolveReady();
      }
      return;
    }
    settleRequest(entry, event);
  };
  worker.onerror = (event) => failWorker(entry, event);
  worker.onmessageerror = (event) => failWorker(entry, event);
  return entry;
}

/**
 * Load the worker-source chunk once and start a small pair of workers. Two
 * copies keep independent EXR/HDR sidecars parallel without retaining a large
 * pool for the common single-texture case.
 *
 * @returns {Promise<Array<{ worker: Worker, url: string, pending: Set<number> }>>} Worker pool.
 */
function desiredWorkerCount() {
  return state.workerLimit > 0 ? state.workerLimit : textureWorkerCount();
}

async function createWorkers(workerSource, count) {
  const created = [];
  try {
    for (let index = 0; index < count; index += 1) {
      created.push(createWorker(workerSource));
    }
    await Promise.all(created.map((entry) => entry.readyPromise));
    return created;
  } catch (error) {
    for (const entry of created) {
      entry.worker.terminate();
      URL.revokeObjectURL(entry.url);
    }
    throw error;
  }
}

async function growWorkerPool(desired) {
  if (state.growPromise !== null && state.growPromise !== undefined) return state.growPromise;
  state.growPromise = (async () => {
    if (typeof Worker !== 'function') throw new Error('Workers are unavailable.');
    const module = await asyncChunk(WORKER_CHUNK);
    if (typeof module.workerSource !== 'string') {
      throw new Error('The texture worker chunk is unavailable.');
    }
    const extra = await createWorkers(module.workerSource, Math.max(0, desired - state.workerPool.length));
    state.workerPool.push(...extra);
    state.workerIndex = 0;
    return state.workerPool;
  })().catch((error) => {
    throw workerUnavailable(error);
  }).finally(() => {
    state.growPromise = null;
  });
  return state.growPromise;
}

function ensureWorkerPool() {
  if (state.workerPoolPromise === null) {
    state.workerPoolPromise = (async () => {
      if (typeof Worker !== 'function') throw new Error('Workers are unavailable.');
      const module = await asyncChunk(WORKER_CHUNK);
      if (typeof module.workerSource !== 'string') {
        throw new Error('The texture worker chunk is unavailable.');
      }
      const created = await createWorkers(module.workerSource, desiredWorkerCount());
      state.workerPool = created;
      state.workerIndex = 0;
      return state.workerPool;
    })().catch((error) => {
      state.workerPoolPromise = null;
      state.workerPool = [];
      throw workerUnavailable(error);
    });
  }
  return (async () => {
    await state.workerPoolPromise;
    const desired = desiredWorkerCount();
    if (state.workerPool.length < desired) await growWorkerPool(desired);
    if (state.workerPool.length === 0) throw workerUnavailable(new Error('No texture workers are available.'));
    return state.workerPool.slice(0, desired);
  })();
}

/**
 * @param {'exr' | 'hdr' | 'tga'} format Source format.
 * @param {object} payload Worker response.
 * @returns {DataTexture} Decoded texture.
 */
function textureFromPayload(format, payload) {
  assertTextureDimensions(payload.width, payload.height);
  const textureFormat = payload.format ?? RGBAFormat;
  const isTga = format === 'tga';
  const textureType = payload.type ?? (isTga ? UnsignedByteType : HalfFloatType);
  const channels = TEXTURE_CHANNELS.get(textureFormat) ?? 0;
  const type = TEXTURE_TYPES.get(textureType);
  if (channels === 0 || type === undefined) {
    throw new Error('The texture worker returned an unsupported texture format.');
  }
  const expectedBytes = payload.width * payload.height * channels * type.bytes;
  if (!(payload.data instanceof ArrayBuffer) || payload.data.byteLength !== expectedBytes) {
    throw new Error('The texture worker returned an invalid pixel buffer.');
  }
  if (expectedBytes > MAX_TEXTURE_BYTES) {
    throw new Error('The decoded texture exceeds the preview byte limit.');
  }

  const texture = new DataTexture(
    new type.ArrayType(payload.data),
    payload.width,
    payload.height,
    textureFormat,
    textureType,
  );
  texture.colorSpace = payload.colorSpace ?? NoColorSpace;
  texture.flipY = payload.flipY ?? (isTga || format === 'hdr');
  texture.generateMipmaps = payload.generateMipmaps ?? isTga;
  texture.minFilter = payload.minFilter ?? (isTga ? LinearMipmapLinearFilter : LinearFilter);
  texture.magFilter = payload.magFilter ?? LinearFilter;
  texture.unpackAlignment = payload.unpackAlignment ?? 1;
  texture.userData.dsh3dHdr = !isTga;
  if (format === 'exr') texture.userData.dsh3dSourceBottomUp = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Decode EXR/HDR/TGA through the shared worker pair. Requests are distributed
 * round-robin; each worker serializes its own queue. The fallback is called only
 * when workers are unavailable, not for a decoder error or cancellation.
 *
 * @param {'tga' | 'exr' | 'hdr'} format Texture format.
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @param {(format: 'tga' | 'exr' | 'hdr', data: Uint8Array | ArrayBuffer) => Promise<import('three').Texture>} fallback Main-thread decoder.
 * @param {{ signal?: AbortSignal, transfer?: boolean }} [options] Cancellation and ownership.
 * @returns {Promise<import('three').Texture>} Decoded texture.
 */
export async function decodeTextureInWorker(format, data, fallback, options = {}) {
  const { signal, transfer = false } = options;
  if (signal?.aborted === true) throw abortError();
  if (format === 'exr' || format === 'hdr' || format === 'tga') {
    assertTextureHeaderDimensions(format, data);
  }
  if (format !== 'exr' && format !== 'hdr' && format !== 'tga') {
    return fallback(format, data);
  }

  let transferred = false;
  try {
    const pool = await ensureWorkerPool();
    if (signal?.aborted === true) throw abortError();
    if (pool.length === 0) throw workerUnavailable(new Error('No texture workers are available.'));
    const entry = pool[state.workerIndex % pool.length];
    state.workerIndex = (state.workerIndex + 1) % pool.length;
    const id = (state.nextRequestId += 1);
    const buffer = transfer ? ownedBuffer(data) : copyBuffer(data);
    const payload = await new Promise((resolve, reject) => {
      const request = { resolve, reject, entry, signal, onAbort: null };
      request.onAbort = () => cancelRequest(id);
      state.pendingRequests.set(id, request);
      entry.pending.add(id);
      signal?.addEventListener('abort', request.onAbort, { once: true });
      if (signal?.aborted === true) {
        request.onAbort();
        return;
      }
      try {
        entry.worker.postMessage({ id, format, bytes: buffer }, [buffer]);
        transferred = transfer && data.byteLength === 0;
      } catch (error) {
        state.pendingRequests.delete(id);
        entry.pending.delete(id);
        cleanupRequest(request);
        reject(workerUnavailable(error));
      }
    });
    return textureFromPayload(format, payload);
  } catch (error) {
    if (error?.code === 'abort' || signal?.aborted === true) {
      throw error?.code === 'abort' ? error : abortError();
    }
    if (error?.code !== 'worker-unavailable') throw error;
    // A transferred buffer is detached and cannot be decoded on the main
    // thread. Only previews (which copy) take the fallback path.
    if (transferred) throw error;
    return fallback(format, data);
  }
}
