import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeAudio, encodeAudio, normalizeForMp3 } from './conversion.js';

function audioBuffer({ channels = 1, length = 20, sampleRate = 44100 } = {}) {
  const data = Array.from({ length: channels }, () => Float32Array.from({ length }, (_, i) => i / length));
  return {
    numberOfChannels: channels,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: channel => data[channel],
  };
}

function workerFactory({ output = [new Uint8Array([1]).buffer] } = {}) {
  return () => {
    const worker = {
      terminated: false,
      postMessage(message) {
        queueMicrotask(() => {
          if (message.type === 'start') {
            worker.onmessage({ data: { type: 'ready' } });
          } else if (message.type === 'encode') {
            worker.onmessage({ data: { type: 'output', buffer: output[0] } });
            worker.onmessage({ data: { type: 'encoded' } });
          } else if (message.type === 'stop') {
            worker.onmessage({ data: { type: 'done' } });
          }
        });
      },
      terminate() { this.terminated = true; },
    };
    workerFactory.lastWorker = worker;
    return worker;
  };
}

test('decodeAudio translates unsupported file failures', async () => {
  const file = { arrayBuffer: async () => new ArrayBuffer(0) };
  const context = { decodeAudioData: async () => { throw new Error('decode'); } };
  await assert.rejects(decodeAudio(file, context), /ブラウザが対応/);
});

test('normalizeForMp3 keeps supported sample rates and renders unsupported rates', async () => {
  const supported = audioBuffer({ sampleRate: 48000 });
  assert.equal(await normalizeForMp3(supported, { OfflineAudioContextCtor: class { } }), supported);
  class OfflineAudioContext {
    constructor(channels, frames, rate) {
      this.channels = channels;
      this.frames = frames;
      this.rate = rate;
      this.destination = {};
    }
    createBufferSource() { return { connect() {}, start() {}, set buffer(value) {} }; }
    startRendering() { return Promise.resolve(this); }
  }
  const converted = await normalizeForMp3(audioBuffer({ sampleRate: 12345 }), { OfflineAudioContextCtor: OfflineAudioContext });
  assert.equal(converted.rate, 44100);
});

test('encodeAudio encodes chunks, reports progress, and terminates worker', async () => {
  const progress = [];
  const buffer = new ArrayBuffer(2);
  const output = await encodeAudio(audioBuffer({ channels: 2, length: 20000 }), {
    format: 'mp3',
    bitrate: 192,
    makeWorker: workerFactory({ output: [buffer] }),
    onProgress: value => progress.push(value),
  });
  assert.equal(output[0], buffer);
  assert.equal(progress.at(-1), 100);
  assert.equal(workerFactory.lastWorker.terminated, true);
});

test('encodeAudio rejects unsupported channel counts', async () => {
  await assert.rejects(
    encodeAudio(audioBuffer({ channels: 3 }), { format: 'wav', bitrate: 192, makeWorker: workerFactory() }),
    /3チャンネル/,
  );
});
