import {
  DataTexture,
  DataTextureLoader,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  NoColorSpace,
  RGBAFormat,
  RedFormat,
  RGFormat,
  UnsignedByteType,
} from 'three';
import { configureTextureWorkerCount, decodeTextureInWorker } from './core/workers/texture-worker-client.js';
import { decodeWorkspaceTexture } from './loaders/workspace/texture-decode.js';
import { createWebGlPreview } from './ui/texture/texture-webgl.js';

// The texture preview runtime needs only the decoders and the small WebGL
// preview pass. It deliberately does not bundle the 3D scene renderer.
globalThis.__DSH3DV_TEXTURE_WORKER__ = { decodeTextureInWorker };

// Worker fallbacks load the package-local texture decoder chunks, which
// resolve their Three imports through this bridge. Keep a minimal bridge here
// without pulling in the 3D scene runtime; preserve a full bridge if the model
// runtime is already loaded.
globalThis.__DSH3DV_THREE__ = {
  DataTexture,
  DataTextureLoader,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  NoColorSpace,
  RGBAFormat,
  RedFormat,
  RGFormat,
  UnsignedByteType,
  ...(globalThis.__DSH3DV_THREE__ ?? {}),
  __esModule: true,
};

export { configureTextureWorkerCount, createWebGlPreview, decodeWorkspaceTexture };
