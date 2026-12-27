import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const { loadFbxModel } = await import('../../src/loaders/formats/fbx.js');

const sampleUrl = new URL('../../samples/BistroExterior.fbx', import.meta.url);
if (!existsSync(fileURLToPath(sampleUrl))) {
  console.log('samples/BistroExterior.fbx is missing; skipping the FBX cancellation test.');
  process.exit(0);
}
const bytes = await readFile(sampleUrl);
const controller = new AbortController();
let timerFired = false;
const timer = setTimeout(() => {
  timerFired = true;
  controller.abort();
}, 25);
const started = performance.now();
try {
  await assert.rejects(
    loadFbxModel(bytes, { signal: controller.signal }),
    (error) => error?.name === 'AbortError' && error?.code === 'abort',
  );
} finally {
  clearTimeout(timer);
}
const elapsed = performance.now() - started;

assert.equal(timerFired, true, 'the close action must run while a large FBX is still parsing');
assert.ok(
  elapsed < 1500,
  `cancelling a large FBX must not wait for parsing to finish (${Math.round(elapsed)}ms)`,
);

// A parse waiting behind another large FBX must be cancellable without
// waiting for the active parse to finish.
const firstController = new AbortController();
const firstPromise = loadFbxModel(bytes, { signal: firstController.signal });
await new Promise((resolve) => setTimeout(resolve, 10));
const queuedController = new AbortController();
const queuedStarted = performance.now();
const queuedPromise = loadFbxModel(bytes, { signal: queuedController.signal });
setTimeout(() => queuedController.abort(), 10);
let queuedElapsed = 0;
try {
  await assert.rejects(
    queuedPromise,
    (error) => error?.name === 'AbortError' && error?.code === 'abort',
  );
  queuedElapsed = performance.now() - queuedStarted;
} finally {
  firstController.abort();
}
await assert.rejects(
  firstPromise,
  (error) => error?.name === 'AbortError' && error?.code === 'abort',
);
assert.ok(
  queuedElapsed < 1500,
  `cancelling a queued FBX parse must not wait for the active parse (${Math.round(queuedElapsed)}ms)`,
);

console.log('FBX parsing cancellation verified:', {
  elapsedMs: Math.round(elapsed),
  queuedElapsedMs: Math.round(queuedElapsed),
});
