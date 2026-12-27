import assert from 'node:assert/strict';
import { drawTexture, zoomAtCenter } from '../../src/ui/texture/texture-canvas.js';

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

const view = { scale: 2, x: 10, y: -4 };
zoomAtCenter(view, 4, 16);
assert.deepEqual(view, { scale: 4, x: 20, y: -8 });
zoomAtCenter(view, 100, 16);
assert.equal(view.scale, 16, 'zoom must stop at the configured maximum');
zoomAtCenter(view, 0.5, 16);
assert.deepEqual(view, { scale: 1, x: 0, y: 0 }, 'zooming out to 1x restores the center');

console.log('Texture preview canvas verified.');
