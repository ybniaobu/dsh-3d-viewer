import assert from 'node:assert/strict';
import { extractChannelImage } from '../../src/ui/texture/texture-channel-image.js';

globalThis.ImageData = class ImageData {
  constructor(data, width, height) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
};

const rgba = new ImageData(new Uint8ClampedArray([
  10, 20, 30, 40,
  50, 60, 70, 80,
  90, 100, 110, 120,
  130, 140, 150, 160,
]), 2, 2);

assert.deepEqual(
  [...extractChannelImage(rgba, 'r').data],
  [10, 10, 10, 255, 50, 50, 50, 255, 90, 90, 90, 255, 130, 130, 130, 255],
  'red channel is copied to opaque grayscale',
);
assert.deepEqual(
  [...extractChannelImage(rgba, 'g').data.slice(0, 4)],
  [20, 20, 20, 255],
  'green channel is copied to opaque grayscale',
);
assert.deepEqual(
  [...extractChannelImage(rgba, 'b').data.slice(0, 4)],
  [30, 30, 30, 255],
  'blue channel is copied to opaque grayscale',
);
assert.deepEqual(
  [...extractChannelImage(rgba, 'a').data],
  [40, 40, 40, 255, 80, 80, 80, 255, 120, 120, 120, 255, 160, 160, 160, 255],
  'alpha channel is shown as opaque grayscale',
);
assert.equal(extractChannelImage(rgba, 'r').width, 2);
assert.equal(extractChannelImage(rgba, 'r').height, 2);

const rgb = new ImageData(new Uint8ClampedArray([
  10, 20, 30,
  40, 50, 60,
]), 2, 1);
assert.deepEqual(
  [...extractChannelImage(rgb, 'b').data],
  [30, 30, 30, 255, 60, 60, 60, 255],
  'three-channel image data can extract blue',
);
assert.deepEqual(
  [...extractChannelImage(rgb, 'a').data],
  [255, 255, 255, 255, 255, 255, 255, 255],
  'a missing alpha channel in image data displays opaque white',
);
assert.throws(
  () => extractChannelImage(rgba, 'rgba'),
  /Unsupported texture channel/,
);

console.log('Texture channel image extraction verified.');
