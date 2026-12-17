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

const nfcName = 'textures/\u00e9.png';
const nfdName = 'textures/e\u0301.png';
const paddedText = `<COLLADA><library_images><image id="a">
  <init_from>
    ${nfdName}
  </init_from>
</image></library_images></COLLADA>`;
const paddedReads = [];
const paddedWarnings = [];
const paddedBlobs = [];
const paddedUrls = await collectDaeImageUrls(paddedText, {
  trackBlobUrl(url) {
    paddedBlobs.push(url);
  },
}, {
  resourceAddress: 'dsh-resource://file/session/session-1/models/model.dae',
  readWorkspaceFile: async (_address, path, options) => {
    paddedReads.push({ path, baseFile: options.baseFile });
    return { ok: true, value: { data: png } };
  },
}, (message) => {
  paddedWarnings.push(message);
});

assert.deepEqual(paddedReads, [
  { path: `models/${nfcName}`, baseFile: null },
]);
assert.deepEqual(paddedWarnings, []);
assert.equal(paddedBlobs.length, 1);
assert.equal(
  paddedUrls.get(nfcName),
  paddedBlobs[0],
  'padded and decomposed image references must use the NFC map key',
);
URL.revokeObjectURL(paddedBlobs[0]);

console.log('COLLADA relative texture resolution verified.');
