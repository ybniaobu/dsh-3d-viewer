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
  () => decodeDds(makeDds({ fourCC: 'DX10', dx10Format: 98, data: new Uint8Array(16) })),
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
      value: { data: makeDds({ fourCC: 'DX10', dx10Format: 98, data: new Uint8Array(16) }) },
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

console.log('DDS texture decode verified: DXT1/DXT3/DXT5, DX10 BC1, uncompressed RGB/RGBA, fallback.');
