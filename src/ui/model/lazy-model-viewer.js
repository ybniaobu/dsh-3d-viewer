import * as React from 'react';
import { asyncChunk } from '../../core/chunk-require.js';
import { usePluginSettings } from '../plugin-settings-hook.js';

const h = React.createElement;
let componentsPromise = null;

function ModelPlaceholder({ props, format, failure }) {
  const pluginSettings = usePluginSettings(
    props.getPluginSettings,
    props.subscribePluginSettings,
  );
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
    : h('div', {
      className: 'dsh3dv-panel dsh3dv-panel--loading',
      role: 'status',
      'aria-live': 'polite',
    },
    h('span', { className: 'dsh3dv-spinner', 'aria-hidden': true },
      h('svg', { className: 'dsh3dv-spinner-ring', viewBox: '0 0 16 16' },
        h('circle', {
          cx: 8,
          cy: 8,
          r: 6,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeDasharray: '28 10',
        }))),
    h('span', null, t('loading')))));
}

/**
 * Load the model viewer UI and runtime bridge lazily, keeping the entry bundle
 * small until a 3D document is actually opened.
 *
 * @returns {Promise<Record<string, any>>} Model UI chunk exports.
 */
function loadModelComponents() {
  if (componentsPromise === null) {
    componentsPromise = asyncChunk('./client.ui.model.js');
    componentsPromise.catch(() => {
      componentsPromise = null;
    });
  }
  return componentsPromise;
}

/**
 * Build a 3D preview body that loads its implementation on first use.
 *
 * @param {'fbx' | 'gltf' | 'obj' | 'stl' | 'dae'} format Registered format name.
 * @returns {(props: object) => unknown} Slot body component.
 */
export function createLazyModelViewer(format) {
  return function LazyModelViewer(props) {
    const [Component, setComponent] = React.useState(null);
    const [failure, setFailure] = React.useState(false);
    const revision = props.content?.revision;

    React.useEffect(() => {
      let active = true;
      setFailure(false);
      loadModelComponents()
        .then((module) => {
          const component = module.VIEWER_COMPONENTS?.[format];
          if (typeof component !== 'function') {
            throw new Error(`The ${format.toUpperCase()} viewer is unavailable.`);
          }
          if (active) setComponent(() => component);
        })
        .catch((error) => {
          if (!active) return;
          props.content?.failed?.(error);
          setFailure(true);
        });
      return () => {
        active = false;
      };
    }, [format, revision]);

    if (Component !== null) {
      return h(Component, { ...props, format });
    }

    return h(ModelPlaceholder, { props, format, failure });
  };
}
