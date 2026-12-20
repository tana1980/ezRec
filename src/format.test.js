import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadBaseName, errorText, formatSize, formatTime } from './format.js';

test('formatTime handles durations and invalid values', () => {
  assert.equal(formatTime(0), '00:00:00');
  assert.equal(formatTime(3723.9), '01:02:03');
  assert.equal(formatTime(-10), '00:00:00');
  assert.equal(formatTime(Number.NaN), '00:00:00');
});

test('formatSize uses readable units including zero', () => {
  assert.equal(formatSize(0), '0 KB');
  assert.equal(formatSize(1024), '1 KB');
  assert.equal(formatSize(5 * 1024 ** 2), '5.0 MB');
  assert.equal(formatSize(2.5 * 1024 ** 3), '2.5 GB');
});

test('downloadBaseName and known browser errors are user friendly', () => {
  assert.equal(downloadBaseName(new Date(2026, 0, 2)), 'ezRec-20260102');
  assert.equal(downloadBaseName(new Date(2026, 11, 31)), 'ezRec-20261231');
  assert.match(errorText({ name: 'NotAllowedError' }), /許可/);
  assert.equal(errorText(new Error('custom error')), 'custom error');
});
