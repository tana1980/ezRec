export function supportsDirectoryExport() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function chooseDirectory() {
  const directory = await window.showDirectoryPicker({ mode: 'readwrite', id: 'ezrec-recordings' });
  const permission = await directory.requestPermission({ mode: 'readwrite' });
  if (permission !== 'granted') throw new Error('保存先フォルダーへの書き込みが許可されませんでした。');
  return directory;
}

export async function availableDirectory(directory) {
  if (!directory?.queryPermission) return false;
  return (await directory.queryPermission({ mode: 'readwrite' })) === 'granted';
}

export async function exportRecording(directory, chunks, baseName) {
  if (!directory) throw new Error('保存先フォルダーが選択されていません。');
  if (!chunks.length) throw new Error('保存可能な音声データがありません。');
  let fileHandle;
  let writable;
  for (let index = 0; index < 1000; index++) {
    const suffix = index ? `-${index + 1}` : '';
    const candidate = `${baseName}${suffix}.mp3`;
    try {
      fileHandle = await directory.getFileHandle(candidate, { create: true });
      const file = await fileHandle.getFile();
      if (file.size > 0) continue;
      writable = await fileHandle.createWritable();
      for (const chunk of chunks) await writable.write(chunk.blob);
      await writable.close();
      return candidate;
    } catch (error) {
      await writable?.abort?.().catch(() => {});
      throw error;
    }
  }
  throw new Error('保存ファイル名を作成できません。同じ日付のファイルが多すぎます。');
}
