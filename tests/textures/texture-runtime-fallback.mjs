import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const originalBridge = globalThis.__DSH3DV_THREE__;
const originalWorkerBridge = globalThis.__DSH3DV_TEXTURE_WORKER__;
const originalLoader = globalThis.__DSH3DV_REQUIRE__;
const originalWorker = globalThis.Worker;

globalThis.Worker = undefined;
const runtimeCode = await readFile(
  new URL('../../dist/client.texture-runtime.js', import.meta.url),
  'utf8',
);
let registration;
new Function('window', runtimeCode)({
  __ModuleLoader__: {
    load(value) {
      registration = value;
    },
  },
});
const runtime = registration.factory(() => {
  throw new Error('the texture runtime must not require external modules');
});

globalThis.__DSH3DV_REQUIRE__ = {
  async: async (spec) => {
    const match = /textures\.(tga|exr|hdr)\.js$/u.exec(spec);
    if (match === null) throw new Error(`unexpected texture chunk: ${spec}`);
    const chunkCode = await readFile(
      new URL(`../../dist/client.textures.${match[1]}.js`, import.meta.url),
      'utf8',
    );
    let chunkRegistration;
    new Function('window', chunkCode)({
      __ModuleLoader__: {
        load(value) {
          chunkRegistration = value;
        },
      },
    });
    return chunkRegistration.factory(() => {
      throw new Error('the texture chunk must not require other modules');
    });
  },
};

try {
  for (const name of [
    'DataTexture',
    'DataTextureLoader',
    'DataUtils',
    'FloatType',
    'HalfFloatType',
    'LinearFilter',
    'LinearMipmapLinearFilter',
    'LinearSRGBColorSpace',
    'NoColorSpace',
    'RGBAFormat',
    'RedFormat',
    'RGFormat',
    'UnsignedByteType',
  ]) {
    assert.notEqual(
      globalThis.__DSH3DV_THREE__?.[name],
      undefined,
      `texture runtime bridge must expose ${name}`,
    );
  }

  const tga = new Uint8Array(18 + 3);
  tga[2] = 2;
  tga[12] = 1;
  tga[14] = 1;
  tga[16] = 24;
  tga[18] = 0;
  tga[19] = 0;
  tga[20] = 255;
  const texture = await runtime.decodeWorkspaceTexture('tga', tga.buffer);
  assert.equal(texture.image.width, 1);
  assert.equal(texture.image.height, 1);
  assert.equal(texture.image.data.length, 4);
  texture.dispose();
  assert.equal(typeof runtime.createWebGlPreview, 'function');
} finally {
  if (originalBridge === undefined) delete globalThis.__DSH3DV_THREE__;
  else globalThis.__DSH3DV_THREE__ = originalBridge;
  if (originalWorkerBridge === undefined) delete globalThis.__DSH3DV_TEXTURE_WORKER__;
  else globalThis.__DSH3DV_TEXTURE_WORKER__ = originalWorkerBridge;
  if (originalLoader === undefined) delete globalThis.__DSH3DV_REQUIRE__;
  else globalThis.__DSH3DV_REQUIRE__ = originalLoader;
  if (originalWorker === undefined) delete globalThis.Worker;
  else globalThis.Worker = originalWorker;
}

console.log('Texture runtime worker fallback verified.');
