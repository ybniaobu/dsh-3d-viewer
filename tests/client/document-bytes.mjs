import assert from 'node:assert/strict';
import { readDocumentBytes } from '../../src/client/document-bytes.js';

const address = 'dsh-resource://file/session/session-1/models/cube.obj';
const source = new Uint8Array([1, 2, 3, 4, 5]);
let reads = 0;

const ctx = {
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength, version: 'v1' } };
      },
      async readBytes(_sessionId, _path, request) {
        reads += 1;
        const offset = request.range.offset;
        return {
          ok: true,
          value: {
            data: source.slice(offset, offset + request.range.length),
            offset,
            version: 'v1',
          },
        };
      },
    },
  },
};

const controller = new AbortController();
const first = await readDocumentBytes(ctx, address, controller.signal);
assert.equal(first.ok, true);
assert.deepEqual([...first.value.data], [...source]);
assert.equal(first.value.version, 'v1');

const second = await readDocumentBytes(ctx, address, controller.signal);
assert.equal(second.ok, true);
assert.deepEqual([...second.value.data], [...source]);
assert.equal(reads, 1, 'the complete document should be served from the version cache');

const invalid = await readDocumentBytes(ctx, 'not-a-session-file', controller.signal);
assert.equal(invalid.ok, false);

const badAddress = 'dsh-resource://file/session/session-1/models/wrong-offset.obj';
const bad = await readDocumentBytes({
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength, version: 'v1' } };
      },
      async readBytes(_sessionId, _path, request) {
        const offset = request.range.offset;
        return {
          ok: true,
          value: {
            data: source.slice(offset, offset + request.range.length),
            offset: offset + 1,
            version: 'v1',
          },
        };
      },
    },
  },
}, badAddress, controller.signal);
assert.equal(bad.ok, false);
assert.match(bad.error.message, /wrong offset/);

console.log('Document byte reader verified:', {
  bytes: first.value.data.byteLength,
  reads,
});
