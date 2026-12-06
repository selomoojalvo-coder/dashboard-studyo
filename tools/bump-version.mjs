// Sets the cache-busting suffix (?v=X) on every local file the app loads:
// index.html (CSS, app.js) and every relative import / Worker URL in js/ and
// workers/. Safari keeps modules cached for a while; when one URL changes but
// another does not, an old and a new module can meet (see ROADMAP step 3).
// One version for every file keeps them in step.
//   node tools/bump-version.mjs 4.0
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const version = process.argv[2];
if (!/^\d+(\.\d+)*$/.test(version ?? '')) {
  console.error('Kullanım: node tools/bump-version.mjs 4.0');
  process.exit(1);
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : extname(name) === '.js' ? [full] : [];
  });
}

export const IMPORT_RE = /((?:\bfrom\s+|\bimport\(\s*|\bnew URL\(\s*)(['"]))(\.{1,2}\/[^'"?]+\.js)(?:\?v=[^'"]*)?\2/g;
const HTML_RE = /((?:href|src)=")(\.\/[^"?]+\.(?:css|js))(?:\?v=[^"]*)?"/g;

let changed = 0;
for (const file of [...files(join(ROOT, 'js')), ...files(join(ROOT, 'workers'))]) {
  const text = readFileSync(file, 'utf8');
  const next = text.replace(IMPORT_RE, (_, head, quote, path) => `${head}${path}?v=${version}${quote}`);
  if (next !== text) {
    writeFileSync(file, next);
    changed++;
  }
}
const html = join(ROOT, 'index.html');
const text = readFileSync(html, 'utf8');
writeFileSync(html, text.replace(HTML_RE, (_, head, path) => `${head}${path}?v=${version}"`));
console.log(`Sürüm ${version}: index.html ve ${changed} JS dosyası güncellendi.`);
