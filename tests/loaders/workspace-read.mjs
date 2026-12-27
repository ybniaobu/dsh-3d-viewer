import assert from 'node:assert/strict';
import { readWorkspaceFile } from '../../src/loaders/workspace/read.js';

const address = 'dsh-resource://file/session/session-1/C:/workspace/models/model.gltf?host=dev-01';
const source = new Uint8Array(5 * 1024 * 1024 + 123);
for (let index = 0; index < source.length; index += 1) source[index] = index % 251;

function remoteFor(calls) {
  return {
    workspaceFiles: {
      async readBytes(sessionId, location, request, signal) {
        calls.push({ sessionId, location, request, signal });
        const { offset, length } = request.range;
        const data = source.slice(offset, offset + length);
        return {
          ok: true,
          value: {
            data,
            offset,
            bytes: source.byteLength,
            version: 'v1',
            eof: offset + data.byteLength >= source.byteLength,
            absolutePath: 'C:\\workspace\\models\\model.gltf',
          },
        };
      },
    },
  };
}

const controller = new AbortController();
const calls = [];
const remote = remoteFor(calls);
const result = await readWorkspaceFile(remote, address, 'textures/big.bin', {
  signal: controller.signal,
});
assert.equal(result.ok, true);
assert.equal(result.value.data.byteLength, source.length);
assert.equal(result.value.data[0], source[0]);
assert.equal(result.value.data.at(-1), source.at(-1));
assert.equal(result.value.absolutePath, 'C:\\workspace\\models\\model.gltf');
assert.equal(result.value.eof, true);
assert.equal(result.value.offset, 0);
assert.equal(calls.length, 3, 'a file above 2 MiB must be read in windows');
assert.equal(calls[0].request.baseFile, 'C:/workspace/models/model.gltf');
assert.equal(calls.every((call) => call.request.range.length <= 2 * 1024 * 1024), true);
for (const call of calls) {
  assert.equal(call.sessionId, 'session-1');
  assert.deepEqual(
    call.location,
    { path: 'textures/big.bin', hostId: 'dev-01' },
    'DSH 0.4 readBytes receives a WorkspaceLocation and preserves hostId',
  );
  assert.equal(call.signal, controller.signal);
}

const absoluteCalls = [];
const absolute = await readWorkspaceFile(
  remoteFor(absoluteCalls),
  address,
  'C:\\textures\\big.png',
);
assert.equal(absolute.ok, true);
assert.deepEqual(absoluteCalls[0].location, { path: 'C:/textures/big.png', hostId: 'dev-01' });
assert.equal(
  Object.hasOwn(absoluteCalls[0].request, 'baseFile'),
  false,
  'absolute targets must not be resolved through baseFile',
);

const resolvedCalls = [];
const resolved = await readWorkspaceFile(remoteFor(resolvedCalls), address, 'C:/workspace/models/textures/pre-resolved.png', {
  baseFile: null,
});
assert.equal(resolved.ok, true);
assert.equal(
  resolvedCalls[0].location.path,
  'C:/workspace/models/textures/pre-resolved.png',
);
assert.equal(
  Object.hasOwn(resolvedCalls[0].request, 'baseFile'),
  false,
  'already-resolved absolute paths must read from the workspace root',
);

const uncCalls = [];
const unc = await readWorkspaceFile(
  remoteFor(uncCalls),
  address,
  'textures/unc.png',
  { baseFile: '\\\\server\\share\\models\\scene.obj' },
);
assert.equal(unc.ok, true);
assert.equal(
  uncCalls[0].request.baseFile,
  '\\\\server\\share\\models\\scene.obj',
  'a UNC base file remains in the host filesystem spelling',
);

const missingBaseCalls = [];
const missingBase = await readWorkspaceFile(
  remoteFor(missingBaseCalls),
  address,
  'textures/unresolved.png',
  { baseFile: null },
);
assert.equal(missingBase.ok, false);
assert.match(missingBase.error.message, /absolute base file/);
assert.equal(missingBaseCalls.length, 0, 'an invalid relative read must not reach DSH 0.4');

const relativeRootAddress = 'dsh-resource://file/session/session-1/models/model.gltf?host=dev-01';
const relativeRootCalls = [];
const relativeRoot = await readWorkspaceFile(
  remoteFor(relativeRootCalls),
  relativeRootAddress,
  'textures/a.png',
);
assert.equal(relativeRoot.ok, false);
assert.match(relativeRoot.error.message, /absolute base file/);
assert.equal(relativeRootCalls.length, 0, 'a relative root document cannot provide an absolute base');

const localCalls = [];
const local = await readWorkspaceFile(
  remoteFor(localCalls),
  'dsh-resource://file/session/session-1/C:/workspace/local.gltf',
  'textures/local.png',
);
assert.equal(local.ok, true);
assert.equal(Object.hasOwn(localCalls[0].location, 'hostId'), false);
assert.equal(localCalls[0].request.baseFile, 'C:/workspace/local.gltf');

const limitedCalls = [];
const limited = await readWorkspaceFile(
  remoteFor(limitedCalls),
  address,
  'textures/too-large.bin',
  { maxBytes: 4 },
);
assert.equal(limited.ok, false);
assert.match(limited.error.message, /preview limit/);
assert.equal(limitedCalls.length, 1, 'the size check must stop before reading the rest');

const parallelSource = new Uint8Array(9 * 1024 * 1024 + 1);
parallelSource.fill(7);
let active = 0;
let maxActive = 0;
const parallelCalls = [];
const parallelLocations = [];
const parallelResult = await readWorkspaceFile({
  workspaceFiles: {
    async readBytes(_sessionId, location, request) {
      parallelCalls.push(request);
      parallelLocations.push(location);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      const { offset, length } = request.range;
      const data = parallelSource.slice(offset, offset + length);
      return {
        ok: true,
        value: {
          data,
          offset,
          bytes: parallelSource.byteLength,
          version: 'v2',
          eof: offset + data.byteLength >= parallelSource.byteLength,
        },
      };
    },
  },
}, address, 'textures/parallel.bin');
assert.equal(parallelResult.ok, true);
assert.equal(parallelResult.value.data.byteLength, parallelSource.byteLength);
assert.equal(parallelResult.value.data[0], 7);
assert.equal(parallelResult.value.data.at(-1), 7);
assert.equal(parallelCalls.length, 5, 'the parallel read must cover every window');
assert.equal(parallelLocations.every((location) => (
  location.path === 'textures/parallel.bin' && location.hostId === 'dev-01'
)), true);
assert.equal(parallelCalls.every((request) => request.baseFile === 'C:/workspace/models/model.gltf'), true);
assert.equal(maxActive > 1, true, 'independent windows should run concurrently');
assert.equal(maxActive <= 4, true, 'one file must use at most four windows at once');

console.log('Workspace byte window reader verified:', {
  windows: calls.length,
  bytes: result.value.data.byteLength,
});
