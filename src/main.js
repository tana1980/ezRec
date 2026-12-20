import './style.css';
import { deleteRecording, getChunks, getSetting, listRecordings, removeSetting, saveChunk, saveRecording, saveSetting } from './storage.js';
import { decodeAudio, encodeAudio, normalizeForMp3 } from './conversion.js';
import { downloadBaseName, errorText, formatSize, formatTime } from './format.js';
import { availableDirectory, chooseDirectory, exportRecording, supportsDirectoryExport } from './file-export.js';
import { measureInput, normalizeInputGain } from './meter.js';
import { createWorkerClient } from './worker-client.js';
import { createInputMonitor } from './input-monitor.js';
import { createRecordingLibrary } from './library.js';
import EncoderWorker from './encoder.worker.js?worker';
import workletUrl from './capture.worklet.js?url';

const $ = selector => document.querySelector(selector);
const elements = {
  microphone: $('#microphone'), quality: $('#record-quality'), record: $('#record-button'),
  status: $('#record-status'), timer: $('#timer'), caption: $('#recorder-caption'),
  hint: $('#recorder-hint'), size: $('#record-size'), meter: $('.meter'), meterFill: $('#meter-fill'),
  level: $('#level-label'), badge: $('#quality-badge'), recordings: $('#recordings'),
  count: $('#recording-count'), file: $('#audio-file'), fileLabel: $('#file-label'),
  format: $('#convert-format'), convertQuality: $('#convert-quality'),
  convertQualityLabel: $('#convert-quality-label'), convert: $('#convert-button'),
  progress: $('#convert-progress'), notice: $('#notice'), storage: $('#storage-info'),
  storageFill: $('#storage-fill'), exportFolder: $('#export-folder-button'),
  exportLocation: $('#export-location'), exportReset: $('#export-reset-button'),
  inputGain: $('#input-gain'), inputGainValue: $('#input-gain-value'),
};
let active = null;
let exportDirectory = null;
let busy = false;
let converting = false;
let noticeTimer;

function notify(message) {
  elements.notice.textContent = message;
  elements.notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { elements.notice.hidden = true; }, 9000);
}

function setTimer(seconds) {
  elements.timer.replaceChildren();
  formatTime(seconds).split(':').forEach((part, index) => {
    if (index) {
      const separator = document.createElement('span');
      separator.textContent = ':';
      elements.timer.append(separator);
    }
    elements.timer.append(part);
  });
}

function setRecordingUI(recording) {
  elements.record.classList.toggle('is-recording', recording);
  elements.record.innerHTML = recording ? '<span class="stop-icon"></span><span>録音を停止</span>' : '<span class="record-icon"></span><span>録音を開始</span>';
  elements.status.classList.toggle('live', recording);
  elements.status.innerHTML = recording ? '<span></span> 録音中' : '<span></span> 録音待機中';
  elements.caption.textContent = recording ? 'NOW RECORDING' : 'READY TO RECORD';
  elements.hint.textContent = recording ? '録音中 · このタブを開いたままにしてください' : 'マイクを選択して録音を開始';
  elements.microphone.disabled = recording;
  elements.quality.disabled = recording;
  elements.file.disabled = recording;
  elements.format.disabled = recording;
  elements.convertQuality.disabled = recording;
  elements.exportFolder.disabled = recording;
  elements.exportReset.disabled = recording;
  elements.convert.disabled = recording || !elements.file.files.length;
  if (!recording) {
    elements.size.textContent = '自動保存 ON';
  }
}

function setBusy(value) {
  busy = value;
  elements.record.disabled = value;
}

async function updateDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const selected = elements.microphone.value;
  elements.microphone.replaceChildren(new Option('システムのデフォルト', ''));
  devices.filter(device => device.kind === 'audioinput').forEach((device, index) => {
    elements.microphone.add(new Option(device.label || `マイク ${index + 1}`, device.deviceId));
  });
  if ([...elements.microphone.options].some(option => option.value === selected)) elements.microphone.value = selected;
}

function setMeter(samples) {
  const { decibels, level } = measureInput(samples);
  elements.meterFill.style.width = `${level}%`;
  elements.meter.setAttribute('aria-valuenow', String(Math.round(level)));
  elements.level.textContent = decibels <= -60 ? '−∞ dB' : `${Math.round(decibels)} dB`;
  elements.meter.classList.toggle('clipping', decibels >= -1);
}

function resetMeter() {
  setMeter(new Float32Array(0));
}

const inputMonitor = createInputMonitor({
  getDeviceId: () => elements.microphone.value,
  getGain: () => normalizeInputGain(elements.inputGain.value),
  workletUrl,
  onLevel: setMeter,
  updateDevices,
  onEnded: async () => {
    if (active && !active.stopping) {
      notify('マイクの接続が切れたため録音を停止しました。');
      await stopRecording();
    }
  },
});

async function updateStorage() {
  if (!navigator.storage?.estimate) {
    elements.storage.textContent = '容量を確認できません';
    return;
  }
  try {
    const { usage, quota } = await navigator.storage.estimate();
    if (!quota) throw new Error('容量を確認できません');
    elements.storage.textContent = `${formatSize(usage || 0)} / ${formatSize(quota)}`;
    elements.storageFill.style.width = `${Math.min(100, (usage || 0) / quota * 100)}%`;
    if (quota - (usage || 0) < 200 * 1024 * 1024) notify('保存可能な容量が200 MB未満です。録音前に空き容量を確認してください。');
  } catch (error) {
    elements.storage.textContent = '容量を確認できません';
    console.error('保存容量の確認に失敗しました:', error);
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 60000);
}

const library = createRecordingLibrary({
  container: elements.recordings,
  count: elements.count,
  storage: { list: listRecordings, chunks: getChunks, remove: deleteRecording },
  getActiveRecordingId: () => active?.recording.id,
  notify: error => notify(errorText(error)),
  download,
  onDelete: updateStorage,
});
const renderRecordings = library.render;

async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error('この環境では録音できません。ChromeまたはEdgeでlocalhostまたはHTTPSから開いてください。');
  if (exportDirectory && !(await availableDirectory(exportDirectory))) {
    const permission = await exportDirectory.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') throw new Error('自動保存先への書き込みを許可してください。');
  }
  setBusy(true);
  setRecordingUI(true);
  setTimer(0);
  let worker, recording;
  try {
    const monitor = await inputMonitor.ensure();
    const { context, gain } = monitor;
    recording = { id: crypto.randomUUID(), createdAt: Date.now(), bitrate: Number(elements.quality.value), status: 'recording', sampleRate: context.sampleRate };
    worker = new EncoderWorker();
    const state = { context, gain, worker, recording, index: 0, bytes: 0, pendingBytes: 0, pendingFrames: 0, queue: Promise.resolve(), stopping: false, savingError: null, startedAt: Date.now() };
    const waiter = createWorkerClient(worker, data => {
      if (data.type === 'encoded') {
        state.pendingFrames -= data.frames;
        return;
      }
      if (data.type !== 'chunk') return;
      const index = state.index++;
      state.pendingBytes += data.blob.size;
      state.queue = state.queue.then(async () => {
        await saveChunk({ recordingId: recording.id, index, blob: data.blob, frames: data.frames });
        state.pendingBytes -= data.blob.size;
        state.bytes += data.blob.size;
        elements.size.textContent = `${formatSize(state.bytes)} 保存済み`;
      }).catch(error => {
        if (!state.savingError) {
          state.savingError = error;
          notify(`自動保存に失敗したため録音を停止します: ${errorText(error)}`);
          if (!state.stopping) void stopRecording();
        }
      });
      if (state.pendingBytes > 10 * 1024 * 1024 && !state.stopping) {
        notify('保存処理が追いつかないため録音を停止します。');
        void stopRecording();
      }
    });
    state.waiter = waiter;
    const ready = waiter.wait('ready');
    worker.postMessage({ type: 'start', format: 'mp3', channels: 1, sampleRate: context.sampleRate, bitrate: recording.bitrate });
    await ready;
    await saveRecording(recording);
    active = state;
    const capture = new AudioWorkletNode(context, 'capture-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    state.capture = capture;
    capture.port.onmessage = ({ data }) => {
      if (state.stopping) return;
      const samples = new Float32Array(data);
      state.pendingFrames += samples.length;
      worker.postMessage({ type: 'encode', left: data, streaming: true }, [data]);
      if (state.pendingFrames > context.sampleRate * 30 && !state.stopping) {
        notify('音声処理が追いつかないため録音を停止します。');
        void stopRecording();
      }
    };
    gain.connect(capture);
    const silence = context.createGain();
    silence.gain.value = 0;
    capture.connect(silence).connect(context.destination);
    state.interval = setInterval(() => {
      setTimer((Date.now() - state.startedAt) / 1000);
      if (state.waiter.failure && !state.stopping) {
        notify(`音声処理が停止しました: ${errorText(state.waiter.failure)}`);
        void stopRecording();
      }
    }, 500);
    await renderRecordings();
    if (navigator.storage?.persist) {
      const persisted = await navigator.storage.persist();
      if (!persisted) notify('ブラウザの永続保存が許可されませんでした。録音後は早めにダウンロードしてください。');
    }
  } catch (error) {
    if (active?.recording === recording) {
      await stopRecording();
    } else {
      worker?.terminate();
      setRecordingUI(false);
    }
    throw error;
  } finally { setBusy(false); }
}

async function stopRecording() {
  const state = active;
  if (!state || state.stopping) return;
  state.stopping = true;
  setBusy(true);
  clearInterval(state.interval);
  state.capture?.disconnect();
  state.gain.disconnect(state.capture);
  try {
    const done = state.waiter.wait('done');
    state.worker.postMessage({ type: 'stop', streaming: true });
    await done;
    await state.queue;
    if (state.savingError) throw state.savingError;
    state.recording.status = 'complete';
    await saveRecording(state.recording);
    try {
      const chunks = await getChunks(state.recording.id);
      const baseName = downloadBaseName(new Date(state.recording.createdAt));
      if (exportDirectory) {
        const fileName = await exportRecording(
          exportDirectory,
          chunks,
          baseName,
        );
        notify(`${fileName} を自動保存しました。`);
      } else {
        download(new Blob(chunks.map(chunk => chunk.blob), { type: 'audio/mpeg' }), `${baseName}.mp3`);
        notify('MP3のダウンロードを開始しました。開始されない場合はブラウザの自動ダウンロードを許可してください。');
      }
    } catch (error) {
      notify(`録音は保持されていますが、自動書き出しに失敗しました: ${errorText(error)}`);
    }
  } catch (error) {
    notify(`録音の終了処理に失敗しました。保存済みの部分を確認してください: ${errorText(error)}`);
  } finally {
    state.worker.terminate();
    active = null;
    setRecordingUI(false);
    setBusy(false);
    try { await renderRecordings(); await updateStorage(); } catch (error) { notify(errorText(error)); }
  }
}

function setExportLocation() {
  if (!supportsDirectoryExport()) {
    elements.exportFolder.disabled = true;
    elements.exportLocation.textContent = 'ブラウザのダウンロードフォルダーへ自動保存';
    elements.exportReset.hidden = true;
    return;
  }
  elements.exportLocation.textContent = exportDirectory
    ? `${exportDirectory.name} に録音停止後MP3を自動保存`
    : 'ブラウザのダウンロードフォルダーへ自動保存';
  elements.exportFolder.textContent = exportDirectory ? '保存先を変更' : '保存先を選択';
  elements.exportReset.hidden = !exportDirectory;
}

async function restoreExportDirectory() {
  const setting = await getSetting('export-directory');
  if (!setting?.value || !(await availableDirectory(setting.value))) return;
  exportDirectory = setting.value;
  setExportLocation();
}

async function convertFile() {
  const file = elements.file.files[0];
  if (!file) return;
  converting = true;
  elements.record.disabled = true;
  elements.convert.disabled = true;
  elements.file.disabled = true;
  elements.format.disabled = true;
  elements.convertQuality.disabled = true;
  let context;
  try {
    elements.progress.textContent = 'ファイルを読み込んでいます…';
    context = new AudioContext();
    let audio = await decodeAudio(file, context);
    const format = elements.format.value;
    if (format === 'mp3' && audio.sampleRate !== 44100) {
      elements.progress.textContent = 'サンプルレートを変換しています…';
      audio = await normalizeForMp3(audio, { OfflineAudioContextCtor: OfflineAudioContext });
    }
    const output = await encodeAudio(audio, {
      format,
      bitrate: Number(elements.convertQuality.value),
      makeWorker: () => new EncoderWorker(),
      onProgress: percent => { elements.progress.textContent = `変換中 ${percent}%`; },
    });
    download(
      new Blob(output, { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' }),
      `${downloadBaseName()}.${format}`,
    );
    elements.progress.textContent = '変換が完了しました。';
  } catch (error) {
    elements.progress.textContent = '変換できませんでした。';
    notify(errorText(error));
  } finally {
    if (context) await context.close();
    converting = false;
    elements.record.disabled = false;
    elements.file.disabled = false;
    elements.format.disabled = false;
    elements.convertQuality.disabled = false;
    elements.convert.disabled = !elements.file.files.length;
  }
}

elements.record.addEventListener('click', async () => {
  if (busy) return;
  try { if (active) await stopRecording(); else await startRecording(); }
  catch (error) { notify(errorText(error)); }
});
elements.quality.addEventListener('change', () => { elements.badge.textContent = `MP3 · ${elements.quality.value} kbps`; });
elements.inputGain.addEventListener('input', () => {
  elements.inputGainValue.textContent = `${elements.inputGain.value}%`;
  inputMonitor.setGain(normalizeInputGain(elements.inputGain.value));
});
elements.microphone.addEventListener('change', () => {
  inputMonitor.ensure().catch(error => {
    resetMeter();
    notify(errorText(error));
  });
});
elements.file.addEventListener('change', () => {
  elements.fileLabel.textContent = elements.file.files[0]?.name || 'ファイルを選択';
  elements.convert.disabled = !elements.file.files.length;
  elements.progress.textContent = '';
});
elements.format.addEventListener('change', () => { elements.convertQualityLabel.hidden = elements.format.value !== 'mp3'; });
elements.convert.addEventListener('click', convertFile);
elements.exportFolder.addEventListener('click', async () => {
  elements.exportFolder.disabled = true;
  try {
    exportDirectory = await chooseDirectory();
    setExportLocation();
    await saveSetting('export-directory', exportDirectory);
    notify('録音停止後、このフォルダーへMP3を自動保存します。');
  } catch (error) {
    if (error?.name !== 'AbortError') notify(errorText(error));
  } finally {
    elements.exportFolder.disabled = !!active;
  }
});
elements.exportReset.addEventListener('click', async () => {
  elements.exportReset.disabled = true;
  try {
    exportDirectory = null;
    await removeSetting('export-directory');
    setExportLocation();
    notify('録音停止後はブラウザのダウンロードフォルダーへ保存します。');
  } catch (error) {
    notify(errorText(error));
  } finally {
    elements.exportReset.disabled = false;
  }
});
window.addEventListener('beforeunload', event => {
  if (active || converting) { event.preventDefault(); event.returnValue = ''; }
});
if (navigator.mediaDevices?.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => {
  Promise.resolve()
    .then(updateDevices)
    .then(() => { if (!active) return inputMonitor.ensure(); })
    .catch(error => notify(errorText(error)));
});

setExportLocation();
Promise.all([renderRecordings(), updateStorage(), restoreExportDirectory()])
  .catch(error => notify(`初期化に失敗しました: ${errorText(error)}`));
if (navigator.mediaDevices?.getUserMedia) {
  inputMonitor.ensure().catch(error => notify(`入力レベルを表示できません: ${errorText(error)}`));
}
