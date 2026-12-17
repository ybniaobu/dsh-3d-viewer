import assert from 'node:assert/strict';
import { readWorkspaceFile } from '../../src/loaders/workspace.js';

const address = 'dsh-resource://file/session/session-1/models/model.gltf';
const source = new Uint8Array(5 * 1024 * 1024 + 123);
for (let index = 0; index < source.length; index += 1) source[index] = index % 251;

function remoteFor(calls) {
  return {
    workspaceFiles: {
      async readBytes(sessionId, path, request) {
        calls.push({ sessionId, path, request });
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
            absolutePath: 'F:/workspace/models/model.gltf',
          },
        };
      },
    },
  };
}

const calls = [];
const remote = remoteFor(calls);
const result = await readWorkspaceFile(remote, address, 'textures/big.bin');
assert.equal(result.ok, true);
assert.equal(result.value.data.byteLength, source.length);
assert.equal(result.value.data[0], source[0]);
assert.equal(result.value.data.at(-1), source.at(-1));
assert.equal(result.value.absolutePath, 'F:/workspace/models/model.gltf');
assert.equal(result.value.eof, true);
assert.equal(result.value.offset, 0);
assert.equal(calls.length, 3, 'a file above 2 MiB must be read in windows');
assert.equal(calls[0].request.baseFile, 'models/model.gltf');
assert.equal(calls.every((call) => call.request.range.length <= 2 * 1024 * 1024), true);

const absoluteCalls = [];
const absolute = await readWorkspaceFile(
  remoteFor(absoluteCalls),
  address,
  'C:\\textures\\big.png',
);
assert.equal(absolute.ok, true);
assert.equal(absoluteCalls[0].path, 'C:/textures/big.png');
assert.equal(
  Object.hasOwn(absoluteCalls[0].request, 'baseFile'),
  false,
  'absolute targets must not be resolved through baseFile',
);

const resolvedCalls = [];
const resolved = await readWorkspaceFile(remoteFor(resolvedCalls), address, 'textures/pre-resolved.png', {
  baseFile: null,
});
assert.equal(resolved.ok, true);
assert.equal(
  Object.hasOwn(resolvedCalls[0].request, 'baseFile'),
  false,
  'already-resolved workspace paths must read from the workspace root',
);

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
const parallelResult = await readWorkspaceFile({
  workspaceFiles: {
    async readBytes(_sessionId, _path, request) {
      parallelCalls.push(request);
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
assert.equal(maxActive > 1, true, 'independent windows should run concurrently');
assert.equal(maxActive <= 4, true, 'one file must use at most four windows at once');

console.log('Workspace byte window reader verified:', {
  windows: calls.length,
  bytes: result.value.data.byteLength,
});
