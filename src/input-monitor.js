export function createInputMonitor({
  getDeviceId,
  getGain,
  workletUrl,
  onLevel,
  onEnded,
  updateDevices,
  AudioContextCtor = AudioContext,
}) {
  let input = null;
  let pending = null;

  async function release() {
    const current = input;
    input = null;
    if (!current) return;
    cancelAnimationFrame(current.frame);
    current.track.removeEventListener('ended', current.onEnded);
    current.source.disconnect();
    current.gain.disconnect();
    current.analyser.disconnect();
    current.silence.disconnect();
    current.stream.getTracks().forEach(track => track.stop());
    await current.context.close();
    onLevel(new Float32Array(0));
  }

  async function ensure() {
    const selectedDevice = getDeviceId();
    if (input?.selectedDevice === selectedDevice && input.track.readyState === 'live') return input;
    if (pending) return pending;
    pending = (async () => {
      await release();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedDevice ? { exact: selectedDevice } : undefined,
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const context = new AudioContextCtor({ sampleRate: 44100 });
      try {
        await context.audioWorklet.addModule(workletUrl);
        await context.resume();
        const track = stream.getAudioTracks()[0];
        if (!track) throw new Error('選択したマイクの音声トラックを取得できません。');
        const source = context.createMediaStreamSource(stream);
        const gain = context.createGain();
        gain.gain.value = getGain();
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.1;
        const silence = context.createGain();
        silence.gain.value = 0;
        source.connect(gain).connect(analyser);
        analyser.connect(silence).connect(context.destination);
        const samples = new Float32Array(analyser.fftSize);
        const monitor = { stream, track, context, source, gain, analyser, silence, selectedDevice, frame: 0, onEnded: null };
        const draw = () => {
          if (input !== monitor) return;
          analyser.getFloatTimeDomainData(samples);
          onLevel(samples);
          monitor.frame = requestAnimationFrame(draw);
        };
        monitor.onEnded = async () => {
          try {
            await onEnded();
          } finally {
            if (input === monitor) {
              input = null;
              cancelAnimationFrame(monitor.frame);
              source.disconnect();
              gain.disconnect();
              analyser.disconnect();
              silence.disconnect();
              await context.close();
              onLevel(new Float32Array(0));
            }
          }
        };
        track.addEventListener('ended', monitor.onEnded);
        input = monitor;
        draw();
        await updateDevices();
        return monitor;
      } catch (error) {
        stream.getTracks().forEach(track => track.stop());
        await context.close();
        throw error;
      }
    })();
    try {
      return await pending;
    } finally {
      pending = null;
    }
  }

  return {
    ensure,
    release,
    setGain(value) {
      if (input) input.gain.gain.value = value;
    },
    get current() { return input; },
  };
}
