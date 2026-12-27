import assert from 'node:assert/strict';
import { collectDaeImageUrls, decodeDaeElementText } from '../../src/loaders/formats/dae.js';

assert.equal(
  decodeDaeElementText('<![CDATA[textures/albedo.png]]>'),
  'textures/albedo.png',
);
assert.equal(decodeDaeElementText(' textures/a&amp;b.png '), 'textures/a&b.png');
assert.equal(
  decodeDaeElementText('<!-- ignored --><![CDATA[textures/a.png]]>'),
  'textures/a.png',
);
assert.equal(
  decodeDaeElementText('<![CDATA[a<!--b-->c]]>'),
  'a<!--b-->c',
  'CDATA content is literal text, not a comment',
);

const png = new Uint8Array(24);
png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
png.set([0x49, 0x48, 0x44, 0x52], 12);
png.set([0, 0, 0, 1], 16);
png.set([0, 0, 0, 1], 20);

async function collect(resourceAddress, reference) {
  const reads = [];
  const warnings = [];
  const blobs = [];
  const text = `<COLLADA><library_images><image id="a"><init_from>${reference}</init_from></image></library_images></COLLADA>`;
  const urls = await collectDaeImageUrls(text, {
    trackBlobUrl(url) {
      blobs.push(url);
    },
  }, {
    resourceAddress,
    readWorkspaceFile: async (_address, path, options) => {
      reads.push({ path, baseFile: options.baseFile });
      return { ok: true, value: { data: png } };
    },
  }, (message) => {
    warnings.push(message);
  });
  return { reads, warnings, blobs, urls };
}

function release(result) {
  for (const blob of result.blobs) URL.revokeObjectURL(blob);
}

const windowsAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/model.dae';
const windows = await collect(windowsAddress, 'textures/a.png');
assert.deepEqual(windows.reads, [
  { path: 'C:/workspace/models/textures/a.png', baseFile: null },
]);
assert.deepEqual(windows.warnings, []);
assert.equal(windows.blobs.length, 1);
assert.equal(windows.urls.get('textures/a.png'), windows.blobs[0]);
release(windows);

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
  resourceAddress: windowsAddress,
  readWorkspaceFile: async (_address, path, options) => {
    paddedReads.push({ path, baseFile: options.baseFile });
    return { ok: true, value: { data: png } };
  },
}, (message) => {
  paddedWarnings.push(message);
});
assert.deepEqual(paddedReads, [
  { path: `C:/workspace/models/${nfcName}`, baseFile: null },
]);
assert.deepEqual(paddedWarnings, []);
assert.equal(paddedBlobs.length, 1);
assert.equal(
  paddedUrls.get(nfcName),
  paddedBlobs[0],
  'padded and decomposed image references must use the NFC map key',
);
for (const blob of paddedBlobs) URL.revokeObjectURL(blob);

const posix = await collect(
  'dsh-resource://file/session/session-1//srv/art/models/model.dae?host=dev-01',
  '../textures/a.png',
);
assert.deepEqual(
  posix.reads,
  [{ path: '/srv/art/textures/a.png', baseFile: null }],
  'a POSIX root must stay absolute while parent segments are resolved',
);
assert.deepEqual(posix.warnings, []);
release(posix);

const unc = await collect(
  'dsh-resource://file/session/session-1///server/share/models/model.dae',
  'textures/a.png',
);
assert.deepEqual(
  unc.reads,
  [{ path: '//server/share/models/textures/a.png', baseFile: null }],
  'a UNC root must keep both leading slashes',
);
assert.deepEqual(unc.warnings, []);
release(unc);

const absoluteReference = await collect(windowsAddress, '/srv/textures/a.png');
assert.deepEqual(absoluteReference.reads, [
  { path: '/srv/textures/a.png', baseFile: null },
]);
assert.deepEqual(absoluteReference.warnings, []);
release(absoluteReference);

const duplicateText = `<COLLADA><library_images>
  <image id="a"><init_from>./textures/a.png</init_from></image>
  <image id="b"><init_from>textures/a.png</init_from></image>
</library_images></COLLADA>`;
const duplicateReads = [];
const duplicateBlobs = [];
const duplicateUrls = await collectDaeImageUrls(duplicateText, {
  trackBlobUrl(url) {
    duplicateBlobs.push(url);
  },
}, {
  resourceAddress: windowsAddress,
  readWorkspaceFile: async (_address, path, options) => {
    duplicateReads.push({ path, baseFile: options.baseFile });
    return { ok: true, value: { data: png } };
  },
}, () => {
  assert.fail('duplicate image paths must not warn');
});
assert.equal(duplicateReads.length, 1, 'equivalent image paths must be read once');
assert.equal(duplicateBlobs.length, 1, 'equivalent image paths must share one blob URL');
assert.equal(duplicateUrls.get('./textures/a.png'), duplicateBlobs[0]);
assert.equal(duplicateUrls.get('textures/a.png'), duplicateBlobs[0]);
for (const blob of duplicateBlobs) URL.revokeObjectURL(blob);

console.log('COLLADA relative texture resolution verified.');
