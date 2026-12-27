import { ABSOLUTE_PATH } from '../core/bytes.js';
import { MAX_MODEL_BYTES, MAX_MODEL_FILE_BYTES, formatBytesLimit } from '../core/limits.js';
import { parseFileAddress } from '../loaders/workspace/read.js';

// workspace-files caps a single byte window at 2 MiB. Root files are read in
// parallel windows so a large model is not serialized into one long request.
const READ_CHUNK_BYTES = 2 * 1024 * 1024;
const READ_CONCURRENCY = 8;
const READ_CACHE_BYTES = 64 * 1024 * 1024;
const readCache = new Map();
let readCacheBytes = 0;

/**
 * @param {string} key Cache key.
 * @returns {void}
 */
function cacheDelete(key) {
  const entry = readCache.get(key);
  if (entry === undefined) return;
  readCache.delete(key);
  readCacheBytes -= entry.data.byteLength;
}

/**
 * @param {string} key Cache key.
 * @param {string} version File version.
 * @returns {Uint8Array | null} Cached bytes for this exact version.
 */
function cacheGet(key, version, maxCacheBytes = READ_CACHE_BYTES) {
  const entry = readCache.get(key);
  if (entry === undefined) return null;
  if (maxCacheBytes <= 0 || entry.data.byteLength > maxCacheBytes) {
    cacheDelete(key);
    return null;
  }
  if (entry.version !== version) {
    cacheDelete(key);
    return null;
  }
  // Refresh the LRU order.
  readCache.delete(key);
  readCache.set(key, entry);
  return entry.data;
}

/**
 * @param {string} key Cache key.
 * @param {string} version File version.
 * @param {Uint8Array} data Complete bytes.
 * @returns {void}
 */
function cacheSet(key, version, data, maxCacheBytes = READ_CACHE_BYTES) {
  if (version === undefined || maxCacheBytes <= 0 || data.byteLength > maxCacheBytes) return;
  cacheDelete(key);
  while (readCacheBytes + data.byteLength > maxCacheBytes) {
    const oldest = readCache.keys().next().value;
    if (oldest === undefined) break;
    cacheDelete(oldest);
  }
  readCache.set(key, { version, data });
  readCacheBytes += data.byteLength;
}

/**
 * Trim least-recently-used entries until the cache fits the effective budget.
 *
 * @param {number} maxCacheBytes Effective byte budget. Zero or less clears the cache.
 * @returns {void}
 */
function cacheTrim(maxCacheBytes) {
  if (maxCacheBytes <= 0) {
    clearDocumentBytesCache();
    return;
  }
  while (readCacheBytes > maxCacheBytes) {
    const oldest = readCache.keys().next().value;
    if (oldest === undefined) break;
    cacheDelete(oldest);
  }
}

/** Drop all cached root-document bytes, for example when the plugin deactivates. */
export function clearDocumentBytesCache() {
  readCache.clear();
  readCacheBytes = 0;
}

/**
 * @param {unknown} error Remote failure.
 * @returns {{ ok: false, error: { code?: string, message: string } }} Normalized failure.
 */
function failure(error) {
  return {
    ok: false,
    error: {
      code: error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined,
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

/**
 * Read one explicit byte window.
 *
 * @param {{ readBytes: Function }} workspaceFiles Workspace Remote face.
 * @param {string} sessionId Session identity.
 * @param {{ path: string, hostId?: string }} location Host workspace location.
 * @param {number} offset First byte.
 * @param {number} length Window size.
 * @param {AbortSignal} signal Cancellation signal.
 * @returns {Promise<object>} Remote result.
 */
function readWindow(workspaceFiles, sessionId, location, offset, length, signal) {
  return workspaceFiles.readBytes(
    sessionId,
    location,
    { range: { offset, length } },
    signal,
  );
}

/**
 * @param {Uint8Array[]} chunks Ordered chunks.
 * @param {string | undefined} version File version.
 * @returns {{ ok: true, value: { data: Uint8Array, version: string | undefined, bytes: number } }} Complete result.
 */
function mergeWindows(chunks, version) {
  let length = 0;
  for (const chunk of chunks) length += chunk.byteLength;
  const data = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    data.set(chunk, position);
    position += chunk.byteLength;
  }
  return { ok: true, value: { data, version, bytes: length } };
}

/**
 * @returns {{ ok: false, error: { code: string, message: string } }} Change failure.
 */
function changedFailure() {
  return {
    ok: false,
    error: { code: 'workspace-file/changed', message: 'The file changed while it was being read.' },
  };
}

/**
 * @param {number} bytes Reported file size.
 * @returns {{ ok: false, error: { code: string, message: string } }} Size failure.
 */
function tooLargeFailure(bytes, maxBytes = MAX_MODEL_BYTES) {
  return failure(new Error(
    `The model is ${formatBytesLimit(bytes)}; the preview limit is ${formatBytesLimit(maxBytes)}.`,
  ));
}

/**
 * Read a list of windows with bounded concurrency into one preallocated
 * buffer. Each worker copies its window as soon as it arrives, so the peak
 * memory is the output plus at most one window per worker instead of a second
 * complete copy of the file.
 *
 * @param {{ readBytes: Function }} workspaceFiles Workspace Remote face.
 * @param {string} sessionId Session identity.
 * @param {{ path: string, hostId?: string }} location Host workspace location.
 * @param {Array<{ offset: number, length: number }>} ranges Windows to read.
 * @param {AbortSignal} signal Cancellation signal.
 * @param {{ data: Uint8Array, version: string | undefined }} [initial] Already-read first window.
 * @param {number} totalSize Complete file size.
 * @param {string} [expectedVersion] Version reported by the preceding stat.
 * @param {number} [maxBytes] Largest accepted root file size.
 * @returns {Promise<object>} A complete-byte result shaped like `readBytes`.
 */
async function readRanges(
  workspaceFiles,
  sessionId,
  location,
  ranges,
  signal,
  initial,
  totalSize,
  expectedVersion,
  maxBytes = MAX_MODEL_BYTES,
) {
  if (!Number.isInteger(totalSize) || totalSize < 0) {
    return failure(new Error('The workspace reported an invalid file size.'));
  }
  if (totalSize > maxBytes) return tooLargeFailure(totalSize, maxBytes);
  const output = new Uint8Array(totalSize);
  let version = initial?.version ?? expectedVersion;
  let error = null;

  if (initial !== undefined) {
    if (initial.data.byteLength > output.length) {
      return failure(new Error('The workspace returned an oversized first window.'));
    }
    output.set(initial.data, 0);
  }

  let cursor = 0;
  const worker = async () => {
    for (;;) {
      if (error !== null) return;
      const index = cursor;
      cursor += 1;
      if (index >= ranges.length) return;

      const range = ranges[index];
      let result;
      try {
        result = await readWindow(
          workspaceFiles,
          sessionId,
          location,
          range.offset,
          range.length,
          signal,
        );
      } catch (readError) {
        result = failure(readError);
      }
      if (error !== null) return;
      if (result?.ok !== true) {
        error = result ?? failure(new Error('The workspace returned no byte window.'));
        return;
      }

      const value = result.value;
      const chunk = value?.data;
      if (!(chunk instanceof Uint8Array)) {
        error = failure(new Error('The workspace returned no byte window.'));
        return;
      }
      if (value?.offset !== undefined && value.offset !== range.offset) {
        error = failure(new Error('The workspace returned a byte window at the wrong offset.'));
        return;
      }
      if (version === undefined) version = value.version;
      else if (value.version !== undefined && value.version !== version) {
        error = changedFailure();
        return;
      }
      if (chunk.byteLength !== range.length) {
        error = failure(new Error('The workspace returned a short byte window.'));
        return;
      }
      if (range.offset < 0 || range.offset + chunk.byteLength > output.length) {
        error = failure(new Error('The workspace returned an out-of-range byte window.'));
        return;
      }
      output.set(chunk, range.offset);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(READ_CONCURRENCY, ranges.length) }, worker),
  );

  if (error !== null) return error;
  return { ok: true, value: { data: output, version, bytes: output.length } };
}

/**
 * Read a known-size file in windows.
 *
 * @param {{ readBytes: Function }} workspaceFiles Workspace Remote face.
 * @param {string} sessionId Session identity.
 * @param {{ path: string, hostId?: string }} location Host workspace location.
 * @param {number} size Complete file size.
 * @param {AbortSignal} signal Cancellation signal.
 * @param {string} [expectedVersion] Version reported by the preceding stat.
 * @param {number} [maxBytes] Largest accepted root file size.
 * @returns {Promise<object>} Complete-byte result.
 */
function readBySize(
  workspaceFiles,
  sessionId,
  location,
  size,
  signal,
  expectedVersion,
  maxBytes = MAX_MODEL_BYTES,
) {
  if (!Number.isFinite(size) || size < 0) {
    return Promise.resolve(failure(new Error('The workspace reported an invalid file size.')));
  }
  if (size > maxBytes) return Promise.resolve(tooLargeFailure(size, maxBytes));
  const ranges = [];
  for (let offset = 0; offset < size; offset += READ_CHUNK_BYTES) {
    ranges.push({
      offset,
      length: Math.min(READ_CHUNK_BYTES, size - offset),
    });
  }
  return readRanges(
    workspaceFiles,
    sessionId,
    location,
    ranges,
    signal,
    undefined,
    size,
    expectedVersion,
    maxBytes,
  );
}

/**
 * Fallback for a backend without `stat`: discover the size from the first
 * window, then read the rest in parallel when the size is reported.
 *
 * @param {{ readBytes: Function }} workspaceFiles Workspace Remote face.
 * @param {string} sessionId Session identity.
 * @param {{ path: string, hostId?: string }} location Host workspace location.
 * @param {AbortSignal} signal Cancellation signal.
 * @param {number} [maxBytes] Largest accepted root file size.
 * @returns {Promise<object>} Complete-byte result.
 */
async function readWithoutStat(
  workspaceFiles,
  sessionId,
  location,
  signal,
  maxBytes = MAX_MODEL_BYTES,
) {
  const first = await readWindow(workspaceFiles, sessionId, location, 0, READ_CHUNK_BYTES, signal);
  if (first?.ok !== true) return first;

  const value = first.value;
  const data = value?.data;
  if (!(data instanceof Uint8Array)) {
    return failure(new Error('The workspace returned no byte window.'));
  }
  if (value?.offset !== undefined && value.offset !== 0) {
    return failure(new Error('The workspace returned a byte window at the wrong offset.'));
  }
  if (data.byteLength > maxBytes) return tooLargeFailure(data.byteLength, maxBytes);
  if (value.eof) {
    return { ok: true, value: { data, version: value.version, bytes: data.byteLength } };
  }

  if (typeof value.bytes === 'number' && value.bytes >= data.byteLength) {
    if (value.bytes > maxBytes) return tooLargeFailure(value.bytes, maxBytes);
    const ranges = [];
    for (let offset = data.byteLength; offset < value.bytes; offset += READ_CHUNK_BYTES) {
      ranges.push({
        offset,
        length: Math.min(READ_CHUNK_BYTES, value.bytes - offset),
      });
    }
    return readRanges(workspaceFiles, sessionId, location, ranges, signal, {
      data,
      version: value.version,
    }, value.bytes, undefined, maxBytes);
  }

  const chunks = [data];
  let offset = data.byteLength;
  let version = value.version;
  for (;;) {
    const result = await readWindow(workspaceFiles, sessionId, location, offset, READ_CHUNK_BYTES, signal);
    if (result?.ok !== true) return result;
    const next = result.value?.data;
    if (!(next instanceof Uint8Array)) {
      return failure(new Error('The workspace returned no byte window.'));
    }
    if (result.value?.offset !== undefined && result.value.offset !== offset) {
      return failure(new Error('The workspace returned a byte window at the wrong offset.'));
    }
    if (version === undefined) version = result.value.version;
    else if (result.value.version !== undefined && result.value.version !== version) {
      return changedFailure();
    }
    if (offset + next.byteLength > maxBytes) {
      return tooLargeFailure(offset + next.byteLength, maxBytes);
    }
    chunks.push(next);
    if (result.value.eof) break;
    if (next.byteLength === 0) {
      return failure(new Error('The workspace returned an empty byte window.'));
    }
    offset += next.byteLength;
  }
  return mergeWindows(chunks, version);
}

/**
 * Read the root document bytes through the workspace Remote.
 *
 * Renderer-mode previews mount before the Host reads anything, so the body owns
 * the initial read (and the loading state that goes with it). A file is read
 * through bounded-concurrency windows; complete bytes are cached per version.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Owning Client context.
 * @param {string} address Document resource address.
 * @param {AbortSignal} signal Cancellation signal for the tab.
 * @param {{ versionOnly?: boolean, maxBytes?: number, cacheBytes?: number }} [options] Version probe and root file/cache limits.
 * @returns {Promise<object>} Workspace `readBytes` result.
 */
export async function readDocumentBytes(ctx, address, signal, options = {}) {
  const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0
    ? Math.min(options.maxBytes, MAX_MODEL_FILE_BYTES)
    : MAX_MODEL_BYTES;
  const cacheBytes = Number.isFinite(options.cacheBytes) && options.cacheBytes >= 0
    ? options.cacheBytes
    : READ_CACHE_BYTES;
  // Apply a reduced or disabled budget even when this call hits the cache,
  // only probes the version, or is rejected before reading the file.
  cacheTrim(cacheBytes);
  const parsed = parseFileAddress(address);
  if (parsed === undefined) {
    return failure(new Error(`Not a session file address: ${String(address)}`));
  }
  if (ABSOLUTE_PATH.test(parsed.path) === false) {
    return failure(new Error(`The session file address must contain an absolute path: ${String(address)}`));
  }

  // The root document is read at its absolute host path. Its execution host is
  // part of both the RPC location and the cache identity.
  const workspaceFiles = ctx.remote?.workspaceFiles;
  if (workspaceFiles === undefined || typeof workspaceFiles.readBytes !== 'function') {
    return failure(new Error('The workspaceFiles Remote is unavailable.'));
  }
  const location = parsed.hostId === undefined
    ? { path: parsed.path }
    : { path: parsed.path, hostId: parsed.hostId };

  const key = `${parsed.sessionId}\u0000${parsed.hostId ?? ''}\u0000${parsed.path}`;
  if (options?.versionOnly === true) {
    if (typeof workspaceFiles.stat !== 'function') {
      return failure(new Error('The workspace version probe is unavailable.'));
    }
    try {
      const stat = await workspaceFiles.stat(parsed.sessionId, location, signal);
      let info;
      if (stat?.ok === true) info = stat.value;
      else if (stat !== null
        && typeof stat === 'object'
        && stat.ok === undefined
        && typeof stat.bytes === 'number') {
        info = stat;
      }
      if (info?.version !== undefined) {
        return {
          ok: true,
          value: {
            version: info.version,
            versionOnly: true,
            ...(typeof info.bytes === 'number' ? { bytes: info.bytes } : {}),
          },
        };
      }
      return failure(new Error(stat?.error?.message ?? 'The file version is unavailable.'));
    } catch (error) {
      return failure(error);
    }
  }
  let info;
  if (typeof workspaceFiles.stat === 'function') {
    try {
      const stat = await workspaceFiles.stat(parsed.sessionId, location, signal);
      if (stat?.ok === true) info = stat.value;
      else if (stat !== null
        && typeof stat === 'object'
        && stat.ok === undefined
        && typeof stat.bytes === 'number') {
        info = stat;
      }
    } catch {
      // stat is an optimization; the range reader still works without it.
    }
  }

  if (info?.version !== undefined) {
    const cached = cacheGet(key, info.version, cacheBytes);
    if (cached !== null) {
      if (cached.byteLength > maxBytes) {
        cacheDelete(key);
        return tooLargeFailure(cached.byteLength, maxBytes);
      }
      return {
        ok: true,
        value: {
          data: cached,
          version: info.version,
          bytes: cached.byteLength,
          transferable: false,
        },
      };
    }
  }

  if (typeof info?.bytes === 'number' && info.bytes > maxBytes) {
    return tooLargeFailure(info.bytes, maxBytes);
  }

  try {
    let result = info !== undefined && typeof info.bytes === 'number'
      ? await readBySize(
        workspaceFiles,
        parsed.sessionId,
        location,
        info.bytes,
        signal,
        info.version,
        maxBytes,
      )
      : await readWithoutStat(workspaceFiles, parsed.sessionId, location, signal, maxBytes);

    if (result?.ok === true
      && info?.version !== undefined
      && result.value?.version !== undefined
      && result.value.version !== info.version) {
      // The size used for the range plan belongs to the stat version. If the
      // file changed in between, a growing file would otherwise cache a
      // truncated buffer under the new version.
      return changedFailure();
    }
    if (result?.ok === true && typeof result.value?.data?.byteLength === 'number') {
      const retained = result.value?.version !== undefined
        && cacheBytes > 0
        && result.value.data.byteLength <= cacheBytes;
      if (retained) cacheSet(key, result.value.version, result.value.data, cacheBytes);
      result = {
        ...result,
        value: { ...result.value, transferable: !retained },
      };
    }
    return result;
  } catch (error) {
    return failure(error);
  }
}
