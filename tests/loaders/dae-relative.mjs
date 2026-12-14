import assert from 'node:assert/strict';
import { collectDaeImageUrls } from '../../src/loaders/formats/dae.js';

const png = new Uint8Array(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
png.set([0x49, 0x48, 0x44, 0x52], 12);
png.set([0, 0, 0, 1], 16);
png.set([0, 0, 0, 1], 20);

const reads = [];
const warnings = [];
const blobs = [];
const text = '<COLLADA><library_images><image id="a"><init_from>textures/a.png</init_from></image></library_images></COLLADA>';

const urls = await collectDaeImageUrls(text, {
  trackBlobUrl(url) {
    blobs.push(url);
  },
}, {
  resourceAddress: 'dsh-resource://file/session/session-1/models/model.dae',
  readWorkspaceFile: async (_address, path, options) => {
    reads.push({ path, baseFile: options.baseFile });
    return { ok: true, value: { data: png } };
  },
}, (message) => {
  warnings.push(message);
});

assert.deepEqual(reads, [
  { path: 'models/textures/a.png', baseFile: null },
]);
assert.deepEqual(warnings, []);
assert.equal(blobs.length, 1);
assert.equal(urls.get('textures/a.png'), blobs[0]);

URL.revokeObjectURL(blobs[0]);
console.log('COLLADA relative texture resolution verified.');
