import * as React from 'react';
import { createChunkLoader } from '../../core/chunk-require.js';
import { usePluginSettings } from '../plugin-settings-hook.js';
import { useLazyComponent } from '../use-lazy-component.js';

const h = React.createElement;
const loadTextureComponents = createChunkLoader('./client.ui.texture.js');

/**
 * Build a texture preview body that loads its implementation on first use.
 *
 * @param {'tga' | 'exr' | 'hdr' | 'png' | 'jpeg'} format Texture format.
 * @returns {(props: object) => unknown} Slot body component.
 */
export function createLazyTextureViewer(format) {
  return function LazyTextureViewer(props) {
    const revision = props.content?.revision;
    const pluginSettings = usePluginSettings(
      props.getPluginSettings,
      props.subscribePluginSettings,
    );
    const [Component, failure] = useLazyComponent(
      loadTextureComponents,
      (module) => module.TEXTURE_VIEWER_COMPONENTS?.[format],
      `The ${format.toUpperCase()} viewer is unavailable.`,
      { onError: (error) => props.content?.failed?.(error) },
      [format, revision],
    );

    if (Component !== null) {
      return h(Component, { ...props, format });
    }

    const t = props.t ?? props.fallbackT;
    return h('div', {
      className: 'dsh3dv-root',
      'data-dsh3d-texture': '',
      'data-dsh3d-format': format,
      'data-dsh3d-appearance': pluginSettings.appearanceTheme,
      'data-dsh3d-status': failure ? 'error' : 'loading',
      role: 'region',
      tabIndex: 0,
      'aria-label': t?.('textureKeyboardHelp') ?? 'Texture preview',
    }, failure
      ? h('div', { className: 'dsh3dv-overlay' }, t?.('textureErrorTitle') ?? 'Could not display this texture')
      : null);
  };
}
