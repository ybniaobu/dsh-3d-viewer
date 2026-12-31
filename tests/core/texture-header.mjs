import assert from 'node:assert/strict';
import {
  assertTextureHeaderDimensions,
  readTextureHeaderDimensions,
} from '../../src/core/texture-header.js';
import { MAX_TEXTURE_DIMENSION } from '../../src/core/limits.js';
import { makeDds } from '../helpers/fixtures.js';
import { makeTiff } from '../helpers/tiff.js';

function tga(width, height) {
  const bytes = new Uint8Array(18);
  bytes[12] = width & 0xff;
  bytes[13] = (width >> 8) & 0xff;
  bytes[14] = height & 0xff;
  bytes[15] = (height >> 8) & 0xff;
  return bytes;
}

function png(width, height) {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  bytes.set([width >>> 24, (width >>> 16) & 0xff, (width >>> 8) & 0xff, width & 0xff], 16);
  bytes.set([height >>> 24, (height >>> 16) & 0xff, (height >>> 8) & 0xff, height & 0xff], 20);
  return bytes;
}

function webpChunk(type, data) {
  const bytes = new Uint8Array(12 + 8 + data.length + (data.length & 1));
  const view = new DataView(bytes.buffer);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  for (let index = 0; index < 4; index += 1) {
    bytes[12 + index] = type.charCodeAt(index);
  }
  view.setUint32(16, data.length, true);
  bytes.set(data, 20);
  return bytes;
}

function webpLossy(width, height) {
  const data = new Uint8Array(10);
  data.set([0x9d, 0x01, 0x2a], 3);
  const view = new DataView(data.buffer);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return webpChunk('VP8 ', data);
}

function webpLossless(width, height) {
  const data = new Uint8Array(5);
  data[0] = 0x2f;
  new DataView(data.buffer).setUint32(
    1,
    ((width - 1) | ((height - 1) << 14)) >>> 0,
    true,
  );
  return webpChunk('VP8L', data);
}

function webpExtended(width, height) {
  const data = new Uint8Array(10);
  const encodedWidth = width - 1;
  const encodedHeight = height - 1;
  data[4] = encodedWidth & 0xff;
  data[5] = (encodedWidth >>> 8) & 0xff;
  data[6] = (encodedWidth >>> 16) & 0xff;
  data[7] = encodedHeight & 0xff;
  data[8] = (encodedHeight >>> 8) & 0xff;
  data[9] = (encodedHeight >>> 16) & 0xff;
  return webpChunk('VP8X', data);
}

function bmp(width, height, topDown = false) {
  const bytes = new Uint8Array(54);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, bytes.length, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, topDown ? -height : height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  return bytes;
}

function bmpCore(width, height) {
  const bytes = new Uint8Array(26);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, bytes.length, true);
  view.setUint32(14, 12, true);
  view.setUint16(18, width, true);
  view.setUint16(20, height, true);
  return bytes;
}

function hdr(width, height) {
  return new TextEncoder().encode(
    `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`,
  );
}

function hdrWithComment() {
  return new TextEncoder().encode(
    '#?RADIANCE\n# -Y 1 +X 1\nFORMAT=32-bit_rle_rgbe\n\n-Y 20000 +X 20000\n',
  );
}

function hdrWithLongHeader() {
  return new TextEncoder().encode(
    `#?RADIANCE\n# ${'x'.repeat(5000)}\nFORMAT=32-bit_rle_rgbe\n\n-Y 20000 +X 20000\n`,
  );
}

function hdrWithTooLongHeader() {
  return new TextEncoder().encode(
    `#?RADIANCE\n# ${'x'.repeat(64 * 1024 + 10)}\n\n-Y 1 +X 1\n`,
  );
}

function exr(width, height) {
  const parts = [];
  const pushString = (value) => {
    for (const character of value) parts.push(character.charCodeAt(0));
    parts.push(0);
  };
  const pushInt = (value) => {
    parts.push(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff);
  };
  pushInt(20000630);
  pushInt(2);
  pushString('dataWindow');
  pushString('box2i');
  pushInt(16);
  pushInt(0);
  pushInt(0);
  pushInt(width - 1);
  pushInt(height - 1);
  parts.push(0);
  return new Uint8Array(parts);
}

assert.deepEqual(readTextureHeaderDimensions('tga', tga(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('png', png(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('webp', webpLossy(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('webp', webpLossless(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('webp', webpExtended(1024, 512)), { width: 1024, height: 512 });
assert.equal(readTextureHeaderDimensions('webp', new Uint8Array(20)), null, 'invalid WebP headers must be ignored');
assert.deepEqual(readTextureHeaderDimensions('bmp', bmp(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(
  readTextureHeaderDimensions('bmp', bmp(1024, 512, true)),
  { width: 1024, height: 512 },
  'top-down BMP heights must be normalized',
);
assert.deepEqual(readTextureHeaderDimensions('bmp', bmpCore(1024, 512)), { width: 1024, height: 512 });
assert.equal(readTextureHeaderDimensions('bmp', new Uint8Array(54)), null, 'invalid BMP headers must be ignored');
assert.deepEqual(readTextureHeaderDimensions('dds', makeDds()), { width: 4, height: 4 });
assert.deepEqual(
  readTextureHeaderDimensions('tiff', makeTiff({
    width: 1024,
    height: 512,
    segments: [new Uint8Array()],
  })),
  { width: 1024, height: 512 },
);
assert.deepEqual(
  readTextureHeaderDimensions('tiff', makeTiff({
    width: 1024,
    height: 512,
    littleEndian: false,
    segments: [new Uint8Array()],
  })),
  { width: 1024, height: 512 },
);
assert.equal(readTextureHeaderDimensions('dds', new Uint8Array(128)), null, 'invalid DDS headers must be ignored');
assert.deepEqual(readTextureHeaderDimensions('hdr', hdr(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('exr', exr(1024, 512)), { width: 1024, height: 512 });
assert.deepEqual(readTextureHeaderDimensions('hdr', hdrWithComment()), {
  width: 20000,
  height: 20000,
});
assert.deepEqual(readTextureHeaderDimensions('hdr', hdrWithLongHeader()), {
  width: 20000,
  height: 20000,
});
assert.equal(readTextureHeaderDimensions('hdr', hdrWithTooLongHeader()), null);

assert.throws(
  () => assertTextureHeaderDimensions('tga', tga(MAX_TEXTURE_DIMENSION + 1, 1)),
  /edge limit/,
);
assert.throws(
  () => assertTextureHeaderDimensions('webp', webpExtended(MAX_TEXTURE_DIMENSION + 1, 1)),
  /edge limit/,
  'WebP dimensions must be checked before decoding',
);
assert.throws(
  () => assertTextureHeaderDimensions('bmp', bmp(MAX_TEXTURE_DIMENSION + 1, 1)),
  /edge limit/,
  'BMP dimensions must be checked before decoding',
);
assert.throws(
  () => assertTextureHeaderDimensions('dds', makeDds({ width: MAX_TEXTURE_DIMENSION + 1, height: 1 })),
  /edge limit/,
  'DDS dimensions must be checked before decoding',
);
assert.throws(
  () => assertTextureHeaderDimensions('tiff', makeTiff({
    width: MAX_TEXTURE_DIMENSION + 1,
    height: 1,
    segments: [new Uint8Array()],
  })),
  /edge limit/,
  'TIFF dimensions must be checked before decoding',
);
assert.throws(
  () => assertTextureHeaderDimensions('hdr', hdrWithComment()),
  /edge limit/,
  'comments must not spoof a smaller HDR resolution',
);
assert.throws(
  () => assertTextureHeaderDimensions('hdr', hdrWithLongHeader()),
  /edge limit/,
  'a header beyond 4 KiB must still reach the dimension check',
);
assert.throws(
  () => assertTextureHeaderDimensions('hdr', hdrWithTooLongHeader()),
  /header limit/,
  'an oversized HDR header must be rejected before decoding',
);

console.log('Texture header limits verified:', {
  tga: readTextureHeaderDimensions('tga', tga(1024, 512)),
  png: readTextureHeaderDimensions('png', png(1024, 512)),
  webp: readTextureHeaderDimensions('webp', webpLossy(1024, 512)),
  bmp: readTextureHeaderDimensions('bmp', bmp(1024, 512)),
  dds: readTextureHeaderDimensions('dds', makeDds()),
  hdr: readTextureHeaderDimensions('hdr', hdr(1024, 512)),
  exr: readTextureHeaderDimensions('exr', exr(1024, 512)),
});
