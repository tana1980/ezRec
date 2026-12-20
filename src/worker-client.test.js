import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerClient } from './worker-client.js';

function fakeWorker() {
  return { postMessage() {}, onmessage: null, onerror: null, terminate() {} };
}

test('worker client resolves the requested message and forwards all messages', async () => {
  const worker = fakeWorker();
  const received = [];
  const client = createWorkerClient(worker, message => received.push(message.type));
  const ready = client.wait('ready');
  worker.onmessage({ data: { type: 'ready' } });
  assert.deepEqual(await ready, { type: 'ready' });
  assert.deepEqual(received, ['ready']);
});

test('worker client rejects duplicate waits and remembers failures', async () => {
  const worker = fakeWorker();
  const client = createWorkerClient(worker);
  const first = client.wait('ready');
  await assert.rejects(client.wait('done'), /重複/);
  worker.onmessage({ data: { type: 'error', message: 'encode failed' } });
  await assert.rejects(first, /encode failed/);
  await assert.rejects(client.wait('ready'), /encode failed/);
});

test('worker onerror becomes a stable rejection', async () => {
  const worker = fakeWorker();
  const client = createWorkerClient(worker);
  const pending = client.wait('done');
  worker.onerror({ message: 'worker crashed', preventDefault() {} });
  await assert.rejects(pending, /worker crashed/);
  await assert.rejects(client.wait('done'), /worker crashed/);
});
