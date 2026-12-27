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

console.log('FBX parsing cancellation verified:', {
  elapsedMs: Math.round(elapsed),
});
