import { ABSOLUTE_PATH, isInlineAssetUrl, toBytes } from '../../core/bytes.js';
import { MAX_MODEL_BYTES, formatBytesLimit } from '../../core/limits.js';

const FILE_ADDRESS_PREFIX = 'dsh-resource://file/';

/**
 * Decode the optional execution-host query parameter before any fragment.
 *
 * @param {string} address Complete resource address.
 * @param {number} suffixStart Index of the first query or fragment marker.
 * @returns {string | undefined} Non-empty execution-host id.
 */
function parseHostQuery(address, suffixStart) {
  if (suffixStart === -1 || address[suffixStart] !== '?') return undefined;
  const hash = address.indexOf('#', suffixStart + 1);
  const query = address.slice(suffixStart + 1, hash === -1 ? undefined : hash);
  for (const part of query.split('&')) {
    if (!part.startsWith('host=')) continue;
    const decoded = decodeURIComponent(part.slice(5));
    return decoded.length > 0 ? decoded : undefined;
  }
  return undefined;
}

/**
 * Parse a DSH session file resource address.
 *
 * @param {unknown} address Resource address.
 * @returns {{ scope: 'session', sessionId: string, path: string, hostId?: string } | undefined} Parsed address.
 */
export function parseFileAddress(address) {
  if (typeof address !== 'string' || !address.startsWith(FILE_ADDRESS_PREFIX)) return undefined;

  try {
    const end = address.search(/[?#]/);
    const [scope, ...rest] = address.slice(FILE_ADDRESS_PREFIX.length, end === -1 ? undefined : end).split('/');
    if (scope !== 'session') return undefined;
    const [id, ...segments] = rest;
    if (id === undefined || id === '' || segments.length === 0) return undefined;
    const hostId = parseHostQuery(address, end);
    return {
      scope: 'session',
      sessionId: decodeURIComponent(id),
      path: segments.map(decodeURIComponent).join('/'),
      ...(hostId === undefined ? {} : { hostId }),
    };
  } catch {
    return undefined;
  }
}

// workspace-files caps a single byte window at 2 MiB. Sidecar files must be
// read in windows because the whole-file path is capped at 32 MiB by DSH.
const READ_CHUNK_BYTES = 2 * 1024 * 1024;
const MAX_FILE_WINDOWS = 4;
const MAX_GLOBAL_WINDOWS = 8;

let activeWindows = 0;
const windowWaiters = [];

/**
 * Acquire one slot in the process-wide window-read pool.
 *
 * A file uses up to four windows in parallel. The global cap keeps four
 * concurrent sidecar files from multiplying into sixteen simultaneous
 * requests.
 *
 * @returns {Promise<void>} Resolves when a window slot is available.
 */
async function acquireWindowSlot() {
  if (activeWindows < MAX_GLOBAL_WINDOWS) {
    activeWindows += 1;
    return;
  }
  await new Promise((resolve) => {
    windowWaiters.push(resolve);
  });
}

/** @returns {void} */
function releaseWindowSlot() {
  const next = windowWaiters.shift();
  if (next === undefined) activeWindows -= 1;
  else next();
}

// 1x1 opaque white PNG, used when a texture exists in the MTL/OBJ but its
// bytes cannot be read. White keeps the material color visible instead of
// turning the whole surface black.
export const WHITE_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==';

/**
 * Keep inline images and replace everything else with a white placeholder.
 *
 * This is used by loaders that have no workspace reader (or by placeholder
 * paths that cannot resolve a local reference): an unresolved model URI must
 * never turn into a page-relative or remote network request.
 *
 * @param {unknown} value Loader URL.
 * @returns {string} Safe URL.
 */
export function inlineAssetOrPlaceholder(value) {
  return isInlineAssetUrl(value) ? value : WHITE_PIXEL;
}

/**
 * Normalize a failed workspace operation into the Remote result shape.
 *
 * @param {unknown} error Failure.
 * @returns {{ ok: false, error: { code?: string, message: string } }} Failure result.
 */
function failure(error) {
  const result = {
    ok: false,
    error: { message: error instanceof Error ? error.message : String(error) },
  };
  if (error !== null && typeof error === 'object' && 'code' in error) {
    result.error.code = error.code;
  }
  return result;
}

/**
 * Convert a Remote byte payload into a Uint8Array view.
 *
 * @param {unknown} value Payload returned by workspaceFiles.readBytes.
 * @returns {Uint8Array | null} Byte view, or null for an invalid payload.
 */
function byteView(value) {
  try {
    return toBytes(value);
  } catch {
    return null;
  }
}

/**
 * Read a sibling workspace file through the DSH workspace-files Remote.
 *
 * @param {object | undefined} remote Client Remote face.
 * @param {string} address Original document resource address.
 * @param {string} path Workspace-relative or absolute target path.
 * @param {{ baseFile?: string | null, maxBytes?: number, signal?: AbortSignal }} [options] Absolute base file for relative resolution, byte limit, and cancellation. Pass `baseFile: null` for an absolute target; relative targets require an absolute base file.
 * @returns {Promise<{ ok: true, value: object } | { ok: false, error: { message: string } }>} Remote result.
 */
export async function readWorkspaceFile(remote, address, path, options = {}) {
  const parsed = parseFileAddress(address);
  if (parsed === undefined) {
    return { ok: false, error: { message: `Not a session file address: ${String(address)}` } };
  }

  const workspaceFiles = remote?.workspaceFiles;
  if (workspaceFiles === undefined || typeof workspaceFiles.readBytes !== 'function') {
    return { ok: false, error: { message: 'The workspaceFiles Remote is unavailable.' } };
  }

  const normalizedPath = path.replaceAll('\\', '/');
  const baseFile = options.baseFile === null
    ? ''
    : typeof options.baseFile === 'string' && options.baseFile !== ''
      ? options.baseFile
      : parsed.path;
  // DSH 0.4 resolves a relative target only from an absolute base file. An
  // absolute target must be read without baseFile, otherwise it is rejected.
  const relativeTarget = ABSOLUTE_PATH.test(normalizedPath) === false;
  let requestBase = '';
  if (relativeTarget) {
    if (baseFile === '' || ABSOLUTE_PATH.test(baseFile.replaceAll('\\', '/')) === false) {
      return failure(new Error(`A relative workspace asset requires an absolute base file: ${normalizedPath}`));
    }
    requestBase = baseFile;
  }
  const maxBytes = Number.isSafeInteger(options.maxBytes) && options.maxBytes >= 0
    ? options.maxBytes
    : MAX_MODEL_BYTES;
  const requestFor = (offset, length) => {
    const request = { range: { offset, length } };
    if (requestBase !== '') request.baseFile = requestBase;
    return request;
  };
  const location = parsed.hostId === undefined
    ? { path: normalizedPath }
    : { path: normalizedPath, hostId: parsed.hostId };
  const readWindow = async (offset, length) => {
    await acquireWindowSlot();
    try {
      return await workspaceFiles.readBytes(
        parsed.sessionId,
        location,
        requestFor(offset, length),
        options.signal,
      );
    } finally {
      releaseWindowSlot();
    }
  };

  try {
    const first = await readWindow(0, READ_CHUNK_BYTES);
    if (first?.ok !== true) return first ?? failure(new Error('The workspace returned no byte window.'));

    const firstValue = first.value;
    const firstData = byteView(firstValue?.data);
    if (firstData === null) return failure(new Error('The workspace returned no byte window.'));
    if (firstValue?.offset !== undefined && firstValue.offset !== 0) {
      return failure(new Error('The workspace returned a byte window at the wrong offset.'));
    }

    const declaredBytes = Number.isSafeInteger(firstValue?.bytes) && firstValue.bytes >= 0
      ? firstValue.bytes
      : undefined;
    if (declaredBytes !== undefined && declaredBytes > maxBytes) {
      return failure(new Error(
        `The workspace asset is ${formatBytesLimit(declaredBytes)}; the preview limit is ${formatBytesLimit(maxBytes)}.`,
      ));
    }
    if (firstData.byteLength > maxBytes) {
      return failure(new Error(
        `The workspace asset exceeds the ${formatBytesLimit(maxBytes)} preview limit.`,
      ));
    }
    if (firstValue?.eof === true) {
      if (declaredBytes !== undefined && firstData.byteLength !== declaredBytes) {
        return failure(new Error('The workspace returned a short byte window.'));
      }
      return {
        ...first,
        value: { ...firstValue, data: firstData, offset: 0, eof: true },
      };
    }
    if (firstData.byteLength === 0) {
      return failure(new Error('The workspace returned an empty byte window.'));
    }

    if (declaredBytes !== undefined) {
      if (firstData.byteLength > declaredBytes) {
        return failure(new Error('The workspace returned an oversized byte window.'));
      }
      if (firstData.byteLength === declaredBytes) {
        return {
          ...first,
          value: {
            ...firstValue,
            data: firstData,
            bytes: declaredBytes,
            offset: 0,
            eof: true,
          },
        };
      }

      const output = new Uint8Array(declaredBytes);
      output.set(firstData, 0);
      const ranges = [];
      for (let offset = firstData.byteLength; offset < declaredBytes; offset += READ_CHUNK_BYTES) {
        ranges.push({
          offset,
          length: Math.min(READ_CHUNK_BYTES, declaredBytes - offset),
        });
      }

      let version = firstValue?.version;
      let error = null;
      let next = 0;
      const worker = async () => {
        while (error === null) {
          const index = next;
          next += 1;
          if (index >= ranges.length) return;
          const range = ranges[index];
          let result;
          try {
            result = await readWindow(range.offset, range.length);
          } catch (cause) {
            if (error === null) error = failure(cause);
            return;
          }
          if (error !== null) return;
          if (result?.ok !== true) {
            error = result ?? failure(new Error('The workspace returned no byte window.'));
            return;
          }

          const value = result.value;
          if (!Number.isSafeInteger(value?.offset) || value.offset !== range.offset) {
            error = failure(new Error('The workspace returned a byte window at the wrong offset.'));
            return;
          }
          if (version === undefined) version = value.version;
          else if (value.version !== undefined && value.version !== version) {
            error = failure(new Error('The file changed while it was being read.'));
            return;
          }
          if (value.bytes !== undefined && value.bytes !== declaredBytes) {
            error = failure(new Error('The file changed while it was being read.'));
            return;
          }
          const data = byteView(value.data);
          if (data === null) {
            error = failure(new Error('The workspace returned no byte window.'));
            return;
          }
          if (data.byteLength !== range.length) {
            error = failure(new Error('The workspace returned a short byte window.'));
            return;
          }
          output.set(data, range.offset);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(MAX_FILE_WINDOWS, ranges.length) }, () => worker()),
      );
      if (error !== null) return error;
      return {
        ...first,
        value: {
          ...firstValue,
          ...(version === undefined ? {} : { version }),
          data: output,
          bytes: declaredBytes,
          offset: 0,
          eof: true,
        },
      };
    }

    // A backend that omits the total size has to be read sequentially because
    // there is no fixed end offset to preallocate or split into ranges.
    const parts = [firstData];
    let offset = firstData.byteLength;
    let version = firstValue?.version;
    for (;;) {
      const result = await readWindow(offset, READ_CHUNK_BYTES);
      if (result?.ok !== true) return result ?? failure(new Error('The workspace returned no byte window.'));

      const value = result.value;
      if (!Number.isSafeInteger(value?.offset) || value.offset !== offset) {
        return failure(new Error('The workspace returned a byte window at the wrong offset.'));
      }
      if (version === undefined) version = value.version;
      else if (value.version !== undefined && value.version !== version) {
        return failure(new Error('The file changed while it was being read.'));
      }
      const data = byteView(value.data);
      if (data === null) return failure(new Error('The workspace returned no byte window.'));
      if (data.byteLength === 0) {
        return failure(new Error('The workspace returned an empty byte window.'));
      }
      offset += data.byteLength;
      if (offset > maxBytes) {
        return failure(new Error(
          `The workspace asset exceeds the ${formatBytesLimit(maxBytes)} preview limit.`,
        ));
      }
      parts.push(data);
      if (value.eof === true) {
        break;
      }
    }
    let data = parts[0];
    if (parts.length > 1) {
      data = new Uint8Array(offset);
      let position = 0;
      for (const part of parts) {
        data.set(part, position);
        position += part.byteLength;
      }
    }
    return {
      ...first,
      value: {
        ...firstValue,
        ...(version === undefined ? {} : { version }),
        data,
        bytes: offset,
        offset: 0,
        eof: true,
      },
    };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Read a workspace asset, retrying the basename of an unreadable absolute path.
 *
 * FBX/OBJ/MTL exporters commonly bake in the authoring machine's absolute
 * path. When that path does not exist in the session, the file usually sits
 * next to the model, so the basename is tried before giving up.
 *
 * @param {(path: string) => Promise<object | undefined>} readFile Reads one workspace path.
 * @param {string} path Raw or normalized asset path.
 * @returns {Promise<object | undefined>} The first successful read result.
 */
export async function readWithBasenameFallback(readFile, path) {
  const normalized = String(path).replaceAll('\\', '/');
  let result;
  try {
    result = await readFile(path);
  } catch (error) {
    if (!ABSOLUTE_PATH.test(normalized)) throw error;
    result = undefined;
  }
  if (result !== undefined && result.ok === true) return result;

  if (!ABSOLUTE_PATH.test(normalized)) return result;

  const basename = normalized.slice(normalized.lastIndexOf('/') + 1);
  if (basename === '' || basename === normalized) return result;
  return readFile(basename);
}
