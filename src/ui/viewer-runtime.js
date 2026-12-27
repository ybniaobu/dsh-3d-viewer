import { createChunkLoader } from '../core/chunk-require.js';

/** Shared Three/scene/texture runtime chunk. */
export const loadViewerRuntime = createChunkLoader('./client.runtime.js');

/** Small texture-only runtime for standalone TGA/EXR/HDR previews. */
export const loadTextureRuntime = createChunkLoader('./client.texture-runtime.js');
