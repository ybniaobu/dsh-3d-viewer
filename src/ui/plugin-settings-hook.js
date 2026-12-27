import { normalizePluginSettings } from '../plugin-settings.js';
import { useSyncValue } from './use-sync-value.js';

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
  return useSyncValue(getPluginSettings, subscribePluginSettings, normalizePluginSettings);
}
