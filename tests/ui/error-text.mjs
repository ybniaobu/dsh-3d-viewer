import assert from 'node:assert/strict';
import { errorText } from '../../src/ui/primitives.js';

const t = (key, params) => {
  if (key === 'loadTimeout') return `timeout:${params?.seconds ?? 'missing'}`;
  return key;
};

assert.equal(errorText({ code: 'webgl' }, t), 'webglUnavailable');
assert.equal(errorText({ code: 'parse' }, t), 'parseFailed');
assert.equal(errorText({ code: 'texture' }, t), 'textureFailed');
assert.equal(errorText({ code: 'timeout', params: { seconds: 900 } }, t), 'timeout:900');
assert.equal(errorText({ code: 'scene' }, t), 'renderFailed');
assert.equal(errorText(null, t), 'renderFailed');

console.log('Viewer error localization verified.');
