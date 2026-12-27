import assert from 'node:assert/strict';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';
import { collectDaeImageUrls } from '../../src/loaders/formats/dae.js';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace.js';
import {
  MAX_GLTF_URI_REFS,
  MAX_MODEL_BYTES,
  MAX_TEXTURE_BYTES,
} from '../../src/core/limits.js';

const address = 'dsh-resource://file/session/session-1/C:/workspace/models/model.gltf';

// glTF: one resource pushes the aggregate over its budget while other workers
// are still active. No worker may continue reading, and every blob created
// before the limit must be revoked by assets.dispose().
const gltf = {
  asset: { version: '2.0' },
  buffers: Array.from({ length: 64 }, (_, index) => ({
    uri: `buffers/${index}.bin`,
    byteLength: 1,
  })),
};
let gltfReads = 0;
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;
let created = 0;
let revoked = 0;
URL.createObjectURL = (blob) => {
  created += 1;
  return originalCreate(blob);
};
URL.revokeObjectURL = (url) => {
  revoked += 1;
  return originalRevoke(url);
};
try {
  await assert.rejects(
    loadGltfModel(JSON.stringify(gltf), {
      resourceAddress: address,
      readWorkspaceFile: async () => {
        gltfReads += 1;
        return { ok: true, value: { data: { byteLength: MAX_MODEL_BYTES } } };
      },
    }),
    (error) => error.code === 'resource-limit',
  );
  assert.equal(gltfReads < 64, true, 'glTF workers must stop after the aggregate limit');
assert.equal(revoked, created, 'glTF blobs must be revoked after the limit failure');
} finally {
  URL.createObjectURL = originalCreate;
  URL.revokeObjectURL = originalRevoke;
}

const tooManyUris = {
  asset: { version: '2.0' },
  buffers: Array.from({ length: MAX_GLTF_URI_REFS + 1 }, (_, index) => ({
    uri: `buffers/${index}.bin`,
    byteLength: 1,
  })),
};
let overLimitReads = 0;
await assert.rejects(
  loadGltfModel(JSON.stringify(tooManyUris), {
    resourceAddress: address,
    readWorkspaceFile: async () => {
      overLimitReads += 1;
      return { ok: true, value: { data: new Uint8Array([1]) } };
    },
  }),
  /more than 4096 external resource references/,
);
assert.equal(overLimitReads, 0, 'the URI limit must reject before any workspace read');

// DAE: the same stop rule applies to its image prefetch workers.
const references = Array.from({ length: 64 }, (_, index) => `<image><init_from>textures/a${index}.bin</init_from></image>`).join('');
const daeText = `<COLLADA><library_images>${references}</library_images></COLLADA>`;
let daeReads = 0;
const daeBlobs = [];
await assert.rejects(
  collectDaeImageUrls(daeText, {
    trackBlobUrl(url) {
      daeBlobs.push(url);
    },
  }, {
    resourceAddress: 'dsh-resource://file/session/session-1/C:/workspace/models/model.dae',
    readWorkspaceFile: async () => {
      daeReads += 1;
      return { ok: true, value: { data: { byteLength: MAX_TEXTURE_BYTES } } };
    },
  }, () => {}),
  (error) => error.code === 'resource-limit',
);
assert.equal(daeReads < 64, true, 'DAE workers must stop after the aggregate limit');
for (const url of daeBlobs) URL.revokeObjectURL(url);

// Callers that dispose an asset loader while a late path is created must not
// leak the late blob URL.
const disposedUrls = [];
const originalRevokeForGuard = URL.revokeObjectURL;
URL.revokeObjectURL = (url) => {
  disposedUrls.push(url);
};
try {
  const assets = createWorkspaceAssetLoader({
    readFile: async () => ({ ok: false, error: { message: 'unused' } }),
    onWarn: () => {},
  });
  assets.dispose();
  assets.trackBlobUrl('blob:after-dispose');
} finally {
  URL.revokeObjectURL = originalRevokeForGuard;
}
assert.deepEqual(disposedUrls, ['blob:after-dispose']);

const releasedUrls = [];
const originalRevokeForRelease = URL.revokeObjectURL;
URL.revokeObjectURL = (url) => {
  releasedUrls.push(url);
};
try {
  const assets = createWorkspaceAssetLoader({
    readFile: async () => ({ ok: false, error: { message: 'unused' } }),
    onWarn: () => {},
  });
  assets.trackBlobUrl('blob:early');
  assets.releaseBlobUrls();
  assets.trackBlobUrl('blob:late');
  assets.dispose();
} finally {
  URL.revokeObjectURL = originalRevokeForRelease;
}
assert.deepEqual(
  releasedUrls,
  ['blob:early', 'blob:late'],
  'releaseBlobUrls must free loaded resources while keeping the controller usable until dispose',
);

console.log('Resource-limit worker cancellation verified:', {
  gltfReads,
  daeReads,
});
