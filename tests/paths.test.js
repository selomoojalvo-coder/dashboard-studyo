// GitHub Pages serves the site under /dashboard-studyo/, so every path must be relative.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function files(dir, exts) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return files(full, exts);
    return exts.includes(extname(name)) ? [full] : [];
  });
}

const sources = [join(ROOT, 'index.html'), ...files(join(ROOT, 'css'), ['.css']), ...files(join(ROOT, 'js'), ['.js']), ...files(join(ROOT, 'workers'), ['.js'])];

test('no root-absolute paths in html, css or js', () => {
  const bad = /(?:\b(?:src|href)=["']\/(?!\/)|\bfrom\s+["']\/(?!\/)|\bimport\(\s*["']\/(?!\/)|url\(\s*["']?\/(?!\/))/;
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!bad.test(text), `root-absolute path in ${file}`);
  }
});

test('relative imports point to existing files', () => {
  for (const file of sources.filter((f) => f.endsWith('.js'))) {
    const text = readFileSync(file, 'utf8');
    for (const [, spec] of text.matchAll(/(?:from\s+|import\()\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const target = fileURLToPath(new URL(spec, `file://${file}`));
      assert.ok(existsSync(target), `${file}: ${spec} not found`);
    }
  }
});

test('.nojekyll exists for GitHub Pages', () => {
  assert.ok(existsSync(join(ROOT, '.nojekyll')));
});
