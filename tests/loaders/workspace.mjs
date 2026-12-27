import assert from 'node:assert/strict';
import { createWorkspaceAssetLoader } from '../../src/loaders/workspace/assets.js';
import {
  WHITE_PIXEL,
  inlineAssetOrPlaceholder,
  readWithBasenameFallback,
} from '../../src/loaders/workspace/read.js';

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

assert.equal(
  assets.manager.resolveURL('https://example.com/a.png'),
  WHITE_PIXEL,
  'external HTTPS resources must be replaced before a network request',
);
assert.equal(assets.manager.resolveURL('http://127.0.0.1:8080/x'), WHITE_PIXEL);
assert.equal(assets.manager.resolveURL('//cdn.example.com/a.png'), WHITE_PIXEL);
assert.equal(assets.manager.resolveURL('file:///etc/passwd'), WHITE_PIXEL);
assert.equal(assets.manager.resolveURL('javascript:alert(1)'), WHITE_PIXEL);
assert.equal(
  assets.manager.resolveURL('data:image/png;base64,AA'),
  'data:image/png;base64,AA',
);
assert.equal(
  assets.manager.resolveURL('textures/a.png'),
  'textures/a.png',
  'workspace-relative paths must still reach the loader handler',
);
assert.equal(assets.manager.resolveURL('C:\\models\\a.png'), 'C:\\models\\a.png');
assert.equal(inlineAssetOrPlaceholder('https://example.com/a.png'), WHITE_PIXEL);
assert.equal(inlineAssetOrPlaceholder('/root/a.png'), WHITE_PIXEL);
assert.equal(inlineAssetOrPlaceholder('data:image/png;base64,AA'), 'data:image/png;base64,AA');

assets.dispose();
assets.notifyTextureLoad();
assert.equal(notifications, 1, 'a disposed loader must not notify listeners');

console.log('Workspace helpers verified:', {
  calls,
  notifications,
});
