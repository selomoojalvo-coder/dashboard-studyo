import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, FIELDS, deepFreeze } from '../js/core/store.js';

test('store starts with every field and the expected defaults', () => {
  const store = createStore();
  assert.deepEqual(FIELDS, ['raw', 'profile', 'cleanPlan', 'clean', 'derived', 'dashboard', 'ui']);
  assert.equal(store.get('raw'), null);
  assert.deepEqual(store.get('derived'), []);
  assert.deepEqual(store.get('ui'), { step: 0, completed: [false, false, false, false, false] });
});

test('fields are separate: setting one does not touch the others', () => {
  const store = createStore();
  store.set('profile', { columns: ['Tarih'] });
  store.set('clean', { rows: [[1]] });
  assert.deepEqual(store.get('profile'), { columns: ['Tarih'] });
  assert.deepEqual(store.get('clean'), { rows: [[1]] });
  assert.equal(store.get('raw'), null);
  assert.equal(store.get('cleanPlan'), null);
});

test('raw data is deep-frozen and cannot be mutated', () => {
  const store = createStore();
  const raw = { columns: ['İl'], rows: [['İstanbul'], ['istanbul']] };
  store.set('raw', raw);
  const stored = store.get('raw');
  assert.ok(Object.isFrozen(stored));
  assert.ok(Object.isFrozen(stored.rows));
  assert.ok(Object.isFrozen(stored.rows[0]));
  assert.throws(() => { stored.rows[0][0] = 'Ankara'; }, TypeError);
  assert.throws(() => { stored.rows.push(['İzmir']); }, TypeError);
  assert.equal(store.get('raw').rows[0][0], 'İstanbul');
});

test('raw passed at creation is frozen too', () => {
  const store = createStore({ raw: { rows: [[1]] } });
  assert.ok(Object.isFrozen(store.get('raw').rows[0]));
});

test('unknown fields are rejected', () => {
  const store = createStore();
  assert.throws(() => store.get('data'), /Unknown store field/);
  assert.throws(() => store.set('data', 1), /Unknown store field/);
  assert.throws(() => store.subscribe('data', () => {}), /Unknown store field/);
  assert.throws(() => createStore({ data: 1 }), /Unknown store field/);
});

test('subscribers of a field are notified with value and previous value', () => {
  const store = createStore();
  const calls = [];
  store.subscribe('profile', (value, info) => calls.push([value, info.field, info.previous]));
  store.set('profile', { a: 1 });
  store.set('clean', { b: 2 }); // other field: no call
  assert.deepEqual(calls, [[{ a: 1 }, 'profile', null]]);
});

test('wildcard subscriber hears every field; unsubscribe stops calls', () => {
  const store = createStore();
  const fields = [];
  const off = store.subscribe('*', (_, { field }) => fields.push(field));
  store.set('profile', {});
  store.set('dashboard', {});
  off();
  store.set('clean', {});
  assert.deepEqual(fields, ['profile', 'dashboard']);
});

test('setting the same value again does not notify', () => {
  const store = createStore();
  const value = { x: 1 };
  let count = 0;
  store.subscribe('dashboard', () => count++);
  store.set('dashboard', value);
  store.set('dashboard', value);
  assert.equal(count, 1);
});

test('patch merges into object fields and notifies once', () => {
  const store = createStore();
  let count = 0;
  store.subscribe('ui', () => count++);
  store.patch('ui', { step: 2 });
  assert.equal(store.get('ui').step, 2);
  assert.deepEqual(store.get('ui').completed, [false, false, false, false, false]);
  assert.equal(count, 1);
});

test('a failing subscriber does not stop the others', (t) => {
  const store = createStore();
  t.mock.method(console, 'error', () => {});
  let reached = false;
  store.subscribe('profile', () => { throw new Error('boom'); });
  store.subscribe('profile', () => { reached = true; });
  store.set('profile', {});
  assert.ok(reached);
  assert.equal(console.error.mock.callCount(), 1);
});

test('reset restores the initial state', () => {
  const store = createStore();
  store.set('raw', { rows: [] });
  store.patch('ui', { step: 3 });
  store.reset();
  assert.equal(store.get('raw'), null);
  assert.equal(store.get('ui').step, 0);
});

test('deepFreeze handles nested arrays and leaves primitives alone', () => {
  const value = deepFreeze({ a: [{ b: 1 }] });
  assert.ok(Object.isFrozen(value.a[0]));
  assert.equal(deepFreeze(5), 5);
  assert.equal(deepFreeze(null), null);
});
