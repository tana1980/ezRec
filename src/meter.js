export function measureInput(samples) {
  if (!samples.length) return { decibels: -Infinity, level: 0 };
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  const decibels = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  return {
    decibels,
    level: Math.max(0, Math.min(100, (decibels + 60) / 60 * 100)),
  };
}
