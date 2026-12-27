import { setFormatLocale } from './primitives.js';
import { useSyncValue } from './use-sync-value.js';

const normalizeLocale = (value) => (
  typeof value === 'string' && value !== '' ? value : undefined
);

/**
 * Apply the DSH locale to this chunk's own copy of the number formatters.
 * Lazy UI chunks can run in a separate script realm, so the entry bundle's
 * module state is not a reliable way to reach them.
 *
 * @param {(() => string | undefined) | undefined} getLocale Reads the active DSH locale.
 * @param {((listener: () => void) => () => void) | undefined} subscribeLocale Subscribes to locale changes.
 * @returns {string | undefined} Active DSH locale, when known.
 */
export function useViewerLocale(getLocale, subscribeLocale) {
  const activeLocale = useSyncValue(getLocale, subscribeLocale, normalizeLocale);
  setFormatLocale(activeLocale);
  return activeLocale;
}
