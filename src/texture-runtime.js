import { decodeTextureInWorker } from './core/workers/texture-worker-client.js';
import { decodeWorkspaceTexture } from './loaders/workspace/texture-decode.js';
import { createWebGlPreview } from './ui/texture/texture-webgl.js';

// The texture preview runtime needs only the decoders and the small WebGL
// preview pass. It deliberately does not bundle the 3D scene renderer.
globalThis.__DSH3DV_TEXTURE_WORKER__ = { decodeTextureInWorker };

export { createWebGlPreview, decodeWorkspaceTexture };
