import assert from 'node:assert/strict';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';

const originalCreateImageBitmap = globalThis.createImageBitmap;
const png = new Uint8Array(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
png.set([0x49, 0x48, 0x44, 0x52], 12);
const view = new DataView(png.buffer);
view.setUint32(16, 1);
view.setUint32(20, 1);

const webp = new Uint8Array(26);
webp.set([0x52, 0x49, 0x46, 0x46], 0);
webp.set([0x57, 0x45, 0x42, 0x50], 8);
webp.set([0x56, 0x50, 0x38, 0x4c], 12);
const webpView = new DataView(webp.buffer);
webpView.setUint32(4, webp.length - 8, true);
webpView.setUint32(16, 5, true);
webp[20] = 0x2f;
webpView.setUint32(21, 0, true);

const bmp = new Uint8Array(54);
const bmpView = new DataView(bmp.buffer);
bmp[0] = 0x42;
bmp[1] = 0x4d;
bmpView.setUint32(2, bmp.length, true);
bmpView.setUint32(10, bmp.length, true);
bmpView.setUint32(14, 40, true);
bmpView.setInt32(18, 1, true);
bmpView.setInt32(22, 1, true);

const calls = [];
let closed = 0;
globalThis.createImageBitmap = async (blob, options) => {
  calls.push({
    type: blob.type,
    orientation: options?.imageOrientation ?? 'none',
    premultiplyAlpha: options?.premultiplyAlpha,
    colorSpaceConversion: options?.colorSpaceConversion,
  });
  return {
    width: 1,
    height: 1,
    close() {
      closed += 1;
    },
  };
};

try {
  const assets = createWorkspaceAssetLoader({
    readFile: async (path) => ({
      ok: true,
      value: {
        data: path.endsWith('.webp') ? webp : path.endsWith('.bmp') ? bmp : png,
      },
    }),
    onWarn: () => {},
  });
  const handler = assets.manager.getHandler('texture.png');

  const flippedTarget = handler.load('a.png');
  await assets.settle();
  assert.equal(calls.length, 1, 'a PNG texture should decode through createImageBitmap');
  assert.equal(calls[0].type, 'image/png');
  assert.equal(calls[0].orientation, 'flipY');
  assert.equal(calls[0].premultiplyAlpha, 'none');
  assert.equal(calls[0].colorSpaceConversion, 'none');
  assert.equal(flippedTarget.flipY, false, 'the flipped bitmap already carries the texture orientation');
  assert.ok(flippedTarget.image, 'the model texture must receive the decoded bitmap');

  const unflippedTarget = handler.load('b.png');
  unflippedTarget.flipY = false;
  await assets.settle();
  assert.deepEqual(calls.slice(1), [
    {
      type: 'image/png',
      orientation: 'flipY',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    },
    {
      type: 'image/png',
      orientation: 'none',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    },
  ], 'an unflipped target gets a lazily decoded unflipped variant');

  const webpTarget = handler.load('texture.webp');
  await assets.settle();
  assert.equal(calls.length, 4, 'a WebP texture should decode through createImageBitmap');
  assert.deepEqual(calls[3], {
    type: 'image/webp',
    orientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  assert.ok(webpTarget.image, 'the WebP model texture must receive the decoded bitmap');

  const bmpTarget = handler.load('texture.bmp');
  await assets.settle();
  assert.equal(calls.length, 5, 'a BMP texture should decode through createImageBitmap');
  assert.deepEqual(calls[4], {
    type: 'image/bmp',
    orientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  assert.ok(bmpTarget.image, 'the BMP model texture must receive the decoded bitmap');

  assets.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(closed >= 5, 'cache disposal must close all bitmap variants');
  await assets.settle();
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
}

console.log('ImageBitmap model textures verified:', { calls, closed });
