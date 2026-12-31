import assert from 'node:assert/strict';
import { RGBAFormat, UnsignedByteType } from 'three';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';
import { decodeDds } from '../../src/loaders/chunks/tex-dds.js';
import { decodeWorkspaceTexture } from '../../src/loaders/workspace/texture-decode.js';
import { makeDds } from '../helpers/fixtures.js';

const RED = 0xf800;
const GREEN = 0x07e0;

function colourBlock(color0, color1, indices = 0) {
  const bytes = new Uint8Array(8);
  bytes[0] = color0 & 0xff;
  bytes[1] = (color0 >>> 8) & 0xff;
  bytes[2] = color1 & 0xff;
  bytes[3] = (color1 >>> 8) & 0xff;
  let bits = 0;
  for (let index = 0; index < 16; index += 1) {
    const value = Array.isArray(indices) ? indices[index] : indices;
    bits |= (value & 3) << (2 * index);
  }
  bytes[4] = bits & 0xff;
  bytes[5] = (bits >>> 8) & 0xff;
  bytes[6] = (bits >>> 16) & 0xff;
  bytes[7] = (bits >>> 24) & 0xff;
  return bytes;
}

function alphaBlock(alpha0, alpha1, indices = 0) {
  const bytes = new Uint8Array(8);
  bytes[0] = alpha0;
  bytes[1] = alpha1;
  for (let index = 0; index < 16; index += 1) {
    const value = Array.isArray(indices) ? indices[index] : indices;
    const bit = index * 3;
    for (let part = 0; part < 3; part += 1) {
      if (((value >> part) & 1) !== 0) {
        const position = bit + part;
        bytes[2 + (position >> 3)] |= 1 << (position & 7);
      }
    }
  }
  return bytes;
}

function concat(...parts) {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function bitWriter() {
  const bytes = new Uint8Array(16);
  let position = 0;
  return {
    bytes,
    write(value, count) {
      for (let index = 0; index < count; index += 1) {
        if (((value >> index) & 1) !== 0) {
          bytes[position >> 3] |= 1 << (position & 7);
        }
        position += 1;
      }
    },
    get position() {
      return position;
    },
  };
}

function bc7Mode6Block(endpoint0, endpoint1, indices = []) {
  const writer = bitWriter();
  writer.write(0, 6);
  writer.write(1, 1);
  for (let channel = 0; channel < 4; channel += 1) {
    writer.write(endpoint0[channel] >> 1, 7);
    writer.write(endpoint1[channel] >> 1, 7);
  }
  writer.write(endpoint0[0] & 1, 1);
  writer.write(endpoint1[0] & 1, 1);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(indices[pixel] ?? 0, pixel === 0 ? 3 : 4);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode5Block(endpoint0, endpoint1, colorIndices, alphaIndices, rotation = 0) {
  const writer = bitWriter();
  writer.write(0, 5);
  writer.write(1, 1);
  writer.write(rotation, 2);
  for (let channel = 0; channel < 3; channel += 1) {
    writer.write(endpoint0[channel] >> 1, 7);
    writer.write(endpoint1[channel] >> 1, 7);
  }
  writer.write(endpoint0[3], 8);
  writer.write(endpoint1[3], 8);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(colorIndices[pixel], pixel === 0 ? 1 : 2);
  }
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(alphaIndices[pixel], pixel === 0 ? 1 : 2);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode4Block(endpoint0, endpoint1, primaryIndices, secondaryIndices, indexSelection = 0) {
  const writer = bitWriter();
  writer.write(0, 4);
  writer.write(1, 1);
  writer.write(0, 2);
  writer.write(indexSelection, 1);
  for (let channel = 0; channel < 3; channel += 1) {
    writer.write(endpoint0[channel] >> 3, 5);
    writer.write(endpoint1[channel] >> 3, 5);
  }
  writer.write(endpoint0[3] >> 2, 6);
  writer.write(endpoint1[3] >> 2, 6);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(primaryIndices[pixel], pixel === 0 ? 1 : 2);
  }
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(secondaryIndices[pixel], pixel === 0 ? 2 : 3);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode7Block(endpoints, indices) {
  const writer = bitWriter();
  writer.write(0, 7);
  writer.write(1, 1);
  writer.write(0, 6);
  for (let channel = 0; channel < 4; channel += 1) {
    for (const endpoint of endpoints) writer.write(endpoint[channel] >> 3, 5);
  }
  for (const endpoint of endpoints) writer.write(endpoint[0] & 1, 1);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const anchor = pixel === 0 || pixel === 15;
    writer.write(indices[pixel], anchor ? 1 : 2);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode0Block(endpoints, indices) {
  const writer = bitWriter();
  writer.write(1, 1);
  writer.write(0, 4);
  for (let channel = 0; channel < 3; channel += 1) {
    for (const endpoint of endpoints) writer.write(endpoint[channel] >> 4, 4);
  }
  for (const endpoint of endpoints) writer.write(endpoint[0] & 1, 1);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const anchor = pixel === 0 || pixel === 3 || pixel === 15;
    writer.write(indices[pixel], anchor ? 2 : 3);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode1Block(endpoints) {
  const writer = bitWriter();
  writer.write(0, 1);
  writer.write(1, 1);
  writer.write(0, 6);
  for (let channel = 0; channel < 3; channel += 1) {
    for (const endpoint of endpoints) writer.write(endpoint[channel] >> 2, 6);
  }
  for (let subset = 0; subset < 2; subset += 1) {
    writer.write(endpoints[subset * 2][0] & 1, 1);
  }
  for (let pixel = 0; pixel < 16; pixel += 1) {
    writer.write(0, pixel === 0 || pixel === 15 ? 2 : 3);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode2Block(endpoints) {
  const writer = bitWriter();
  writer.write(0, 2);
  writer.write(1, 1);
  writer.write(0, 6);
  for (let channel = 0; channel < 3; channel += 1) {
    for (const endpoint of endpoints) writer.write(endpoint[channel] >> 3, 5);
  }
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const anchor = pixel === 0 || pixel === 3 || pixel === 15;
    writer.write(0, anchor ? 1 : 2);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

function bc7Mode3Block(endpoints) {
  const writer = bitWriter();
  writer.write(0, 3);
  writer.write(1, 1);
  writer.write(0, 6);
  for (let channel = 0; channel < 3; channel += 1) {
    for (const endpoint of endpoints) writer.write(endpoint[channel] >> 1, 7);
  }
  for (const endpoint of endpoints) writer.write(endpoint[0] & 1, 1);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const anchor = pixel === 0 || pixel === 15;
    writer.write(0, anchor ? 1 : 2);
  }
  assert.equal(writer.position, 128);
  return writer.bytes;
}

// DXT1 / BC1: opaque red and one-bit transparency.
const dxt1 = decodeDds(makeDds({ fourCC: 'DXT1', data: colourBlock(RED, GREEN) }));
assert.equal(dxt1.image.width, 4);
assert.equal(dxt1.image.height, 4);
assert.deepEqual([...dxt1.image.data.slice(0, 4)], [255, 0, 0, 255]);
assert.equal(dxt1.format, RGBAFormat);
assert.equal(dxt1.type, UnsignedByteType);
assert.equal(dxt1.flipY, false);
assert.equal(dxt1.generateMipmaps, true);
dxt1.dispose();

const dxt1Transparent = decodeDds(makeDds({
  fourCC: 'DXT1',
  data: colourBlock(0, 0xffff, 3),
}));
assert.deepEqual([...dxt1Transparent.image.data.slice(0, 4)], [0, 0, 0, 0]);
dxt1Transparent.dispose();

// DXT3 / BC2: explicit four-bit alpha.
const dxt3 = decodeDds(makeDds({
  fourCC: 'DXT3',
  data: concat(new Uint8Array(8).fill(0x88), colourBlock(RED, GREEN)),
}));
assert.deepEqual([...dxt3.image.data.slice(0, 4)], [255, 0, 0, 136]);
dxt3.dispose();

// DXT5 / BC3: interpolated alpha.
const dxt5 = decodeDds(makeDds({
  fourCC: 'DXT5',
  data: concat(alphaBlock(255, 0, 2), colourBlock(RED, GREEN)),
}));
assert.equal(dxt5.image.data[0], 255);
assert.equal(dxt5.image.data[3], 219);
dxt5.dispose();

// BC4 / BC5 via legacy ATI tags and DX10.
const bc4 = decodeDds(makeDds({
  fourCC: 'ATI1',
  data: alphaBlock(128, 128, 0),
}));
assert.deepEqual([...bc4.image.data.slice(0, 4)], [128, 128, 128, 255]);
bc4.dispose();

const bc5 = decodeDds(makeDds({
  fourCC: 'ATI2',
  data: concat(alphaBlock(128, 128, 0), alphaBlock(128, 128, 0)),
}));
assert.deepEqual([...bc5.image.data.slice(0, 4)], [128, 128, 255, 255]);
bc5.dispose();

const bc5Dx10 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 83,
  data: concat(alphaBlock(128, 128, 0), alphaBlock(128, 128, 0)),
}));
assert.deepEqual([...bc5Dx10.image.data.slice(0, 4)], [128, 128, 255, 255]);
bc5Dx10.dispose();

// BC7 modes 0, 5, 6, and 7.
const bc7Uniform = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode6Block([128, 128, 128, 128], [128, 128, 128, 128]),
}));
assert.deepEqual([...bc7Uniform.image.data.slice(0, 4)], [128, 128, 128, 128]);
assert.deepEqual([...bc7Uniform.image.data.slice(-4)], [128, 128, 128, 128]);
bc7Uniform.dispose();

const bc7Gradient = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 99,
  data: bc7Mode6Block([0, 0, 0, 0], [255, 255, 255, 255], [0, 15, 8]),
}));
assert.deepEqual([...bc7Gradient.image.data.slice(0, 4)], [0, 0, 0, 0]);
assert.deepEqual([...bc7Gradient.image.data.slice(4, 8)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Gradient.image.data.slice(8, 12)], [135, 135, 135, 135]);
bc7Gradient.dispose();

const mode5Color = Array(16).fill(3);
mode5Color[0] = 0;
const mode5Alpha = Array(16).fill(3);
mode5Alpha[0] = 1;
const bc7Mode5 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode5Block([0, 0, 0, 0], [255, 255, 255, 255], mode5Color, mode5Alpha),
}));
assert.deepEqual([...bc7Mode5.image.data.slice(0, 4)], [0, 0, 0, 84]);
assert.deepEqual([...bc7Mode5.image.data.slice(4, 8)], [255, 255, 255, 255]);
bc7Mode5.dispose();

const bc7Rotated = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode5Block([0, 0, 0, 0], [255, 255, 255, 255], mode5Color, mode5Alpha, 1),
}));
assert.deepEqual([...bc7Rotated.image.data.slice(0, 4)], [84, 0, 0, 0]);
assert.deepEqual([...bc7Rotated.image.data.slice(4, 8)], [255, 255, 255, 255]);
bc7Rotated.dispose();

const mode4Primary = Array(16).fill(3);
mode4Primary[0] = 1;
const mode4Secondary = Array(16).fill(7);
mode4Secondary[0] = 3;
const bc7Mode4 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode4Block([0, 0, 0, 0], [255, 255, 255, 255], mode4Primary, mode4Secondary),
}));
assert.deepEqual([...bc7Mode4.image.data.slice(0, 4)], [84, 84, 84, 108]);
assert.deepEqual([...bc7Mode4.image.data.slice(4, 8)], [255, 255, 255, 255]);
bc7Mode4.dispose();

const bc7Mode4Selected = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode4Block(
    [0, 0, 0, 0],
    [255, 255, 255, 255],
    mode4Primary,
    mode4Secondary,
    1,
  ),
}));
assert.deepEqual([...bc7Mode4Selected.image.data.slice(0, 4)], [108, 108, 108, 84]);
assert.deepEqual([...bc7Mode4Selected.image.data.slice(4, 8)], [255, 255, 255, 255]);
bc7Mode4Selected.dispose();

const black = [0, 0, 0, 0];
const white = [255, 255, 255, 255];
const mode7Indices = Array(16).fill(3);
mode7Indices[0] = 1;
mode7Indices[15] = 1;
const bc7Mode7 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode7Block([black, white, white, black], mode7Indices),
}));
assert.deepEqual([...bc7Mode7.image.data.slice(0, 4)], [84, 84, 84, 84]);
assert.deepEqual([...bc7Mode7.image.data.slice(4, 8)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode7.image.data.slice(8, 12)], [0, 0, 0, 0]);
assert.deepEqual([...bc7Mode7.image.data.slice(60, 64)], [171, 171, 171, 171]);
bc7Mode7.dispose();

const mode0Indices = Array(16).fill(7);
for (const pixel of [0, 3, 15]) mode0Indices[pixel] = 1;
const bc7Mode0 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode0Block([black, white, white, black, white, black], mode0Indices),
}));
assert.deepEqual([...bc7Mode0.image.data.slice(0, 4)], [36, 36, 36, 255]);
assert.deepEqual([...bc7Mode0.image.data.slice(4, 8)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode0.image.data.slice(8, 12)], [0, 0, 0, 255]);
assert.deepEqual([...bc7Mode0.image.data.slice(12, 16)], [219, 219, 219, 255]);
assert.deepEqual([...bc7Mode0.image.data.slice(36, 40)], [0, 0, 0, 255]);
assert.deepEqual([...bc7Mode0.image.data.slice(60, 64)], [219, 219, 219, 255]);
bc7Mode0.dispose();

const bc7Mode1 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode1Block([black, black, white, white]),
}));
assert.deepEqual([...bc7Mode1.image.data.slice(0, 4)], [0, 0, 0, 255]);
assert.deepEqual([...bc7Mode1.image.data.slice(8, 12)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode1.image.data.slice(60, 64)], [255, 255, 255, 255]);
bc7Mode1.dispose();

const bc7Mode2 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode2Block([black, white, white, black, white, black]),
}));
assert.deepEqual([...bc7Mode2.image.data.slice(0, 4)], [0, 0, 0, 255]);
assert.deepEqual([...bc7Mode2.image.data.slice(8, 12)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode2.image.data.slice(36, 40)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode2.image.data.slice(60, 64)], [255, 255, 255, 255]);
bc7Mode2.dispose();

const bc7Mode3 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 98,
  data: bc7Mode3Block([black, white, white, black]),
}));
assert.deepEqual([...bc7Mode3.image.data.slice(0, 4)], [0, 0, 0, 255]);
assert.deepEqual([...bc7Mode3.image.data.slice(8, 12)], [255, 255, 255, 255]);
assert.deepEqual([...bc7Mode3.image.data.slice(60, 64)], [255, 255, 255, 255]);
bc7Mode3.dispose();

// DX10 BC1 uses the same colour block after its extended header.
const dx10 = decodeDds(makeDds({
  fourCC: 'DX10',
  dx10Format: 71,
  data: colourBlock(RED, GREEN),
}));
assert.deepEqual([...dx10.image.data.slice(0, 4)], [255, 0, 0, 255]);
dx10.dispose();

// Uncompressed 32-bit BGRA and 24-bit BGR.
const rgba = decodeDds(makeDds({
  fourCC: null,
  width: 2,
  height: 1,
  pfFlags: 0x41,
  bitCount: 32,
  rMask: 0x00ff0000,
  gMask: 0x0000ff00,
  bMask: 0x000000ff,
  aMask: 0xff000000,
  data: new Uint8Array([30, 20, 10, 40, 1, 2, 3, 4]),
}));
assert.deepEqual([...rgba.image.data], [10, 20, 30, 40, 3, 2, 1, 4]);
rgba.dispose();

const bgr = decodeDds(makeDds({
  fourCC: null,
  width: 1,
  height: 1,
  pfFlags: 0x40,
  bitCount: 24,
  rMask: 0x00ff0000,
  gMask: 0x0000ff00,
  bMask: 0x000000ff,
  data: new Uint8Array([30, 20, 10, 0]),
}));
assert.deepEqual([...bgr.image.data], [10, 20, 30, 255]);
bgr.dispose();

// Unsupported variants must fail clearly instead of producing a black texture.
assert.throws(
  () => decodeDds(makeDds({ fourCC: 'DXT2', data: new Uint8Array(16) })),
  /Unsupported DDS format/,
);
assert.throws(
  () => decodeDds(makeDds({ fourCC: 'DX10', dx10Format: 95, data: new Uint8Array(16) })),
  /Unsupported DDS DXGI format/,
);
assert.throws(
  () => decodeDds(makeDds({ fourCC: 'DXT1', data: new Uint8Array(4) })),
  /truncated/,
);
assert.throws(
  () => decodeDds(makeDds({ fourCC: 'DXT1', caps2: 0x200 })),
  /cubemap/,
);

// Decode through the same lazy chunk path used by previews and model textures.
const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');
const originalWorker = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_TEXTURE_WORKER__');
globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    if (spec === './client.textures.dds.js') return { decodeDds };
    throw new Error(`unexpected lazy chunk: ${spec}`);
  },
};
delete globalThis.__DSH3DV_TEXTURE_WORKER__;

try {
  const dds = makeDds({ fourCC: 'DXT1', data: colourBlock(RED, GREEN) });
  const workspace = await decodeWorkspaceTexture('dds', dds);
  assert.equal(workspace.image.width, 4);
  assert.deepEqual([...workspace.image.data.slice(0, 4)], [255, 0, 0, 255]);
  workspace.dispose();

  const warnings = [];
  const assets = createWorkspaceAssetLoader({
    readFile: async () => ({ ok: true, value: { data: dds } }),
    onWarn: (message) => warnings.push(message),
  });
  const target = assets.manager.getHandler('texture.dds').load('texture.dds');
  await assets.settle();
  assert.deepEqual([...target.image.data.slice(0, 4)], [255, 0, 0, 255]);
  assert.equal(warnings.length, 0);
  assets.dispose();

  const badWarnings = [];
  const badAssets = createWorkspaceAssetLoader({
    readFile: async () => ({
      ok: true,
      value: { data: makeDds({ fourCC: 'DX10', dx10Format: 95, data: new Uint8Array(16) }) },
    }),
    onWarn: (message) => badWarnings.push(message),
  });
  const fallback = badAssets.manager.getHandler('bad.dds').load('bad.dds');
  await badAssets.settle();
  assert.deepEqual([...fallback.image.data], [255, 255, 255, 255]);
  assert.match(badWarnings[0], /Unsupported DDS DXGI format/);
  badAssets.dispose();
} finally {
  if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
  if (originalWorker === undefined) delete globalThis.__DSH3DV_TEXTURE_WORKER__;
  else Object.defineProperty(globalThis, '__DSH3DV_TEXTURE_WORKER__', originalWorker);
}

console.log('DDS texture decode verified: BC1–BC5, BC7 modes 0–7, uncompressed RGB/RGBA, fallback.');
