import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDispatcher, handlers } from '../js/core/worker-protocol.js';
import { createWorkerClient } from '../js/core/worker-client.js';

// In-process fake of a module worker running workers/analysis.worker.js logic.
function fakeWorker(handlerMap = handlers) {
  const dispatch = createDispatcher(handlerMap);
  const worker = {
    onmessage: null,
    onerror: null,
    terminated: false,
    postMessage(message) {
      // Structured clone + async delivery, like a real worker.
      const copy = structuredClone(message);
      queueMicrotask(() => dispatch(copy, (reply) => worker.onmessage?.({ data: structuredClone(reply) })));
    },
    terminate() { this.terminated = true; },
  };
  return worker;
}

test('dispatcher answers ping with pong in { id, type, payload } form', async () => {
  const dispatch = createDispatcher(handlers);
  const out = [];
  await dispatch({ id: 7, type: 'ping', payload: 'merhaba' }, (m) => out.push(m));
  assert.deepEqual(out, [{ id: 7, type: 'result', payload: { pong: true, echo: 'merhaba' } }]);
});

test('dispatcher reports unknown types and handler errors', async () => {
  const dispatch = createDispatcher({ fail() { throw new Error('bozuk'); } });
  const out = [];
  await dispatch({ id: 1, type: 'nope' }, (m) => out.push(m));
  await dispatch({ id: 2, type: 'fail' }, (m) => out.push(m));
  await dispatch({ id: 3, type: 'toString' }, (m) => out.push(m)); // inherited keys are not handlers
  assert.equal(out[0].type, 'error');
  assert.match(out[0].payload.message, /Unknown message type/);
  assert.deepEqual(out[1], { id: 2, type: 'error', payload: { message: 'bozuk' } });
  assert.equal(out[2].type, 'error');
});

test('worker client: ping → pong round trip', async () => {
  const client = createWorkerClient(fakeWorker());
  const reply = await client.request('ping', { n: 1 });
  assert.deepEqual(reply, { pong: true, echo: { n: 1 } });
  assert.equal(client.pendingCount, 0);
});

test('worker client: concurrent requests resolve by id, progress is delivered', async () => {
  const worker = fakeWorker({
    ...handlers,
    async slow(payload, { progress }) {
      progress(0.5);
      progress(2); // clamped to 1
      return payload * 2;
    },
  });
  const client = createWorkerClient(worker);
  const seen = [];
  const [a, b] = await Promise.all([
    client.request('slow', 21, { onProgress: (p) => seen.push(p) }),
    client.request('ping', null),
  ]);
  assert.equal(a, 42);
  assert.deepEqual(b, { pong: true, echo: null });
  assert.deepEqual(seen, [0.5, 1]);
});

test('worker client: errors reject, terminate rejects pending requests', async () => {
  const client = createWorkerClient(fakeWorker());
  await assert.rejects(client.request('nope'), /Unknown message type/);

  const silent = { postMessage() {}, terminate() { this.done = true; } };
  const c2 = createWorkerClient(silent);
  const pending = c2.request('ping');
  c2.terminate();
  await assert.rejects(pending, /terminated/);
  assert.ok(silent.done);
});
