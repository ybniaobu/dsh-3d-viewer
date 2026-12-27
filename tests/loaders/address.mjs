import assert from 'node:assert/strict';
import { parseFileAddress } from '../../src/loaders/workspace/read.js';

const relative = parseFileAddress('dsh-resource://file/session/session-1/samples/test.obj');
assert.deepEqual(relative, { scope: 'session', sessionId: 'session-1', path: 'samples/test.obj' });
assert.equal(Object.hasOwn(relative, 'hostId'), false, 'a local address must not invent a hostId');

assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/session%201/folder%20one/a%23b%3Fc.txt'),
  { scope: 'session', sessionId: 'session 1', path: 'folder one/a#b?c.txt' },
  'session ids and path segments are component-decoded',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s/C:/x/y.txt'),
  { scope: 'session', sessionId: 's', path: 'C:/x/y.txt' },
  'a Windows drive colon and path must survive decoding',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s//etc/hosts'),
  { scope: 'session', sessionId: 's', path: '/etc/hosts' },
  'a POSIX leading slash is part of the path',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s///server/share/y.txt'),
  { scope: 'session', sessionId: 's', path: '//server/share/y.txt' },
  'a UNC path keeps its empty first segment',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s/'),
  { scope: 'session', sessionId: 's', path: '' },
  'a present but empty path segment matches DSH parser behavior',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s//srv/app.ts?host=dev-01'),
  { scope: 'session', sessionId: 's', path: '/srv/app.ts', hostId: 'dev-01' },
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s/C:/x.txt?other=1&host=dev%20one&host=second#fragment'),
  { scope: 'session', sessionId: 's', path: 'C:/x.txt', hostId: 'dev one' },
  'the first encoded host query parameter wins and other query parameters are ignored',
);
assert.deepEqual(
  parseFileAddress('dsh-resource://file/session/s/C:/x.txt?host=dev%26ops'),
  { scope: 'session', sessionId: 's', path: 'C:/x.txt', hostId: 'dev&ops' },
);
for (const address of [
  'dsh-resource://file/session/s/C:/x.txt#fragment?host=dev-01',
  'dsh-resource://file/session/s/C:/x.txt?host=',
  'dsh-resource://file/session/s/C:/x.txt?hostless=yes',
  'dsh-resource://file/session/s/C:/x.txt?host=&host=dev-01',
]) {
  const parsed = parseFileAddress(address);
  assert.equal(parsed?.scope, 'session');
  assert.equal(parsed.path, 'C:/x.txt');
  assert.equal(Object.hasOwn(parsed, 'hostId'), false, `address must have no hostId: ${address}`);
}

for (const address of [
  'dsh-resource://file/absolute/C:/x.txt',
  'dsh-resource://file/session/',
  'dsh-resource://file/session/s',
  'dsh-resource://file/session//x.txt',
  'dsh-resource://file/session/s/%E0%A4%A.txt',
  'dsh-resource://file/session/s/C:/x.txt?host=%E0%A4%A',
  'dsh-resource://folder/session/s/C:/x.txt',
  'not an address',
  undefined,
]) {
  assert.equal(parseFileAddress(address), undefined, `address must be rejected: ${String(address)}`);
}

console.log('Workspace file addresses verified.');
