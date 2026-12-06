// File loading (step 3). Runs in the analysis worker and in Node tests.
// No DOM access. PapaParse and SheetJS are imported lazily from the pinned CDN
// URLs only when a file actually needs them, so the pure helpers below can be
// tested in Node without network access.
//
//   parseFile        bytes -> { kind: 'sheets' } or { kind: 'table', matrix, ... }
//   detectHeaderRow  which row holds the column names (report titles skipped)
//   makeUniqueNames  empty -> "Kolon N", duplicates -> "Ad (2)"
//   buildTable       matrix + header choice -> { columns, rows, ... }
//   createRaw        the object written (frozen) to store.raw
import { LIBS, moduleExport } from '../core/cdn.js?v=11.1';
import { decodeBytes, detectDelimiter, detectLineEnding, normalizeLineEndings } from './encoding.js?v=11.1';
import { foldTR } from '../locale/text.js?v=11.1';
import { formatBytes, formatCount } from '../locale/numbers.js?v=11.1';

// ---------- CDN libraries ----------

let papaPromise = null;
let sheetPromise = null;

// A failed import is not cached, so the next attempt tries the network again.
function libraryError(name) {
  return new LoadError(`${name} kütüphanesi yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.`, 'library');
}

export function loadPapaParse() {
  papaPromise ??= import(LIBS.papaparse.url).then(moduleExport).catch((err) => {
    papaPromise = null;
    console.error(err);
    throw libraryError(LIBS.papaparse.name);
  });
  return papaPromise;
}

export function loadSheetJS() {
  sheetPromise ??= import(LIBS.sheetjs.url).catch((err) => {
    sheetPromise = null;
    console.error(err);
    throw libraryError(LIBS.sheetjs.name);
  });
  return sheetPromise;
}

// ---------- Limits and errors ----------

export const LARGE_FILE_BYTES = 50 * 1024 * 1024;
export const LARGE_ROW_COUNT = 500_000;
export const PREVIEW_ROWS = 20;
export const HEADER_SCAN_ROWS = 20;

// An error whose message is ready to show to the user (Turkish).
export class LoadError extends Error {
  constructor(message, code = 'load') {
    super(message);
    this.name = 'LoadError';
    this.code = code;
  }
}

// ---------- Formats ----------

export const FORMATS = Object.freeze({
  csv: { label: 'CSV', kind: 'text' },
  tsv: { label: 'TSV', kind: 'text' },
  txt: { label: 'TXT (metin)', kind: 'text' },
  xlsx: { label: 'Excel (XLSX)', kind: 'excel' },
  xls: { label: 'Excel 97–2003 (XLS)', kind: 'excel' },
  json: { label: 'JSON', kind: 'json' },
});

export const SUPPORTED_TEXT = 'CSV, TSV, TXT, XLSX, XLS veya JSON';

// For <input accept>: extensions plus MIME types, so that iOS (Files app)
// offers every supported file instead of greying some out.
export const ACCEPT = [
  '.csv', '.tsv', '.txt', '.xlsx', '.xls', '.json',
  'text/csv', 'text/tab-separated-values', 'text/plain', 'application/json',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',');

const HINTS = {
  numbers: 'Numbers dosyasını önce Numbers’ta Dışa Aktar → Excel veya CSV ile kaydet.',
  ods: 'ODS dosyasını önce LibreOffice’te Excel (XLSX) veya CSV olarak kaydet.',
  pdf: 'PDF içindeki tabloyu önce Excel veya CSV olarak dışa aktar.',
  docx: 'Word içindeki tabloyu Excel’e kopyalayıp XLSX veya CSV olarak kaydet.',
  zip: 'Arşivi aç ve içindeki CSV veya Excel dosyasını yükle.',
};

export function extensionOf(name) {
  const m = /\.([^./\\]+)$/.exec(String(name ?? ''));
  return m ? m[1].toLocaleLowerCase('tr-TR') : '';
}

// Decides the format from the file name, falling back to the first bytes.
export function detectFormat(name, bytes) {
  const ext = extensionOf(name);
  if (Object.hasOwn(FORMATS, ext)) return ext;
  if (ext) {
    const hint = HINTS[ext] ? ` ${HINTS[ext]}` : '';
    throw new LoadError(`“.${ext}” biçimi desteklenmiyor. Desteklenen biçimler: ${SUPPORTED_TEXT}.${hint}`, 'unsupported');
  }
  // No extension (e.g. some iOS share sheets): sniff the content.
  const b = bytes ?? new Uint8Array();
  if (b[0] === 0x50 && b[1] === 0x4b) return 'xlsx'; // ZIP container
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'xls'; // OLE2
  const head = new TextDecoder('utf-8').decode(b.subarray(0, 64)).replace(/^﻿/, '').trimStart();
  if (head.startsWith('[') || head.startsWith('{')) return 'json';
  return 'txt';
}

// ---------- Cell helpers ----------

export function isBlank(v) {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

function nonEmptyCount(row) {
  let n = 0;
  for (const v of row ?? []) if (!isBlank(v)) n++;
  return n;
}

function lastFilledWidth(row) {
  for (let j = (row?.length ?? 0) - 1; j >= 0; j--) if (!isBlank(row[j])) return j + 1;
  return 0;
}

// Loose "looks like a value, not a name" test used only for header detection:
// numbers in TR/EN format, percentages, money, dates. Real typing is step 4.
const NUMERIC_RE = /^\(?[-+−]?\s*(?:[%₺$€]\s*)?\d[\d.,\s']*(?:\s*(?:%|tl|try|usd|eur|₺|\$|€))?\)?$/i;
const DATE_RE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/;
const TEXT_DATE_RE = /^\d{1,2}\s+\p{L}{3,}\.?\s+\d{4}$/u;

export function looksLikeValue(v) {
  if (typeof v === 'number' || typeof v === 'boolean') return true;
  if (typeof v !== 'string') return false;
  const s = v.trim();
  return NUMERIC_RE.test(s) || DATE_RE.test(s) || TEXT_DATE_RE.test(s);
}

function mostCommon(values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = 0;
  let bestCount = 0;
  for (const [v, c] of counts) if (c > bestCount || (c === bestCount && v > best)) [best, bestCount] = [v, c];
  return best;
}

// ---------- Header detection ----------

// Finds the header row in the first `maxScan` rows of a matrix.
// Rows much narrower than the table (report titles, notes) and blank rows are
// skipped. The first wide row is a header when its cells are distinct text and
// differ from the values below them (numbers under a text cell, or no repeat of
// the cell in its column). Otherwise the data has no header.
// Returns { headerRow, hasHeader, dataStart, skipped, reason }.
export function detectHeaderRow(matrix, { maxScan = HEADER_SCAN_ROWS, lookahead = 50 } = {}) {
  const sample = matrix.slice(0, 200);
  const widths = sample.map(lastFilledWidth).filter((w) => w > 0);
  if (widths.length === 0) {
    return { headerRow: -1, hasHeader: false, dataStart: 0, skipped: 0, reason: 'Dosyada dolu satır bulunamadı.' };
  }
  const width = mostCommon(widths);
  const minFilled = width > 1 ? Math.max(2, Math.ceil(width * 0.5)) : 1;
  const limit = Math.min(matrix.length, maxScan);

  let skipped = 0;
  for (let i = 0; i < limit; i++) {
    const row = matrix[i] ?? [];
    const filled = nonEmptyCount(row);
    if (filled === 0) continue;
    if (filled < minFilled) {
      skipped++;
      continue;
    }

    const cells = [];
    row.forEach((v, j) => {
      if (!isBlank(v)) cells.push([j, v]);
    });
    const textCells = cells.filter(([, v]) => typeof v === 'string' && !looksLikeValue(v));
    const textRatio = textCells.length / cells.length;
    const distinct = new Set(cells.map(([, v]) => foldTR(v))).size / cells.length;

    const below = [];
    for (let k = i + 1; k < matrix.length && below.length < lookahead; k++) {
      if (nonEmptyCount(matrix[k]) > 0) below.push(matrix[k]);
    }

    let headerEvidence = 0;
    let dataEvidence = 0;
    for (const [j, v] of cells) {
      const column = below.map((r) => r[j]).filter((x) => !isBlank(x));
      if (column.length === 0) continue;
      const valueShare = column.filter(looksLikeValue).length / column.length;
      const cellIsValue = looksLikeValue(v);
      if (!cellIsValue && valueShare >= 0.6) headerEvidence++;
      if (cellIsValue && valueShare >= 0.6) dataEvidence++;
      const key = foldTR(v);
      if (column.some((x) => foldTR(x) === key)) dataEvidence++;
    }

    const isHeader =
      below.length === 0
        ? textRatio === 1
        : textRatio >= 0.9 && distinct >= 0.8 && (headerEvidence > 0 ? headerEvidence >= dataEvidence : dataEvidence === 0);

    if (isHeader) {
      const reason =
        skipped > 0 || i > 0
          ? `${i + 1}. satır başlık gibi görünüyor. Üstteki ${i} satır (rapor başlığı veya boş satır) veriye alınmayacak.`
          : 'İlk satır başlık gibi görünüyor: hücreler metin ve altındaki değerlerden farklı.';
      return { headerRow: i, hasHeader: true, dataStart: i + 1, skipped: i, reason };
    }
    return {
      headerRow: -1,
      hasHeader: false,
      dataStart: i,
      skipped: i,
      reason: `${i + 1}. satır veri gibi görünüyor (sayı içeriyor veya değerleri alttaki satırlarda tekrar ediyor). Kolonlara “Kolon 1, Kolon 2…” adları verildi.`,
    };
  }

  // Only narrow rows in the scanned range: fall back to the first filled row.
  const first = matrix.findIndex((r) => nonEmptyCount(r) > 0);
  return {
    headerRow: first,
    hasHeader: true,
    dataStart: first + 1,
    skipped: first,
    reason: 'Başlık satırı kesin bulunamadı; ilk dolu satır başlık kabul edildi. Gerekirse aşağıdan değiştir.',
  };
}

// ---------- Column names ----------

// Empty names become "Kolon N" (N = 1-based column position); repeated names
// (compared with tr-TR case folding, so "İl" and "İL" clash) get " (2)", " (3)".
// First occurrences keep their names. Returns { names, changes }.
export function makeUniqueNames(rawNames, width = rawNames.length) {
  const base = [];
  for (let j = 0; j < width; j++) {
    const v = rawNames[j];
    base.push(isBlank(v) ? '' : String(v).trim().replace(/\s+/g, ' '));
  }

  const reserved = new Set();
  const keep = base.map((name) => {
    if (!name) return false;
    const key = foldTR(name);
    if (reserved.has(key)) return false;
    reserved.add(key);
    return true;
  });

  const names = [];
  const changes = [];
  base.forEach((name, j) => {
    if (keep[j]) {
      names.push(name);
      return;
    }
    const stem = name || `Kolon ${j + 1}`;
    let candidate = name ? `${stem} (2)` : stem;
    for (let k = name ? 3 : 2; reserved.has(foldTR(candidate)); k++) candidate = `${stem} (${k})`;
    reserved.add(foldTR(candidate));
    names.push(candidate);
    changes.push({ index: j, from: name, to: candidate, reason: name ? 'duplicate' : 'empty' });
  });
  return { names, changes };
}

export function genericNames(width) {
  return Array.from({ length: width }, (_, j) => `Kolon ${j + 1}`);
}

// ---------- Merged cells ----------

// Applies merged ranges (0-based, relative to the matrix) to rows >= fromRow:
// every cell of a range gets the top-left value. Rows are copied before they
// change; the input matrix is not modified. Returns a new matrix.
export function fillMerges(matrix, merges = [], fromRow = 0) {
  if (!merges.length) return matrix;
  const out = matrix.slice();
  const copied = new Set();
  for (const { s, e } of merges) {
    const value = matrix[s.r]?.[s.c];
    if (isBlank(value)) continue;
    for (let r = Math.max(s.r, fromRow); r <= e.r && r < out.length; r++) {
      if (!copied.has(r)) {
        out[r] = (out[r] ?? []).slice();
        copied.add(r);
      }
      for (let c = s.c; c <= e.c; c++) if (r !== s.r || c !== s.c) out[r][c] = value;
    }
  }
  return out;
}

// ---------- Table ----------

// Builds columns and data rows from a parsed matrix and a header choice.
// headerRow: index of the header row (hasHeader true), or ignored when false.
// Rows above the header are dropped (report titles). Truly empty lines (a single
// empty cell, e.g. the final newline) are dropped; blank rows with cells are
// kept for the cleaning step. Short rows are padded with ''.
export function buildTable(matrix, { headerRow = 0, hasHeader = true, merges = [] } = {}) {
  let start;
  if (hasHeader) {
    start = headerRow;
  } else {
    start = matrix.findIndex((r) => nonEmptyCount(r) > 0);
    if (start < 0) start = 0;
  }
  const source = fillMerges(matrix, merges, start);
  const mergesApplied = merges.filter((m) => m.e.r >= start && !isBlank(matrix[m.s.r]?.[m.s.c])).length;

  const headerCells = hasHeader ? source[start] ?? [] : [];
  const body = [];
  let emptyLines = 0;
  for (let i = hasHeader ? start + 1 : start; i < source.length; i++) {
    const row = source[i];
    if (!row || row.length === 0 || (row.length === 1 && isBlank(row[0]))) {
      emptyLines++;
      continue;
    }
    body.push(row);
  }
  // Trailing all-blank rows (e.g. formatted but empty Excel rows) are not data.
  let trailingBlank = 0;
  while (body.length && nonEmptyCount(body[body.length - 1]) === 0) {
    body.pop();
    trailingBlank++;
  }

  let width = lastFilledWidth(headerCells);
  for (const row of body) width = Math.max(width, lastFilledWidth(row));
  width = Math.max(width, 1);

  let raggedRows = 0;
  const rows = body.map((row) => {
    const filled = lastFilledWidth(row);
    if (row.length === width) return row;
    if (row.length < width && filled > 0) raggedRows++;
    const copy = row.slice(0, width);
    while (copy.length < width) copy.push('');
    return copy;
  });

  const { names, changes } = hasHeader ? makeUniqueNames(headerCells, width) : { names: genericNames(width), changes: [] };
  return {
    columns: names,
    rows,
    renamed: changes,
    skippedAbove: start,
    emptyLines,
    trailingBlank,
    raggedRows,
    width,
    mergesApplied,
  };
}

// ---------- JSON ----------

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Flattens an array of objects into columns and rows. Nested objects become
// dotted columns ("adres.il"); arrays are kept as JSON text. Missing keys are null.
export function flattenRecords(items) {
  const columns = new Map(); // key -> index
  const nested = new Set();
  const arrays = new Set();
  const flat = items.map((item) => {
    const out = {};
    const walk = (obj, prefix, depth) => {
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (isPlainObject(v) && depth < 5 && Object.keys(v).length > 0) {
          nested.add(prefix ? `${prefix}.${k}` : k);
          walk(v, key, depth + 1);
        } else {
          if (Array.isArray(v) || isPlainObject(v)) arrays.add(key);
          out[key] = Array.isArray(v) || isPlainObject(v) ? JSON.stringify(v) : v;
          if (!columns.has(key)) columns.set(key, columns.size);
        }
      }
    };
    walk(item, '', 0);
    return out;
  });
  const keys = [...columns.keys()];
  const rows = flat.map((o) => keys.map((k) => (Object.hasOwn(o, k) ? o[k] : null)));
  return { columns: keys, rows, nested: [...nested], arrays: [...arrays] };
}

function jsonErrorMessage(err, text) {
  const msg = String(err?.message ?? '');
  let where = '';
  const lc = /line (\d+) column (\d+)/i.exec(msg);
  const pos = /position (\d+)/i.exec(msg);
  if (lc) where = ` ${lc[1]}. satır, ${lc[2]}. karakter civarında`;
  else if (pos) {
    const before = text.slice(0, Number(pos[1]));
    const line = before.split('\n').length;
    where = ` ${line}. satır civarında`;
  }
  return `JSON dosyası okunamadı:${where} söz dizimi hatası var. Dosyanın geçerli JSON olduğunu kontrol et.`;
}

// Returns { matrix, headerLocked, notes } for a JSON text.
export function parseJsonText(text) {
  const trimmed = text.replace(/^﻿/, '').trim();
  if (!trimmed) throw new LoadError('Dosya boş.', 'empty');

  let value;
  const notes = [];
  try {
    value = JSON.parse(trimmed);
  } catch (err) {
    // JSON Lines: one object per line.
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    const parsed = lines.length > 1 ? lines.map((l) => { try { return JSON.parse(l); } catch { return undefined; } }) : [];
    if (parsed.length && parsed.every(isPlainObject)) {
      value = parsed;
      notes.push('Dosya JSON Lines (satır başına bir nesne) olarak okundu.');
    } else {
      throw new LoadError(jsonErrorMessage(err, trimmed), 'json-syntax');
    }
  }

  if (isPlainObject(value)) {
    const lists = Object.entries(value).filter(([, v]) => Array.isArray(v) && v.length > 0 && v.every(isPlainObject));
    if (lists.length === 0) {
      throw new LoadError('JSON dosyası bir nesne dizisi olmalı, ör. [{"Ad": "Ayşe", "Ciro": 1200}, …]. Bu dosyada böyle bir liste bulunamadı.', 'json-shape');
    }
    lists.sort((a, b) => b[1].length - a[1].length);
    notes.push(`Kayıtlar “${lists[0][0]}” alanındaki listeden alındı.`);
    value = lists[0][1];
  }

  if (!Array.isArray(value) || value.length === 0) {
    throw new LoadError('JSON dosyasında kayıt yok. Beklenen biçim: [{"Ad": "Ayşe", "Ciro": 1200}, …]', 'json-shape');
  }

  // Array of arrays: treat like a spreadsheet (header detected later).
  if (value.every(Array.isArray)) {
    return { matrix: value.map((r) => r.map((v) => (isPlainObject(v) || Array.isArray(v) ? JSON.stringify(v) : v))), headerLocked: false, notes };
  }
  if (!value.every(isPlainObject)) {
    throw new LoadError('JSON dizisindeki her öğe bir nesne olmalı, ör. [{"Ad": "Ayşe"}, {"Ad": "Mehmet"}]. Sayı veya metin listesi tabloya çevrilemez.', 'json-shape');
  }

  const { columns, rows, nested, arrays } = flattenRecords(value);
  if (nested.length) notes.push(`İç içe alanlar düzleştirildi (${nested.slice(0, 5).join(', ')}${nested.length > 5 ? '…' : ''}); alt alanlar “üst.alt” adlı kolonlara ayrıldı.`);
  if (arrays.length) notes.push(`Liste içeren alanlar metin olarak saklandı: ${arrays.slice(0, 5).join(', ')}${arrays.length > 5 ? '…' : ''}.`);
  return { matrix: [columns, ...rows], headerLocked: true, notes };
}

// ---------- Excel cell formats ----------

// True for an Excel number format that shows a date or time (dd.mm.yyyy,
// m/d/yy, [h]:mm …). Quoted text and [Red]-style brackets are ignored.
export function isDateFormatCode(code) {
  if (typeof code !== 'string' || !code || code === 'General') return false;
  const s = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?!h\]|m\]|s\])[^\]]*\]/gi, '');
  if (s.includes('%')) return false;
  return /[dy]/i.test(s) || /h/i.test(s) || /\[(h|m|s)\]/i.test(s);
}

function decodeColumn(address) {
  const m = /^([A-Z]+)\d+$/.exec(address);
  if (!m) return -1;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return c - 1;
}

// Which columns (relative to the sheet range) hold date- or percent-formatted
// numbers. A column counts when at least half of its numeric cells have the
// format. The values themselves stay as Excel stores them (serials, fractions).
export function excelColumnFormats(ws, range = { s: { c: 0 } }, isDate = null) {
  const numeric = new Map();
  const dates = new Map();
  const percents = new Map();
  const bump = (map, c) => map.set(c, (map.get(c) ?? 0) + 1);
  for (const address of Object.keys(ws)) {
    if (address.startsWith('!')) continue;
    const cell = ws[address];
    if (!cell || cell.t !== 'n') continue;
    const c = decodeColumn(address) - (range.s?.c ?? 0);
    if (c < 0) continue;
    bump(numeric, c);
    const z = typeof cell.z === 'string' ? cell.z : '';
    if (!z) continue;
    let date = false;
    try {
      date = isDate ? Boolean(isDate(z)) : isDateFormatCode(z);
    } catch {
      date = isDateFormatCode(z);
    }
    if (date) bump(dates, c);
    else if (z.includes('%')) bump(percents, c);
  }
  const pick = (map) => [...map.entries()].filter(([c, n]) => n >= numeric.get(c) / 2).map(([c]) => c).sort((a, b) => a - b);
  return { dateColumns: pick(dates), percentColumns: pick(percents) };
}

// ---------- Main entry ----------

const UNIT_SEPARATOR = '\u001f'; // "no delimiter": a character that never occurs in normal text

async function parseDelimitedText(text, delimiter, Papa, progress) {
  const rows = [];
  let quoteErrors = 0;
  const total = text.length || 1;
  await new Promise((resolve, reject) => {
    Papa.parse(text, {
      delimiter: delimiter ?? UNIT_SEPARATOR,
      newline: '\n',
      quoteChar: '"',
      header: false,
      dynamicTyping: false,
      skipEmptyLines: false,
      chunkSize: 1024 * 1024,
      chunk(results) {
        for (const r of results.data) rows.push(r);
        for (const e of results.errors ?? []) if (e.type === 'Quotes') quoteErrors++;
        progress(0.3 + 0.65 * Math.min(1, (results.meta?.cursor ?? 0) / total));
      },
      complete: () => resolve(),
      error: (err) => reject(err),
    });
  });
  return { rows, quoteErrors };
}

// Parses one file. payload: { name, bytes (Uint8Array|ArrayBuffer), sheet? }
// ctx: { progress(0..1), getPapa(), getXLSX() }
// Returns { kind: 'sheets', ... } when an Excel file has several sheets and none
// was chosen, otherwise { kind: 'table', matrix, merges, detection, source, notes }.
// ---------- Excel dates ----------

// Excel serial day number of a Date that SheetJS made from a date cell.
// SheetJS 0.20 can return date cells as Date objects (local midnight) even
// with cellDates: false; turned back into serials they take the same path as
// every other Excel date (1900 system with its leap-year bug, or 1904).
export function excelSerialFromDate(d, date1904 = false) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  let serial = (utc - Date.UTC(1899, 11, 30)) / 86400000;
  if (serial < 61) serial -= 1; // before 1 March 1900: Excel's phantom 29 February 1900
  if (date1904) serial -= 1462;
  return Math.round(serial * 86400) / 86400;
}

// ---------- File signatures ----------

const startsWith = (bytes, sig) => sig.every((b, i) => bytes[i] === b);
const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04]; // .xlsx (a ZIP archive)
const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // .xls (BIFF in OLE)

// True when the first 4 KB look like binary data rather than text: NUL bytes
// or many control characters. UTF-16 text (with its BOM) is text.
export function looksBinary(bytes) {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return false;
  const n = Math.min(bytes.length, 4096);
  if (!n) return false;
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12) control++;
  }
  return control / n > 0.02;
}

// Rejects a file whose content cannot be what its extension says, with a
// message that says what to do (before a library turns noise into rows).
export function checkSignature(format, bytes) {
  const zip = startsWith(bytes, ZIP_SIG);
  const ole = startsWith(bytes, OLE_SIG);
  const kind = FORMATS[format]?.kind;
  if (kind === 'excel') {
    if (zip || ole || !looksBinary(bytes)) return; // HTML / XML / text "Excel" files are left to SheetJS
    throw new LoadError('Excel dosyası açılamadı: dosyanın içeriği Excel biçiminde değil. Dosya bozuk veya yarım inmiş olabilir; Excel’de açıp yeniden kaydetmeyi dene.', 'excel');
  }
  if (zip || ole) {
    throw new LoadError(`Bu dosya metin değil, bir Excel dosyası gibi görünüyor. Uzantısını ${zip ? '.xlsx' : '.xls'} yapıp tekrar yükle veya Excel’de “CSV UTF-8” olarak kaydet.`, 'binary');
  }
  if (looksBinary(bytes)) {
    throw new LoadError('Dosya okunamadı: içinde metin yerine ikili (binary) veri var. Dosya bozuk olabilir ya da CSV/TXT/JSON değildir.', 'binary');
  }
}

export async function parseFile(payload, ctx = {}) {
  const progress = ctx.progress ?? (() => {});
  const getPapa = ctx.getPapa ?? loadPapaParse;
  const getXLSX = ctx.getXLSX ?? loadSheetJS;
  const bytes = payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes ?? new ArrayBuffer(0));
  const name = payload.name ?? 'dosya';

  if (bytes.byteLength === 0) throw new LoadError('Dosya boş (0 bayt). Başka bir dosya seç.', 'empty');

  const format = detectFormat(name, bytes);
  checkSignature(format, bytes);
  const kind = FORMATS[format].kind;
  const source = { name, size: bytes.byteLength, format, formatLabel: FORMATS[format].label };
  const notes = [];
  progress(0.05);

  if (kind === 'excel') {
    const XLSX = await getXLSX();
    progress(0.1);
    let names;
    try {
      const book = XLSX.read(bytes, { type: 'array', bookSheets: true, bookProps: true });
      names = book.SheetNames ?? [];
    } catch {
      throw new LoadError('Excel dosyası açılamadı. Dosya bozuk, parola korumalı veya farklı bir biçimde olabilir.', 'excel');
    }
    if (names.length === 0) throw new LoadError('Excel dosyasında sayfa bulunamadı.', 'excel');
    if (names.length > 1 && !payload.sheet) {
      return { kind: 'sheets', source, sheets: names };
    }
    const sheetName = payload.sheet ?? names[0];
    if (!names.includes(sheetName)) throw new LoadError(`“${sheetName}” adlı sayfa bulunamadı.`, 'excel');

    let wb;
    try {
      wb = XLSX.read(bytes, { type: 'array', sheets: [sheetName], cellText: false, cellNF: true, cellHTML: false, cellDates: false });
    } catch {
      throw new LoadError('Excel sayfası okunamadı. Dosya bozuk veya parola korumalı olabilir.', 'excel');
    }
    progress(0.7);
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) throw new LoadError(`“${sheetName}” sayfası boş. Başka bir sayfa seç.`, 'empty');
    const range = XLSX.utils.decode_range(ws['!ref']);
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    const merges = (ws['!merges'] ?? []).map((m) => ({
      s: { r: m.s.r - range.s.r, c: m.s.c - range.s.c },
      e: { r: m.e.r - range.s.r, c: m.e.c - range.s.c },
    }));
    const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
    for (const row of matrix) {
      for (let c = 0; c < row.length; c++) if (row[c] instanceof Date) row[c] = excelSerialFromDate(row[c], date1904);
    }
    const excelFormats = excelColumnFormats(ws, range, XLSX.SSF?.is_date);
    notes.push('Excel tarihleri bu adımda seri sayı olarak görünebilir (ör. 45809); Analiz adımında tarihe çevrilir.');
    progress(0.9);
    return finish({ matrix, merges, source: { ...source, sheetName, sheets: names, date1904, excelFormats }, notes });
  }

  // Text formats (CSV/TSV/TXT/JSON) share the decoding step.
  const decoded = decodeBytes(bytes);
  Object.assign(source, { encoding: decoded.encoding, encodingLabel: decoded.label, encodingFallback: decoded.fallback });
  if (decoded.fallback) {
    notes.push(`Dosya UTF-8 olarak okunamadı (${formatCount(decoded.replacements)} bozuk karakter); Windows-1254 (Türkçe) kodlamasıyla yeniden okundu.`);
  }
  progress(0.15);

  if (kind === 'json') {
    const { matrix, headerLocked, notes: jsonNotes } = parseJsonText(decoded.text);
    notes.push(...jsonNotes);
    return finish({ matrix, merges: [], source, notes, headerLocked });
  }

  const text = decoded.text;
  if (text.trim() === '') throw new LoadError('Dosya boş: içinde okunabilir satır yok.', 'empty');
  const lineEnding = detectLineEnding(text);
  const delim = detectDelimiter(text, { prefer: format === 'tsv' ? '\t' : null });
  Object.assign(source, { delimiter: delim.delimiter, delimiterLabel: delim.label, lineEnding: lineEnding.kind, lineEndingLabel: lineEnding.label });
  if (lineEnding.kind === 'mixed') notes.push('Dosyada karışık satır sonları (CRLF/LF/CR) var; hepsi aynı şekilde okundu.');
  if (!delim.delimiter) notes.push('Ayraç bulunamadı; dosya tek kolon olarak okundu.');
  progress(0.25);

  const Papa = await getPapa();
  const { rows, quoteErrors } = await parseDelimitedText(normalizeLineEndings(text), delim.delimiter, Papa, progress);
  if (quoteErrors) notes.push(`${formatCount(quoteErrors)} yerde kapanmamış tırnak işareti var; o satırlar kontrol edilmeli.`);
  return finish({ matrix: rows, merges: [], source, notes });

  function finish({ matrix, merges, source: src, notes: n, headerLocked = false }) {
    if (!matrix.some((r) => nonEmptyCount(r) > 0)) throw new LoadError('Dosyada veri bulunamadı: tüm satırlar boş.', 'empty');
    const detection = headerLocked
      ? { headerRow: 0, hasHeader: true, dataStart: 1, skipped: 0, reason: 'Kolon adları JSON anahtarlarından alındı.', locked: true }
      : { ...detectHeaderRow(matrix), locked: false };
    progress(1);
    return { kind: 'table', source: src, matrix, merges, detection, notes: n };
  }
}

// ---------- Raw object and warnings ----------

export function loadWarnings({ size = 0, rowCount = 0, raggedRows = 0, width = 0 } = {}) {
  const out = [];
  if (size > LARGE_FILE_BYTES) out.push(`Dosya büyük (${formatBytes(size)}). İşlemler yavaşlayabilir; cihazın belleği azsa tarayıcı sekmesi kapanabilir.`);
  if (rowCount > LARGE_ROW_COUNT) out.push(`Çok satır var (${formatCount(rowCount)}). Sonraki adımlar yavaş çalışabilir.`);
  if (raggedRows > 0) out.push(`${formatCount(raggedRows)} satırda kolon sayısı eksik (tablo ${formatCount(width)} kolon). Eksik hücreler boş bırakıldı.`);
  return out;
}

// The object stored (deep-frozen) in store.raw.
export function createRaw(parsed, choice = parsed.detection) {
  const table = buildTable(parsed.matrix, { headerRow: choice.headerRow, hasHeader: choice.hasHeader, merges: parsed.merges });
  if (table.rows.length === 0) {
    throw new LoadError('Başlık satırının altında veri satırı yok. Başka bir başlık satırı seç veya başka bir dosya yükle.', 'no-rows');
  }
  const notes = [...parsed.notes];
  if (table.mergesApplied) {
    notes.unshift(`${formatCount(table.mergesApplied)} birleştirilmiş hücre aralığı var; her aralığın değeri aralıktaki tüm hücrelere yazıldı.`);
  }
  const warnings = loadWarnings({ size: parsed.source.size, rowCount: table.rows.length, raggedRows: table.raggedRows, width: table.width });
  return {
    source: { ...parsed.source },
    header: {
      row: choice.hasHeader ? choice.headerRow : -1,
      hasHeader: choice.hasHeader,
      suggestedRow: parsed.detection.hasHeader ? parsed.detection.headerRow : -1,
      reason: parsed.detection.reason,
      locked: Boolean(parsed.detection.locked),
    },
    columns: table.columns,
    rows: table.rows,
    renamed: table.renamed,
    skippedAbove: table.skippedAbove,
    notes,
    warnings,
    loadedAt: new Date().toISOString(),
  };
}
