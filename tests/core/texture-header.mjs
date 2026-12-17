import assert from 'node:assert/strict';
import {
  assertTextureHeaderDimensions,
  readTextureHeaderDimensions,
} from '../../src/core/texture-header.js';
import { MAX_TEXTURE_DIMENSION } from '../../src/core/limits.js';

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
  hdr: readTextureHeaderDimensions('hdr', hdr(1024, 512)),
  exr: readTextureHeaderDimensions('exr', exr(1024, 512)),
});
