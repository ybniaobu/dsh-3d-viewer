import assert from 'node:assert/strict';
import { installDom } from '../helpers/dom.js';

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
globalThis.createImageBitmap = async () => ({
  width: 8,
  height: 8,
  close() {},
});

function pngChunk(type, data) {
  const bytes = new Uint8Array(12 + data.length);
  bytes[0] = (data.length >>> 24) & 0xff;
  bytes[1] = (data.length >>> 16) & 0xff;
  bytes[2] = (data.length >>> 8) & 0xff;
  bytes[3] = data.length & 0xff;
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  return bytes;
}

function png(colorType) {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  ihdr[3] = 8;
  ihdr[7] = 8;
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const ihdrChunk = pngChunk('IHDR', ihdr);
  const iendChunk = pngChunk('IEND', new Uint8Array());
  const bytes = new Uint8Array(signature.length + ihdrChunk.length + iendChunk.length);
  bytes.set(signature, 0);
  let offset = signature.length;
  bytes.set(ihdrChunk, offset);
  offset += ihdrChunk.length;
  bytes.set(iendChunk, offset);
  return bytes;
}

const React = (await import('react')).default;
const ReactDOM = await import('react-dom/client');
const { act } = React;
const { TEXTURE_VIEWER_COMPONENTS } = await import('../../src/ui/texture/texture-viewer.js');

const settings = {
  appearanceTheme: 'dark',
  memoryBudgetMode: 'custom',
  textureMemoryBudget: 1024,
  textureResolutionLimit: 4096,
  previewCacheBudget: 'off',
  documentCacheBudget: 32,
  modelFileLimit: 512,
  textureWorkerCount: 1,
};
const container = document.createElement('div');
document.body.append(container);
const root = ReactDOM.createRoot(container);

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

try {
  await act(async () => {
    root.render(React.createElement(TEXTURE_VIEWER_COMPONENTS.png, {
      content: { kind: 'bytes', data: png(2) },
      getPluginSettings: () => settings,
      t: (key) => key,
    }));
  });
  await flush();
  await flush();

  const meta = container.querySelector('.dsh3dv-badge-meta');
  assert.ok(meta, 'the dimensions must move into the format badge');
  assert.match(meta.textContent, /8\s*×\s*8/);
  assert.doesNotMatch(
    container.querySelector('.dsh3dv-texture-status').textContent,
    /×/,
    'the status badge must not keep the old dimensions',
  );

  const select = container.querySelector('.dsh3dv-texture-channel');
  assert.ok(select, 'the channel selector must replace the old dimensions');
  assert.equal(select.value, 'rgba');
  const disabled = Object.fromEntries(
    [...select.options].map((option) => [option.value, option.disabled]),
  );
  assert.deepEqual(disabled, {
    rgba: false,
    r: false,
    g: false,
    b: false,
    a: true,
  }, 'A must be disabled for an RGB-only PNG');
} finally {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
}

console.log('Texture channel toolbar verified: dimensions move to the format badge and missing channels are disabled.');
