// js/profile/: statistics, sampling, full-data validation, overrides, quality
// score, the sample files' expected profile and the worker handlers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { numericSummary, histogram, topValues, dateSummary, quantileSorted } from '../js/profile/stats.js';
import { sampleIndices, profileColumn, profileTable, duplicateRows, createProfileHandlers, columnContext, SAMPLE_HEAD, SAMPLE_RANDOM } from '../js/profile/profiler.js';
import { summarizeRoles, qualityScore } from '../js/profile/quality.js';
import { createDispatcher } from '../js/core/worker-protocol.js';
import { parseFile, createRaw, buildTable, excelColumnFormats } from '../js/io/loader.js';
import { createStore } from '../js/core/store.js';
import { fakePapa } from './helpers/fake-papa.js';
import { readXlsx } from './helpers/xlsx-lite.js';

const sample = (name) => readFileSync(new URL(`../sample-data/${name}`, import.meta.url));

// ---------- Statistics ----------

test('numeric summary: min, max, mean, median, sample standard deviation', () => {
  const s = numericSummary([2, 4, 4, 4, 5, 5, 7, 9, NaN, null]);
  assert.equal(s.count, 8);
  assert.equal(s.min, 2);
  assert.equal(s.max, 9);
  assert.equal(s.mean, 5);
  assert.equal(s.median, 4.5);
  assert.equal(s.std.toFixed(4), '2.1381');
  assert.equal(s.sum, 40);
  assert.equal(quantileSorted([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(numericSummary([]).mean, null);
});

test('histogram: equal-width bins; few integers get one bar each', () => {
  const bins = histogram(Array.from({ length: 100 }, (_, i) => i), 10);
  assert.equal(bins.length, 10);
  assert.equal(bins.reduce((s, b) => s + b.count, 0), 100);
  assert.deepEqual(histogram([1, 1, 2, 3, 3, 3]).map((b) => b.count), [2, 1, 3]);
  assert.deepEqual(histogram([5, 5]).map((b) => b.count), [2]);
});

test('top values: counts, shares and tr-TR order for ties', () => {
  const t = topValues(['Ege', 'Çorum', 'Ege', 'Ceyhan', 'Ankara', 'Ankara', 'Ege'], 3);
  assert.equal(t.distinct, 4);
  assert.deepEqual(t.top.map((x) => x.value), ['Ege', 'Ankara', 'Ceyhan']);
  assert.equal(t.top[0].count, 3);
  assert.equal(topValues(['Çay', 'Cam']).top[0].value, 'Cam', 'ties: c before ç');
});

test('date summary: range, frequency, monthly buckets with gaps', () => {
  const ts = [Date.UTC(2025, 0, 1), Date.UTC(2025, 1, 1), Date.UTC(2025, 3, 1), Date.UTC(2025, 4, 1)];
  const d = dateSummary(ts);
  assert.equal(d.min, ts[0]);
  assert.equal(d.max, ts[3]);
  assert.equal(d.frequency, 'monthly');
  assert.equal(d.bucket, 'month');
  assert.deepEqual(d.bins.map((b) => b.count), [1, 1, 0, 1, 1], 'March is an empty bucket');
  assert.equal(d.bins[0].label, 'Oca 2025');
});

// ---------- Sampling and validation ----------

test('sampling: all rows when small; first 1.000 + 4.000 random, deterministic', () => {
  assert.equal(sampleIndices(800).all, true);
  const s = sampleIndices(100_000);
  assert.equal(s.indices.length, SAMPLE_HEAD + SAMPLE_RANDOM);
  assert.deepEqual(s.indices.slice(0, 3), [0, 1, 2]);
  assert.equal(s.indices[SAMPLE_HEAD - 1], SAMPLE_HEAD - 1);
  assert.ok(s.indices.slice(SAMPLE_HEAD).every((i) => i >= SAMPLE_HEAD && i < 100_000));
  assert.equal(new Set(s.indices).size, s.indices.length, 'no duplicates');
  assert.deepEqual(sampleIndices(100_000).indices, s.indices, 'same seed, same sample');
});

test('chosen type is validated on every row; rows outside the sample are reported', () => {
  const values = Array.from({ length: 20_000 }, (_, i) => String(i % 50));
  values[15_000] = 'hatalı';
  values[18_500] = 'yok-değer';
  const s = sampleIndices(values.length);
  assert.ok(!s.indices.includes(15_000) || !s.indices.includes(18_500));
  const col = profileColumn({ name: 'Adet', index: 0, values, sample: s.indices });
  assert.equal(col.type, 'integer');
  assert.equal(col.validation.checked, 20_000);
  assert.equal(col.validation.mismatches, 2);
  assert.deepEqual(col.validation.mismatchRows, [15_000, 18_500]);
  assert.ok(col.warnings.some((w) => /2 satır seçilen tipe uymuyor/.test(w)));
  assert.ok(col.confidence <= 100);
});

test('mixed number format: reported with rows and examples', () => {
  const values = [...Array.from({ length: 50 }, (_, i) => `${i},5`), '1,234.5', '2,345.75'];
  const col = profileColumn({ name: 'Tutar', index: 0, values });
  assert.equal(col.format.numberStyle, 'tr');
  assert.equal(col.validation.mixed, 2);
  assert.deepEqual(col.validation.mixedRows, [50, 51]);
  assert.equal(col.validation.mixedExamples[0].value, '1,234.5');
  assert.ok(col.warnings.some((w) => w.startsWith('Karışık sayı biçimi')));
});

test('overrides: type and role changes recompute statistics; detection is kept', () => {
  const values = ['1', '2', '3', '4', '10', '', '3'];
  const auto = profileColumn({ name: 'Puan', index: 2, values });
  assert.equal(auto.type, 'integer');
  assert.ok(auto.stats.numeric);
  const asCategory = profileColumn({ name: 'Puan', index: 2, values, override: { type: 'category' } });
  assert.equal(asCategory.type, 'category');
  assert.equal(asCategory.role, 'dimension', 'role follows the new type');
  assert.equal(asCategory.confidence, null, 'user choice has no confidence');
  assert.equal(asCategory.detected.type, 'integer');
  assert.ok(asCategory.stats.top.length > 0);
  assert.equal(asCategory.stats.top[0].value, '3');
  const asIgnored = profileColumn({ name: 'Puan', index: 2, values, override: { role: 'ignore' } });
  assert.equal(asIgnored.type, 'integer');
  assert.equal(asIgnored.role, 'ignore');
  const bogus = profileColumn({ name: 'Puan', index: 2, values, override: { type: 'xyz', role: 'abc' } });
  assert.equal(bogus.override, null, 'unknown values are ignored');
});

test('day/month answer: question until answered, then values follow the answer', () => {
  const values = ['01.02.2025', '03.04.2025', '05.06.2025'];
  const open = profileColumn({ name: 'Tarih', index: 0, values });
  assert.equal(open.question?.kind, 'dateOrder');
  const answered = profileColumn({ name: 'Tarih', index: 0, values, override: { dateOrder: 'mdy' } });
  assert.equal(answered.question, null);
  assert.ok(answered.confidence > open.confidence, 'the answer restores confidence');
  assert.ok(!answered.warnings.some((w) => /belirsiz/.test(w)));
  assert.equal(new Date(answered.stats.date.min).toISOString().slice(0, 10), '2025-01-02');
});

test('duplicate and blank rows', () => {
  const rows = [['a', 1], ['b', 2], ['a', 1], ['', ''], ['a', '1'], [null, '']];
  const d = duplicateRows(rows);
  assert.equal(d.count, 1, 'number 1 and text "1" are different cells');
  assert.deepEqual(d.rows, [2]);
  assert.equal(d.blankRows, 2);
});

// ---------- Summary and quality ----------

test('summary text and quality score with reasons', () => {
  const columns = [
    ['Tarih', ['01.06.2025', '02.06.2025', '13.06.2025', '', '2025-06-20']],
    ['Bölge', ['Ege', 'Marmara', 'Ege', 'Ege', '']],
    ['Ciro (TL)', ['1.234,50', '99,90', 'abc', '12,00', '7,5']],
    ['Müşteri No', ['067282', '012345', '000123', '120045', '004511']],
    ['Boş', ['', '', '', '', '']],
  ];
  const table = { columns: columns.map((c) => c[0]), rows: columns[0][1].map((_, i) => columns.map((c) => c[1][i])) };
  const p = profileTable(table);
  const roles = summarizeRoles(p.columns);
  assert.equal(roles.text, '5 kolon: 1 ölçü, 1 boyut, 1 zaman, 1 kimlik, 1 yok sayılacak');
  const q = qualityScore(p);
  assert.ok(q.score < 100 && q.score >= 0);
  const ids = q.deductions.map((d) => d.id);
  for (const id of ['blank', 'emptyColumns', 'mismatch', 'mixed']) assert.ok(ids.includes(id), id);
  assert.equal(q.score, 100 - q.deductions.reduce((s, d) => s + d.points, 0));
  assert.ok(q.deductions.every((d) => d.detail && d.points > 0));
  // Ignoring the column with bad values removes its mismatch deduction.
  const ignored = { ...p, columns: p.columns.map((c) => (c.name === 'Ciro (TL)' ? { ...c, role: 'ignore' } : c)) };
  assert.ok(!qualityScore(ignored).deductions.some((d) => d.id === 'mismatch'));
  assert.equal(qualityScore({ columns: [], rowCount: 0 }).score, 100);
});

// ---------- Sample files ----------

const EXPECTED = {
  Tarih: ['date', 'time'],
  Bölge: ['category', 'dimension'],
  İl: ['category', 'dimension'],
  'Satış Temsilcisi': ['category', 'dimension'],
  'Ürün Grubu': ['category', 'dimension'],
  Kanal: ['category', 'dimension'],
  Açıklama: ['empty', 'ignore'],
  Adet: ['integer', 'measure'],
  'Birim Fiyat': ['currency', 'measure'],
  'Ciro (TL)': ['currency', 'measure'],
  'Hedef (TL)': ['currency', 'measure'],
  'Gerçekleşme %': ['percent', 'measure'],
  'İndirim %': ['percent', 'measure'],
  'Müşteri No': ['id', 'id'],
  'Fırsat Aşaması': ['category', 'dimension'],
};

function checkSampleProfile(p) {
  for (const c of p.columns) {
    assert.deepEqual([c.type, c.role], EXPECTED[c.name], c.name);
  }
  assert.equal(summarizeRoles(p.columns).text, '15 kolon: 6 ölçü, 6 boyut, 1 zaman, 1 kimlik, 1 yok sayılacak');
  const date = p.columns.find((c) => c.name === 'Tarih');
  assert.equal(date.format.dateOrder, 'dmy');
  assert.equal(date.validation.mismatches, 0);
  assert.equal(new Date(date.stats.date.min).toISOString().slice(0, 10), '2025-06-01');
  assert.equal(new Date(date.stats.date.max).toISOString().slice(0, 10), '2026-11-30');
  assert.ok(date.warnings.some((w) => w.startsWith('Karışık tarih biçimi')));
  const pct = p.columns.find((c) => c.name === 'Gerçekleşme %');
  assert.ok(pct.stats.numeric.median > 50 && pct.stats.numeric.median < 150, 'percent points, not fractions');
  assert.equal(p.columns.find((c) => c.name === 'Ciro (TL)').format.currency, 'TRY');
  assert.equal(p.duplicates.count, 40);
  const q = qualityScore(p);
  assert.ok(q.score >= 70 && q.score < 100, `score ${q.score}`);
}

test('sample CSV (TR format, dirty): expected types, roles, summary', async () => {
  const parsed = await parseFile({ name: 'satis_ornek.csv', bytes: sample('satis_ornek.csv') }, { getPapa: async () => fakePapa });
  const raw = createRaw(parsed);
  const p = profileTable(raw);
  checkSampleProfile(p);
  const customer = p.columns.find((c) => c.name === 'Müşteri No');
  assert.ok(customer.confidence >= 90);
  assert.equal(p.columns.find((c) => c.name === 'Ciro (TL)').format.numberStyle, 'tr');
});

test('sample XLSX: Excel dates and percent cells are recognised', () => {
  const [sales] = readXlsx(sample('satis_ornek.xlsx'));
  const formats = excelColumnFormats(sales.cells);
  assert.deepEqual(formats, { dateColumns: [0], percentColumns: [11, 12] });
  const table = buildTable(sales.matrix, { headerRow: 2, hasHeader: true, merges: sales.merges });
  const p = profileTable({ ...table, source: { excelFormats: formats, date1904: false } });
  checkSampleProfile(p);
  const date = p.columns[0];
  assert.ok(date.detected.reasons.some((r) => /Excel'de tarih biçimli/.test(r)));
  assert.equal(p.columns[11].format.percentScale, 'fraction');
  assert.deepEqual(columnContext({ excelFormats: formats, date1904: true }, 0), { excelDate: true, excelPercent: false, date1904: true });
});

test('sample CSV: profiling does not change the raw data', async () => {
  const parsed = await parseFile({ name: 'satis_ornek.csv', bytes: sample('satis_ornek.csv') }, { getPapa: async () => fakePapa });
  const store = createStore();
  store.set('raw', createRaw(parsed));
  const raw = store.get('raw');
  const before = JSON.stringify(raw.rows);
  store.set('profile', profileTable(raw, { overrides: { 7: { type: 'decimal' } } }));
  assert.equal(JSON.stringify(store.get('raw').rows), before);
  assert.ok(Object.isFrozen(store.get('raw').rows[0]));
  assert.equal(store.get('profile').columns[7].type, 'decimal');
});

// ---------- Worker handlers ----------

test('worker: profile, then recompute one column; NO_TABLE without a table', async () => {
  const dispatch = createDispatcher(createProfileHandlers());
  const call = async (type, payload) => {
    const out = [];
    await dispatch(structuredClone({ id: 1, type, payload }), (m) => out.push(m));
    return out;
  };
  const missing = await call('profileColumn', { key: 'x', index: 0 });
  assert.equal(missing.at(-1).type, 'error');
  assert.match(missing.at(-1).payload.message, /NO_TABLE/);

  const rows = Array.from({ length: 30 }, (_, i) => [String(i % 3), `Ürün ${i % 4}`]);
  const res = await call('profile', { key: 'k1', columns: ['Puan', 'Ürün'], rows, source: {} });
  const result = res.at(-1);
  assert.equal(result.type, 'result');
  assert.ok(res.some((m) => 'progress' in m), 'progress messages');
  assert.equal(result.payload.columns.length, 2);
  structuredClone(result.payload); // must be cloneable for postMessage

  const col = (await call('profileColumn', { key: 'k1', index: 0, override: { type: 'category' } })).at(-1);
  assert.equal(col.payload.type, 'category');
  assert.equal(col.payload.index, 0);
  const stale = (await call('profileColumn', { key: 'other', index: 0 })).at(-1);
  assert.match(stale.payload.message, /NO_TABLE/);
});
