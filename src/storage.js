export function createStorage(indexedDb) {
  const request = indexedDb.open('ezrec', 2);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('recordings')) db.createObjectStore('recordings', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('chunks')) {
      const chunks = db.createObjectStore('chunks', { keyPath: ['recordingId', 'index'] });
      chunks.createIndex('recordingId', 'recordingId');
    }
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
  };
  const database = new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('保存データベースを開けません。他のezRecタブを閉じてください。'));
  });

  async function transaction(stores, mode, action) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      try {
        result = action(tx);
      } catch (error) {
        tx.abort();
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('保存処理が中断されました。'));
    });
  }

  return {
    saveRecording: recording => transaction(['recordings'], 'readwrite', tx => tx.objectStore('recordings').put(recording)),
    listRecordings: () => transaction(['recordings'], 'readonly', tx => tx.objectStore('recordings').getAll()),
    saveChunk: chunk => transaction(['chunks'], 'readwrite', tx => tx.objectStore('chunks').put(chunk)),
    getChunks: id => transaction(['chunks'], 'readonly', tx => tx.objectStore('chunks').index('recordingId').getAll(id)),
    getSetting: key => transaction(['settings'], 'readonly', tx => tx.objectStore('settings').get(key)),
    saveSetting: (key, value) => transaction(['settings'], 'readwrite', tx => tx.objectStore('settings').put({ key, value })),
    removeSetting: key => transaction(['settings'], 'readwrite', tx => tx.objectStore('settings').delete(key)),
    deleteRecording(id) {
      return transaction(['recordings', 'chunks'], 'readwrite', tx => {
        tx.objectStore('recordings').delete(id);
        const cursor = tx.objectStore('chunks').index('recordingId').openKeyCursor(IDBKeyRange.only(id));
        cursor.onsuccess = () => {
          if (!cursor.result) return;
          tx.objectStore('chunks').delete(cursor.result.primaryKey);
          cursor.result.continue();
        };
      });
    },
  };
}

const storage = globalThis.indexedDB ? createStorage(globalThis.indexedDB) : null;
function browserStorage() {
  if (!storage) throw new Error('この環境ではブラウザ保存領域を利用できません。');
  return storage;
}

export const saveRecording = recording => browserStorage().saveRecording(recording);
export const listRecordings = () => browserStorage().listRecordings();
export const saveChunk = chunk => browserStorage().saveChunk(chunk);
export const getChunks = id => browserStorage().getChunks(id);
export const getSetting = key => browserStorage().getSetting(key);
export const saveSetting = (key, value) => browserStorage().saveSetting(key, value);
export const removeSetting = key => browserStorage().removeSetting(key);
export const deleteRecording = id => browserStorage().deleteRecording(id);
