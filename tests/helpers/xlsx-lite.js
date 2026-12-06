// Test-only XLSX reader for the generator's own files (inline strings, numbers,
// merged cells). The app uses SheetJS; this lets Node tests check header and
// merge handling on sample-data/satis_ornek.xlsx without network access.
import { inflateRawSync } from 'node:zlib';

function unzip(buf) {
  const entries = {};
  let offset = 0;
  while (buf.readUInt32LE(offset) === 0x04034b50) {
    const size = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.toString('utf8', offset + 30, offset + 30 + nameLen);
    const start = offset + 30 + nameLen + extraLen;
    entries[name] = inflateRawSync(buf.subarray(start, start + size)).toString('utf8');
    offset = start + size;
  }
  return entries;
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function decodeRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

// Returns [{ name, matrix, merges }] with '' for empty cells (like sheet_to_json defval '').
export function readXlsx(buf) {
  const files = unzip(buf);
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => unescape(m[1]));
  return names.map((name, i) => {
    const xml = files[`xl/worksheets/sheet${i + 1}.xml`];
    const matrix = [];
    let width = 0;
    for (const [, ref, body] of xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*>(.*?)<\/c>/g)) {
      const { r, c } = decodeRef(ref);
      const t = /<t[^>]*>(.*?)<\/t>/.exec(body);
      const v = /<v>(.*?)<\/v>/.exec(body);
      (matrix[r] ??= [])[c] = t ? unescape(t[1]) : Number(v[1]);
      width = Math.max(width, c + 1);
    }
    for (let r = 0; r < matrix.length; r++) {
      const row = matrix[r] ?? [];
      matrix[r] = Array.from({ length: width }, (_, c) => row[c] ?? '');
    }
    const merges = [...xml.matchAll(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"\/>/g)].map((m) => ({ s: decodeRef(m[1]), e: decodeRef(m[2]) }));
    return { name, matrix, merges };
  });
}
