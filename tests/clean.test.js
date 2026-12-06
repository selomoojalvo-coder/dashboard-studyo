// js/clean/: issue detection, the cleaning plan and the cleaner. One test (or
// more) per rule for detection and for applying it, plus the guarantees of
// step 5: raw data never changes, the same input gives the same output, an
// unapproved suggestion is not applied, and the sample file cleans to
// satis_ornek_temiz.csv.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripInvisible, fixSpaces, spellingKey, readCell, hasInvisible, showRaw, isoFromTime } from '../js/clean/normalize.js';
import { detectIssues, createPlan, updateChoice, setAllEnabled, hasProblems, problemCounts, missingOptions, outlierBounds, findDuplicates, withDuplicates } from '../js/clean/issues.js';
import { cleanTable, cleanReportRows, createCleanHandlers } from '../js/clean/cleaner.js';
import { profileTable, createProfileHandlers } from '../js/profile/profiler.js';
import { createDispatcher } from '../js/core/worker-protocol.js';
import { parseFile, createRaw } from '../js/io/loader.js';
import { toCSV, csvField, BOM } from '../js/io/exporter.js';
import { createStore, deepFreeze } from '../js/core/store.js';
import { fakePapa } from './helpers/fake-papa.js';

const sample = (name) => readFileSync(new URL(`../sample-data/${name}`, import.meta.url));

// Builds { table, profile, report, plan } for a small table. Small test tables
// repeat values on purpose, so duplicate removal is off unless asked for
// (the duplicate rule has its own tests, and the sample tests use the defaults).
function setup(columns, rows, overrides = {}, { duplicates = false } = {}) {
  const table = deepFreeze({ columns, rows });
  const profile = profileTable(table, { overrides });
  const report = detectIssues(table, profile);
  const plan = createPlan(report);
  return { table, profile, report, plan: duplicates ? plan : updateChoice(plan, 'duplicates', { enabled: false }) };
}
const find = (report, id) => report.issues.find((i) => i.id === id);
const col = (clean, name) => clean.rows.map((r) => r[clean.columns.findIndex((c) => c.name === name)]);
const logOf = (clean, id) => clean.log.find((e) => e.id === id);

// ---------- Cell helpers ----------

test('normalize: invisible characters, spacing, spelling key (İ/ı)', () => {
  assert.equal(stripInvisible('İstan​bul﻿'), 'İstanbul');
  assert.equal(stripInvisible('a b'), 'a b');
  assert.ok(hasInvisible('x​y') && hasInvisible('x y') && !hasInvisible('x y'));
  assert.equal(fixSpaces('  Ilgın   Yıldız  '), 'Ilgın Yıldız');
  assert.equal(fixSpaces(' a \n\n\n  b  ', { keepLines: true }), 'a\n\nb');
  const keys = ['İstanbul', 'istanbul', 'ISTANBUL', 'Istanbul', ' İSTANBUL '].map(spellingKey);
  assert.equal(new Set(keys).size, 1);
  assert.notEqual(spellingKey('İzmir'), spellingKey('İstanbul'));
  assert.equal(showRaw(' a​'), '“ a⟨U+200B⟩”');
  assert.equal(isoFromTime(Date.UTC(2026, 11, 6), 'date'), '2026-12-06');
  assert.equal(isoFromTime(Date.UTC(2026, 11, 6, 9, 30), 'datetime'), '2026-12-06T09:30:00');
});

test('normalize: typed reading of one cell', () => {
  const num = { type: 'decimal', format: { numberStyle: 'tr' } };
  assert.deepEqual(readCell('1.234,5', num), { kind: 'ok', value: 1234.5, mixed: false, fromText: true });
  assert.equal(readCell('', num).kind, 'empty');
  assert.equal(readCell('n/a', num).kind, 'token');
  assert.equal(readCell('-', num).kind, 'token');
  assert.equal(readCell('yok', num).kind, 'mismatch');
  assert.deepEqual(readCell('1,234.50', num), { kind: 'ok', value: 1234.5, mixed: true, fromText: true });
  const date = { type: 'date', format: { dateOrder: 'dmy' } };
  assert.equal(readCell('6 Aralık 2026', date).value, '2026-12-06');
  assert.equal(readCell('2026-12-06', date).value, '2026-12-06');
  const swapped = readCell('12/25/2026', date);
  assert.equal(swapped.value, '2026-12-25');
  assert.equal(swapped.mixed, true);
  assert.equal(readCell(46362, { type: 'date', format: { excelSerial: true } }).value, '2026-12-06');
  assert.equal(readCell('Evet', { type: 'boolean', format: {} }).value, true);
  assert.equal(readCell('007', { type: 'id', format: {} }).value, '007');
});

// ---------- Rules: detection and application ----------

test('whitespace: detected with row count and 3 examples; applied only when approved', () => {
  const rows = [[' Ege', '1'], ['Marmara  ', '2'], ['İç  Anadolu', '3'], ['Ege', '4'], [' Ege ', '5']];
  const { table, profile, report, plan } = setup(['Bölge', 'No'], rows);
  const issue = find(report, 'whitespace');
  assert.equal(issue.count, 4);
  assert.equal(issue.cells, 4);
  assert.equal(issue.examples.length, 3);
  assert.deepEqual(issue.examples[0], { row: 0, column: 'Bölge', before: '“ Ege”', after: '“Ege”' });
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'Bölge'), ['Ege', 'Marmara', 'İç Anadolu', 'Ege', 'Ege']);
  assert.equal(logOf(clean, 'whitespace').rows, 4);
  const off = cleanTable(table, profile, updateChoice(plan, 'whitespace', { enabled: false }));
  assert.deepEqual(col(off, 'Bölge'), rows.map((r) => r[0]));
});

test('invisible characters: zero-width and no-break spaces', () => {
  const rows = [['Ankara​'], ['İzmir'], ['Bursa '], ['Adana'], ['Konya'], ['Ankara']];
  const { table, profile, report, plan } = setup(['İl'], rows);
  const issue = find(report, 'invisible');
  assert.equal(issue.count, 2);
  assert.match(issue.examples[0].before, /U\+200B/);
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'İl'), ['Ankara', 'İzmir', 'Bursa', 'Adana', 'Konya', 'Ankara']);
});

test('blank rows and blank columns are removed', () => {
  const rows = [['a', '', '1'], ['', '', ''], ['b', '  ', '2'], ['c', '', '3']];
  const { table, profile, report, plan } = setup(['Ad', 'Not', 'Puan'], rows);
  assert.equal(find(report, 'blankRows').count, 1);
  assert.deepEqual(find(report, 'blankRows').examples[0].row, 1);
  assert.deepEqual(find(report, 'blankColumns').data.columns, [1]);
  assert.equal(find(report, 'blankColumns').unit, 'kolon');
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(clean.columns.map((c) => c.name), ['Ad', 'Puan']);
  assert.deepEqual(clean.rowMap, [0, 2, 3]);
  assert.equal(logOf(clean, 'blankColumns').columnsRemoved, 1);
  const keep = cleanTable(table, profile, setAllEnabled(plan, false));
  assert.equal(keep.columns.length, 3);
  assert.equal(keep.rows.length, 4);
});

test('duplicates: exact match keeps the first row; typed values and spacing are compared', () => {
  const rows = [
    ['01.06.2025', 'Ege', '10'],
    ['2025-06-01', 'Ege ', '10'], // same values, other date format and a trailing space
    ['02.06.2025', 'Ege', '10'],
    ['01.06.2025', 'Ege', '10'],
    ['03.06.2025', 'Ege', '11'],
  ];
  const { table, profile, report, plan } = setup(['Tarih', 'Bölge', 'Adet'], rows, {}, { duplicates: true });
  const issue = find(report, 'duplicates');
  assert.equal(issue.count, 2);
  assert.deepEqual(issue.examples[0], { row: 1, firstRow: 0, before: 'Satır 1 ile aynı', after: 'Çıkarılır' });
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(clean.rowMap, [0, 2, 4]);
  assert.equal(logOf(clean, 'duplicates').rows, 2);
});

test('duplicates: by selected columns only', () => {
  const rows = [['M1', 'Ocak', '10'], ['M1', 'Şubat', '20'], ['M2', 'Ocak', '30'], ['M2', 'Mart', '30']];
  const { table, profile, report, plan } = setup(['Müşteri', 'Ay', 'Tutar'], rows, {}, { duplicates: true });
  assert.equal(find(report, 'duplicates').count, 0);
  assert.equal(hasProblems(report), false);
  const dup = findDuplicates(table, profile, [0]);
  assert.equal(dup.count, 2);
  const report2 = withDuplicates(report, dup);
  assert.equal(find(report2, 'duplicates').count, 2);
  assert.deepEqual(find(report2, 'duplicates').data.columns, [0]);
  const plan2 = updateChoice({ ...plan, report: report2 }, 'duplicates', { params: { columns: [0] } });
  const clean = cleanTable(table, profile, plan2);
  assert.deepEqual(clean.rowMap, [0, 2]);
});

test('spelling: İstanbul/istanbul/ISTANBUL/Istanbul grouped; most frequent is the canonical form', () => {
  const cities = ['İstanbul', 'İstanbul', 'İstanbul', 'istanbul', 'ISTANBUL', 'Istanbul', 'İzmir', 'izmir', 'İzmir', 'Ankara'];
  const rows = cities.map((c, i) => [c, String(i)]);
  const { table, profile, report, plan } = setup(['İl', 'No'], rows, { 0: { type: 'category' } });
  const issue = find(report, 'spelling:0');
  assert.equal(issue.count, 4);
  assert.deepEqual(issue.data.groups.map((g) => g.canonical), ['İstanbul', 'İzmir']);
  assert.equal(issue.data.groups[0].variants[0].value, 'İstanbul');
  assert.deepEqual(issue.data.groups[0].variants.map((v) => v.value).sort(), ['İstanbul', 'ISTANBUL', 'Istanbul', 'istanbul'].sort());
  assert.equal(issue.examples.length, 3);
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'İl'), ['İstanbul', 'İstanbul', 'İstanbul', 'İstanbul', 'İstanbul', 'İstanbul', 'İzmir', 'İzmir', 'İzmir', 'Ankara']);
  assert.equal(logOf(clean, 'spelling:0').rows, 4);

  // The user picks another form for one group and types a custom one for the other.
  const key = issue.data.groups[0].key;
  const key2 = issue.data.groups[1].key;
  const picked = updateChoice(plan, 'spelling:0', { params: { canonical: { [key]: 'ISTANBUL', [key2]: 'İZMİR' } } });
  const clean2 = cleanTable(table, profile, picked);
  assert.deepEqual(col(clean2, 'İl').slice(0, 9), [...Array(6).fill('ISTANBUL'), 'İZMİR', 'İZMİR', 'İZMİR']);
});

test('convert: numbers, percent, currency and booleans become typed; ids keep leading zeros', () => {
  const rows = [
    ['1.234,50', '%12,5', '₺1.234,50', 'Evet', '00123'],
    ['2.000,00', '% 7', '250,00 TL', 'Hayır', '00456'],
    ['15,25', '12,5%', '₺99,90', 'E', '00789'],
    ['3.500,75', '%3', '₺10,00', 'H', '01011'],
  ];
  const { table, profile, report, plan } = setup(['Tutar', 'Oran', 'Fiyat', 'Aktif', 'Müşteri No'], rows);
  for (const j of [0, 1, 2, 3]) assert.equal(find(report, `convert:${j}`).count, 4, `convert:${j}`);
  assert.equal(find(report, 'convert:4'), undefined);
  assert.equal(find(report, 'convert:0').examples[0].after, '1.234,5');
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'Tutar'), [1234.5, 2000, 15.25, 3500.75]);
  assert.deepEqual(col(clean, 'Oran'), [12.5, 7, 12.5, 3]);
  assert.deepEqual(col(clean, 'Fiyat'), [1234.5, 250, 99.9, 10]);
  assert.deepEqual(col(clean, 'Aktif'), [true, false, true, false]);
  assert.deepEqual(col(clean, 'Müşteri No'), ['00123', '00456', '00789', '01011']);
  assert.equal(clean.columns[2].currency, 'TRY');
  // Not approved: the text stays.
  const off = cleanTable(table, profile, updateChoice(plan, 'convert:0', { enabled: false }));
  assert.deepEqual(col(off, 'Tutar'), rows.map((r) => r[0]));
  assert.equal(off.columns[0].converted, false);
});

test('dateFormat: mixed date formats become YYYY-AA-GG', () => {
  const rows = [['06.12.2026', 'a'], ['07/12/2026', 'b'], ['2026-12-08', 'c'], ['9 Aralık 2026', 'd'], ['13.12.2026', 'e'], ['', 'f']];
  const { table, profile, report, plan } = setup(['Tarih', 'Not'], rows);
  const issue = find(report, 'dateFormat:0');
  assert.equal(issue.count, 5);
  assert.deepEqual(issue.data.forms.map((f) => f.label).sort(), ['gg.aa.yyyy', 'gg/aa/yyyy', 'gün ay-adı yıl', 'yyyy-aa-gg'].sort());
  assert.equal(find(report, 'convert:0'), undefined);
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'Tarih'), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-13', null]);
});

test('mixed format: EN number in a TR column and a swapped day/month date are read in their own form', () => {
  const rows = [['1.234,50', '13.01.2026'], ['2.500,00', '14.01.2026'], ['3.000,25', '15.01.2026'], ['1,750.50', '01/20/2026'], ['999,00', '16.01.2026']];
  const { table, profile, report, plan } = setup(['Tutar', 'Tarih'], rows);
  const num = find(report, 'mixed:0');
  assert.equal(num.count, 1);
  assert.equal(num.defaultOption, 'own');
  const date = find(report, 'mixed:1');
  assert.equal(date.count, 1);
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'Tutar'), [1234.5, 2500, 3000.25, 1750.5, 999]);
  assert.equal(col(clean, 'Tarih')[3], '2026-01-20');
  const blank = cleanTable(table, profile, updateChoice(plan, 'mixed:0', { option: 'blank' }));
  assert.equal(col(blank, 'Tutar')[3], null);
  const keep = cleanTable(table, profile, updateChoice(plan, 'mixed:0', { enabled: false }));
  assert.equal(col(keep, 'Tutar')[3], '1,750.50');
});

test('invalid: "yok", "-" and "n/a" in a number column; blank by default, drop or keep on request', () => {
  const rows = [['10'], ['yok'], ['-'], ['20'], ['n/a'], ['30'], ['40'], ['50']];
  const { table, profile, report, plan } = setup(['Adet'], rows, { 0: { type: 'integer' } });
  const issue = find(report, 'invalid:0');
  assert.equal(issue.count, 3);
  assert.equal(issue.severity, 'critical');
  assert.match(issue.detail, /1 değer .* uymuyor, 2 yer tutucu/);
  assert.deepEqual(issue.examples.map((e) => e.before), ['“yok”', '“-”', '“n/a”']);
  const clean = cleanTable(table, profile, plan);
  assert.deepEqual(col(clean, 'Adet'), [10, null, null, 20, null, 30, 40, 50]);
  const dropped = cleanTable(table, profile, updateChoice(plan, 'invalid:0', { option: 'dropRow' }));
  assert.deepEqual(col(dropped, 'Adet'), [10, 20, 30, 40, 50]);
  assert.equal(logOf(dropped, 'invalid:0').rows, 3);
  const kept = cleanTable(table, profile, updateChoice(plan, 'invalid:0', { option: 'keep' }));
  assert.deepEqual(col(kept, 'Adet'), [10, 'yok', '-', 20, 'n/a', 30, 40, 50]);
});

test('missing values: options follow the column type', () => {
  assert.deepEqual(missingOptions('decimal').map((o) => o.id), ['keep', 'dropRow', 'zero', 'mean', 'median', 'previous']);
  assert.deepEqual(missingOptions('category').map((o) => o.id), ['keep', 'dropRow', 'previous', 'unknown']);
  assert.deepEqual(missingOptions('date').map((o) => o.id), ['keep', 'dropRow', 'previous']);
});

test('missing values: keep (default), drop row, 0, mean, median, previous, "Bilinmiyor"', () => {
  const rows = [['A', '10', '1'], ['', '20', '2'], ['B', '', '3'], ['C', '30', '4'], ['', '', '5'], ['D', '100', '6']];
  const { table, profile, report, plan } = setup(['Kanal', 'Tutar', 'No'], rows, { 0: { type: 'category' }, 1: { type: 'decimal' }, 2: { type: 'id' } });
  const m = find(report, 'missing:1');
  assert.equal(m.count, 2);
  assert.equal(m.defaultOption, 'keep');
  const run = (id, option) => cleanTable(table, profile, updateChoice(plan, id, { option, enabled: true }));
  assert.deepEqual(col(cleanTable(table, profile, plan), 'Tutar'), [10, 20, null, 30, null, 100]);
  assert.deepEqual(col(run('missing:1', 'dropRow'), 'Tutar'), [10, 20, 30, 100]);
  assert.deepEqual(col(run('missing:1', 'zero'), 'Tutar'), [10, 20, 0, 30, 0, 100]);
  const mean = run('missing:1', 'mean');
  assert.deepEqual(col(mean, 'Tutar'), [10, 20, 40, 30, 40, 100]);
  assert.match(logOf(mean, 'missing:1').note, /4 dolu değerin ortalaması/);
  assert.deepEqual(col(run('missing:1', 'median'), 'Tutar'), [10, 20, 25, 30, 25, 100]);
  assert.deepEqual(col(run('missing:1', 'previous'), 'Tutar'), [10, 20, 20, 30, 30, 100]);
  assert.deepEqual(col(run('missing:0', 'unknown'), 'Kanal'), ['A', 'Bilinmiyor', 'B', 'C', 'Bilinmiyor', 'D']);
  assert.deepEqual(col(run('missing:0', 'previous'), 'Kanal'), ['A', 'A', 'B', 'C', 'C', 'D']);
});

test('missing values: integer columns are filled with a rounded mean', () => {
  const rows = [['1', 'a'], ['2', 'b'], ['', 'c'], ['2', 'd']];
  const { table, profile, plan } = setup(['Adet', 'Not'], rows, { 0: { type: 'integer' } });
  const clean = cleanTable(table, profile, updateChoice(plan, 'missing:0', { option: 'mean' }));
  assert.deepEqual(col(clean, 'Adet'), [1, 2, 2, 2]);
});

test('outliers: IQR bounds; flagged by default (values kept), removed only on request', () => {
  const b = outlierBounds([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(b.q1, 2.75);
  assert.equal(b.q3, 6.25);
  assert.equal(b.low, 2.75 - 1.5 * 3.5);
  assert.equal(b.high, 6.25 + 1.5 * 3.5);
  assert.equal(outlierBounds([1, 2, 3]), null); // too few values
  assert.equal(outlierBounds(Array(10).fill(5)), null); // IQR = 0

  const values = ['10', '12', '11', '13', '12', '11', '10', '12', '500', '11'];
  const { table, profile, report, plan } = setup(['Adet'], values.map((v) => [v]), { 0: { type: 'integer', role: 'measure' } });
  const issue = find(report, 'outliers:0');
  assert.equal(issue.count, 1);
  assert.equal(issue.defaultOption, 'flag');
  assert.deepEqual(issue.examples[0], { row: 8, before: '500', after: '⚑ İşaretlenir' });
  assert.match(issue.method, /Q1 − 1,5 × IQR/);
  const clean = cleanTable(table, profile, plan);
  assert.equal(clean.rows.length, 10);
  assert.equal(col(clean, 'Adet')[8], 500);
  assert.deepEqual(clean.flags.outliers, [{ column: 0, name: 'Adet', rows: [8] }]);
  const dropped = cleanTable(table, profile, updateChoice(plan, 'outliers:0', { option: 'dropRow' }));
  assert.equal(dropped.rows.length, 9);
  assert.equal(dropped.flags.outliers.length, 0);
});

test('outliers: not checked for id and ignored columns', () => {
  const values = ['10', '12', '11', '13', '12', '11', '10', '12', '500', '11'];
  const { report } = setup(['Kod'], values.map((v) => [v]), { 0: { type: 'integer', role: 'id' } });
  assert.equal(find(report, 'outliers:0'), undefined);
});

test('currencies: more than one currency is an information note, never converted', () => {
  const rows = [['₺100,00'], ['$20,00'], ['₺50,00'], ['€10,00']];
  const { table, profile, report, plan } = setup(['Tutar'], rows, { 0: { type: 'currency' } });
  const info = find(report, 'currencies:0');
  assert.ok(info.informational);
  assert.equal(info.severity, 'info');
  assert.match(info.detail, /TRY \(2\).*Otomatik çevrim yapılmaz/);
  assert.equal(plan.choices['currencies:0'].enabled, false);
  const all = setAllEnabled(plan, true);
  assert.equal(all.choices['currencies:0'].enabled, false);
  assert.deepEqual(col(cleanTable(table, profile, all), 'Tutar'), [100, 20, 50, 10]);
});

// ---------- Plan ----------

test('plan: defaults, approve all keeps safe options, choices survive a new report', () => {
  const rows = [[' A', '1'], ['B', ''], ['b', '3'], ['B', '4']];
  const { report, plan } = setup(['Kod', 'Tutar'], rows, { 0: { type: 'category' }, 1: { type: 'decimal' } });
  assert.equal(plan.choices.whitespace.enabled, true);
  assert.equal(plan.choices['missing:1'].option, 'keep');
  const none = setAllEnabled(plan, false);
  assert.ok(Object.values(none.choices).every((c) => !c.enabled));
  const all = setAllEnabled(none, true);
  assert.equal(all.choices['missing:1'].option, 'keep');
  const changed = updateChoice(plan, 'missing:1', { option: 'median' });
  const again = createPlan(report, updateChoice(changed, 'whitespace', { enabled: false }));
  assert.equal(again.choices['missing:1'].option, 'median');
  assert.equal(again.choices.whitespace.enabled, false);
  assert.ok(hasProblems(report));
  const counts = problemCounts(report);
  assert.ok(counts.medium >= 1 && counts.low >= 1);
});

test('a file without problems: "Veri temiz görünüyor" (conversion alone is not a problem)', () => {
  const rows = [['Ege', '10'], ['Marmara', '20'], ['Akdeniz', '30']];
  const { report } = setup(['Bölge', 'Adet'], rows);
  assert.equal(hasProblems(report), false);
  assert.ok(report.issues.some((i) => i.rule === 'convert'));
});

// ---------- Guarantees ----------

test('raw data never changes; the same raw data and plan give the same clean data', () => {
  const rows = [[' İstanbul', '1.234,5', ''], ['istanbul', 'yok', '01.02.2026'], ['', '', ''], ['İstanbul', '99', '2026-02-02'], ['İstanbul', '99', '2026-02-02']];
  const { table, profile, plan } = setup(['İl', 'Tutar', 'Tarih'], rows, { 0: { type: 'category' }, 1: { type: 'decimal' } }, { duplicates: true });
  const before = JSON.stringify(table);
  const p = updateChoice(updateChoice(plan, 'missing:1', { option: 'mean' }), 'invalid:1', { option: 'blank' });
  const a = cleanTable(table, profile, p);
  const b = cleanTable(table, profile, structuredClone(p));
  assert.equal(JSON.stringify(table), before);
  assert.deepEqual(a, b);
  assert.notEqual(a.rows, table.rows);
});

test('an unapproved suggestion is not applied', () => {
  const rows = [[' İstanbul ', '1.234,5'], ['istanbul', ''], ['', ''], ['İstanbul', '99'], ['İstanbul', '99']];
  const { table, profile, plan } = setup(['İl', 'Tutar'], rows, { 0: { type: 'category' }, 1: { type: 'decimal' } });
  const none = cleanTable(table, profile, setAllEnabled(plan, false));
  assert.equal(none.rows.length, 5);
  assert.deepEqual(col(none, 'İl'), [' İstanbul ', 'istanbul', null, 'İstanbul', 'İstanbul']);
  assert.deepEqual(col(none, 'Tutar'), ['1.234,5', null, null, '99', '99']);
  assert.ok(none.log.every((e) => e.rows === 0 && e.status === 'Uygulanmadı'));
  // Only one rule approved: only that one changes the data.
  const one = cleanTable(table, profile, updateChoice(setAllEnabled(plan, false), 'blankRows', { enabled: true }));
  assert.deepEqual(one.rowMap, [0, 1, 3, 4]);
  assert.deepEqual(col(one, 'İl'), [' İstanbul ', 'istanbul', 'İstanbul', 'İstanbul']);
});

test('clean data in the store is separate from raw', () => {
  const store = createStore();
  store.set('raw', { columns: ['A'], rows: [[' x '], ['y']] });
  const raw = store.get('raw');
  const profile = profileTable(raw);
  const plan = createPlan(detectIssues(raw, profile));
  store.set('cleanPlan', plan);
  store.set('clean', cleanTable(raw, profile, plan));
  assert.deepEqual(store.get('raw').rows, [[' x '], ['y']]);
  assert.deepEqual(store.get('clean').rows, [['x'], ['y']]);
});

// ---------- Report and CSV ----------

test('CSV writer: BOM, delimiter, quoting', () => {
  assert.equal(csvField('a;b', ';'), '"a;b"');
  assert.equal(csvField('a,b'), '"a,b"', 'default delimiter is a comma');
  assert.equal(csvField('a,b', ','), '"a,b"');
  assert.equal(csvField('a,b', ';'), 'a,b');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField(' x'), '" x"');
  assert.equal(csvField(null), '');
  const csv = toCSV([['İl', 'Sayı'], ['İstanbul', 3]]);
  assert.ok(csv.startsWith(BOM));
  assert.equal(csv, `${BOM}İl,Sayı\r\nİstanbul,3\r\n`);
  assert.equal(toCSV([['İl', 'Sayı']], { delimiter: ';' }), `${BOM}İl;Sayı\r\n`);
  assert.throws(() => toCSV([['a']], { delimiter: '|' }));
});

test('cleaning report: one line per rule with changed rows', () => {
  const rows = [[' A', '1'], ['A', '1'], ['', ''], ['B', '2']];
  const { table, profile, plan } = setup(['Kod', 'Adet'], rows, {}, { duplicates: true });
  const clean = cleanTable(table, profile, plan);
  const lines = cleanReportRows(clean, { fileName: 'deneme.csv' });
  assert.deepEqual(lines[0], ['Önem', 'Kural', 'Kolon', 'Durum', 'Seçilen işlem', 'Bulunan', 'Değişen satır', 'Değişen hücre', 'Not']);
  assert.match(lines[1][8], /deneme\.csv: ham veri 4 satır, 2 kolon; temiz veri 2 satır/);
  const dup = lines.find((l) => l[1] === 'Mükerrer satırlar');
  assert.deepEqual(dup.slice(3, 8), ['Uygulandı', 'Tekrarları çıkar', '1', '1', '1']);
  const csv = toCSV(lines, { delimiter: ';' });
  assert.ok(csv.includes('Fazla boşluklar;;Uygulandı;Boşlukları düzelt;1;1;1;'));
});

// ---------- Worker handlers ----------

test('worker: issues, duplicates and clean share the profiled table; NO_TABLE without it', async () => {
  const shared = {};
  const dispatch = createDispatcher({ ...createProfileHandlers(shared), ...createCleanHandlers(shared) });
  const call = async (type, payload) => {
    const out = [];
    await dispatch(structuredClone({ id: 1, type, payload }), (m) => out.push(m));
    return out.at(-1);
  };
  const columns = ['Bölge', 'Adet'];
  const rows = [[' Ege', '1'], ['Ege', '1'], ['Marmara', '2'], ['Akdeniz', '3']];
  const missing = await call('issues', { key: 'k', profile: {} });
  assert.equal(missing.type, 'error');
  assert.match(missing.payload.message, /NO_TABLE/);

  const profile = (await call('profile', { key: 'k', columns, rows, source: {} })).payload;
  const report = (await call('issues', { key: 'k', profile })).payload;
  assert.equal(report.issues.find((i) => i.id === 'duplicates').count, 1);
  const byRegion = (await call('duplicates', { key: 'k', profile, report, columns: [1] })).payload;
  assert.equal(byRegion.issues.find((i) => i.id === 'duplicates').count, 1);
  const clean = (await call('clean', { key: 'k', profile, plan: createPlan(report) })).payload;
  assert.deepEqual(clean.rows, [['Ege', 1], ['Marmara', 2], ['Akdeniz', 3]]);

  // A restarted worker gets the table with the request.
  const fresh = createDispatcher(createCleanHandlers({}));
  const out = [];
  await fresh(structuredClone({ id: 2, type: 'issues', payload: { key: 'k2', profile, table: { columns, rows } } }), (m) => out.push(m));
  assert.equal(out.at(-1).type, 'result');
});

// ---------- Sample file ----------

async function loadSample(name) {
  const parsed = await parseFile({ name, bytes: sample(name) }, { getPapa: async () => fakePapa });
  return createRaw(parsed);
}

test('sample CSV: issues match the dirt added by the generator', async () => {
  const raw = await loadSample('satis_ornek.csv');
  const dirt = JSON.parse(sample('satis_ornek_kirlilik.json'));
  const profile = profileTable(raw);
  const report = detectIssues(raw, profile);
  assert.equal(find(report, 'duplicates').count, dirt.issues.duplicateRows.length);
  assert.deepEqual(find(report, 'duplicates').rows.slice(0, 5), dirt.issues.duplicateRows.slice(0, 5).map((r) => r - 1));
  assert.equal(find(report, 'blankRows').count, 1);
  assert.equal(find(report, 'blankRows').examples[0].row, dirt.issues.blankRow - 1);
  assert.deepEqual(find(report, 'blankColumns').data.columns.map((j) => raw.columns[j]), [dirt.issues.emptyColumn]);
  const spelling = find(report, 'spelling:2');
  assert.deepEqual(spelling.data.groups.map((g) => g.canonical).sort(), ['İstanbul', 'İzmir']);
  const istanbul = spelling.data.groups.find((g) => g.canonical === 'İstanbul');
  assert.deepEqual(istanbul.variants.map((v) => v.value).sort(), ['ISTANBUL', 'Istanbul', 'istanbul', 'İstanbul'].sort());
  assert.equal(find(report, 'dateFormat:0').data.forms.length, Object.keys(dirt.issues.dateFormats).length);
  assert.ok(find(report, 'whitespace').cells >= dirt.issues.whitespaceCells);
  for (const o of dirt.issues.outliers) {
    const issue = find(report, `outliers:${raw.columns.indexOf(o.column)}`);
    assert.ok(issue, `outliers in ${o.column}`);
  }
});

test('sample CSV: the default plan reproduces satis_ornek_temiz.csv in every column', async () => {
  const raw = await loadSample('satis_ornek.csv');
  const expected = await loadSample('satis_ornek_temiz.csv');
  const profile = profileTable(raw);
  const plan = createPlan(detectIssues(raw, profile));
  const before = JSON.stringify(raw.rows);
  const clean = cleanTable(raw, profile, plan);
  assert.equal(JSON.stringify(raw.rows), before, 'raw data unchanged');

  assert.deepEqual(clean.columns.map((c) => c.name), expected.columns);
  assert.equal(clean.rows.length, expected.rows.length);
  const diffs = [];
  for (let r = 0; r < expected.rows.length; r++) {
    for (let c = 0; c < expected.columns.length; c++) {
      const want = expected.rows[r][c];
      const got = clean.rows[r][c];
      const ok = got === null ? want === '' : typeof got === 'number' ? want !== '' && Math.abs(Number(want) - got) < 1e-9 : String(got) === want;
      if (!ok && diffs.length < 5) diffs.push(`satır ${r + 1}, ${expected.columns[c]}: beklenen ${JSON.stringify(want)}, bulunan ${JSON.stringify(got)}`);
    }
  }
  assert.deepEqual(diffs, []);

  // Outliers are kept (and flagged); blanks stay blank.
  const dirt = JSON.parse(sample('satis_ornek_kirlilik.json'));
  for (const o of dirt.issues.outliers) {
    const k = clean.columns.findIndex((c) => c.name === o.column);
    assert.equal(clean.rows[o.cleanRow - 1][k], o.to, `${o.column} satır ${o.cleanRow}`);
    assert.ok(clean.flags.outliers.find((f) => f.column === k).rows.includes(o.cleanRow - 1));
  }
  const blanks = clean.rows.reduce((s, row) => s + row.filter((v) => v === null).length, 0);
  assert.equal(blanks, dirt.issues.missingCells.total);
  assert.equal(clean.summary.removedRows, 41);
});
