import { createWorkerClient } from './worker-client.js';

const MP3_SAMPLE_RATES = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);
const CHUNK_SIZE = 16384;

export async function decodeAudio(file, context) {
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('このファイルを読み込めません。ブラウザが対応する音声ファイルを選択してください。');
  }
}

export async function normalizeForMp3(audio, { OfflineAudioContextCtor }) {
  if (MP3_SAMPLE_RATES.has(audio.sampleRate)) return audio;
  const offline = new OfflineAudioContextCtor(audio.numberOfChannels, Math.ceil(audio.duration * 44100), 44100);
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  return offline.startRendering();
}

export async function encodeAudio(audio, { format, bitrate, makeWorker, onProgress = () => {} }) {
  if (audio.numberOfChannels < 1 || audio.numberOfChannels > 2) {
    throw new Error('3チャンネル以上の音声には対応していません。');
  }
  const worker = makeWorker();
  const output = [];
  const client = createWorkerClient(worker, data => {
    if (data.type === 'output') output.push(data.buffer);
  });
  try {
    let wait = client.wait('ready');
    worker.postMessage({
      type: 'start',
      format,
      channels: audio.numberOfChannels,
      sampleRate: audio.sampleRate,
      bitrate,
      frames: audio.length,
    });
    await wait;

    const left = audio.getChannelData(0);
    const right = audio.numberOfChannels === 2 ? audio.getChannelData(1) : null;
    for (let offset = 0; offset < audio.length; offset += CHUNK_SIZE) {
      const leftChunk = left.slice(offset, offset + CHUNK_SIZE);
      const rightChunk = right?.slice(offset, offset + CHUNK_SIZE);
      wait = client.wait('encoded');
      worker.postMessage(
        { type: 'encode', left: leftChunk.buffer, right: rightChunk?.buffer },
        rightChunk ? [leftChunk.buffer, rightChunk.buffer] : [leftChunk.buffer],
      );
      await wait;
      onProgress(Math.min(100, Math.round((offset + leftChunk.length) / audio.length * 100)));
    }
    wait = client.wait('done');
    worker.postMessage({ type: 'stop' });
    await wait;
    return output;
  } finally {
    worker.terminate();
  }
}
