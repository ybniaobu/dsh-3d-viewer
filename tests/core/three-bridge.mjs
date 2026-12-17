import assert from 'node:assert/strict';
import { InterpolateBezier, Scene } from '../../src/loaders/three-bridge.js';

assert.equal(typeof Scene, 'function', 'the DAE chunk needs Scene from the Three bridge');
assert.equal(
  typeof InterpolateBezier,
  'number',
  'the DAE chunk needs InterpolateBezier from the Three bridge',
);

console.log('Three bridge DAE exports verified.');
