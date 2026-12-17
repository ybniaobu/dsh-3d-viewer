import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workerChunk = await readFile(
  new URL('../../dist/client.textures.worker.js', import.meta.url),
  'utf8',
);
let registration;
const window = {
  __ModuleLoader__: {
    load(value) {
      registration = value;
    },
  },
};
new Function('window', workerChunk)(window);
const worker = registration.factory(() => {
  throw new Error('the worker bundle must not require external modules');
});
assert.equal(typeof worker.workerSource, 'string');

const messages = [];
const self = {
  postMessage(message) {
    messages.push(message);
  },
};
new Function('self', worker.workerSource)(self);
assert.equal(messages[0]?.ready, true);

const tga = new Uint8Array(18 + 2 * 2 * 3);
tga[2] = 2;
tga[12] = 2;
tga[14] = 2;
tga[16] = 24;
const pixels = [[0, 0, 255], [0, 255, 0], [255, 0, 0], [255, 255, 255]];
pixels.forEach(([blue, green, red], index) => {
  const offset = 18 + index * 3;
  tga[offset] = blue;
  tga[offset + 1] = green;
  tga[offset + 2] = red;
});

self.onmessage({ data: { id: 1, format: 'tga', bytes: tga.buffer } });
const result = messages.find((message) => message.id === 1);
assert.ok(result?.ok, 'the bundled worker must decode TGA images');
assert.equal(result.width, 2);
assert.equal(result.height, 2);
assert.equal(result.format, 1023);
assert.equal(result.type, 1009);
assert.equal(result.flipY, true);
assert.equal(result.generateMipmaps, true);
assert.equal(result.data.byteLength, 16);

console.log('Texture worker TGA source verified.');
