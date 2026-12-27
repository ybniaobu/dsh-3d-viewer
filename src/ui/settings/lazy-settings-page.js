import * as React from 'react';
import { asyncChunk } from '../../core/chunk-require.js';

const h = React.createElement;
let componentsPromise = null;

/**
 * Load the settings form only when the Plugins page opens its Settings tab.
 *
 * @returns {Promise<Record<string, any>>} Settings UI chunk exports.
 */
function loadSettingsComponents() {
  if (componentsPromise === null) {
    componentsPromise = asyncChunk('./client.ui.settings.js');
    componentsPromise.catch(() => {
      componentsPromise = null;
    });
  }
  return componentsPromise;
}

/**
 * Build the settings page slot body.
 *
 * @returns {(props: object) => unknown} Lazy settings page component.
 */
export function createLazyPluginSettingsPage() {
  return function LazyPluginSettingsPage(props) {
    const t = typeof props.t === 'function' ? props.t : (key) => key;
    const shouldLoad = props.view !== 'summary';
    const [Component, setComponent] = React.useState(null);
    const [failure, setFailure] = React.useState(false);

    React.useEffect(() => {
      if (!shouldLoad) return undefined;
      let active = true;
      setFailure(false);
      loadSettingsComponents()
        .then((module) => {
          if (typeof module.PluginSettingsPage !== 'function') {
            throw new Error('The viewer settings page is unavailable.');
          }
          if (active) setComponent(() => module.PluginSettingsPage);
        })
        .catch(() => {
          if (active) setFailure(true);
        });
      return () => {
        active = false;
      };
    }, [shouldLoad]);

    if (props.view === 'summary') return t('settingsSummary');
    if (Component !== null) return h(Component, props);
    return h('div', {
      role: 'status',
      'data-dsh3d-settings-status': failure ? 'error' : 'loading',
      style: {
        padding: '8px 0',
        fontSize: '13px',
        color: failure ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
      },
    }, t(failure ? 'settingsLoadFailed' : 'settingsLoading'));
  };
}
