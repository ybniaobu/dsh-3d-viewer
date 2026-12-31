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

function encodeFloatPredictor3(values, width, rows, samples, bits, littleEndian) {
  const bytesPerSample = bits >> 3;
  const samplesPerRow = width * samples;
  const bytesPerRow = samplesPerRow * bytesPerSample;
  const data = new Uint8Array(bytesPerRow * rows);
  const view = new DataView(data.buffer);
  for (let index = 0; index < values.length; index += 1) {
    if (bits === 32) view.setFloat32(index * bytesPerSample, values[index], littleEndian);
    else view.setUint16(index * bytesPerSample, values[index], littleEndian);
  }
  const native = new Uint8Array(bytesPerRow);
  for (let y = 0; y < rows; y += 1) {
    const start = y * bytesPerRow;
    native.set(data.subarray(start, start + bytesPerRow));
    for (let sample = 0; sample < samplesPerRow; sample += 1) {
      for (let byteIndex = 0; byteIndex < bytesPerSample; byteIndex += 1) {
        const plane = littleEndian ? bytesPerSample - 1 - byteIndex : byteIndex;
        data[start + plane * samplesPerRow + sample] = native[sample * bytesPerSample + byteIndex];
      }
    }
    for (let index = bytesPerRow - 1; index >= samples; index -= 1) {
      data[start + index] = (data[start + index] - data[start + index - samples]) & 255;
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

const floatWidth = 3;
const floatPixels = [
  [
    [-0.25, 0.25, 0.5, 1],
    [1, NaN, 0.001, 0.75],
    [0.999, 0.125, 0.875, 0],
  ],
  [
    [0, 1, 0.375, 0.625],
    [0.5, 0.75, 0.25, 1],
    [0, 0.25, 1, 0.5],
  ],
  [
    [0.125, 0.875, 0.5, 1],
    [1, 0, 0.5, 0],
    [0.001, 0.25, 0.75, 1],
  ],
];
const floatExpected = [
  [[0, 137, 188, 255], [255, 0, 3, 191], [255, 99, 240, 0]],
  [[0, 255, 165, 159], [188, 225, 137, 255], [0, 137, 255, 128]],
  [[99, 240, 188, 255], [255, 0, 188, 0], [3, 137, 225, 255]],
];
const floatValues = floatPixels.flat(2);
const floatSegments = [];
for (let strip = 0; strip < 2; strip += 1) {
  const rows = Math.min(rowsPerStrip, 3 - strip * rowsPerStrip);
  const start = strip * rowsPerStrip * floatWidth * 4;
  const values = floatValues.slice(start, start + rows * floatWidth * 4);
  floatSegments.push(deflateSync(
    encodeFloatPredictor3(values, floatWidth, rows, 4, 32, true),
  ));
}
const float32 = await decodeTiff(makeTiff({
  width: floatWidth,
  height: 3,
  rowsPerStrip,
  bitsPerSample: 32,
  samplesPerPixel: 4,
  sampleFormat: 3,
  compression: 8,
  predictor: 3,
  extraSamples: [2],
  segments: floatSegments,
}));
assertPixels(float32, floatWidth, 3, (x, y) => floatExpected[y][x]);
float32.dispose();

const beFloatValues = [
  -0.25, 0.25, 0.5, 1,
  1, NaN, 0.001, 0.75,
  0, 1, 0.375, 0.625,
  0.5, 0.75, 0.25, 1,
];
const beFloat = await decodeTiff(makeTiff({
  width: 2,
  height: 2,
  littleEndian: false,
  bitsPerSample: 32,
  samplesPerPixel: 4,
  sampleFormat: 3,
  predictor: 3,
  extraSamples: [2],
  segments: [encodeFloatPredictor3(beFloatValues, 2, 2, 4, 32, false)],
}));
assertPixels(beFloat, 2, 2, (x, y) => floatExpected[y][x]);
beFloat.dispose();

const hdrFloat = await decodeTiff(makeTiff({
  width: 2,
  height: 1,
  bitsPerSample: 32,
  samplesPerPixel: 4,
  sampleFormat: 3,
  compression: 8,
  predictor: 3,
  extraSamples: [2],
  segments: [deflateSync(encodeFloatPredictor3([
    2, 4, 0.5, 1,
    0.25, 10, 0, 0.5,
  ], 2, 1, 4, 32, true))],
}));
assertPixels(hdrFloat, 2, 1, (x) => (x === 0
  ? [213, 231, 156, 255]
  : [124, 245, 0, 128]));
hdrFloat.dispose();

const halfFloatValues = [0x3c00, 0x3800, 0xbc00, 0x0000, 0x7e00, 0x3555];
const halfFloat = await decodeTiff(makeTiff({
  width: 2,
  height: 1,
  bitsPerSample: 16,
  sampleFormat: 3,
  predictor: 3,
  segments: [encodeFloatPredictor3(halfFloatValues, 2, 1, 3, 16, true)],
}));
assertPixels(halfFloat, 2, 1, (x) => (x === 0
  ? [255, 188, 0, 255]
  : [0, 0, 156, 255]));
halfFloat.dispose();

const planarFloatSegments = [[0.25, 0.5], [0.5, 0.75], [0.75, 1]].map((values) => {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setFloat32(index * 4, value, true));
  return bytes;
});
const planarFloat = await decodeTiff(makeTiff({
  width: 2,
  height: 1,
  bitsPerSample: 32,
  sampleFormat: 3,
  planar: 2,
  segments: planarFloatSegments,
}));
assertPixels(planarFloat, 2, 1, (x) => (x === 0
  ? [137, 188, 225, 255]
  : [188, 225, 255, 255]));
planarFloat.dispose();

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
await assert.rejects(
  () => decodeTiff(makeTiff({
    width: 1,
    height: 1,
    sampleFormat: 2,
    segments: [new Uint8Array(3)],
  })),
  /Only unsigned integer and IEEE floating-point TIFF samples are supported/,
);
await assert.rejects(
  () => decodeTiff(makeTiff({
    width: 1,
    height: 1,
    bitsPerSample: 8,
    sampleFormat: 3,
    segments: [new Uint8Array(3)],
  })),
  /Unsupported floating-point TIFF sample depth: 8/,
);
await assert.rejects(
  () => decodeTiff(makeTiff({
    width: 1,
    height: 1,
    predictor: 3,
    segments: [new Uint8Array(3)],
  })),
  /TIFF Predictor 3 requires floating-point samples/,
);
await assert.rejects(
  () => decodeTiff(makeTiff({
    width: 1,
    height: 1,
    bitsPerSample: 32,
    sampleFormat: 3,
    predictor: 2,
    segments: [new Uint8Array(12)],
  })),
  /TIFF Predictor 2 is not supported for floating-point samples/,
);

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

console.log('TIFF texture decode verified: LZW, PackBits, Deflate, integer and floating-point predictors, tiles, planar, palette, linear-to-sRGB and HDR-tone-mapped 16/32-bit floats, orientation, workspace.');
