import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIBS } from '../js/core/cdn.js';

test('every CDN library is pinned to an exact version', () => {
  for (const lib of Object.values(LIBS)) {
    assert.match(lib.version, /^\d+\.\d+\.\d+$/, lib.name);
    assert.ok(lib.url.includes(lib.version), `${lib.name} URL must contain ${lib.version}`);
    assert.ok(!/latest|[\^~]/.test(lib.url), `${lib.name} URL must not use latest or ranges`);
    assert.ok(lib.url.startsWith('https://'), lib.name);
  }
});

test('SheetJS comes only from the official cdn.sheetjs.com', () => {
  assert.ok(LIBS.sheetjs.url.startsWith('https://cdn.sheetjs.com/'));
});

test('CLAUDE.md library table matches the pinned versions', () => {
  const doc = readFileSync(new URL('../CLAUDE.md', import.meta.url), 'utf8');
  for (const lib of Object.values(LIBS)) {
    assert.ok(doc.includes(lib.url), `${lib.name} URL missing from CLAUDE.md`);
  }
});
