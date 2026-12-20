import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createStorage } from './storage.js';

globalThis.IDBKeyRange = IDBKeyRange;

test('storage persists recordings and deletes only matching chunks', async () => {
  const storage = createStorage(new IDBFactory());
  const recording = { id: 'one', createdAt: 1, bitrate: 192, status: 'complete' };
  await storage.saveRecording(recording);
  await storage.saveRecording({ ...recording, id: 'two' });
  await storage.saveChunk({ recordingId: 'one', index: 0, blob: new Blob(['a']) });
  await storage.saveChunk({ recordingId: 'one', index: 1, blob: new Blob(['b']) });
  await storage.saveChunk({ recordingId: 'two', index: 0, blob: new Blob(['c']) });

  assert.equal((await storage.listRecordings()).length, 2);
  assert.equal((await storage.getChunks('one')).length, 2);
  await storage.deleteRecording('one');
  assert.deepEqual((await storage.listRecordings()).map(item => item.id), ['two']);
  assert.equal((await storage.getChunks('one')).length, 0);
  assert.equal((await storage.getChunks('two')).length, 1);
});
