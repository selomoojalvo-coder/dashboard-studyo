import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createRouter, canEnter, maxReachable, indexFromSlug, STEPS } from '../js/core/router.js';

test('wizard has the 5 steps in order', () => {
  assert.deepEqual(STEPS.map((s) => s.label), ['Yükle', 'Analiz', 'Temizlik', 'Şablon', 'Dashboard']);
  assert.equal(indexFromSlug('temizlik'), 2);
  assert.equal(indexFromSlug('yok'), -1);
});

test('canEnter requires every earlier step to be complete', () => {
  assert.equal(canEnter(0, [false, false, false, false, false]), true);
  assert.equal(canEnter(1, [false, false, false, false, false]), false);
  assert.equal(canEnter(2, [true, true, false, false, false]), true);
  assert.equal(canEnter(3, [true, false, true, false, false]), false);
  assert.equal(canEnter(5, [true, true, true, true, true]), false);
  assert.equal(canEnter(-1, [true, true, true, true, true]), false);
  assert.equal(maxReachable([true, true, false, false, false]), 2);
  assert.equal(maxReachable([true, true, true, true, true]), 4);
});

test('cannot jump to an incomplete step; next works after completion', () => {
  const store = createStore();
  const router = createRouter(store);
  assert.equal(router.go(3), false);
  assert.equal(router.next(), false);
  assert.equal(router.current(), 0);

  router.setComplete(0, true);
  assert.equal(router.next(), true);
  assert.equal(router.current(), 1);
  assert.equal(router.go(2), false);
  assert.equal(router.prev(), true);
  assert.equal(router.current(), 0);
  assert.equal(router.prev(), false);
});

test('un-completing a step resets later steps and moves back if needed', () => {
  const store = createStore();
  const router = createRouter(store);
  for (let i = 0; i < 3; i++) {
    router.setComplete(i, true);
    router.next();
  }
  assert.equal(router.current(), 3);
  router.setComplete(1, false);
  assert.deepEqual(store.get('ui').completed, [true, false, false, false, false]);
  assert.equal(router.current(), 1);
});
