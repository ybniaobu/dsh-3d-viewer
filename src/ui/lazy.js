import * as React from 'react';
import { createChunkLoader } from '../core/chunk-require.js';

/** Shared Three/scene/texture runtime chunk. */
export const loadViewerRuntime = createChunkLoader('./client.runtime.js');

/** Small texture-only runtime for standalone TGA/EXR/HDR previews. */
export const loadTextureRuntime = createChunkLoader('./client.texture-runtime.js');

export const loadModelComponents = createChunkLoader('./client.ui.model.js');
export const loadTextureComponents = createChunkLoader('./client.ui.texture.js');
export const loadSettingsComponents = createChunkLoader('./client.ui.settings.js');

/**
 * Resolve one lazy chunk export into a React component.
 *
 * @param {() => Promise<object>} load Cached chunk loader.
 * @param {(module: object) => unknown} select Component getter.
 * @param {string} errorMessage Missing-component error.
 * @param {{ enabled?: boolean, onError?: (error: unknown) => void }} [options] Failure controls.
 * @param {React.DependencyList} deps Effect dependencies.
 * @returns {[Function | null, boolean]} Component and failure flag.
 */
export function useLazyComponent(load, select, errorMessage, options, deps) {
  const [Component, setComponent] = React.useState(null);
  const [failure, setFailure] = React.useState(false);
  const enabled = options?.enabled ?? true;
  const onError = options?.onError;

  React.useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    setFailure(false);
    load()
      .then((module) => {
        const component = select(module);
        if (typeof component !== 'function') throw new Error(errorMessage);
        if (active) setComponent(() => component);
      })
      .catch((error) => {
        if (!active) return;
        onError?.(error);
        setFailure(true);
      });
    return () => {
      active = false;
    };
  }, deps);

  return [Component, failure];
}
