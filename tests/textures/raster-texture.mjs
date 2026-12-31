import assert from 'node:assert/strict';
import { decodeRasterPreview } from '../../src/core/raster.js';
import { decodeWorkspaceTexture } from '../../src/loaders/workspace/texture-decode.js';
import {
  decodeTexturePreview,
  readTextureVersion,
} from '../../src/ui/texture/texture-preview-loader.js';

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

  const webp = await decodeWorkspaceTexture('webp', new Uint8Array([9, 10]));
  assert.equal(webp.image.width, 2);
  assert.equal(webp.image.height, 1);
  assert.equal(webp.flipY, false);
  webp.dispose();

  const webpPreview = await decodeRasterPreview('webp', new Uint8Array([11]));
  assert.equal(webpPreview.width, 2);
  assert.equal(webpPreview.height, 1);
  webpPreview.image.close?.();

  const standaloneWebp = await decodeTexturePreview(
    'webp',
    new Uint8Array([12]),
    new AbortController().signal,
  );
  assert.equal(standaloneWebp.kind, 'raster');
  assert.equal(standaloneWebp.preview.width, 2);
  standaloneWebp.preview.image.close();

  assert.deepEqual(bitmapTypes, [
    'image/png',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/webp',
    'image/webp',
  ]);
  assert.equal(closed, 6, 'decoded WebP bitmaps must be closed');

  const bmp = await decodeWorkspaceTexture('bmp', new Uint8Array([13]));
  assert.equal(bmp.image.width, 2);
  assert.equal(bmp.image.height, 1);
  assert.equal(bmp.flipY, false);
  bmp.dispose();

  const bmpPreview = await decodeRasterPreview('bmp', new Uint8Array([14]));
  assert.equal(bmpPreview.width, 2);
  assert.equal(bmpPreview.height, 1);
  bmpPreview.image.close?.();

  const standaloneBmp = await decodeTexturePreview(
    'bmp',
    new Uint8Array([15]),
    new AbortController().signal,
  );
  assert.equal(standaloneBmp.kind, 'raster');
  assert.equal(standaloneBmp.preview.width, 2);
  standaloneBmp.preview.image.close();

  assert.deepEqual(bitmapTypes.slice(6), ['image/bmp', 'image/bmp', 'image/bmp']);
  assert.equal(closed, 9, 'decoded BMP bitmaps must be closed');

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

console.log('PNG/JPEG/WebP/BMP texture decode verified:', { bitmapTypes, closed });
