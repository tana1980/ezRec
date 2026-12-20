import { downloadBaseName } from './format.js';

export function createRecordingLibrary({
  container,
  count,
  storage,
  getActiveRecordingId,
  notify,
  download,
  onDelete,
}) {
  let playback = null;
  const reviewed = new Set();

  function stopPlayback() {
    if (!playback) return;
    playback.audio.pause();
    URL.revokeObjectURL(playback.url);
    playback.audio.remove();
    playback.button.textContent = '確認再生';
    playback = null;
  }

  function button(text, className = '') {
    const element = document.createElement('button');
    element.className = `row-button ${className}`.trim();
    element.textContent = text;
    return element;
  }

  async function render() {
    stopPlayback();
    const recordings = (await storage.list()).sort((a, b) => b.createdAt - a.createdAt);
    count.textContent = recordings.length;
    container.replaceChildren();
    if (!recordings.length) {
      container.innerHTML = '<div class="empty"><div class="empty-icon">♫</div><strong>録音はまだありません</strong><p>録音した音声はここに表示されます。</p></div>';
      return;
    }
    for (const recording of recordings) container.append(renderRow(recording));
  }

  function renderRow(recording) {
    const row = document.createElement('div');
    row.className = 'recording-row';
    const icon = document.createElement('span');
    icon.className = 'audio-icon';
    icon.textContent = '♪';
    const details = document.createElement('div');
    details.className = 'recording-details';
    const title = document.createElement('strong');
    title.textContent = `録音 ${new Date(recording.createdAt).toLocaleString('ja-JP')}`;
    const subtitle = document.createElement('small');
    const current = getActiveRecordingId() === recording.id;
    const state = current ? ' · 録音中' : recording.status === 'recording' ? ' · 中断された録音' : '';
    subtitle.textContent = `MP3 · ${recording.bitrate} kbps${state}`;
    details.append(title, subtitle);

    const play = button('確認再生', 'play-button');
    play.disabled = current;
    const save = button('保存');
    save.disabled = current || !reviewed.has(recording.id);
    save.title = save.disabled ? '先に「確認再生」で音声を確認してください' : '';
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const chunks = await storage.chunks(recording.id);
        if (!chunks.length) throw new Error('保存可能な音声データがありません。');
        download(new Blob(chunks.map(chunk => chunk.blob), { type: 'audio/mpeg' }), `${downloadBaseName(new Date(recording.createdAt))}.mp3`);
      } catch (error) {
        notify(error);
      } finally {
        save.disabled = false;
      }
    });

    const remove = button('削除', 'delete-button');
    remove.disabled = current;
    remove.addEventListener('click', async () => {
      if (!confirm('この録音を削除しますか？この操作は取り消せません。')) return;
      try {
        await storage.remove(recording.id);
        reviewed.delete(recording.id);
        await render();
        await onDelete();
      } catch (error) {
        notify(error);
      }
    });

    play.addEventListener('click', async () => {
      if (playback?.recordingId === recording.id) {
        stopPlayback();
        return;
      }
      stopPlayback();
      play.disabled = true;
      play.textContent = '準備中…';
      try {
        const chunks = await storage.chunks(recording.id);
        if (!chunks.length) throw new Error('再生可能な音声データがありません。');
        const url = URL.createObjectURL(new Blob(chunks.map(chunk => chunk.blob), { type: 'audio/mpeg' }));
        const audio = document.createElement('audio');
        audio.className = 'recording-audio';
        audio.controls = true;
        audio.preload = 'metadata';
        audio.src = url;
        audio.setAttribute('aria-label', `${title.textContent} を再生`);
        details.append(audio);
        playback = { recordingId: recording.id, audio, url, button: play };
        audio.addEventListener('error', () => {
          stopPlayback();
          notify(new Error('録音を再生できませんでした。ファイルが破損している可能性があります。'));
        }, { once: true });
        audio.addEventListener('ended', stopPlayback, { once: true });
        await audio.play();
        reviewed.add(recording.id);
        subtitle.textContent = `MP3 · ${recording.bitrate} kbps · 確認済み`;
        save.disabled = false;
        save.title = '';
        play.textContent = '閉じる';
      } catch (error) {
        stopPlayback();
        notify(error);
      } finally {
        play.disabled = false;
      }
    });

    row.append(icon, details, play, save, remove);
    return row;
  }

  return { render, stopPlayback };
}
