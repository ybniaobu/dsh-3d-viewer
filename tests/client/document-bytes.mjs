import assert from 'node:assert/strict';
import { clearDocumentBytesCache, readDocumentBytes } from '../../src/client/document-bytes.js';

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
            eof: true,
          },
        };
      },
    },
  },
};

const controller = new AbortController();
const probed = await readDocumentBytes(ctx, address, controller.signal, { versionOnly: true });
assert.equal(probed.ok, true);
assert.equal(probed.value.version, 'v1');
assert.equal(probed.value.versionOnly, true);
assert.equal(reads, 0, 'a version probe must not read the complete file');

const first = await readDocumentBytes(ctx, address, controller.signal);
assert.equal(first.ok, true);
assert.equal(first.value.transferable, false, 'cached root bytes cannot be detached by a worker');
assert.deepEqual([...first.value.data], [...source]);
assert.equal(first.value.version, 'v1');

const second = await readDocumentBytes(ctx, address, controller.signal);
assert.equal(second.ok, true);
assert.deepEqual([...second.value.data], [...source]);
assert.equal(reads, 1, 'the complete document should be served from the version cache');

clearDocumentBytesCache();
const afterClear = await readDocumentBytes(ctx, address, controller.signal);
assert.equal(afterClear.ok, true);
assert.equal(reads, 2, 'clearing the document cache forces a fresh read');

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

const errorStat = await readDocumentBytes({
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: false, error: { message: 'denied' }, bytes: 1_000_000 };
      },
      async readBytes(_sessionId, _path, request) {
        const offset = request.range.offset;
        return {
          ok: true,
          value: {
            data: source.slice(offset, offset + request.range.length),
            offset,
            version: 'v1',
            eof: true,
          },
        };
      },
    },
  },
}, 'dsh-resource://file/session/session-1/models/error-stat.obj', controller.signal);
assert.equal(errorStat.ok, true, 'an error-shaped stat result must not be trusted as file metadata');

let versionlessReads = 0;
const versionlessCtx = {
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength, version: 'v9' } };
      },
      async readBytes(_sessionId, _path, request) {
        versionlessReads += 1;
        const offset = request.range.offset;
        return {
          ok: true,
          value: {
            data: source.slice(offset, offset + request.range.length),
            offset,
          },
        };
      },
    },
  },
};
const versionlessAddress = 'dsh-resource://file/session/session-1/models/versionless.obj';
const versionlessFirst = await readDocumentBytes(versionlessCtx, versionlessAddress, controller.signal);
assert.equal(versionlessFirst.ok, true);
assert.equal(versionlessFirst.value.version, 'v9');
const versionlessSecond = await readDocumentBytes(versionlessCtx, versionlessAddress, controller.signal);
assert.equal(versionlessSecond.ok, true);
assert.equal(versionlessReads, 1, 'stat version seeds the range reader and warms the cache');

let unversionedReads = 0;
const unversionedCtx = {
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength } };
      },
      async readBytes(_sessionId, _path, request) {
        unversionedReads += 1;
        const offset = request.range.offset;
        return {
          ok: true,
          value: {
            data: source.slice(offset, offset + request.range.length),
            offset,
            eof: true,
          },
        };
      },
    },
  },
};
const unversioned = await readDocumentBytes(
  unversionedCtx,
  'dsh-resource://file/session/session-1/models/unversioned.obj',
  controller.signal,
);
assert.equal(unversioned.ok, true);
assert.equal(unversioned.value.transferable, true, 'uncached bytes are safe to transfer to a worker');
assert.equal(unversionedReads, 1);

console.log('Document byte reader verified:', {
  bytes: first.value.data.byteLength,
  reads,
});
