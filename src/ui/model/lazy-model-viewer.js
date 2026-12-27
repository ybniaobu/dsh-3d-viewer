import * as React from 'react';
import { createChunkLoader } from '../../core/chunk-require.js';
import { usePluginSettings } from '../plugin-settings-hook.js';
import { useLazyComponent } from '../use-lazy-component.js';
import { LoadingPanel } from '../primitives.js';

const h = React.createElement;
const loadModelComponents = createChunkLoader('./client.ui.model.js');

/**
 * Build a 3D preview body that loads its implementation on first use.
 *
 * @param {'fbx' | 'gltf' | 'obj' | 'stl' | 'dae'} format Registered format name.
 * @returns {(props: object) => unknown} Slot body component.
 */
export function createLazyModelViewer(format) {
  return function LazyModelViewer(props) {
    const revision = props.content?.revision;
    const pluginSettings = usePluginSettings(
      props.getPluginSettings,
      props.subscribePluginSettings,
    );
    const [Component, failure] = useLazyComponent(
      loadModelComponents,
      (module) => module.VIEWER_COMPONENTS?.[format],
      `The ${format.toUpperCase()} viewer is unavailable.`,
      { onError: (error) => props.content?.failed?.(error) },
      [format, revision],
    );

    if (Component !== null) {
      return h(Component, { ...props, format });
    }

    const t = props.t ?? props.fallbackT ?? ((key) => key);
    return h('div', {
      className: 'dsh3dv-root',
      'data-dsh3d-viewer': '',
      'data-dsh3d-format': format,
      'data-dsh3d-appearance': pluginSettings.appearanceTheme,
      'data-dsh3d-status': failure ? 'error' : 'loading',
    }, h('div', {
      className: 'dsh3dv-overlay',
      'data-dsh3d-status': failure ? 'error' : 'loading',
    }, failure
      ? h('div', { className: 'dsh3dv-panel' }, t('errorTitle'))
      : h(LoadingPanel, { label: t('loading') })));
  };
}
