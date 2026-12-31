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

  const identity = container.querySelector('.dsh3dv-texture-identity');
  assert.ok(identity, 'the format and info badges must share the left badge group');
  const badges = [...identity.querySelectorAll('.dsh3dv-badge')];
  assert.equal(badges.length, 2, 'the format badge and full info badge stay separate');
  assert.equal(badges[0].textContent, 'pngBadge', 'the format badge itself is unchanged');
  assert.match(badges[1].textContent, /8\s*×\s*8/);
  assert.match(badges[1].textContent, /textureBits/);
  assert.match(badges[1].textContent, /100%/);

  const actions = container.querySelector('.dsh3dv-texture-actions');
  const channelGroup = actions.querySelector('.dsh3dv-texture-channels');
  assert.ok(channelGroup, 'channel badges must occupy the old info position');
  const buttons = [...channelGroup.querySelectorAll('button.dsh3dv-texture-channel')];
  assert.deepEqual(
    buttons.map((button) => button.textContent),
    ['RGBA', 'R', 'G', 'B', 'A'],
    'each channel option must be its own badge',
  );
  assert.deepEqual(
    buttons.map((button) => button.disabled),
    [false, false, false, false, true],
    'A must be disabled for an RGB-only PNG',
  );
  assert.deepEqual(
    buttons.map((button) => button.getAttribute('aria-pressed')),
    ['true', 'false', 'false', 'false', 'false'],
  );
  assert.doesNotMatch(actions.textContent, /×/, 'dimensions must not remain in the actions');
  assert.equal(container.querySelector('select'), null, 'channels must not be a dropdown');
} finally {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
}

console.log('Texture channel toolbar verified: the info badge moves intact and channel options are individual badges.');
