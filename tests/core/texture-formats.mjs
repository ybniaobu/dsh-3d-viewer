import assert from 'node:assert/strict';
import {
  TEXTURE_FORMATS,
  TEXTURE_FORMAT_ENTRIES,
  isRasterTextureFormat,
  rasterMimeType,
  textureFormatFromPath,
} from '../../src/core/texture-formats.js';

assert.deepEqual(
  TEXTURE_FORMAT_ENTRIES.map((entry) => entry.format),
  ['png', 'jpeg', 'webp', 'bmp', 'tga', 'dds', 'exr', 'hdr', 'tiff'],
);
assert.equal(new Set(TEXTURE_FORMAT_ENTRIES.map((entry) => entry.id)).size, 9, 'format ids must be unique');

for (const entry of TEXTURE_FORMAT_ENTRIES) {
  assert.ok(entry.extensions.length > 0, `${entry.format} needs at least one extension`);
  assert.deepEqual(entry.extensions, entry.extensions.map((extension) => extension.toLowerCase()));
  assert.equal(typeof entry.titleKey, 'string');
  assert.equal(typeof entry.badgeKey, 'string');
  assert.equal(typeof entry.label, 'string');
  assert.ok(Object.isFrozen(entry), `${entry.format} definition should be immutable`);
}

assert.equal(TEXTURE_FORMATS.webp.id, 'dsh-3d-viewer/webp');
assert.deepEqual(TEXTURE_FORMATS.webp.extensions, ['webp']);
assert.equal(TEXTURE_FORMATS.bmp.id, 'dsh-3d-viewer/bmp');
assert.deepEqual(TEXTURE_FORMATS.bmp.extensions, ['bmp']);
assert.equal(TEXTURE_FORMATS.dds.id, 'dsh-3d-viewer/dds');
assert.deepEqual(TEXTURE_FORMATS.dds.extensions, ['dds']);
assert.equal(TEXTURE_FORMATS.tiff.id, 'dsh-3d-viewer/tiff');
assert.deepEqual(TEXTURE_FORMATS.tiff.extensions, ['tif', 'tiff']);
assert.equal(textureFormatFromPath('textures/albedo.WEBP'), 'webp');
assert.equal(textureFormatFromPath('textures/albedo.webp?v=1#preview'), 'webp');
assert.equal(textureFormatFromPath('textures/albedo.webp.bak'), null);
assert.equal(textureFormatFromPath('textures/albedo.BMP'), 'bmp');
assert.equal(textureFormatFromPath('textures/albedo.bmp?v=1#preview'), 'bmp');
assert.equal(textureFormatFromPath('textures/albedo.DDS'), 'dds');
assert.equal(textureFormatFromPath('textures/albedo.TIF'), 'tiff');
assert.equal(textureFormatFromPath('textures/albedo.tiff?v=1#preview'), 'tiff');
assert.equal(textureFormatFromPath('textures/no-extension'), null);

assert.equal(isRasterTextureFormat('png'), true);
assert.equal(isRasterTextureFormat('jpeg'), true);
assert.equal(isRasterTextureFormat('webp'), true);
assert.equal(isRasterTextureFormat('bmp'), true);
assert.equal(isRasterTextureFormat('dds'), false);
assert.equal(isRasterTextureFormat('tga'), false);
assert.equal(isRasterTextureFormat('exr'), false);
assert.equal(isRasterTextureFormat('hdr'), false);
assert.equal(isRasterTextureFormat('tiff'), false);
assert.equal(isRasterTextureFormat('toString'), false);
assert.equal(rasterMimeType('webp'), 'image/webp');
assert.equal(rasterMimeType('bmp'), 'image/bmp');

console.log('Texture format registry verified:', {
  ids: TEXTURE_FORMAT_ENTRIES.map((entry) => entry.format),
  webp: textureFormatFromPath('albedo.webp'),
  bmp: textureFormatFromPath('albedo.bmp'),
  dds: textureFormatFromPath('albedo.dds'),
});
