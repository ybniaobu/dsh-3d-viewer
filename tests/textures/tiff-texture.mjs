import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { UnsignedByteType } from 'three';
import { readTextureHeaderDimensions } from '../../src/core/texture-header.js';
import { textureChannels } from '../../src/core/texture-channels.js';
import { makeTiff } from '../helpers/tiff.js';
import { decodeTiff } from '../../src/loaders/chunks/tex-tiff.js';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';
import { decodeWorkspaceTexture } from '../../src/loaders/workspace/texture-decode.js';

function fixture(name) {
  return readFileSync(new URL(`../fixtures/tiff/${name}`, import.meta.url));
}

function rgb(x, y) {
  return [(x * 7 + y * 3) & 255, (y * 5 + x * 11) & 255, (x * y + 17) & 255];
}

function alpha(x, y) {
  return (y * 8 + x * 3) & 255;
}

function assertPixels(texture, width, height, expected) {
  const { data } = texture.image;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      assert.deepEqual([...data.slice(offset, offset + 4)], expected(x, y));
    }
  }
}

function rgbBytes(width, height, color) {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(color(x, y), (y * width + x) * 3);
    }
  }
  return data;
}

const rgbLzw = fixture('rgb-lzw.tif');
const decodedLzw = await decodeTiff(rgbLzw);
assert.equal(decodedLzw.image.width, 32);
assert.equal(decodedLzw.image.height, 32);
assert.equal(decodedLzw.type, UnsignedByteType);
assert.equal(decodedLzw.flipY, true);
assertPixels(decodedLzw, 32, 32, (x, y) => [...rgb(x, y), 255]);
assert.deepEqual(readTextureHeaderDimensions('tiff', rgbLzw), { width: 32, height: 32 });
assert.deepEqual(textureChannels('tiff', rgbLzw), {
  r: true, g: true, b: true, a: false,
});
decodedLzw.dispose();

const rgbaLzw = await decodeTiff(fixture('rgba-lzw.tif'));
assertPixels(rgbaLzw, 32, 32, (x, y) => [...rgb(x, y), alpha(x, y)]);
assert.deepEqual(textureChannels('tiff', fixture('rgba-lzw.tif')), {
  r: true, g: true, b: true, a: true,
});
rgbaLzw.dispose();

const packBits = await decodeTiff(fixture('rgb-packbits.tif'));
assertPixels(packBits, 32, 32, (x, y) => [...rgb(x, y), 255]);
packBits.dispose();

const bigEndian = await decodeTiff(makeTiff({
  width: 3,
  height: 2,
  littleEndian: false,
  segments: [rgbBytes(3, 2, (x, y) => [
    (x * 19 + y * 7) & 255,
    (x * 11 + y * 23) & 255,
    (x * y + 31) & 255,
  ])],
}));
assertPixels(bigEndian, 3, 2, (x, y) => [
  (x * 19 + y * 7) & 255,
  (x * 11 + y * 23) & 255,
  (x * y + 31) & 255,
  255,
]);
bigEndian.dispose();

const tileWidth = 4;
const tileLength = 2;
const tileAcross = 2;
const tileDown = 2;
const tileSegments = [];
for (let tileY = 0; tileY < tileDown; tileY += 1) {
  for (let tileX = 0; tileX < tileAcross; tileX += 1) {
    const tile = new Uint8Array(tileWidth * tileLength * 3);
    for (let y = 0; y < tileLength; y += 1) {
      for (let x = 0; x < tileWidth; x += 1) {
        const globalX = tileX * tileWidth + x;
        const globalY = tileY * tileLength + y;
        tile.set(
          globalX < 5 && globalY < 3
            ? [(globalX * 10 + globalY) & 255, 100 + globalX, 200 + globalY]
            : [0, 0, 0],
          (y * tileWidth + x) * 3,
        );
      }
    }
    tileSegments.push(tile);
  }
}
const tiled = await decodeTiff(makeTiff({
  width: 5,
  height: 3,
  tileWidth,
  tileLength,
  segments: tileSegments,
}));
assertPixels(tiled, 5, 3, (x, y) => [(x * 10 + y) & 255, 100 + x, 200 + y, 255]);
tiled.dispose();

const planarSegments = [0, 1, 2].map((channel) => {
  const plane = new Uint8Array(3 * 2);
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 3; x += 1) plane[y * 3 + x] = rgb(x, y)[channel];
  }
  return plane;
});
const planar = await decodeTiff(makeTiff({
  width: 3,
  height: 2,
  planar: 2,
  segments: planarSegments,
}));
assertPixels(planar, 3, 2, (x, y) => [...rgb(x, y), 255]);
planar.dispose();

const predictorWidth = 4;
const predictorHeight = 3;
const rowsPerStrip = 2;
const predictorSegments = [];
for (let strip = 0; strip < 2; strip += 1) {
  const rows = Math.min(rowsPerStrip, predictorHeight - strip * rowsPerStrip);
  const raw = rgbBytes(predictorWidth, rows, (x, y) => rgb(x, y + strip * rowsPerStrip));
  const predicted = new Uint8Array(raw);
  for (let y = 0; y < rows; y += 1) {
    for (let index = predictorWidth * 3 - 1; index >= 3; index -= 1) {
      const offset = y * predictorWidth * 3 + index;
      predicted[offset] = (predicted[offset] - predicted[offset - 3]) & 255;
    }
  }
  predictorSegments.push(deflateSync(predicted));
}
const predictor = await decodeTiff(makeTiff({
  width: predictorWidth,
  height: predictorHeight,
  rowsPerStrip,
  compression: 8,
  predictor: 2,
  segments: predictorSegments,
}));
assertPixels(predictor, predictorWidth, predictorHeight, (x, y) => [...rgb(x, y), 255]);
predictor.dispose();

const palette = [];
for (let index = 0; index < 16; index += 1) {
  palette[index] = index * 0x1111;
  palette[16 + index] = (15 - index) * 0x1111;
  palette[32 + index] = ((index * 5) & 15) * 0x1111;
}
const paletteDds = await decodeTiff(makeTiff({
  width: 3,
  height: 1,
  bitsPerSample: 4,
  samplesPerPixel: 1,
  photometric: 3,
  palette,
  segments: [new Uint8Array([0x25, 0x70])],
}));
for (const [index, paletteIndex] of [2, 5, 7].entries()) {
  const offset = index * 4;
  assert.deepEqual([...paletteDds.image.data.slice(offset, offset + 4)], [
    palette[paletteIndex] >> 8,
    palette[16 + paletteIndex] >> 8,
    palette[32 + paletteIndex] >> 8,
    255,
  ]);
}
assert.deepEqual(textureChannels('tiff', makeTiff({
  width: 3,
  height: 1,
  bitsPerSample: 4,
  samplesPerPixel: 1,
  photometric: 3,
  palette,
  segments: [new Uint8Array([0x25, 0x70])],
})), { r: true, g: true, b: true, a: false });
paletteDds.dispose();

const halfWidth = 2;
const halfHeight = 2;
const halfValues = (x, y) => [0x1200 + x, 0x3400 + y, 0x5600 + x + y];
const halfRaw = new Uint8Array(halfWidth * halfHeight * 6);
for (let y = 0; y < halfHeight; y += 1) {
  for (let x = 0; x < halfWidth; x += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const offset = (y * halfWidth + x) * 6 + channel * 2;
      const value = halfValues(x, y)[channel];
      halfRaw[offset] = value >> 8;
      halfRaw[offset + 1] = value & 255;
    }
  }
}
const halfPredicted = new Uint8Array(halfRaw);
for (let y = 0; y < halfHeight; y += 1) {
  for (let index = halfWidth * 6 - 1; index >= 6; index -= 1) {
    const offset = y * halfWidth * 6 + index;
    halfPredicted[offset] = (halfPredicted[offset] - halfPredicted[offset - 6]) & 255;
  }
}
const half = await decodeTiff(makeTiff({
  width: halfWidth,
  height: halfHeight,
  littleEndian: false,
  bitsPerSample: 16,
  compression: 8,
  predictor: 2,
  segments: [deflateSync(halfPredicted)],
}));
assertPixels(half, halfWidth, halfHeight, (x, y) => [
  ...halfValues(x, y).map((value) => value >> 8),
  255,
]);
half.dispose();

const oriented = await decodeTiff(makeTiff({
  width: 2,
  height: 3,
  orientation: 6,
  segments: [rgbBytes(2, 3, (x, y) => [x, y, 0])],
}));
assert.equal(oriented.image.width, 3);
assert.equal(oriented.image.height, 2);
assertPixels(oriented, 3, 2, (x, y) => [y, 2 - x, 0, 255]);
oriented.dispose();

await assert.rejects(
  () => decodeTiff(makeTiff({
    width: 2,
    height: 2,
    compression: 7,
    segments: [new Uint8Array(12)],
  })),
  /Unsupported TIFF compression: 7/,
);
const bigTiff = new Uint8Array(rgbLzw);
new DataView(bigTiff.buffer).setUint16(2, 43, true);
await assert.rejects(() => decodeTiff(bigTiff), /BigTIFF is not supported/);

const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
const originalWorker = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_TEXTURE_WORKER__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.textures.tiff.js') return { decodeTiff };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};
delete globalThis.__DSH3DV_TEXTURE_WORKER__;
try {
  const workspace = await decodeWorkspaceTexture('tiff', rgbLzw);
  assert.equal(workspace.image.width, 32);
  assertPixels(workspace, 32, 32, (x, y) => [...rgb(x, y), 255]);
  workspace.dispose();

  const warnings = [];
  const assets = createWorkspaceAssetLoader({
    readFile: async () => ({ ok: true, value: { data: rgbLzw } }),
    onWarn: (message) => warnings.push(message),
  });
  const target = assets.manager.getHandler('albedo.tiff').load('albedo.tiff');
  await assets.settle();
  assert.equal(target.image.width, 32);
  assert.deepEqual([...target.image.data.slice(0, 4)], [...rgb(0, 0), 255]);
  assert.equal(warnings.length, 0);
  assets.dispose();
} finally {
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
  if (originalWorker === undefined) delete globalThis.__DSH3DV_TEXTURE_WORKER__;
  else Object.defineProperty(globalThis, '__DSH3DV_TEXTURE_WORKER__', originalWorker);
}

console.log('TIFF texture decode verified: LZW, PackBits, Deflate, predictor, tiles, planar, palette, 16-bit, orientation, workspace.');
