// Cache busting: every local file the app loads carries the same ?v= suffix as
// index.html, so Safari cannot mix an old module with a new one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const full = join(dir, n);
  return statSync(full).isDirectory() ? files(full) : extname(n) === '.js' ? [full] : [];
});

test('index.html and every relative import use one ?v= version', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const versions = new Set([...html.matchAll(/(?:href|src)="\.\/[^"]+\.(?:css|js)\?v=([^"]+)"/g)].map((m) => m[1]));
  assert.equal(versions.size, 1, `index.html versions: ${[...versions]}`);
  const [version] = versions;
  assert.ok(!/(?:href|src)="\.\/[^"?]+\.(?:css|js)"/.test(html), 'a local CSS/JS link without ?v=');
  for (const file of [...files(join(ROOT, 'js')), ...files(join(ROOT, 'workers'))]) {
    const text = readFileSync(file, 'utf8');
    for (const [, spec] of text.matchAll(/(?:\bfrom\s+|\bimport\(\s*|\bnew URL\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      assert.match(spec, new RegExp(`\\.js\\?v=${version.replace(/\./g, '\\.')}$`), `${file}: ${spec}`);
    }
  }
});
