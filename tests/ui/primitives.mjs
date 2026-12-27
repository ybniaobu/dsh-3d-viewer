import assert from 'node:assert/strict';
import {
  errorText,
  formatBytes,
  formatCount,
  formatSeconds,
  setFormatLocale,
} from '../../src/ui/primitives.js';

const t = (key, params) => {
  if (key === 'loadTimeout') return `timeout:${params?.seconds ?? 'missing'}`;
  return key;
};

assert.equal(errorText({ code: 'webgl' }, t), 'webglUnavailable');
assert.equal(errorText({ code: 'context' }, t), 'webglContextLost');
assert.equal(errorText({ code: 'parse' }, t), 'parseFailed');
assert.equal(errorText({ code: 'texture' }, t), 'textureFailed');
assert.equal(errorText({ code: 'timeout', params: { seconds: 900 } }, t), 'timeout:900');
assert.equal(errorText({ code: 'scene' }, t), 'renderFailed');
assert.equal(errorText(null, t), 'renderFailed');

assert.equal(formatBytes(0), '0 B');
assert.equal(formatBytes(1024), '1.00 KB');
assert.equal(formatBytes(1536), '1.50 KB');
assert.equal(formatBytes(1024 * 1024 * 2.5), '2.50 MB');
assert.equal(formatBytes(-1), '—');
assert.equal(formatBytes(Number.NaN), '—');

setFormatLocale('de-DE');
assert.equal(formatBytes(1536), '1,50 KB', 'number formatting follows the active DSH locale');
assert.equal(formatSeconds(1.234), '1,23', 'animation time formatting uses the same cached locale formatter');
assert.equal(formatSeconds(12.34), '12,3');
const separateChunk = await import('../../src/ui/primitives.js?chunk=model');
assert.equal(separateChunk.formatSeconds(1.234), '1,23', 'lazy chunks share formatter state');
assert.equal(separateChunk.formatCount(1234567), formatCount(1234567));
const OriginalNumberFormat = Intl.NumberFormat;
let createdFormatters = 0;
Intl.NumberFormat = function CountingNumberFormat(...args) {
  createdFormatters += 1;
  return new OriginalNumberFormat(...args);
};
try {
  setFormatLocale('de-DE');
  assert.equal(createdFormatters, 0, 'the same locale must not recreate its formatter');
  assert.equal(formatBytes(1536), '1,50 KB');
  setFormatLocale('en-US');
  assert.equal(createdFormatters, 1, 'a locale change must rebuild the count formatter once');
  assert.equal(formatBytes(1536), '1.50 KB');
  setFormatLocale(undefined);
  assert.equal(createdFormatters, 3, 'formatting rebuilt one decimal formatter, then the count formatter');
} finally {
  Intl.NumberFormat = OriginalNumberFormat;
}
setFormatLocale(undefined);

console.log('Viewer primitives verified.');
