import assert from 'node:assert/strict';
import { textureChannels } from '../../src/core/texture-channels.js';
import { makeDds, makeHdrHeader, makeTga } from '../helpers/fixtures.js';
import { makeTiff } from '../helpers/tiff.js';

const ALL = { r: true, g: true, b: true, a: true };
const RGB = { r: true, g: true, b: true, a: false };
const RED = { r: true, g: false, b: false, a: false };
const GRAY_ALPHA = { r: true, g: false, b: false, a: true };
const RG = { r: true, g: true, b: false, a: false };

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function setU32le(bytes, offset, value) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function setU32be(bytes, offset, value) {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function text(value) {
  return new TextEncoder().encode(value);
}

function tga(mutate) {
  const bytes = new Uint8Array(makeTga());
  mutate(bytes);
  return bytes;
}

assert.deepEqual(textureChannels('tga', tga(() => {})), RGB, '24-bit TGA is RGB');
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[16] = 32; bytes[17] = 8; })),
  ALL,
  '32-bit TGA exposes alpha',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[16] = 16; bytes[17] = 1; })),
  ALL,
  '16-bit TGA with an alpha bit exposes alpha',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[16] = 16; bytes[17] = 0; })),
  RGB,
  '16-bit TGA without attribute bits stays RGB',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[2] = 3; bytes[16] = 8; })),
  RED,
  '8-bit grayscale TGA has one channel',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[2] = 11; bytes[16] = 16; })),
  GRAY_ALPHA,
  '16-bit grayscale TGA has gray plus alpha',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[2] = 1; bytes[7] = 24; })),
  RGB,
  '24-bit color-mapped TGA is RGB',
);
assert.deepEqual(
  textureChannels('tga', tga((bytes) => { bytes[2] = 1; bytes[7] = 32; })),
  ALL,
  '32-bit color-mapped TGA exposes alpha',
);

for (const [dxgi, expected, name] of [
  [71, ALL, 'BC1'],
  [75, ALL, 'BC2'],
  [78, ALL, 'BC3'],
  [80, RED, 'BC4'],
  [83, RG, 'BC5'],
  [95, RGB, 'BC6H'],
  [96, RGB, 'signed BC6H'],
  [98, ALL, 'BC7'],
]) {
  assert.deepEqual(
    textureChannels('dds', makeDds({
      fourCC: 'DX10',
      dx10Format: dxgi,
      data: new Uint8Array(16),
    })),
    expected,
    `DDS ${name} channel availability`,
  );
}

for (const [fourCC, expected, name] of [
  ['DXT1', ALL, 'DXT1'],
  ['DXT3', ALL, 'DXT3'],
  ['DXT5', ALL, 'DXT5'],
  ['ATI1', RED, 'ATI1'],
  ['ATI2', RG, 'ATI2'],
]) {
  assert.deepEqual(
    textureChannels('dds', makeDds({
      fourCC,
      data: new Uint8Array(16),
    })),
    expected,
    `legacy DDS ${name} channel availability`,
  );
}

const rgbDds = makeDds({
  fourCC: null,
  pfFlags: 0x40,
  bitCount: 24,
  rMask: 0x00ff0000,
  gMask: 0x0000ff00,
  bMask: 0x000000ff,
  data: new Uint8Array(12),
});
assert.deepEqual(textureChannels('dds', rgbDds), RGB, 'uncompressed 24-bit DDS is RGB');

const rgbaDds = makeDds({
  fourCC: null,
  pfFlags: 0x40,
  bitCount: 32,
  rMask: 0x000000ff,
  gMask: 0x0000ff00,
  bMask: 0x00ff0000,
  aMask: 0xff000000,
  data: new Uint8Array(16),
});
assert.deepEqual(textureChannels('dds', rgbaDds), ALL, 'uncompressed DDS alpha mask exposes alpha');

const noAlphaDds = makeDds({
  fourCC: null,
  pfFlags: 0x40,
  bitCount: 32,
  rMask: 0x000000ff,
  gMask: 0x0000ff00,
  bMask: 0x00ff0000,
  aMask: 0,
  data: new Uint8Array(16),
});
assert.deepEqual(textureChannels('dds', noAlphaDds), RGB, 'a zero alpha mask does not expose alpha');

const redOnlyDds = makeDds({
  fourCC: null,
  pfFlags: 0x40,
  bitCount: 8,
  rMask: 0xff,
  data: new Uint8Array(4),
});
assert.deepEqual(textureChannels('dds', redOnlyDds), RED, 'a red-only mask exposes one channel');

function pngChunk(type, data) {
  const bytes = new Uint8Array(12 + data.length);
  setU32be(bytes, 0, data.length);
  bytes.set(text(type), 4);
  bytes.set(data, 8);
  return bytes;
}

function png(colorType, transparency = false) {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  setU32be(ihdr, 0, 1);
  setU32be(ihdr, 4, 1);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const chunks = [signature, pngChunk('IHDR', ihdr)];
  if (transparency) chunks.push(pngChunk('tRNS', new Uint8Array([0])));
  chunks.push(pngChunk('IEND', new Uint8Array()));
  return concat(...chunks);
}

assert.deepEqual(textureChannels('png', png(0)), RED, 'grayscale PNG has one channel');
assert.deepEqual(textureChannels('png', png(0, true)), GRAY_ALPHA, 'grayscale PNG tRNS exposes alpha');
assert.deepEqual(textureChannels('png', png(2)), RGB, 'RGB PNG has no alpha');
assert.deepEqual(textureChannels('png', png(2, true)), ALL, 'RGB PNG tRNS exposes alpha');
assert.deepEqual(textureChannels('png', png(3)), RGB, 'palette PNG is RGB without tRNS');
assert.deepEqual(textureChannels('png', png(3, true)), ALL, 'palette PNG tRNS exposes alpha');
assert.deepEqual(textureChannels('png', png(4)), GRAY_ALPHA, 'grayscale+alpha PNG exposes alpha');
assert.deepEqual(textureChannels('png', png(6)), ALL, 'RGBA PNG exposes all channels');

assert.deepEqual(
  textureChannels('jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  RGB,
  'JPEG has no alpha channel',
);

function webpChunk(type, data) {
  const bytes = new Uint8Array(8 + data.length + (data.length & 1));
  bytes.set(text(type), 0);
  setU32le(bytes, 4, data.length);
  bytes.set(data, 8);
  return bytes;
}

function webp(...chunks) {
  const body = concat(...chunks);
  const bytes = new Uint8Array(12 + body.length);
  bytes.set(text('RIFF'), 0);
  setU32le(bytes, 4, body.length + 4);
  bytes.set(text('WEBP'), 8);
  bytes.set(body, 12);
  return bytes;
}

const vp8xRgb = new Uint8Array(10);
assert.deepEqual(textureChannels('webp', webp(webpChunk('VP8X', vp8xRgb))), RGB, 'opaque WebP is RGB');
const vp8xAlpha = new Uint8Array(10);
vp8xAlpha[0] = 0x10;
assert.deepEqual(
  textureChannels('webp', webp(webpChunk('VP8X', vp8xAlpha))),
  ALL,
  'WebP VP8X alpha flag exposes alpha',
);
const vp8lOpaque = new Uint8Array(5);
vp8lOpaque[0] = 0x2f;
assert.deepEqual(
  textureChannels('webp', webp(webpChunk('VP8L', vp8lOpaque))),
  RGB,
  'lossless WebP without alpha is RGB',
);
const vp8lAlpha = new Uint8Array(5);
vp8lAlpha[0] = 0x2f;
vp8lAlpha[4] = 0x10;
assert.deepEqual(
  textureChannels('webp', webp(webpChunk('VP8L', vp8lAlpha))),
  ALL,
  'lossless WebP alpha bit exposes alpha',
);
assert.deepEqual(
  textureChannels('webp', webp(webpChunk('VP8 ', new Uint8Array(10)))),
  RGB,
  'lossy simple WebP is RGB',
);

function bmp(bitCount, options = {}) {
  const { compression = 0, pixelOffset = 54 } = options;
  const headerSize = options.headerSize ?? 40;
  const bytes = new Uint8Array(Math.max(54, pixelOffset));
  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  setU32le(bytes, 2, bytes.length);
  setU32le(bytes, 10, pixelOffset);
  setU32le(bytes, 14, headerSize);
  setU32le(bytes, 18, 1);
  setU32le(bytes, 22, 1);
  bytes[26] = 1;
  bytes[28] = bitCount;
  setU32le(bytes, 30, compression);
  return bytes;
}

assert.deepEqual(textureChannels('bmp', bmp(24)), RGB, '24-bit BMP is RGB');
assert.deepEqual(textureChannels('bmp', bmp(32)), ALL, '32-bit BMP exposes alpha');
assert.deepEqual(textureChannels('bmp', bmp(8)), RGB, 'palette BMP has RGB channels');
assert.deepEqual(textureChannels('bmp', bmp(16)), RGB, '16-bit BI_RGB BMP is RGB');
const bitfieldBmp = bmp(16, { compression: 3, pixelOffset: 66 });
assert.deepEqual(textureChannels('bmp', bitfieldBmp), RGB, '16-bit BMP without an alpha mask is RGB');
const alphaBitfieldBmp = bmp(16, { compression: 3, pixelOffset: 70 });
setU32le(alphaBitfieldBmp, 66, 0xf000);
assert.deepEqual(
  textureChannels('bmp', alphaBitfieldBmp),
  ALL,
  '16-bit BMP with an alpha mask exposes alpha',
);

function exrChannel(name) {
  const entry = new Uint8Array(name.length + 17);
  entry.set(text(name), 0);
  entry[name.length + 1] = 2; // HALF
  setU32le(entry, name.length + 9, 1);
  setU32le(entry, name.length + 13, 1);
  return entry;
}

function exr(names) {
  const channelData = concat(
    ...names.map(exrChannel),
    new Uint8Array([0]),
  );
  const attributeName = text('channels');
  const attributeType = text('chlist');
  const attribute = concat(
    attributeName,
    new Uint8Array([0]),
    attributeType,
    new Uint8Array([0]),
    (() => {
      const size = new Uint8Array(4);
      setU32le(size, 0, channelData.length);
      return size;
    })(),
    channelData,
  );
  const magic = new Uint8Array(8);
  magic[0] = 0x76;
  magic[1] = 0x2f;
  magic[2] = 0x31;
  magic[3] = 0x01;
  magic[4] = 0x02;
  return concat(magic, attribute, new Uint8Array([0]));
}

assert.deepEqual(textureChannels('exr', exr(['R', 'G', 'B'])), RGB, 'EXR RGB has no alpha');
assert.deepEqual(textureChannels('exr', exr(['R', 'G', 'B', 'A'])), ALL, 'EXR RGBA exposes alpha');
assert.deepEqual(textureChannels('exr', exr(['Y'])), RED, 'EXR luminance-only is one channel');
assert.deepEqual(
  textureChannels('exr', exr(['Y', 'RY', 'BY'])),
  RGB,
  'EXR Y/RY/BY expands to three color channels',
);

assert.deepEqual(textureChannels('hdr', makeHdrHeader()), RGB, 'Radiance HDR has no alpha');

assert.deepEqual(
  textureChannels('tiff', makeTiff({
    width: 1,
    height: 1,
    segments: [new Uint8Array(3)],
  })),
  RGB,
  'RGB TIFF has no alpha',
);
assert.deepEqual(
  textureChannels('tiff', makeTiff({
    width: 1,
    height: 1,
    samplesPerPixel: 4,
    extraSamples: [2],
    segments: [new Uint8Array(4)],
  })),
  ALL,
  'RGBA TIFF exposes alpha',
);
assert.deepEqual(
  textureChannels('tiff', makeTiff({
    width: 1,
    height: 1,
    samplesPerPixel: 1,
    photometric: 1,
    segments: [new Uint8Array(1)],
  })),
  RED,
  'grayscale TIFF has one channel',
);
assert.deepEqual(
  textureChannels('tiff', makeTiff({
    width: 1,
    height: 1,
    samplesPerPixel: 2,
    photometric: 1,
    extraSamples: [2],
    segments: [new Uint8Array(2)],
  })),
  GRAY_ALPHA,
  'grayscale TIFF with an extra sample exposes alpha',
);
assert.deepEqual(
  textureChannels('tiff', makeTiff({
    width: 1,
    height: 1,
    photometric: 5,
    samplesPerPixel: 4,
    segments: [new Uint8Array(4)],
  })),
  RGB,
  'CMYK TIFF is previewed as RGB',
);

console.log('Texture channel availability verified across all supported formats.');
