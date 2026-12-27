import { LoadingManager } from 'three';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import {
  abortError,
  decodeLocalPath,
  decodeText,
  isLocalPath,
  mimeOf,
  warn,
} from '../../core/bytes.js';
import { disposeObject } from '../../core/model.js';
import {
  MAX_DAE_IMAGE_REFS,
  MAX_TEXTURE_BYTES,
  MAX_TOTAL_EXTERNAL_BYTES,
} from '../../core/limits.js';
import {
  assertTextureHeaderDimensions,
} from '../../core/texture-header.js';
import { textureFormatFromPath } from '../../core/texture-formats.js';
import {
  createWorkspaceAssetLoader,
  inlineAssetOrPlaceholder,
  readWithBasenameFallback,
  WHITE_PIXEL,
} from '../workspace.js';
import { parseFileAddress } from '../address.js';

/**
 * Normalize one COLLADA image reference before lookup or workspace reading.
 *
 * ColladaLoader requests the raw DOM text, while our scanner trims and
 * decodes it. Three also normalizes URL strings to NFC in its LoadingManager.
 * Applying the same normalization to every side of the map avoids silent
 * placeholder textures for padded or decomposed Unicode paths.
 *
 * @param {unknown} value Raw image reference.
 * @returns {string} Trimmed NFC reference.
 */
function normalizeDaeImageReference(value) {
  return String(value).trim().normalize('NFC');
}

/**
 * Split a path into its fixed root and the mutable remainder.
 *
 * @param {string} path Forward-slash path.
 * @returns {{ root: string, rest: string }} Drive, POSIX, or UNC root and remainder.
 */
function splitWorkspacePathRoot(path) {
  const normalized = path.replaceAll('\\', '/');
  const drive = /^[A-Za-z]:\//u.exec(normalized);
  if (drive !== null) {
    return { root: drive[0], rest: normalized.slice(drive[0].length) };
  }
  if (normalized.startsWith('//')) {
    const unc = /^\/\/[^/]+\/[^/]+\//u.exec(normalized);
    if (unc !== null) {
      return { root: unc[0], rest: normalized.slice(unc[0].length) };
    }
  }
  if (normalized.startsWith('/')) return { root: '/', rest: normalized.slice(1) };
  return { root: '', rest: normalized };
}

/**
 * Normalize a COLLADA image reference and resolve it against the document path.
 *
 * @param {string} reference Raw image reference.
 * @param {string | null} documentDirectory Normalized directory of the document.
 * @returns {string | null} Workspace path, or null for non-workspace URLs.
 */
function resolveDaeImagePath(reference, documentDirectory) {
  if (reference === '' || reference.startsWith('#')) return null;

  const normalized = decodeLocalPath(reference);
  if (/^(?:[A-Za-z]:\/|\/)/u.test(normalized)) return normalized;
  if (documentDirectory === null) return normalized;
  const { root, rest } = splitWorkspacePathRoot(`${documentDirectory}${normalized}`);
  const parts = [];
  for (const part of rest.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length > 0) parts.pop();
      else if (root === '') parts.push(part);
      continue;
    }
    parts.push(part);
  }
  return `${root}${parts.join('/')}`;
}

/**
 * Decode the small XML entity set that can appear in an image path.
 *
 * @param {string} value Raw element text.
 * @returns {string} Decoded text.
 */
function decodeXmlText(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/giu, (match, decimal, hexadecimal) => {
    if (decimal !== undefined) {
      const codePoint = Number(decimal);
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
    if (hexadecimal !== undefined) {
      const codePoint = Number.parseInt(hexadecimal, 16);
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
    switch (match.toLowerCase()) {
      case '&amp;': return '&';
      case '&lt;': return '<';
      case '&gt;': return '>';
      case '&quot;': return '"';
      case '&apos;': return '\'';
      default: return match;
    }
  });
}

/**
 * Extract the text content of one COLLADA `init_from` element.
 *
 * The scan is intentionally lighter than a full XML parse, but it still has
 * to honor CDATA and comments so an image reference is not turned into a
 * filename containing XML markup.
 *
 * @param {string} value Raw element content.
 * @returns {string} Decoded image reference.
 */
export function decodeDaeElementText(value) {
  const source = String(value);
  let text = '';
  let offset = 0;
  while (offset < source.length) {
    const cdataStart = source.indexOf('<![CDATA[', offset);
    const commentStart = source.indexOf('<!--', offset);
    const nextMarkup = cdataStart === -1
      ? commentStart
      : commentStart === -1
        ? cdataStart
        : Math.min(cdataStart, commentStart);
    if (nextMarkup === -1) {
      text += decodeXmlText(source.slice(offset));
      break;
    }
    text += decodeXmlText(source.slice(offset, nextMarkup));
    if (nextMarkup === cdataStart) {
      const end = source.indexOf(']]>', cdataStart + 9);
      text += source.slice(cdataStart + 9, end === -1 ? source.length : end);
      offset = end === -1 ? source.length : end + 3;
    } else {
      const end = source.indexOf('-->', commentStart + 4);
      offset = end === -1 ? source.length : end + 3;
    }
  }
  return text.trim();
}

/**
 * Read every local image referenced by a COLLADA document into blob URLs.
 *
 * ColladaLoader's internal TextureLoader bypasses LoadingManager handlers, so
 * routing the references through a URL modifier is the only way to keep
 * workspace textures out of page-relative HTTP requests. A single regex pass
 * discovers references; parsing the XML here as well would duplicate the
 * ColladaLoader parse, so the reference scan intentionally stays textual.
 *
 * @param {string} text COLLADA document text.
 * @param {object} assets Workspace asset loader.
 * @param {{ readWorkspaceFile: Function, resourceAddress: string, signal?: AbortSignal }} options Loader options.
 * @param {(message: string) => void} onWarn Diagnostics.
 * @returns {Promise<Map<string, string>>} Reference-to-URL mapping.
 */
export async function collectDaeImageUrls(text, assets, options, onWarn) {
  // Most DAE files have no external image library. Avoid scanning the complete
  // document just to discover an empty reference set.
  if (!/<(?:[A-Za-z_][\w.-]*:)?init_from\b/iu.test(text)) return new Map();

  const references = new Set();
  for (const match of text.matchAll(
    /<(?:[A-Za-z_][\w.-]*:)?init_from\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?init_from>/giu,
  )) {
    if (references.size >= MAX_DAE_IMAGE_REFS) {
      throw new Error(`The COLLADA document has more than ${MAX_DAE_IMAGE_REFS} image references.`);
    }
    const value = normalizeDaeImageReference(decodeDaeElementText(match[1]));
    if (value) references.add(value);
  }

  const urls = new Map();
  let documentDirectory = null;
  const parsed = parseFileAddress(options.resourceAddress);
  if (parsed !== undefined) {
    const documentPath = parsed.path.replaceAll('\\', '/');
    documentDirectory = documentPath.slice(0, documentPath.lastIndexOf('/') + 1);
  }
  const local = [];
  for (const reference of references) {
    if (!isLocalPath(reference)) continue;
    const path = resolveDaeImagePath(reference, documentDirectory);
    if (path !== null) local.push({ reference, path });
  }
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
  const worker = async () => {
    for (;;) {
      if (stopError !== null) return;
      const index = next;
      next += 1;
      if (index >= local.length) return;

      const { reference, path } = local[index];
      try {
        if (controller.signal.aborted) throw abortError();
        const result = await readWithBasenameFallback(
          (candidate) => {
            if (controller.signal.aborted) throw abortError();
            return options.readWorkspaceFile(options.resourceAddress, candidate, {
              signal: controller.signal,
              maxBytes: MAX_TEXTURE_BYTES,
              // The resolved path is absolute on the document's host. Only the
              // basename fallback is relative to the absolute DAE document.
              ...(candidate === path ? { baseFile: null } : {}),
            });
          },
          path,
        );
        if (stopError !== null) return;
        if (controller.signal.aborted) throw abortError();
        if (result === undefined || result.ok !== true) {
          throw new Error(result?.error?.message ?? 'The image is unavailable.');
        }
        if (result.value.data.byteLength > MAX_TEXTURE_BYTES) {
          throw new Error('The DAE texture exceeds the preview byte limit.');
        }
        totalExternalBytes += result.value.data.byteLength;
        if (totalExternalBytes > MAX_TOTAL_EXTERNAL_BYTES) {
          const error = new Error('The DAE image bytes exceed the preview total budget.');
          error.code = 'resource-limit';
          stop(error);
          throw error;
        }
        const headerFormat = textureFormatFromPath(path);
        if (headerFormat !== null) {
          assertTextureHeaderDimensions(headerFormat, result.value.data);
        }
        if (stopError !== null) return;
        if (controller.signal.aborted) throw abortError();
        const url = URL.createObjectURL(new Blob([result.value.data], { type: mimeOf(path) }));
        assets.trackBlobUrl(url);
        urls.set(reference, url);
      } catch (error) {
        if (error?.code === 'resource-limit') {
          stop(error);
          throw error;
        }
        if (stopError !== null) return;
        if (controller.signal.aborted) throw abortError();
        onWarn(`[dsh-3d-viewer] Could not load DAE texture "${reference}": ${String(error)}`);
        urls.set(reference, WHITE_PIXEL);
      }
    }
  };
  try {
    const settled = await Promise.allSettled(
      Array.from({ length: Math.min(4, local.length) }, worker),
    );
    if (stopError !== null) throw stopError;
    const rejected = settled.find((result) => result.status === 'rejected');
    if (rejected !== undefined) throw rejected.reason;
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
  }
  return urls;
}

/**
 * Wait for ColladaLoader's own ImageLoader/TextureLoader items.
 *
 * The loader starts these outside the workspace asset loader, so its
 * LoadingManager is the only signal that every referenced visual resource is
 * ready. The wait has no artificial timeout: the first frame must not appear
 * with missing textures. Disposal aborts the wait.
 *
 * @param {{ manager: import('three').LoadingManager, notifyTextureLoad: () => void }} assets Workspace assets.
 * @returns {{ wait: (signal?: AbortSignal) => Promise<void> }} Start-gated waiter.
 */
function trackColladaTextures(assets) {
  const manager = assets.manager;
  const previousOnStart = manager.onStart;
  const previousOnLoad = manager.onLoad;
  let started = false;
  let resolveLoad;
  const loaded = new Promise((resolve) => {
    resolveLoad = resolve;
  });

  manager.onStart = (...args) => {
    started = true;
    previousOnStart?.(...args);
  };
  manager.onLoad = (...args) => {
    try {
      previousOnLoad?.(...args);
    } finally {
      assets.notifyTextureLoad();
      resolveLoad();
    }
  };

  return {
    async wait(signal) {
      if (!started || signal?.aborted === true) return;
      let stopWaiting;
      const aborted = new Promise((resolve) => {
        stopWaiting = resolve;
        signal?.addEventListener('abort', resolve, { once: true });
        if (signal?.aborted === true) resolve();
      });
      try {
        await Promise.race([loaded, aborted]);
      } finally {
        signal?.removeEventListener('abort', stopWaiting);
      }
    },
  };
}

/**
 * Parse one complete COLLADA document.
 *
 * @param {Uint8Array | ArrayBuffer | string} data Complete file bytes or text.
 * @returns {import('three').Object3D} The parsed COLLADA scene graph.
 */
export function parseDaeBytes(data) {
  const loader = new ColladaLoader(new LoadingManager());
  loader.manager.setURLModifier((url) => inlineAssetOrPlaceholder(url));
  loader.manager.onError = (url) => {
    warn(`[dsh-3d-viewer] Could not load a referenced DAE resource: ${url}`);
  };
  const result = loader.parse(decodeText(data), '');
  if (result === null || result.scene === undefined) {
    throw new Error('The COLLADA document contains no scene.');
  }
  return result.scene;
}

/**
 * Load a COLLADA scene, resolving external images through the workspace.
 *
 * @param {Uint8Array | ArrayBuffer | string} data COLLADA bytes or text.
 * @param {{
 *   readWorkspaceFile?: Function,
 *   resourceAddress?: string,
 *   signal?: AbortSignal,
 *   onWarn?: (message: string) => void,
 * }} [options] Workspace reader, address, and cancellation.
 * @returns {Promise<{ object: import('three').Object3D, assets: object | null }>} Scene and asset controls.
 */
export async function loadDaeModel(data, options = {}) {
  const onWarn = options.onWarn ?? warn;
  const assets = typeof options.readWorkspaceFile === 'function'
    && typeof options.resourceAddress === 'string'
    ? createWorkspaceAssetLoader({
      readFile: (path) => options.readWorkspaceFile(options.resourceAddress, path, {
        signal: options.signal,
        maxBytes: MAX_TEXTURE_BYTES,
      }),
      signal: options.signal,
      onWarn,
    })
    : null;
  const loader = new ColladaLoader(assets?.manager ?? new LoadingManager());
  if (assets === null) {
    loader.manager.setURLModifier((url) => inlineAssetOrPlaceholder(url));
  }
  loader.manager.onError = (url) => {
    onWarn(`[dsh-3d-viewer] Could not load a referenced DAE resource: ${url}`);
  };
  const textureTracker = assets === null ? null : trackColladaTextures(assets);

  try {
    const text = decodeText(data);
    if (assets !== null) {
      const imageUrls = await collectDaeImageUrls(text, assets, {
        readWorkspaceFile: options.readWorkspaceFile,
        resourceAddress: options.resourceAddress,
        signal: options.signal,
      }, onWarn);
      if (options.signal?.aborted === true) throw abortError();
      assets.manager.setURLModifier((url) => {
        const key = typeof url === 'string'
          ? normalizeDaeImageReference(url)
          : url;
        return imageUrls.get(key) ?? inlineAssetOrPlaceholder(url);
      });
    }

    const result = loader.parse(text, '');
    if (result === null || result.scene === undefined) {
      throw new Error('The COLLADA document contains no scene.');
    }
    // The first frame must include every referenced texture. ColladaLoader
    // starts those loads asynchronously; wait for its manager to finish before
    // handing the scene to the viewer.
    await Promise.all([
      assets?.settle(),
      textureTracker === null ? Promise.resolve() : textureTracker.wait(options.signal),
    ]);
    if (options.signal?.aborted === true) {
      assets?.dispose();
      disposeObject(result.scene);
      throw abortError();
    }
    assets?.releaseBlobUrls();
    return { object: result.scene, assets };
  } catch (error) {
    assets?.dispose();
    throw error;
  }
}
