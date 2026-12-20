export function pcm16(samples) {
  const result = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    result[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return result;
}

export function wavHeader(channels, sampleRate, frames) {
  const dataSize = frames * channels * 2;
  if (dataSize > 0xffffffff - 36) throw new Error('WAV形式のサイズ上限を超えています。');
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const write = (offset, text) => [...text].forEach((character, i) => view.setUint8(offset + i, character.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, dataSize, true);
  return buffer;
}

export function wavSamples(left, right) {
  const buffer = new ArrayBuffer(left.length * (right ? 4 : 2));
  const view = new DataView(buffer);
  const l = pcm16(left);
  const r = right && pcm16(right);
  for (let i = 0; i < left.length; i++) {
    view.setInt16(i * (right ? 4 : 2), l[i], true);
    if (r) view.setInt16(i * 4 + 2, r[i], true);
  }
  return buffer;
}
