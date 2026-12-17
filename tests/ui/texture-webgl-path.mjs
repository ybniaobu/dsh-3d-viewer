import assert from 'node:assert/strict';
import { drawTexture } from '../../src/ui/texture/texture-canvas.js';

let created = 0;
const glPreview = { render() {}, dispose() {} };
const runtime = {
  createWebGlPreview(canvas, texture) {
    created += 1;
    assert.equal(texture, tga);
    return glPreview;
  },
};
const tga = {
  image: {
    width: 1,
    height: 1,
    data: new Uint8Array([255, 0, 0, 255]),
  },
  userData: {},
};

const result = drawTexture(null, tga, runtime);
assert.equal(created, 1, 'TGA DataTexture previews should take the WebGL path');
assert.equal(result.glPreview, glPreview);
assert.equal(result.image, undefined);

console.log('TGA WebGL preview path verified.');
