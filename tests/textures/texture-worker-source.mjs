import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeTga } from '../helpers/fixtures.js';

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

const tga = makeTga();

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
