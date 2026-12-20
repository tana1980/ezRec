import { Mp3Encoder } from '@breezystack/lamejs';
import { pcm16, wavHeader, wavSamples } from './audio.js';

let encoder;
let format;
let chunks = [];
let framesSinceFlush = 0;
let totalFrames = 0;
let sampleRate;

function emitChunk() {
  if (!chunks.length) return;
  const blob = new Blob(chunks, { type: 'audio/mpeg' });
  chunks = [];
  self.postMessage({ type: 'chunk', blob, frames: totalFrames });
}

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'start') {
      format = data.format;
      sampleRate = data.sampleRate;
      chunks = [];
      framesSinceFlush = 0;
      totalFrames = 0;
      if (format === 'mp3') {
        encoder = new Mp3Encoder(data.channels, sampleRate, data.bitrate);
      } else {
        self.postMessage({ type: 'output', buffer: wavHeader(data.channels, sampleRate, data.frames) });
      }
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'encode') {
      const left = new Float32Array(data.left);
      const right = data.right ? new Float32Array(data.right) : null;
      totalFrames += left.length;
      if (format === 'mp3') {
        const encoded = encoder.encodeBuffer(pcm16(left), right ? pcm16(right) : undefined);
        if (encoded.length) {
          if (data.streaming) chunks.push(encoded);
          else self.postMessage({ type: 'output', buffer: encoded.buffer }, [encoded.buffer]);
        }
        if (data.streaming) {
          framesSinceFlush += left.length;
          if (framesSinceFlush >= sampleRate * 5) {
            emitChunk();
            framesSinceFlush = 0;
          }
        }
      } else {
        const buffer = wavSamples(left, right);
        self.postMessage({ type: 'output', buffer }, [buffer]);
      }
      self.postMessage({ type: 'encoded', frames: left.length });
    } else if (data.type === 'stop') {
      if (format === 'mp3') {
        const last = encoder.flush();
        if (data.streaming) {
          if (last.length) chunks.push(last);
          emitChunk();
        } else if (last.length) {
          self.postMessage({ type: 'output', buffer: last.buffer }, [last.buffer]);
        }
      }
      self.postMessage({ type: 'done' });
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || '音声のエンコードに失敗しました。' });
  }
};
