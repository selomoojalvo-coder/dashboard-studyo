import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate, OUTPUT_FILES, COLUMNS, EMPTY_COLUMN } from '../tools/generate-sample.mjs';

const dir = new URL('../sample-data/', import.meta.url);
const out = generate();

test('generator is deterministic and the committed files match it', () => {
  const again = generate();
  assert.equal(again.dirtyCsv, out.dirtyCsv);
  assert.equal(again.cleanCsv, out.cleanCsv);
  assert.ok(again.xlsx.equals(out.xlsx));
  assert.equal(readFileSync(new URL(OUTPUT_FILES.dirtyCsv, dir), 'utf8'), out.dirtyCsv);
  assert.equal(readFileSync(new URL(OUTPUT_FILES.cleanCsv, dir), 'utf8'), out.cleanCsv);
  assert.deepEqual(JSON.parse(readFileSync(new URL(OUTPUT_FILES.manifest, dir), 'utf8')), out.manifest);
});

test('dirty CSV has the requested shape and problems', () => {
  const lines = out.dirtyCsv.trimEnd().split('\r\n');
  const header = lines[0].split(';');
  assert.deepEqual(header, COLUMNS);
  const rows = lines.slice(1).map((l) => l.split(';'));
  const m = out.manifest;

  assert.equal(rows.length, 5041);
  assert.ok(rows.every((r) => r.length === COLUMNS.length));

  // Fully empty column
  const emptyIdx = header.indexOf(EMPTY_COLUMN);
  assert.ok(rows.every((r) => r[emptyIdx] === ''));

  // One blank row
  const blanks = rows.map((r, i) => (r.every((c) => c === '') ? i + 1 : null)).filter(Boolean);
  assert.deepEqual(blanks, [m.issues.blankRow]);

  // 40 exact duplicates
  assert.equal(m.issues.duplicateRows.length, 40);
  const seen = new Set();
  let dupes = 0;
  for (const line of lines.slice(1)) {
    if (line.replaceAll(';', '') === '') continue;
    if (seen.has(line)) dupes++;
    seen.add(line);
  }
  assert.equal(dupes, 40);

  // ~3% empty cells
  assert.ok(m.issues.missingCells.ratio > 0.025 && m.issues.missingCells.ratio < 0.035);

  // İstanbul spelling variants, whitespace, leading zeros, outliers
  for (const v of ['İstanbul', 'istanbul', 'ISTANBUL', 'Istanbul']) assert.ok(m.issues.cityVariants[v] > 0, v);
  assert.ok(rows.some((r) => r.some((c) => c !== c.trim())));
  assert.ok(rows.some((r) => /^0\d{5}$/.test(r[header.indexOf('Müşteri No')])));
  assert.equal(m.issues.outliers.length, 10);

  // TR number format and mixed date formats
  assert.ok(rows.some((r) => /^\d{1,3}(\.\d{3})+,\d{2}$/.test(r[header.indexOf('Ciro (TL)')])));
  const dates = rows.map((r) => r[0]);
  assert.ok(dates.some((d) => /^\d{2}\.\d{2}\.\d{4}$/.test(d)));
  assert.ok(dates.some((d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d)));
  assert.ok(dates.some((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  assert.ok(dates.some((d) => /^\d{1,2} (Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık) \d{4}$/.test(d)));

  // 18 months
  const months = new Set(dates.filter((d) => /^\d{4}-/.test(d)).map((d) => d.slice(0, 7)));
  assert.equal(months.size, 18);
});

test('clean CSV: no duplicates, no blank row, no empty column, canonical values', () => {
  assert.ok(out.cleanCsv.startsWith('﻿'));
  const lines = out.cleanCsv.slice(1).trimEnd().split('\r\n');
  const header = lines[0].split(',');
  assert.ok(!header.includes(EMPTY_COLUMN));
  const rows = lines.slice(1).map((l) => l.split(','));
  assert.equal(rows.length, 5000);
  const cities = new Set(rows.map((r) => r[header.indexOf('İl')]));
  assert.ok(cities.has('İstanbul'));
  for (const v of ['istanbul', 'ISTANBUL', 'Istanbul']) assert.ok(!cities.has(v));
  assert.ok(rows.every((r) => r.every((c) => c === c.trim())));
  assert.ok(rows.every((r) => r[0] === '' || /^\d{4}-\d{2}-\d{2}$/.test(r[0])));
});

test('xlsx is a zip with two sheets and report title rows', async () => {
  const { inflateRawSync } = await import('node:zlib');
  const buf = out.xlsx;
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  // Read the first sheet entry from the local headers.
  let offset = 0;
  const entries = {};
  while (buf.readUInt32LE(offset) === 0x04034b50) {
    const size = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const name = buf.toString('utf8', offset + 30, offset + 30 + nameLen);
    const start = offset + 30 + nameLen;
    entries[name] = inflateRawSync(buf.subarray(start, start + size)).toString('utf8');
    offset = start + size;
  }
  assert.match(entries['xl/workbook.xml'], /name="Satışlar".*name="Hedefler"/);
  const sheet = entries['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<row r="1"><c r="A1" s="4" t="inlineStr"><is><t xml:space="preserve">Satış Raporu/);
  assert.match(sheet, /<row r="3"><c r="A3" t="inlineStr"><is><t xml:space="preserve">Tarih</);
});
