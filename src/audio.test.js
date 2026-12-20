import test from 'node:test';
import assert from 'node:assert/strict';
import { pcm16, wavHeader, wavSamples } from './audio.js';

test('PCM conversion clamps samples and preserves signed range', () => {
  assert.deepEqual([...pcm16(new Float32Array([-2, -1, 0, 1, 2]))], [-32768, -32768, 0, 32767, 32767]);
});

test('WAV header describes stereo PCM and rejects files exceeding RIFF limit', () => {
  const view = new DataView(wavHeader(2, 48000, 100));
  assert.equal(view.getUint32(4, true), 436);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(40, true), 400);
  assert.throws(() => wavHeader(2, 48000, 2 ** 30));
});

test('WAV samples interleave channels in little-endian order', () => {
  const view = new DataView(wavSamples(new Float32Array([-1, 1]), new Float32Array([1, -1])));
  assert.deepEqual([0, 2, 4, 6].map(offset => view.getInt16(offset, true)), [-32768, 32767, 32767, -32768]);
});
