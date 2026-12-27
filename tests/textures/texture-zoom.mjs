import assert from 'node:assert/strict';
import { zoomAtCenter } from '../../src/ui/texture/texture-canvas.js';

const view = { scale: 2, x: 10, y: -4 };
zoomAtCenter(view, 4, 16);
assert.equal(view.scale, 4);
assert.equal(view.x, 20, 'the center anchor keeps the panned point fixed');
assert.equal(view.y, -8);

zoomAtCenter(view, 1.25, 16);
assert.equal(view.scale, 1.25);
assert.equal(view.x, 6.25);
assert.equal(view.y, -2.5);

zoomAtCenter(view, 100, 16);
assert.equal(view.scale, 16, 'zoom must stop at the configured maximum');

zoomAtCenter(view, 0.5, 16);
assert.deepEqual(view, { scale: 1, x: 0, y: 0 }, 'zooming out to 1x restores the center');

console.log('Texture center zoom verified.');
