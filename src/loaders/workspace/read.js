import { ABSOLUTE_PATH, isInlineAssetUrl } from '../../core/bytes.js';
import { parseFileAddress } from '../address.js';

export { parseFileAddress };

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
 * Read a sibling workspace file through the DSH workspace-files Remote.
 *
 * @param {object | undefined} remote Client Remote face.
 * @param {string} address Original document resource address.
 * @param {string} path Workspace-relative or absolute target path.
 * @param {{ baseFile?: string, signal?: AbortSignal }} [options] Base file for relative resolution and cancellation.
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

  const request = {};
  const baseFile = typeof options.baseFile === 'string' && options.baseFile !== ''
    ? options.baseFile
    : parsed.path;
  if (baseFile !== '') request.baseFile = baseFile;

  try {
    return await workspaceFiles.readBytes(parsed.sessionId, path.replaceAll('\\', '/'), request, options.signal);
  } catch (error) {
    return {
      ok: false,
      error: { message: error instanceof Error ? error.message : String(error) },
    };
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
