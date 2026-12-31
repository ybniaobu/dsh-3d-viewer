import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createDecoderRoute } from '../../config/index.js';
import { DECODER_ROUTE } from '../../config/plugin-options.js';

const route = createDecoderRoute();
assert.equal(route.kind, 'prefix');
assert.equal(route.path, DECODER_ROUTE);
assert.equal(route.auth, 'anonymous');
assert.equal(DECODER_ROUTE, '/dsh-3d-viewer/decoders');
assert.equal(DECODER_ROUTE.endsWith('/'), false, 'prefix routes must not end with a slash');

const wrapper = await readFile(
  new URL('../../assets/decoders/draco/gltf/draco_wasm_wrapper.js', import.meta.url),
);
const wasm = await readFile(
  new URL('../../assets/decoders/draco/gltf/draco_decoder.wasm', import.meta.url),
);
const threeDraco = new URL('../../node_modules/three/examples/jsm/libs/draco/gltf/', import.meta.url);
assert.deepEqual(
  wrapper,
  await readFile(new URL('draco_wasm_wrapper.js', threeDraco)),
  'the packaged wrapper must stay identical to the Three.js release it was copied from',
);
assert.deepEqual(
  wasm,
  await readFile(new URL('draco_decoder.wasm', threeDraco)),
  'the packaged WASM must stay identical to the Three.js release it was copied from',
);

const server = createServer((request, response) => {
  void route.handler(request, response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address();
const base = `http://127.0.0.1:${port}${DECODER_ROUTE}/draco/gltf/`;

try {
  const jsResponse = await fetch(`${base}draco_wasm_wrapper.js?v=test`);
  assert.equal(jsResponse.status, 200);
  assert.equal(jsResponse.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.match(jsResponse.headers.get('cache-control'), /immutable/);
  const jsBody = Buffer.from(await jsResponse.arrayBuffer());
  assert.deepEqual(jsBody, wrapper);
  assert.equal(Number(jsResponse.headers.get('content-length')), jsBody.length);

  const wasmResponse = await fetch(`${base}draco_decoder.wasm`);
  assert.equal(wasmResponse.status, 200);
  assert.equal(wasmResponse.headers.get('content-type'), 'application/wasm');
  const wasmBody = Buffer.from(await wasmResponse.arrayBuffer());
  assert.deepEqual(wasmBody, wasm);
  assert.deepEqual([...wasmBody.subarray(0, 4)], [0x00, 0x61, 0x73, 0x6d], 'expected a WASM signature');

  assert.equal((await fetch(`${base}..%2f..%2fpackage.json`)).status, 404, 'encoded traversal must 404');
  assert.equal((await fetch(`${base}..%2f..%2f..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}draco_decoder.js`)).status, 404, 'only the glTF WASM build ships');
  assert.equal((await fetch(`${base}unknown.wasm`)).status, 404);

  const post = await fetch(`${base}draco_decoder.wasm`, { method: 'POST' });
  assert.equal(post.status, 405, 'only GET and HEAD are served');
  assert.equal(post.headers.get('allow'), 'GET, HEAD');

  const head = await fetch(`${base}draco_decoder.wasm`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const headMissing = await fetch(`${base}unknown.wasm`, { method: 'HEAD' });
  assert.equal(headMissing.status, 404);
  assert.equal((await headMissing.arrayBuffer()).byteLength, 0, 'HEAD must not carry a body');
} finally {
  server.closeAllConnections?.();
  await new Promise((done) => server.close(done));
}

console.log('glTF decoder route verified:', {
  route: DECODER_ROUTE,
  files: ['draco_wasm_wrapper.js', 'draco_decoder.wasm'],
  checks: ['GET/HEAD', 'MIME types', '404 whitelist', 'cache-control', 'Three.js asset parity'],
});
