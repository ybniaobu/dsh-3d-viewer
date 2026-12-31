import { Box3, Cache, ImageBitmapLoader, LoadingManager, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DECODER_ROUTE } from '../../../config/plugin-options.js';
import {
  abortError,
  decodeLocalPath,
  decodeText,
  isInlineAssetUrl,
  isLocalPath,
  mimeOf,
  toArrayBuffer,
  toBytes,
  warn,
} from '../../core/bytes.js';
import { createChunkLoader } from '../../core/chunk-require.js';
import { disposeObject } from '../../core/model.js';
import {
  MAX_GLTF_URI_REFS,
  MAX_MODEL_BYTES,
  MAX_TEXTURE_BYTES,
  MAX_TOTAL_EXTERNAL_BYTES,
} from '../../core/limits.js';
import {
  assertTextureHeaderDimensions,
} from '../../core/texture-header.js';
import { textureFormatFromPath } from '../../core/texture-formats.js';
import { WHITE_PIXEL, inlineAssetOrPlaceholder } from '../workspace/read.js';

/**
 * Extract the JSON chunk of a binary GLB container.
 *
 * @param {Uint8Array} bytes Complete GLB bytes.
 * @returns {string | null} JSON text, or null when the container has no JSON chunk.
 */
function jsonChunkOfGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > bytes.byteLength) break;
    if (type === 0x4e4f534a) {
      return decodeText(bytes.subarray(start, start + length)).replace(/\0+$/u, '').trim();
    }
    offset = start + length;
  }
  return null;
}

const IMAGE_URI = /\.(?:avif|bmp|dds|exr|gif|hdr|jpe?g|ktx2|png|tga|webp)(?:[?#]|$)/iu;

/** Decoder chunks are fetched only when a document names a compression extension. */
const loadDecoderChunk = createChunkLoader();

const DECODER_FILES = Object.freeze({
  dracoWrapper: 'draco/gltf/draco_wasm_wrapper.js',
  dracoWasm: 'draco/gltf/draco_decoder.wasm',
});

/**
 * Package version, injected by `scripts/build.mjs` so an upgrade changes the
 * decoder URL. The `typeof` guard keeps an unbuilt Node import from throwing.
 */
const VERSION = typeof __DSH3D_VIEWER_VERSION__ === 'string' ? __DSH3D_VIEWER_VERSION__ : 'dev';

/**
 * Build the same-origin URL the Host serves one packaged decoder file from.
 *
 * @param {string} file File name relative to the decoder route.
 * @returns {string} Absolute URL.
 */
function decoderUrl(file) {
  const origin = globalThis.location?.origin ?? 'http://localhost';
  const url = new URL(`${DECODER_ROUTE}/${file}`, origin);
  url.searchParams.set('v', VERSION);
  return url.href;
}

/**
 * Create the DRACOLoader used by one glTF load.
 *
 * The Host serves the exact JS wrapper and WASM pair for glTF, so the loader
 * uses explicit URLs instead of the paths bundled beside Three.js's source.
 *
 * @returns {Promise<import('three/addons/loaders/DRACOLoader.js').DRACOLoader>} A new loader.
 */
async function createDracoLoader() {
  const { DRACOLoader } = await loadDecoderChunk('./client.decoders.draco.js');
  if (typeof DRACOLoader !== 'function') {
    throw new Error('The glTF Draco decoder chunk did not export DRACOLoader.');
  }
  const draco = new DRACOLoader();
  draco.setDecoderPath({
    js: decoderUrl(DECODER_FILES.dracoWrapper),
    wasm: decoderUrl(DECODER_FILES.dracoWasm),
  });
  // Two workers keep multi-primitive models moving without reserving one
  // decoder instance per CPU core.
  draco.setWorkerLimit(2);
  return draco;
}

/**
 * Load the Meshopt decoder. Its WASM is embedded in the chunk.
 *
 * @returns {Promise<typeof import('three/addons/libs/meshopt_decoder.module.js').MeshoptDecoder>} Ready decoder.
 */
async function loadMeshoptDecoder() {
  const { MeshoptDecoder } = await loadDecoderChunk('./client.decoders.meshopt.js');
  if (MeshoptDecoder === null
    || typeof MeshoptDecoder !== 'object'
    || typeof MeshoptDecoder.ready?.then !== 'function') {
    throw new Error('The glTF Meshopt decoder chunk did not export MeshoptDecoder.');
  }
  await MeshoptDecoder.ready;
  return MeshoptDecoder;
}

/**
 * Find the compression extensions a glTF JSON text mentions.
 *
 * A substring match is enough: an accidental mention only fetches a decoder
 * that is never used, while a missed extension would break a compressed file.
 * GLTFLoader stays the single JSON parser.
 *
 * @param {string | null} text glTF JSON text.
 * @returns {{ draco: boolean, meshopt: boolean }} Decoder kinds needed.
 */
function gltfCompressionOf(text) {
  if (typeof text !== 'string') return { draco: false, meshopt: false };
  return {
    draco: text.includes('KHR_draco_mesh_compression'),
    meshopt: text.includes('EXT_meshopt_compression')
      || text.includes('KHR_meshopt_compression'),
  };
}

/**
 * @param {number} code UTF-16 code unit.
 * @returns {boolean} Whether it is JSON whitespace.
 */
function isJsonWhitespace(code) {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

/**
 * Find the end of a JSON string without decoding it.
 *
 * @param {string} text JSON text.
 * @param {number} start Index of the opening quote.
 * @returns {{ start: number, end: number, next: number, raw: string } | null} Span and raw contents.
 */
function scanJsonString(text, start) {
  if (text.charCodeAt(start) !== 0x22) return null;
  let cursor = start + 1;
  for (;;) {
    const quote = text.indexOf('"', cursor);
    if (quote === -1) return null;
    let backslashes = 0;
    for (let index = quote - 1; index > start && text.charCodeAt(index) === 0x5c; index -= 1) {
      backslashes += 1;
    }
    if ((backslashes & 1) === 0) {
      return {
        start,
        end: quote,
        next: quote + 1,
        raw: text.slice(start + 1, quote),
      };
    }
    cursor = quote + 1;
  }
}

/**
 * Decode one JSON string literal.
 *
 * @param {string} text JSON text.
 * @param {number} start Index of the opening quote.
 * @returns {{ value: string, end: number } | null} Decoded string and the index after the closing quote.
 */
function readJsonString(text, start) {
  const scan = scanJsonString(text, start);
  if (scan === null) return null;
  try {
    return { value: JSON.parse(text.slice(scan.start, scan.next)), end: scan.next };
  } catch {
    return null;
  }
}

/**
 * Extract the JSON text of a `.gltf` document or GLB JSON chunk without
 * parsing it. GLTFLoader remains the single JSON parser.
 *
 * @param {Uint8Array | ArrayBuffer | string} data Complete glTF/GLB bytes.
 * @returns {{ text: string | null, binary: boolean }} JSON text and container kind.
 */
function gltfJsonSource(data) {
  if (typeof data === 'string') {
    return { text: data.replace(/^\uFEFF/u, ''), binary: false };
  }
  const bytes = toBytes(data);
  if (bytes.byteLength >= 12
    && bytes[0] === 0x67
    && bytes[1] === 0x6c
    && bytes[2] === 0x54
    && bytes[3] === 0x46) {
    return { text: jsonChunkOfGlb(bytes), binary: true };
  }
  return { text: decodeText(bytes).replace(/^\uFEFF/u, ''), binary: false };
}

/**
 * Scan JSON text for local `uri` string values without parsing the document.
 * The scan may see custom extension URIs too; they are still valid resources to
 * prefetch and are deduplicated by decoded path.
 *
 * @param {string | null} jsonText glTF JSON text.
 * @param {number} maxEntries Maximum accepted unique local URIs.
 * @returns {Array<{ uri: string, kind: 'buffer' | 'image', aliases: Set<string> }>} Local URIs.
 */
function collectGltfUris(jsonText, maxEntries = MAX_GLTF_URI_REFS) {
  if (typeof jsonText !== 'string') return [];
  const entries = new Map();

  for (let index = jsonText.indexOf('"'); index !== -1; index = jsonText.indexOf('"', index)) {
    const keyScan = scanJsonString(jsonText, index);
    if (keyScan === null) break;
    index = keyScan.next;

    let cursor = index;
    while (isJsonWhitespace(jsonText.charCodeAt(cursor))) cursor += 1;
    if (jsonText.charCodeAt(cursor) !== 0x3a) continue;

    let key = keyScan.raw;
    if (key.includes('\\')) {
      const decoded = readJsonString(jsonText, keyScan.start);
      if (decoded === null) continue;
      key = decoded.value;
    }
    if (key !== 'uri') continue;

    cursor += 1;
    while (isJsonWhitespace(jsonText.charCodeAt(cursor))) cursor += 1;
    const value = readJsonString(jsonText, cursor);
    if (value === null) continue;
    index = value.end;

    const uri = value.value;
    if (!isLocalPath(uri)) continue;

    const path = decodeLocalPath(uri).normalize('NFC');
    const normalizedUri = uri.normalize('NFC');
    const kind = IMAGE_URI.test(path) ? 'image' : 'buffer';
    const current = entries.get(path);
    if (current === undefined) {
      if (entries.size >= maxEntries) {
        throw new Error(`The glTF document has more than ${MAX_GLTF_URI_REFS} external resource references.`);
      }
      entries.set(path, { uri, path, kind, aliases: new Set([uri, normalizedUri, path]) });
    } else {
      if (current.kind === 'buffer' && kind === 'image') current.kind = 'image';
      current.aliases.add(uri);
      current.aliases.add(normalizedUri);
      current.aliases.add(path);
    }
  }
  return [...entries.values()];
}

function createAssets(onDispose) {
  const blobUrls = new Set();
  let disposed = false;
  function releaseBlobUrls() {
    for (const url of blobUrls) {
      Cache.remove(`image:${url}`);
      Cache.remove(`image-bitmap:${url}`);
      URL.revokeObjectURL(url);
    }
    blobUrls.clear();
  }
  return {
    track(url) {
      if (disposed) {
        URL.revokeObjectURL(url);
        return;
      }
      blobUrls.add(url);
    },
    releaseBlobUrls,
    dispose() {
      if (disposed) return;
      disposed = true;
      releaseBlobUrls();
      onDispose?.();
    },
  };
}

/**
 * Cheap predicate used before paying for a whole-scene bounding box.
 *
 * @param {import('three').Object3D} child Scene node.
 * @returns {boolean} Whether the node could be a baked shadow plane.
 */
function isBakedShadowPlaneCandidate(child) {
  if (child.isMesh !== true || child.isSkinnedMesh === true) return false;

  const geometry = child.geometry;
  const position = geometry?.getAttribute?.('position');
  if (position === undefined || position.count > 8) return false;

  const index = geometry.getIndex();
  const triangles = (index === null ? position.count : index.count) / 3;
  if (triangles > 4) return false;

  const material = child.material;
  const materials = Array.isArray(material) ? material : null;
  const transparent = materials === null
    ? material !== null && material !== undefined
      && (material.transparent === true || material.opacity < 1)
    : materials.some((entry) => entry !== null && entry !== undefined
      && (entry.transparent === true || entry.opacity < 1));
  if (!transparent) return false;

  let label = child.name ?? '';
  if (materials === null) {
    if (material?.name) label += ` ${material.name}`;
  } else {
    for (const entry of materials) {
      if (entry?.name) label += ` ${entry.name}`;
    }
  }
  return /plane|shadow|ground|contact|bake/iu.test(label);
}

/**
 * Hide Sketchfab-style baked contact-shadow planes.
 *
 * These are usually a single large quad at the model's ground plane with a
 * transparent material and a baked shadow texture. They are not part of the
 * vehicle/object itself and look like a gray slab when alpha is unavailable or
 * the plane is viewed at an angle.
 *
 * @param {import('three').Object3D} object Parsed glTF scene.
 * @returns {number} Number of hidden meshes.
 */
export function hideBakedShadowPlanes(object) {
  const candidates = [];
  object.traverse((child) => {
    if (isBakedShadowPlaneCandidate(child)) candidates.push(child);
  });
  if (candidates.length === 0) return 0;

  object.updateMatrixWorld(true);
  const modelBox = new Box3().setFromObject(object);
  const modelSize = modelBox.getSize(new Vector3());
  const maxDimension = Math.max(modelSize.x, modelSize.y, modelSize.z);
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) return 0;
  const modelArea = modelSize.x * modelSize.z;
  const childBox = new Box3();
  const childSize = new Vector3();

  let hidden = 0;
  for (const child of candidates) {
    childBox.setFromObject(child);
    childBox.getSize(childSize);
    const thickness = Math.min(childSize.x, childSize.y, childSize.z);
    const horizontalArea = childSize.x * childSize.z;

    if (thickness > maxDimension * 0.001) continue;
    if (childBox.min.y - modelBox.min.y > maxDimension * 0.005) continue;
    if (horizontalArea < modelArea * 0.25) continue;

    child.visible = false;
    child.castShadow = false;
    child.receiveShadow = false;
    hidden += 1;
  }

  return hidden;
}

/**
 * Load a glTF or GLB scene, including external workspace buffers/images and
 * animation clips. The file may be either JSON text or a binary GLB container.
 *
 * @param {Uint8Array | ArrayBuffer | string} data Complete glTF/GLB bytes.
 * @param {{
 *   readWorkspaceFile?: Function,
 *   resourceAddress?: string,
 *   signal?: AbortSignal,
 *   onWarn?: (message: string) => void,
 * }} [options] Workspace reader, document address, cancellation, and diagnostics.
 * @returns {Promise<{ object: import('three').Object3D, assets: object }>} Scene and asset controls.
 */
export async function loadGltfModel(data, options = {}) {
  const onWarn = options.onWarn ?? warn;
  const blobs = new Map();
  const imageBlobs = new Map();
  const assets = createAssets(() => imageBlobs.clear());
  let dracoLoader = null;

  try {
    // The JSON text also tells us which decoder chunks to fetch. It may be
    // unavailable for malformed files; GLTFLoader reports those below.
    let documentSource = null;
    try {
      documentSource = gltfJsonSource(data);
    } catch {
      // Reported by GLTFLoader.
    }
    const compression = gltfCompressionOf(documentSource?.text ?? null);
    let jsonText = null;
    let jsonSource = null;
    if (documentSource !== null
      && typeof options.readWorkspaceFile === 'function'
      && typeof options.resourceAddress === 'string') {
      jsonText = documentSource.text;
      if (!documentSource.binary) jsonSource = documentSource.text;
    }

    if (jsonText !== null) {
      // A document may reference the same buffer or image from several
      // primitives; each unique URI is read exactly once.
      const entries = collectGltfUris(jsonText, MAX_GLTF_URI_REFS);
      let totalExternalBytes = 0;
      let next = 0;
      let stopError = null;
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (options.signal?.aborted === true) controller.abort();
      else options.signal?.addEventListener('abort', onAbort, { once: true });
      const stop = (error) => {
        if (stopError === null) stopError = error;
        controller.abort();
      };
      const workers = Array.from({ length: Math.min(4, entries.length) }, async () => {
        while (stopError === null && next < entries.length) {
          const entry = entries[next];
          next += 1;
          if (controller.signal.aborted) throw abortError();
          try {
            const byteLimit = entry.kind === 'image' ? MAX_TEXTURE_BYTES : MAX_MODEL_BYTES;
            const result = await options.readWorkspaceFile(options.resourceAddress, entry.path, {
              signal: controller.signal,
              maxBytes: byteLimit,
            });
            if (stopError !== null) return;
            if (controller.signal.aborted) throw abortError();
            if (result?.ok === true) {
              if (result.value.data.byteLength > byteLimit) {
                throw new Error(entry.kind === 'image'
                  ? 'The glTF image exceeds the preview byte limit.'
                  : 'The glTF buffer exceeds the preview byte limit.');
              }
              totalExternalBytes += result.value.data.byteLength;
              if (totalExternalBytes > MAX_TOTAL_EXTERNAL_BYTES) {
                const error = new Error('The glTF external bytes exceed the preview total budget.');
                error.code = 'resource-limit';
                stop(error);
                throw error;
              }
              if (entry.kind === 'image') {
                const headerFormat = textureFormatFromPath(entry.path);
                if (headerFormat !== null) {
                  assertTextureHeaderDimensions(headerFormat, result.value.data);
                }
              }
              if (stopError !== null) return;
              if (controller.signal.aborted) throw abortError();
              const sourceBlob = new Blob([result.value.data], {
                type: entry.kind === 'image' ? mimeOf(entry.path) : 'application/octet-stream',
              });
              const blob = URL.createObjectURL(sourceBlob);
              assets.track(blob);
              if (entry.kind === 'image') imageBlobs.set(blob, sourceBlob);
              for (const alias of entry.aliases) blobs.set(alias, blob);
            } else if (entry.kind === 'image') {
              onWarn(`[dsh-3d-viewer] Could not read glTF image "${entry.uri}"; using a white texture.`);
              for (const alias of entry.aliases) blobs.set(alias, WHITE_PIXEL);
            } else {
              onWarn(`[dsh-3d-viewer] Could not read glTF buffer "${entry.uri}".`);
            }
          } catch (error) {
            if (error?.code === 'resource-limit') {
              stop(error);
              throw error;
            }
            if (stopError !== null) return;
            if (controller.signal.aborted) throw abortError();
            if (entry.kind === 'image') {
              onWarn(`[dsh-3d-viewer] Could not read glTF image "${entry.uri}"; using a white texture.`);
              for (const alias of entry.aliases) blobs.set(alias, WHITE_PIXEL);
            } else {
              onWarn(`[dsh-3d-viewer] Could not read glTF buffer "${entry.uri}": ${String(error)}`);
            }
          }
        }
      });
      try {
        const settled = await Promise.allSettled(workers);
        if (stopError !== null) throw stopError;
        const rejected = settled.find((result) => result.status === 'rejected');
        if (rejected !== undefined) throw rejected.reason;
      } finally {
        options.signal?.removeEventListener('abort', onAbort);
      }
    }

    const manager = new LoadingManager();
    manager.setURLModifier((url) => {
      if (isInlineAssetUrl(url)) return url;
      const key = typeof url === 'string' ? url.normalize('NFC') : url;
      const blob = blobs.get(key);
      if (blob !== undefined) return blob;
      // Anything that was not resolved from the workspace or embedded inline
      // must not fall through to a page-relative or remote HTTP request.
      return inlineAssetOrPlaceholder(url);
    });
    if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
      const fallbackLoader = new ImageBitmapLoader(manager);
      manager.addHandler(/\.(?:png|jpe?g|webp|bmp)(?:[?#]|$)/iu, {
        isImageBitmapLoader: true,
        load(url, onLoad, onProgress, onError) {
          const resolved = manager.resolveURL(url);
          const sourceBlob = imageBlobs.get(resolved);
          if (sourceBlob === undefined) {
            fallbackLoader.load(url, onLoad, onProgress, onError);
            return;
          }
          manager.itemStart(resolved);
          createImageBitmap(sourceBlob, {
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          }).then(
            (image) => {
              manager.itemEnd(resolved);
              onLoad(image);
            },
            (error) => {
              manager.itemError(resolved);
              manager.itemEnd(resolved);
              onError(error);
            },
          );
        },
      });
    }

    if (options.signal?.aborted === true) throw abortError();
    const loader = new GLTFLoader(manager);
    if (compression.draco) {
      dracoLoader = await createDracoLoader();
      loader.setDRACOLoader(dracoLoader);
    }
    if (compression.meshopt) {
      loader.setMeshoptDecoder(await loadMeshoptDecoder());
    }
    if (options.signal?.aborted === true) throw abortError();

    const gltf = await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error instanceof Error ? error : new Error(String(error)));
      };

      try {
        loader.parse(jsonSource ?? toArrayBuffer(data), '', (result) => {
          if (settled) return;
          settled = true;
          if (options.signal?.aborted === true) {
            disposeObject(result.scene);
            reject(abortError());
            return;
          }
          resolve(result);
        }, fail);
      } catch (error) {
        fail(error);
      }
    });

    imageBlobs.clear();
    assets.releaseBlobUrls();
    const object = gltf.scene;
    object.animations = Array.isArray(gltf.animations) ? gltf.animations : [];
    hideBakedShadowPlanes(object);
    return { object, assets };
  } catch (error) {
    assets.dispose();
    throw error;
  } finally {
    dracoLoader?.dispose();
  }
}
