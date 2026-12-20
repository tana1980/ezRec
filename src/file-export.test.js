import test from 'node:test';
import assert from 'node:assert/strict';
import { availableDirectory, exportRecording } from './file-export.js';

test('availableDirectory reflects persistent write permission', async () => {
  const directory = { queryPermission: async () => 'granted' };
  assert.equal(await availableDirectory(directory), true);
  assert.equal(await availableDirectory(null), false);
});

test('exportRecording streams chunks and avoids non-empty same-day files', async () => {
  const attempts = [];
  const writes = [];
  let closed = false;
  const directory = {
    async getFileHandle(name) {
      attempts.push(name);
      return {
        getFile: async () => ({ size: name.endsWith('.mp3') && attempts.length === 1 ? 10 : 0 }),
        createWritable: async () => ({
          write: async blob => writes.push(blob),
          close: async () => { closed = true; },
        }),
      };
    },
  };
  const chunks = [{ blob: 'first' }, { blob: 'second' }];
  const name = await exportRecording(directory, chunks, 'ezRec-20261220');
  assert.equal(name, 'ezRec-20261220-2.mp3');
  assert.deepEqual(writes, ['first', 'second']);
  assert.equal(closed, true);
});

test('exportRecording requires a destination and audio chunks', async () => {
  await assert.rejects(exportRecording(null, [{}], 'ezRec-20261220'), /選択/);
  await assert.rejects(exportRecording({}, [], 'ezRec-20261220'), /音声データ/);
});
