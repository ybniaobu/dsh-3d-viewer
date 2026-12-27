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
 * Leading slashes stay part of the path, Windows drive paths keep their
 * literal colon, and a `?host=<hostId>` query selects a non-local execution
 * host. Other query parameters and fragments are ignored.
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
