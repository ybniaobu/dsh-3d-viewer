import * as React from 'react';
import { setFormatLocale } from './primitives.js';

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
  const getterRef = React.useRef(typeof getLocale === 'function' ? getLocale : null);
  const subscribeRef = React.useRef(typeof subscribeLocale === 'function' ? subscribeLocale : null);
  getterRef.current = typeof getLocale === 'function' ? getLocale : null;
  subscribeRef.current = typeof subscribeLocale === 'function' ? subscribeLocale : null;

  const readLocale = () => {
    const value = getterRef.current?.();
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const [, setLocaleVersion] = React.useState(readLocale);
  const activeLocale = readLocale();
  setFormatLocale(activeLocale);

  React.useEffect(() => {
    const sync = () => {
      const next = readLocale();
      setFormatLocale(next);
      setLocaleVersion(next);
    };
    sync();
    const subscribe = subscribeRef.current;
    return typeof subscribe === 'function' ? subscribe(sync) : undefined;
  }, []);

  return activeLocale;
}
