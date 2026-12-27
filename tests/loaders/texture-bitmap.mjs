import assert from 'node:assert/strict';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';

const originalCreateImageBitmap = globalThis.createImageBitmap;
const png = new Uint8Array(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
png.set([0x49, 0x48, 0x44, 0x52], 12);
const view = new DataView(png.buffer);
view.setUint32(16, 1);
view.setUint32(20, 1);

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
    readFile: async () => ({ ok: true, value: { data: png } }),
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

  assets.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(closed >= 3, 'cache disposal must close both bitmap variants');
  await assets.settle();
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
}

console.log('ImageBitmap model textures verified:', { calls, closed });
