import assert from 'node:assert/strict';
import {
  createWorkspaceAssetLoader,
  readWithBasenameFallback,
} from '../../src/loaders/workspace.js';

const calls = [];
const fallback = await readWithBasenameFallback(async (path) => {
  calls.push(path);
  if (calls.length === 1) throw new Error('absolute path is unavailable');
  return { ok: true, value: { data: new Uint8Array([1, 2, 3]) } };
}, 'C:\\authoring\\textures\\albedo.png');

assert.deepEqual(calls, ['C:\\authoring\\textures\\albedo.png', 'albedo.png']);
assert.equal(fallback.ok, true, 'a throwing absolute read must still try the basename');

let notifications = 0;
const assets = createWorkspaceAssetLoader({
  readFile: async () => ({ ok: true, value: { data: new Uint8Array([1]) } }),
  onWarn: () => {},
});
assets.onTextureLoad(() => {
  notifications += 1;
});
assets.notifyTextureLoad();
assert.equal(notifications, 1, 'a manager load must notify texture listeners');
assets.dispose();
assets.notifyTextureLoad();
assert.equal(notifications, 1, 'a disposed loader must not notify listeners');

console.log('Workspace helpers verified:', {
  calls,
  notifications,
});
