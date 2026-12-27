import assert from 'node:assert/strict';
import { decodeRasterPreview } from '../../src/core/raster.js';
import { decodeWorkspaceTexture } from '../../src/loaders/workspace/texture-decode.js';
import { readTextureVersion } from '../../src/ui/texture/texture-preview-loader.js';

const originalCreateImageBitmap = globalThis.createImageBitmap;
const originalOffscreenCanvas = globalThis.OffscreenCanvas;
const originalWorker = globalThis.__DSH3DV_TEXTURE_WORKER__;
const bitmapTypes = [];
let closed = 0;

globalThis.createImageBitmap = async (blob) => {
  bitmapTypes.push(blob.type);
  return {
    width: 2,
    height: 1,
    close() {
      closed += 1;
    },
  };
};

globalThis.OffscreenCanvas = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }

  getContext() {
    return {
      drawImage() {},
      getImageData() {
        return {
          data: new Uint8ClampedArray([
            255, 0, 0, 255,
            0, 255, 0, 128,
          ]),
          width: 2,
          height: 1,
        };
      },
    };
  }
};

delete globalThis.__DSH3DV_TEXTURE_WORKER__;

try {
  const png = await decodeWorkspaceTexture('png', new Uint8Array([1, 2, 3]));
  assert.equal(png.image.width, 2);
  assert.equal(png.image.height, 1);
  assert.equal(png.image.data.length, 8);
  assert.equal(png.image.data[0], 255);
  assert.equal(png.image.data[3], 255);
  assert.equal(png.image.data[7], 128);
  assert.equal(png.flipY, false);
  assert.equal(png.userData.dsh3dHdr, false);
  png.dispose();

  const jpeg = await decodeWorkspaceTexture('jpeg', new Uint8Array([4, 5, 6]));
  assert.equal(jpeg.image.width, 2);
  jpeg.dispose();
  assert.equal(closed, 2, 'workspace decoders must close their temporary bitmaps');

  const preview = await decodeRasterPreview('png', new Uint8Array([7, 8]));
  assert.equal(preview.width, 2);
  assert.equal(preview.height, 1);
  assert.equal(closed, 2, 'decodeRasterPreview returns ownership of its bitmap');
  preview.image.close?.();

  assert.deepEqual(bitmapTypes, ['image/png', 'image/jpeg', 'image/png']);
  assert.equal(closed, 3, 'decoded bitmaps must be closed');

  const versionCalls = [];
  const version = await readTextureVersion({
    renderer: {},
    address: 'dsh-resource://file/session/s/C:/workspace/test/a.png',
    signal: new AbortController().signal,
    loadBytes: async (_address, _signal, options) => {
      versionCalls.push(options);
      return { ok: true, value: { version: 'v3', versionOnly: true } };
    },
  });
  assert.equal(version, 'v3');
  assert.deepEqual(versionCalls, [{ versionOnly: true }]);
  assert.equal(await readTextureVersion({
    renderer: null,
    address: null,
    signal: new AbortController().signal,
    loadBytes: async () => ({ ok: true, value: { version: 'unused' } }),
  }), undefined);
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
  if (originalOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = originalOffscreenCanvas;
  if (originalWorker !== undefined) globalThis.__DSH3DV_TEXTURE_WORKER__ = originalWorker;
}

console.log('PNG/JPEG texture decode verified:', { bitmapTypes, closed });
