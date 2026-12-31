import * as React from 'react';
import {
  loadModelComponents,
  loadTextureComponents,
  useLazyComponent,
} from './lazy.js';
import { usePluginSettings } from './hooks.js';
import { LoadingPanel } from './primitives.js';

const h = React.createElement;

function createLazyViewer(format, options) {
  return function LazyViewer(props) {
    const revision = props.content?.revision;
    const pluginSettings = usePluginSettings(
      props.getPluginSettings,
      props.subscribePluginSettings,
    );
    const [Component, failure] = useLazyComponent(
      options.load,
      (module) => options.select(module, format),
      `The ${format.toUpperCase()} viewer is unavailable.`,
      { onError: (error) => props.content?.failed?.(error) },
      [format, revision],
    );

    if (Component !== null) {
      return h(Component, { ...props, format });
    }

    const t = typeof props.t === 'function'
      ? props.t
      : typeof props.fallbackT === 'function'
        ? props.fallbackT
        : (key) => key;
    const status = failure ? 'error' : 'loading';
    return h('div', {
      className: 'dsh3dv-root',
      'data-dsh3d-format': format,
      'data-dsh3d-appearance': pluginSettings.appearanceTheme,
      'data-dsh3d-status': status,
      ...options.attributes(t),
    }, h('div', {
      className: 'dsh3dv-overlay',
      'data-dsh3d-status': status,
    }, failure
      ? h('div', { className: 'dsh3dv-panel' }, t(options.errorKey))
      : h(LoadingPanel, { label: t('loading') })));
  };
}

/**
 * Build a 3D preview body that loads its implementation on first use.
 *
 * @param {'fbx' | 'gltf' | 'obj' | 'stl' | 'dae'} format Registered format name.
 * @returns {(props: object) => unknown} Slot body component.
 */
export function createLazyModelViewer(format) {
  return createLazyViewer(format, {
    load: loadModelComponents,
    select: (module, id) => module.VIEWER_COMPONENTS?.[id],
    errorKey: 'errorTitle',
    attributes: () => ({ 'data-dsh3d-viewer': '' }),
  });
}

/**
 * Build a texture preview body that loads its implementation on first use.
 *
 * @param {'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | 'png' | 'jpeg' | 'webp' | 'bmp'} format Texture format.
 * @returns {(props: object) => unknown} Slot body component.
 */
export function createLazyTextureViewer(format) {
  return createLazyViewer(format, {
    load: loadTextureComponents,
    select: (module, id) => module.TEXTURE_VIEWER_COMPONENTS?.[id],
    errorKey: 'textureErrorTitle',
    attributes: (t) => ({
      'data-dsh3d-texture': '',
      role: 'region',
      tabIndex: 0,
      'aria-label': t('textureKeyboardHelp'),
    }),
  });
}
