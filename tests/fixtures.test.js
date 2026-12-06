import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fixtures } from '../tools/generate-fixtures.mjs';

const dir = new URL('./fixtures/', import.meta.url);

test('committed fixtures match tools/generate-fixtures.mjs', () => {
  const expected = fixtures();
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(expected).sort());
  for (const [name, content] of Object.entries(expected)) {
    assert.ok(readFileSync(new URL(name, dir)).equals(Buffer.from(content)), name);
  }
});
