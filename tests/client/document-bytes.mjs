import assert from 'node:assert/strict';
import { clearDocumentBytesCache, readDocumentBytes } from '../../src/client/document-bytes.js';

const address = 'dsh-resource://file/session/session-1/C:/workspace/models/cube.obj?host=dev-01';
const expectedLocation = { path: 'C:/workspace/models/cube.obj', hostId: 'dev-01' };
const controller = new AbortController();
const source = new Uint8Array([1, 2, 3, 4, 5]);
let reads = 0;
const statCalls = [];
const readCalls = [];

const ctx = {
  remote: {
    workspaceFiles: {
      async stat(sessionId, location, signal) {
        statCalls.push({ sessionId, location, signal });
        return { ok: true, value: { bytes: source.byteLength, version: 'v1' } };
      },
      async readBytes(sessionId, location, request, signal) {
        readCalls.push({ sessionId, location, signal });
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
assert.equal(statCalls.length, 4, 'every root read and version probe must stat through the Remote');
assert.equal(statCalls.every((call) => call.sessionId === 'session-1'), true);
assert.equal(statCalls.every((call) => call.signal === controller.signal), true);
assert.equal(readCalls.length, 2);
assert.equal(readCalls.every((call) => call.sessionId === 'session-1'), true);
assert.equal(readCalls.every((call) => call.signal === controller.signal), true);
for (const call of [...statCalls, ...readCalls]) {
  assert.deepEqual(
    call.location,
    expectedLocation,
    'DSH 0.4 RPCs receive a WorkspaceLocation including the execution host',
  );
}

const invalid = await readDocumentBytes(ctx, 'not-a-session-file', controller.signal);
assert.equal(invalid.ok, false);

let relativeCalls = 0;
const relative = await readDocumentBytes({
  remote: {
    workspaceFiles: {
      async stat() {
        relativeCalls += 1;
      },
      async readBytes() {
        relativeCalls += 1;
      },
    },
  },
}, 'dsh-resource://file/session/session-1/models/legacy.obj', controller.signal);
assert.equal(relative.ok, false);
assert.match(relative.error.message, /absolute path/);
assert.equal(relativeCalls, 0, 'a relative root path must fail before an invalid DSH 0.4 RPC');

const badAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/wrong-offset.obj';
const bad = await readDocumentBytes({
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength, version: 'v1' } };
      },
      async readBytes(_sessionId, _location, request) {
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
      async readBytes(_sessionId, _location, request) {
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
}, 'dsh-resource://file/session/session-1/C:/workspace/models/error-stat.obj', controller.signal);
assert.equal(errorStat.ok, true, 'an error-shaped stat result must not be trusted as file metadata');

let versionlessReads = 0;
const versionlessCtx = {
  remote: {
    workspaceFiles: {
      async stat() {
        return { ok: true, value: { bytes: source.byteLength, version: 'v9' } };
      },
      async readBytes(_sessionId, _location, request) {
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
const versionlessAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/versionless.obj';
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
      async readBytes(_sessionId, _location, request) {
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
  'dsh-resource://file/session/session-1/C:/workspace/models/unversioned.obj',
  controller.signal,
);
assert.equal(unversioned.ok, true);
assert.equal(unversioned.value.transferable, true, 'uncached bytes are safe to transfer to a worker');
assert.equal(unversionedReads, 1);

clearDocumentBytesCache();
const hostReadCalls = [];
const hostStatCalls = [];
const hostCtx = {
  remote: {
    workspaceFiles: {
      async stat(_sessionId, location) {
        hostStatCalls.push(location);
        return { ok: true, value: { bytes: 3, version: 'v-host' } };
      },
      async readBytes(_sessionId, location) {
        hostReadCalls.push(location);
        const value = location.hostId === 'dev-02' ? [9, 8, 7] : [1, 2, 3];
        return {
          ok: true,
          value: {
            data: new Uint8Array(value),
            offset: 0,
            version: 'v-host',
            eof: true,
            bytes: value.length,
          },
        };
      },
    },
  },
};
const localAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/host-cache.obj';
const remoteAddress = `${localAddress}?host=dev-02`;
const local = await readDocumentBytes(hostCtx, localAddress, controller.signal);
const remote = await readDocumentBytes(hostCtx, remoteAddress, controller.signal);
assert.equal(local.ok, true);
assert.equal(remote.ok, true);
assert.deepEqual([...local.value.data], [1, 2, 3]);
assert.deepEqual(
  [...remote.value.data],
  [9, 8, 7],
  'a cached local document must not satisfy the same path on a remote execution host',
);
assert.equal(hostStatCalls.length, 2);
assert.equal(hostReadCalls.length, 2);
assert.deepEqual(hostStatCalls, [
  { path: 'C:/workspace/models/host-cache.obj' },
  { path: 'C:/workspace/models/host-cache.obj', hostId: 'dev-02' },
]);
assert.deepEqual(hostReadCalls, hostStatCalls);

clearDocumentBytesCache();
const limitedAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/limited.obj';
const readsBeforeLimit = reads;
const tooLarge = await readDocumentBytes(ctx, limitedAddress, controller.signal, { maxBytes: 4 });
assert.equal(tooLarge.ok, false);
assert.match(tooLarge.error.message, /preview limit/);
assert.equal(reads, readsBeforeLimit, 'an oversized model must fail before its bytes are read');

clearDocumentBytesCache();
const uncachedAddress = 'dsh-resource://file/session/session-1/C:/workspace/models/uncached.obj';
const readsBeforeUncached = reads;
const uncachedFirst = await readDocumentBytes(ctx, uncachedAddress, controller.signal, { cacheBytes: 0 });
const uncachedSecond = await readDocumentBytes(ctx, uncachedAddress, controller.signal, { cacheBytes: 0 });
assert.equal(uncachedFirst.ok, true);
assert.equal(uncachedSecond.ok, true);
assert.equal(reads, readsBeforeUncached + 2, 'a zero cache budget must disable document caching');
assert.equal(uncachedFirst.value.transferable, true);

// Lowering the budget must trim entries already in the cache, even when the
// request itself is a cache hit or a version-only probe.
clearDocumentBytesCache();
const readsBeforeTrim = reads;
await readDocumentBytes(ctx, address, controller.signal);
await readDocumentBytes(ctx, limitedAddress, controller.signal);
assert.equal(reads, readsBeforeTrim + 2);
await readDocumentBytes(ctx, address, controller.signal, { cacheBytes: 5 });
assert.equal(
  reads,
  readsBeforeTrim + 3,
  'a reduced budget must evict an older entry before a cache hit is resolved',
);
await readDocumentBytes(ctx, limitedAddress, controller.signal, { cacheBytes: 5 });
assert.equal(
  reads,
  readsBeforeTrim + 4,
  'the cache must not keep entries that exceed the lowered aggregate budget',
);
const readsBeforeZeroProbe = reads;
await readDocumentBytes(ctx, address, controller.signal);
const readsBeforeProbeClear = reads;
await readDocumentBytes(ctx, limitedAddress, controller.signal, {
  versionOnly: true,
  cacheBytes: 0,
});
assert.equal(reads, readsBeforeProbeClear, 'a version probe must not read the complete file');
await readDocumentBytes(ctx, address, controller.signal);
assert.equal(
  reads,
  readsBeforeProbeClear + 1,
  'a zero-budget version probe must clear cached document bytes',
);
assert.equal(readsBeforeProbeClear, readsBeforeZeroProbe + 1);

console.log('Document byte reader verified:', {
  bytes: first.value.data.byteLength,
  reads,
});
