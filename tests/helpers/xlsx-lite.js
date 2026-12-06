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

const BUILTIN_FORMATS = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'm/d/yy', 22: 'm/d/yy h:mm' };

// Number format code of each cell style (cellXfs index), like SheetJS's cell.z.
function styleFormats(xml = '') {
  const custom = Object.fromEntries([...xml.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"\/>/g)].map((m) => [m[1], unescape(m[2])]));
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(xml)?.[1] ?? '';
  return [...xfs.matchAll(/<xf [^>]*numFmtId="(\d+)"/g)].map((m) => custom[m[1]] ?? BUILTIN_FORMATS[m[1]] ?? 'General');
}

// Returns [{ name, matrix, merges, cells }] with '' for empty cells (like
// sheet_to_json defval ''). cells is a SheetJS-like worksheet ({ A1: { t, v, z } })
// for io/loader.js excelColumnFormats().
export function readXlsx(buf) {
  const files = unzip(buf);
  const formats = styleFormats(files['xl/styles.xml']);
  const names = [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => unescape(m[1]));
  return names.map((name, i) => {
    const xml = files[`xl/worksheets/sheet${i + 1}.xml`];
    const matrix = [];
    const cells = {};
    let width = 0;
    for (const [, ref, attrs, body] of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(.*?)<\/c>/g)) {
      const { r, c } = decodeRef(ref);
      const t = /<t[^>]*>(.*?)<\/t>/.exec(body);
      const v = /<v>(.*?)<\/v>/.exec(body);
      const value = t ? unescape(t[1]) : Number(v[1]);
      (matrix[r] ??= [])[c] = value;
      const style = /\bs="(\d+)"/.exec(attrs);
      cells[ref] = { t: t ? 's' : 'n', v: value, ...(style ? { z: formats[Number(style[1])] } : {}) };
      width = Math.max(width, c + 1);
    }
    for (let r = 0; r < matrix.length; r++) {
      const row = matrix[r] ?? [];
      matrix[r] = Array.from({ length: width }, (_, c) => row[c] ?? '');
    }
    const merges = [...xml.matchAll(/<mergeCell ref="([A-Z]+\d+):([A-Z]+\d+)"\/>/g)].map((m) => ({ s: decodeRef(m[1]), e: decodeRef(m[2]) }));
    return { name, matrix, merges, cells };
  });
}
