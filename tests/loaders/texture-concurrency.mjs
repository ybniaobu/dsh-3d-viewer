import assert from 'node:assert/strict';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';

// ImageLoader needs an HTMLImageElement-shaped object for this path. No
// pixels are decoded because the loader's concurrency queue is what is tested.
globalThis.document = {
  createElementNS() {
    const listeners = new Map();
    return {
      complete: true,
      addEventListener(type, callback) {
        listeners.set(type, callback);
      },
      removeEventListener(type) {
        listeners.delete(type);
      },
      set src(value) {
        this._src = value;
        const callback = listeners.get('load');
        if (callback !== undefined) queueMicrotask(() => callback.call(this));
      },
      get src() {
        return this._src;
      },
    };
  },
};

delete globalThis.createImageBitmap;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { hardwareConcurrency: 8, deviceMemory: 8 },
});
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let active = 0;
let maxActive = 0;
let reads = 0;

const assets = createWorkspaceAssetLoader({
  readFile: async () => {
    reads += 1;
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return { ok: true, value: { data: png } };
  },
  onWarn: () => {},
});
const handler = assets.manager.getHandler('texture.png');
for (let index = 0; index < 8; index += 1) handler.load(`texture-${index}.png`);
await assets.settle();
assert.equal(reads, 8, 'all queued textures must eventually load');
assert.equal(maxActive, 4, 'normal devices must cap texture preparation at four at a time');
assets.dispose();
if (originalNavigator !== undefined) {
  Object.defineProperty(globalThis, 'navigator', originalNavigator);
}

console.log('Texture loader concurrency verified:', { reads, maxActive });
