import test from 'node:test';
import assert from 'node:assert/strict';
import { measureInput } from './meter.js';

test('measureInput maps silence and full-scale audio to meter values', () => {
  assert.deepEqual(measureInput(new Float32Array()), { decibels: -Infinity, level: 0 });
  assert.equal(measureInput(new Float32Array([0, 0, 0])).level, 0);
  assert.equal(measureInput(new Float32Array([1, -1])).decibels, 0);
  assert.equal(measureInput(new Float32Array([1, -1])).level, 100);
});
