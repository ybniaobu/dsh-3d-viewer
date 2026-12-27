import * as React from 'react';

/**
 * Read a DSH-provided value and re-render when its subscription fires.
 *
 * @template T
 * @param {(() => unknown) | undefined} getter Current value getter.
 * @param {((listener: () => void) => () => void) | undefined} subscribe Update subscription.
 * @param {(value: unknown) => T} normalize Value normalizer.
 * @returns {T} Current normalized value.
 */
export function useSyncValue(getter, subscribe, normalize) {
  const getterRef = React.useRef(null);
  const subscribeRef = React.useRef(null);
  getterRef.current = typeof getter === 'function' ? getter : null;
  subscribeRef.current = typeof subscribe === 'function' ? subscribe : null;
  const read = () => normalize(getterRef.current?.());
  const [value, setValue] = React.useState(read);

  React.useEffect(() => {
    const update = () => setValue(read());
    update();
    const stop = subscribeRef.current;
    return typeof stop === 'function' ? stop(update) : undefined;
  }, []);

  return value;
}
