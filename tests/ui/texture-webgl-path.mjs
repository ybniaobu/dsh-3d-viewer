import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';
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

// Changing memory settings must reload an open PNG preview with the new
// effective resolution and preview-cache budget.
const window = installDom();
const drawContext = {
  setTransform() {},
  clearRect() {},
  drawImage() {},
  save() {},
  translate() {},
  scale() {},
  restore() {},
};
window.HTMLCanvasElement.prototype.getContext = function getContext() {
  return drawContext;
};
const originalCreateImageBitmap = globalThis.createImageBitmap;
let decodeCalls = 0;
let bitmapCloses = 0;
globalThis.createImageBitmap = async (source) => {
  if (source instanceof Blob) {
    decodeCalls += 1;
    return {
      width: 4096,
      height: 4096,
      close() {
        bitmapCloses += 1;
      },
    };
  }
  return {
    width: 1,
    height: 1,
    close() {},
  };
};
const pngHeader = new Uint8Array(24);
pngHeader.set([137, 80, 78, 71, 13, 10, 26, 10]);
const pngView = new DataView(pngHeader.buffer);
pngView.setUint32(8, 13);
pngHeader.set([73, 72, 68, 82], 12);
pngView.setUint32(16, 4096);
pngView.setUint32(20, 4096);
const React = (await import('react')).default;
const ReactDOM = await import('react-dom/client');
const { act } = React;
const { TEXTURE_VIEWER_COMPONENTS } = await import('../../src/ui/texture/texture-viewer.js');
let memorySettings = {
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 1024,
  textureResolutionLimit: 2048,
  previewCacheBudget: 128,
  documentCacheBudget: 32,
  modelFileLimit: 512,
  textureWorkerCount: 1,
};
const memoryListeners = new Set();
const subscribePluginSettings = (listener) => {
  memoryListeners.add(listener);
  return () => memoryListeners.delete(listener);
};
const textureContainer = document.createElement('div');
document.body.append(textureContainer);
const textureRoot = ReactDOM.createRoot(textureContainer);
async function flushTexture() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const viewerProps = {
  content: { kind: 'bytes', data: pngHeader },
  getPluginSettings: () => memorySettings,
  subscribePluginSettings,
  t: (key) => key,
};
try {
  await act(async () => {
    textureRoot.render(React.createElement(TEXTURE_VIEWER_COMPONENTS.png, viewerProps));
  });
  await flushTexture();
  assert.equal(decodeCalls, 1);
  assert.equal(bitmapCloses, 1, 'the resized source bitmap must be released');
  assert.equal(textureContainer.querySelector('canvas').width, 2048);

  await act(async () => {
    memorySettings = { ...memorySettings, textureResolutionLimit: 1024 };
    for (const listener of [...memoryListeners]) listener();
  });
  await flushTexture();
  assert.equal(decodeCalls, 2, 'changing the resolution limit must reload the texture preview');
  assert.equal(textureContainer.querySelector('canvas').width, 1024);
  assert.equal(bitmapCloses, 2);

  await act(async () => {
    memorySettings = { ...memorySettings, previewCacheBudget: 64 };
    for (const listener of [...memoryListeners]) listener();
  });
  await flushTexture();
  assert.equal(decodeCalls, 3, 'changing the preview-cache budget must reload and trim the preview');
  assert.equal(textureContainer.querySelector('canvas').width, 1024);
} finally {
  await act(async () => {
    textureRoot.unmount();
  });
  textureContainer.remove();
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
}

console.log('Texture preview canvas verified.');
