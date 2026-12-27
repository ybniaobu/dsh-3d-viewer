import * as React from 'react';
import { normalizePluginSettings } from '../plugin-settings.js';

/**
 * Track the plugin's DSH configuration inside a preview body. The getter and
 * subscription function are stable per slot, while refs keep the latest values
 * available to the subscription callback.
 *
 * @param {(() => object) | undefined} getPluginSettings Reads the current config.
 * @param {((listener: () => void) => () => void) | undefined} subscribePluginSettings Subscribes to config writes.
 * @returns {ReturnType<typeof normalizePluginSettings>} Current normalized settings.
 */
export function usePluginSettings(getPluginSettings, subscribePluginSettings) {
  const getterRef = React.useRef(typeof getPluginSettings === 'function' ? getPluginSettings : null);
  const subscribeRef = React.useRef(
    typeof subscribePluginSettings === 'function' ? subscribePluginSettings : null,
  );
  getterRef.current = typeof getPluginSettings === 'function' ? getPluginSettings : null;
  subscribeRef.current = typeof subscribePluginSettings === 'function' ? subscribePluginSettings : null;
  const [settings, setSettings] = React.useState(
    () => normalizePluginSettings(getterRef.current?.()),
  );

  React.useEffect(() => {
    const update = () => {
      setSettings(normalizePluginSettings(getterRef.current?.()));
    };
    update();
    const subscribe = subscribeRef.current;
    return typeof subscribe === 'function' ? subscribe(update) : undefined;
  }, []);

  return settings;
}
