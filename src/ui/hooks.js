import * as React from 'react';
import { normalizePluginSettings, samePluginSettings } from '../plugin-settings.js';
import { setFormatLocale } from './primitives.js';

const normalizeLocale = (value) => (
  typeof value === 'string' && value !== '' ? value : undefined
);

/**
 * Read a DSH-provided value and re-render when its subscription fires.
 *
 * @template T
 * @param {(() => unknown) | undefined} getter Current value getter.
 * @param {((listener: () => void) => () => void) | undefined} subscribe Update subscription.
 * @param {(value: unknown) => T} normalize Value normalizer.
 * @param {(left: T, right: T) => boolean} [equal] Optional value equality check.
 * @returns {T} Current normalized value.
 */
export function useSyncValue(getter, subscribe, normalize, equal) {
  const getterRef = React.useRef(null);
  const subscribeRef = React.useRef(null);
  getterRef.current = typeof getter === 'function' ? getter : null;
  subscribeRef.current = typeof subscribe === 'function' ? subscribe : null;
  const read = () => normalize(getterRef.current?.());
  const [value, setValue] = React.useState(read);

  React.useEffect(() => {
    const update = () => {
      const next = read();
      if (equal === undefined) setValue(next);
      else setValue((previous) => (equal(previous, next) ? previous : next));
    };
    update();
    const stop = subscribeRef.current;
    return typeof stop === 'function' ? stop(update) : undefined;
  }, []);

  return value;
}

/**
 * Track the plugin's DSH configuration inside a preview body.
 *
 * @param {(() => object) | undefined} getPluginSettings Reads the current config.
 * @param {((listener: () => void) => () => void) | undefined} subscribePluginSettings Subscribes to config writes.
 * @returns {ReturnType<typeof normalizePluginSettings>} Current normalized settings.
 */
export function usePluginSettings(getPluginSettings, subscribePluginSettings) {
  return useSyncValue(
    getPluginSettings,
    subscribePluginSettings,
    normalizePluginSettings,
    samePluginSettings,
  );
}

/**
 * Apply the DSH locale to this chunk's own copy of the number formatters.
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
