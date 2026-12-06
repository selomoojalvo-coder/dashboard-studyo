import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBytes, normalizeLineEndings, splitDelimited } from '../js/io/encoding.js';
import {
  ACCEPT, LARGE_FILE_BYTES, LARGE_ROW_COUNT, LoadError,
  buildTable, createRaw, detectFormat, detectHeaderRow, fillMerges, flattenRecords,
  loadWarnings, makeUniqueNames, parseFile, parseJsonText,
} from '../js/io/loader.js';
import { createStore } from '../js/core/store.js';
import { readXlsx } from './helpers/xlsx-lite.js';
import { fakePapa } from './helpers/fake-papa.js';

const sample = (name) => readFileSync(new URL(`../sample-data/${name}`, import.meta.url));
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const matrixOf = (buf, delimiter = ';') => splitDelimited(normalizeLineEndings(decodeBytes(buf).text), delimiter);
const noLibs = { getPapa: async () => fakePapa, getXLSX: async () => assert.fail('SheetJS must not load for text files') };

// ---------- format ----------

test('detectFormat: extensions, Turkish error for unsupported types, content sniffing', () => {
  assert.equal(detectFormat('Satış.CSV'), 'csv');
  assert.equal(detectFormat('a.tsv'), 'tsv');
  assert.equal(detectFormat('rapor.xlsx'), 'xlsx');
  assert.equal(detectFormat('eski.xls'), 'xls');
  assert.equal(detectFormat('veri.json'), 'json');
  assert.throws(() => detectFormat('tablo.pdf'), (err) => err instanceof LoadError && /“\.pdf” biçimi desteklenmiyor/.test(err.message) && /CSV, TSV, TXT, XLSX, XLS veya JSON/.test(err.message));
  assert.throws(() => detectFormat('tablo.numbers'), /Numbers’ta Dışa Aktar/);
  assert.equal(detectFormat('dosya', Uint8Array.of(0x50, 0x4b, 3, 4)), 'xlsx');
  assert.equal(detectFormat('dosya', Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0)), 'xls');
  assert.equal(detectFormat('dosya', new TextEncoder().encode('  [{"a":1}]')), 'json');
  assert.equal(detectFormat('dosya', new TextEncoder().encode('a;b')), 'txt');
});

test('accept list covers extensions and MIME types (iOS Files app)', () => {
  for (const t of ['.csv', '.tsv', '.txt', '.xlsx', '.xls', '.json', 'text/csv', 'application/vnd.ms-excel', 'application/json']) {
    assert.ok(ACCEPT.split(',').includes(t), t);
  }
});

// ---------- header row ----------

test('header detection: sample CSV header is the first row', () => {
  const det = detectHeaderRow(matrixOf(sample('satis_ornek.csv')));
  assert.equal(det.headerRow, 0);
  assert.equal(det.hasHeader, true);
  assert.equal(det.dataStart, 1);
});

test('header detection: sample XLSX skips the 2 report title rows', () => {
  const [sales, targets] = readXlsx(sample('satis_ornek.xlsx'));
  assert.equal(sales.name, 'Satışlar');
  const det = detectHeaderRow(sales.matrix);
  assert.equal(det.headerRow, 2);
  assert.equal(det.skipped, 2);
  assert.match(det.reason, /3\. satır başlık/);
  assert.equal(detectHeaderRow(targets.matrix).headerRow, 0);
});

test('header detection: title rows and a blank row above the header (CSV)', () => {
  const det = detectHeaderRow(matrixOf(fixture('rapor-basligi.csv')));
  assert.equal(det.headerRow, 3);
  assert.equal(det.hasHeader, true);
});

test('header detection: data without a header row', () => {
  const det = detectHeaderRow(matrixOf(fixture('basliksiz.csv')));
  assert.equal(det.hasHeader, false);
  assert.equal(det.headerRow, -1);
  assert.equal(det.dataStart, 0);
  assert.match(det.reason, /Kolon 1, Kolon 2/);
});

test('header detection: other fixtures', () => {
  assert.equal(detectHeaderRow(matrixOf(fixture('win1254.csv'))).headerRow, 0);
  assert.equal(detectHeaderRow(matrixOf(fixture('quoted.csv'), ',')).headerRow, 0);
  assert.equal(detectHeaderRow(matrixOf(fixture('sekme.tsv'), '\t')).headerRow, 0);
  assert.equal(detectHeaderRow(matrixOf(sample('satis_ornek_temiz.csv'), ',')).headerRow, 0);
});

// ---------- column names ----------

test('makeUniqueNames: empty -> "Kolon N", duplicates numbered, tr-TR case folding', () => {
  const [header] = matrixOf(fixture('kolon-adlari.csv'));
  assert.deepEqual(header, ['Ad', '', 'Ad', 'İL', 'il', 'Tutar', '', 'Ad (2)']);
  const { names, changes } = makeUniqueNames(header);
  // "Ad (2)" already exists, so the repeated "Ad" becomes "Ad (3)".
  assert.deepEqual(names, ['Ad', 'Kolon 2', 'Ad (3)', 'İL', 'il (2)', 'Tutar', 'Kolon 7', 'Ad (2)']);
  assert.equal(new Set(names.map((n) => n.toLocaleLowerCase('tr-TR'))).size, names.length);
  assert.deepEqual(changes.map((c) => c.reason), ['empty', 'duplicate', 'duplicate', 'empty']);
});

test('makeUniqueNames: trims, collapses spaces, pads to width, avoids clashes with "Kolon N"', () => {
  assert.deepEqual(makeUniqueNames(['  Satış   Tutarı ', null, 'Kolon 2'], 4).names, ['Satış Tutarı', 'Kolon 2 (2)', 'Kolon 2', 'Kolon 4']);
  assert.deepEqual(makeUniqueNames(['I', 'ı', 'İ', 'i']).names, ['I', 'ı (2)', 'İ', 'i (2)']);
});

// ---------- table building ----------

test('buildTable: sample CSV keeps all 5041 rows incl. the blank row, drops the final newline', () => {
  const t = buildTable(matrixOf(sample('satis_ornek.csv')).concat([['']]), { headerRow: 0, hasHeader: true });
  assert.equal(t.columns.length, 15);
  assert.equal(t.rows.length, 5041);
  assert.equal(t.emptyLines, 1);
  assert.ok(t.rows.some((r) => r.every((c) => c === '')));
  assert.ok(t.rows.every((r) => r.length === 15));
});

test('buildTable: no header gives generic names; short rows are padded and counted', () => {
  const t = buildTable([['a', 'b', 'c'], ['d'], ['e', 'f']], { hasHeader: false });
  assert.deepEqual(t.columns, ['Kolon 1', 'Kolon 2', 'Kolon 3']);
  assert.deepEqual(t.rows, [['a', 'b', 'c'], ['d', '', ''], ['e', 'f', '']]);
  assert.equal(t.raggedRows, 2);
});

test('buildTable: rows above the header are dropped, trailing blank rows removed', () => {
  const m = matrixOf(fixture('rapor-basligi.csv'));
  const t = buildTable([...m, ['', '', '', ''], ['', '', '', '']], { headerRow: 3, hasHeader: true });
  assert.deepEqual(t.columns, ['Tarih', 'Bölge', 'Adet', 'Tutar']);
  assert.equal(t.rows.length, 10);
  assert.equal(t.skippedAbove, 3);
});

test('merged cells: XLSX month cells merged down are filled; input not modified', () => {
  const [sales, targets] = readXlsx(sample('satis_ornek.xlsx'));
  assert.equal(targets.merges.length, 18);
  assert.equal(targets.matrix[2][0], ''); // empty under the merge in the file
  const t = buildTable(targets.matrix, { headerRow: 0, hasHeader: true, merges: targets.merges });
  assert.equal(t.mergesApplied, 18);
  assert.ok(t.rows.every((r) => typeof r[0] === 'number'));
  assert.equal(t.rows[0][0], t.rows[5][0]);
  assert.notEqual(t.rows[5][0], t.rows[6][0]);
  assert.equal(targets.matrix[2][0], '');

  // Title merges above the header are not counted or applied to data.
  const s = buildTable(sales.matrix, { headerRow: 2, hasHeader: true, merges: sales.merges });
  assert.equal(s.mergesApplied, 0);
  assert.equal(s.rows.length, 5041);
  assert.equal(s.columns[0], 'Tarih');

  const filled = fillMerges([['A', ''], ['', '']], [{ s: { r: 0, c: 0 }, e: { r: 1, c: 1 } }]);
  assert.deepEqual(filled, [['A', 'A'], ['A', 'A']]);
});

// ---------- JSON ----------

test('JSON: nested objects flattened, lists kept as text, missing keys null', () => {
  const { matrix, headerLocked, notes } = parseJsonText(decodeBytes(fixture('kayitlar.json')).text);
  assert.equal(headerLocked, true);
  assert.deepEqual(matrix[0], ['id', 'ad', 'adres.il', 'adres.ilce', 'etiketler', 'tutar', 'not']);
  assert.deepEqual(matrix[1], [1, 'Ayşe', 'İzmir', 'Konak', '["vip"]', 1250.5, null]);
  assert.deepEqual(matrix[3], [3, 'Işıl', 'Iğdır', null, null, null, 'eksik ilçe']);
  assert.ok(notes.some((n) => /düzleştirildi/.test(n)));
  assert.deepEqual(flattenRecords([{ a: { b: { c: 1 } } }]).columns, ['a.b.c']);
});

test('JSON: wrapper object, JSON Lines and Turkish errors', () => {
  assert.equal(parseJsonText('{"meta":{"v":1},"data":[{"a":1},{"a":2}]}').matrix.length, 3);
  assert.equal(parseJsonText('{"a":1}\n{"a":2}\n').matrix.length, 3);
  assert.throws(() => parseJsonText(decodeBytes(fixture('bozuk.json')).text), (e) => e.code === 'json-syntax' && /JSON dosyası okunamadı/.test(e.message));
  assert.throws(() => parseJsonText('[1,2,3]'), /her öğe bir nesne olmalı/);
  assert.throws(() => parseJsonText('{"a":1}'), /nesne dizisi olmalı/);
  assert.throws(() => parseJsonText('[]'), /kayıt yok/);
});

// ---------- parseFile end to end (text formats, PapaParse stand-in) ----------

test('parseFile: sample CSV end to end', async () => {
  const seen = [];
  const out = await parseFile({ name: 'satis_ornek.csv', bytes: sample('satis_ornek.csv') }, { ...noLibs, progress: (p) => seen.push(p) });
  assert.equal(out.kind, 'table');
  assert.equal(out.source.delimiter, ';');
  assert.equal(out.source.encoding, 'utf-8');
  assert.equal(out.source.lineEnding, 'crlf');
  assert.equal(out.detection.headerRow, 0);
  assert.equal(seen.at(-1), 1);
  assert.ok(seen.every((p, i) => i === 0 || p >= seen[i - 1]));
  const raw = createRaw(out);
  assert.equal(raw.rows.length, 5041);
  assert.equal(raw.columns.length, 15);
});

test('parseFile: Windows-1254 CSV reports the fallback and keeps Turkish text', async () => {
  const out = await parseFile({ name: 'win1254.csv', bytes: fixture('win1254.csv') }, noLibs);
  assert.equal(out.source.encoding, 'windows-1254');
  assert.equal(out.source.encodingFallback, true);
  assert.ok(out.notes.some((n) => /Windows-1254/.test(n)));
  const raw = createRaw(out);
  assert.deepEqual(raw.columns, ['Şehir', 'Ürün', 'Satış Tutarı', 'Müşteri Adı']);
  assert.equal(raw.rows[0][0], 'İstanbul');
  assert.equal(raw.rows.length, 12);
});

test('parseFile: header choice can be changed by the user', async () => {
  const out = await parseFile({ name: 'basliksiz.csv', bytes: fixture('basliksiz.csv') }, noLibs);
  assert.equal(out.detection.hasHeader, false);
  const auto = createRaw(out);
  assert.equal(auto.rows.length, 10);
  assert.equal(auto.columns[0], 'Kolon 1');
  const manual = createRaw(out, { headerRow: 0, hasHeader: true });
  assert.equal(manual.rows.length, 9);
  assert.equal(manual.header.suggestedRow, -1);
  assert.equal(manual.header.row, 0);
});

test('parseFile: JSON, empty file and unsupported file errors', async () => {
  const json = await parseFile({ name: 'kayitlar.json', bytes: fixture('kayitlar.json') }, noLibs);
  assert.equal(json.detection.locked, true);
  assert.equal(createRaw(json).rows.length, 3);
  await assert.rejects(parseFile({ name: 'bos.csv', bytes: new Uint8Array() }, noLibs), /Dosya boş/);
  await assert.rejects(parseFile({ name: 'bos.csv', bytes: new TextEncoder().encode('\n\n  \n') }, noLibs), /Dosya boş/);
  await assert.rejects(parseFile({ name: 'resim.png', bytes: Uint8Array.of(1) }, noLibs), /desteklenmiyor/);
});

// ---------- raw data in the store ----------

test('raw data is written to the store deep-frozen', async () => {
  const out = await parseFile({ name: 'quoted.csv', bytes: fixture('quoted.csv') }, noLibs);
  const store = createStore();
  store.set('raw', createRaw(out));
  const raw = store.get('raw');
  assert.ok(Object.isFrozen(raw));
  assert.ok(Object.isFrozen(raw.rows));
  assert.ok(Object.isFrozen(raw.rows[0]));
  assert.ok(Object.isFrozen(raw.columns));
  assert.throws(() => { 'use strict'; raw.rows[0][0] = 'x'; }, TypeError);
  assert.throws(() => raw.rows.push([]), TypeError);
});

test('large file and row warnings warn but never block', () => {
  assert.deepEqual(loadWarnings({ size: LARGE_FILE_BYTES, rowCount: LARGE_ROW_COUNT }), []);
  const w = loadWarnings({ size: LARGE_FILE_BYTES + 1, rowCount: LARGE_ROW_COUNT + 1 });
  assert.equal(w.length, 2);
  assert.match(w[0], /Dosya büyük \(50 MB\)/);
  assert.match(w[1], /500\.001/);
});

// ---------- Step 11: broken and unusual files ----------

test('checkSignature: noise in an .xlsx, binary or Excel data in a .csv are rejected with a clear message', async () => {
  const { checkSignature, looksBinary } = await import('../js/io/loader.js');
  const noise = new Uint8Array(3000).map((_, i) => (i * 73 + 11) % 256);
  assert.equal(looksBinary(noise), true);
  assert.equal(looksBinary(new TextEncoder().encode('Ad;Şehir\nAli;İzmir\n')), false);
  assert.equal(looksBinary(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x3b, 0x00])), false, 'UTF-16 text has NUL bytes but is text');
  assert.throws(() => checkSignature('xlsx', noise), /Excel dosyası açılamadı/);
  assert.throws(() => checkSignature('csv', noise), /ikili \(binary\) veri/);
  assert.throws(() => checkSignature('csv', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])), /Uzantısını \.xlsx yapıp/);
  checkSignature('xlsx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]));
  checkSignature('xls', new TextEncoder().encode('<table><tr><td>1</td></tr></table>'));
});

test('parseFile: empty, header-only, broken JSON give Turkish messages; one column / one row / text only load', async () => {
  const { parseFile, createRaw } = await import('../js/io/loader.js');
  const { fakePapa } = await import('./helpers/fake-papa.js');
  const load = (name, text) => parseFile({ name, bytes: new TextEncoder().encode(text) }, { getPapa: async () => fakePapa });
  await assert.rejects(parseFile({ name: 'a.csv', bytes: new Uint8Array(0) }), /Dosya boş \(0 bayt\)/);
  const full = async (name, text) => createRaw(await load(name, text));
  await assert.rejects(full('a.csv', '   \n\n'), /Dosya boş/);
  await assert.rejects(full('a.csv', 'Ad;Soyad\n'), /veri satırı yok/);
  await assert.rejects(load('a.json', '{"a": [1, 2,'), /JSON dosyası okunamadı/);
  for (const [text, cols, rows] of [['Şehir\nİstanbul\nAnkara\n', 1, 2], ['Tarih;Bölge;Ciro\n01.06.2026;Ege;1.250,50\n', 3, 1], ['Ad;Şehir\nAli;İzmir\nAyşe;Ankara\n', 2, 2]]) {
    const raw = createRaw(await load('a.csv', text));
    assert.equal(raw.columns.length, cols);
    assert.equal(raw.rows.length, rows);
  }
});

test('excelSerialFromDate: SheetJS Date cells become Excel serials again (1900 and 1904 systems)', async () => {
  const { excelSerialFromDate } = await import('../js/io/loader.js');
  assert.equal(excelSerialFromDate(new Date(2026, 11, 6)), 46362);
  assert.equal(excelSerialFromDate(new Date(2025, 5, 1)), 45809);
  assert.equal(excelSerialFromDate(new Date(2025, 5, 1, 12, 0, 0)), 45809.5);
  assert.equal(excelSerialFromDate(new Date(1900, 0, 1)), 1);
  assert.equal(excelSerialFromDate(new Date(1900, 2, 1)), 61);
  assert.equal(excelSerialFromDate(new Date(2026, 11, 6), true), 46362 - 1462);
  assert.equal(excelSerialFromDate('x'), null);
});
