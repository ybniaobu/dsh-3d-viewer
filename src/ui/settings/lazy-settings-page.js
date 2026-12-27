import * as React from 'react';
import { createChunkLoader } from '../../core/chunk-require.js';
import { useLazyComponent } from '../use-lazy-component.js';

const h = React.createElement;
const loadSettingsComponents = createChunkLoader('./client.ui.settings.js');

/**
 * Build the settings page slot body.
 *
 * @returns {(props: object) => unknown} Lazy settings page component.
 */
export function createLazyPluginSettingsPage() {
  return function LazyPluginSettingsPage(props) {
    const t = typeof props.t === 'function' ? props.t : (key) => key;
    const shouldLoad = props.view !== 'summary';
    const [Component, failure] = useLazyComponent(
      loadSettingsComponents,
      (module) => module.PluginSettingsPage,
      'The viewer settings page is unavailable.',
      { enabled: shouldLoad },
      [shouldLoad],
    );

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
