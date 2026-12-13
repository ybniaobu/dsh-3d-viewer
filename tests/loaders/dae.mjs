import assert from 'node:assert/strict';
import { decodeDaeElementText } from '../../src/loaders/formats/dae.js';

assert.equal(
  decodeDaeElementText('<![CDATA[textures/albedo.png]]>'),
  'textures/albedo.png',
);
assert.equal(
  decodeDaeElementText(' textures/a&amp;b.png '),
  'textures/a&b.png',
);
assert.equal(
  decodeDaeElementText('<!-- ignored --><![CDATA[textures/a.png]]>'),
  'textures/a.png',
);
assert.equal(
  decodeDaeElementText('<![CDATA[a<!--b-->c]]>'),
  'a<!--b-->c',
  'CDATA content is literal text, not a comment',
);

console.log('COLLADA image text extraction verified.');
