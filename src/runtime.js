import * as THREE_BRIDGE from './loaders/three-bridge.js';
import { collectModelStats, collectModelVertices, disposeObject } from './core/model.js';
import { configureTextureWorkerCount, decodeTextureInWorker } from './core/workers/texture-worker-client.js';
import { decodeWorkspaceTexture } from './loaders/workspace/texture-decode.js';
import { readWorkspaceFile } from './loaders/workspace/read.js';
import { loadModelBytes, preloadModelFormat } from './loaders/model-loader.js';
import { createSceneView } from './scene/create-scene-view.js';
import { prefetchEnvironment } from './scene/environment.js';

// The runtime chunk owns Three for every lazy format chunk. The format chunks
// externalize `three` and resolve it through this bridge.
globalThis.__DSH3DV_THREE__ = { ...THREE_BRIDGE, __esModule: true };
globalThis.__DSH3DV_TEXTURE_WORKER__ = { decodeTextureInWorker };

export {
  collectModelStats,
  collectModelVertices,
  configureTextureWorkerCount,
  createSceneView,
  decodeWorkspaceTexture,
  disposeObject,
  loadModelBytes,
  prefetchEnvironment,
  preloadModelFormat,
  readWorkspaceFile,
};
