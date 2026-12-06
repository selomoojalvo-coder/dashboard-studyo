// js/derive/: derived column definitions (date parts, ranges, row and group
// formulas, cumulative / share / growth after grouping) and the suggestions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDerived, previewDerived, definitionError, bucketLabels, bucketOf, parseEdges, usagesOf, dependents, nextDerivedId } from '../js/derive/apply.js';
import { suggestDerived, suggestEdges, niceNumber, sameDefinition } from '../js/derive/suggest.js';
import { pivot, total, kpi, applyWindow, tableRows, scatterPoints } from '../js/charts/aggregate.js';
import { loadCleanSample } from './helpers/sample-clean.js';

const C = (name, type, role, currency = null) => ({ name, type, role, currency });
// Two years of monthly rows: Ciro grows, Hedef flat, two regions.
function table() {
  const columns = [C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension'), C('Ciro', 'currency', 'measure', 'TRY'), C('Hedef', 'currency', 'measure', 'TRY'), C('Adet', 'integer', 'measure')];
  const rows = [];
  for (let m = 0; m < 24; m++) {
    const d = `${2025 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-15`;
    rows.push([d, 'Ege', 100 + m * 10, 120, 2]);
    rows.push([d, 'Marmara', 200 + m * 10, 150, 0]);
  }
  rows.push([null, 'Ege', 50, 0, 1]);
  return { columns, rows };
}

test('date parts: values, types and natural order', () => {
  const t = table();
  const defs = ['year', 'quarter', 'month', 'monthName', 'week', 'weekday', 'yearMonth'].map((part, i) => ({ id: `d${i}`, kind: 'datePart', source: 'Tarih', part, name: part }));
  const { table: w, results } = applyDerived(t, defs);
  assert.ok(results.every((r) => r.ok));
  const row = w.rows[2]; // 2025-02-15 Ege
  assert.deepEqual(row.slice(5), [2025, 'Ç1', 2, 'Şubat', 7, 'Cumartesi', '2025-02']);
  assert.deepEqual(w.rows.at(-1).slice(5), [null, null, null, null, null, null, null]); // no date -> empty
  const byName = (n) => w.columns.find((c) => c.name === n);
  assert.equal(byName('year').type, 'integer');
  assert.equal(byName('year').role, 'dimension');
  assert.deepEqual(byName('year').order, ['2025', '2026']);
  assert.deepEqual(byName('quarter').order, ['Ç1', 'Ç2', 'Ç3', 'Ç4']);
  // Month names sort in calendar order on a chart axis (not alphabetically).
  const p = pivot(w, { fields: { x: 'monthName', y: 'Ciro' } });
  assert.deepEqual(p.categories.slice(0, 3).map((c) => c.label), ['Ocak', 'Şubat', 'Mart']);
  const pm = pivot(w, { fields: { x: 'month', y: 'Ciro' } });
  assert.deepEqual(pm.categories.slice(0, 3).map((c) => c.label), ['1', '2', '3']); // 10 after 9, not after 1
  assert.equal(pm.categories[9].label, '10');
  // Clean data is not changed.
  assert.equal(t.columns.length, 5);
  assert.equal(t.rows[0].length, 5);
});

test('ranges: labels, edges and suggestions', () => {
  assert.deepEqual(bucketLabels([0, 1000, 5000]), ['0’dan az', '0–1.000', '1.000–5.000', '5.000+']);
  const labels = bucketLabels([0, 1000, 5000]);
  assert.equal(bucketOf(-1, [0, 1000, 5000], labels), '0’dan az');
  assert.equal(bucketOf(0, [0, 1000, 5000], labels), '0–1.000');
  assert.equal(bucketOf(999.99, [0, 1000, 5000], labels), '0–1.000');
  assert.equal(bucketOf(1000, [0, 1000, 5000], labels), '1.000–5.000');
  assert.equal(bucketOf(9e9, [0, 1000, 5000], labels), '5.000+');
  assert.equal(bucketOf(null, [0, 1000], labels), null);
  assert.deepEqual(parseEdges('5.000; 0; 1.000'), [0, 1000, 5000]);
  assert.deepEqual(parseEdges('0; 12,5'), [0, 12.5]);
  assert.equal(parseEdges('0; abc'), null);
  assert.equal(niceNumber(18_700), 10_000);
  assert.equal(niceNumber(23_000), 20_000);
  assert.equal(niceNumber(27_000), 25_000);
  assert.equal(niceNumber(61_000), 50_000);
  assert.deepEqual(suggestEdges({ min: 3, q1: 1200, median: 4800, q3: 11000, max: 90000, p90: 30000 }), [0, 1000, 2500, 10000, 25000]);
  const { table: w } = applyDerived(table(), [{ id: 'b', kind: 'bucket', source: 'Ciro', edges: [0, 200, 300], name: 'Ciro Aralığı' }]);
  const col = w.columns.at(-1);
  assert.deepEqual(col.order, ['0’dan az', '0–200', '200–300', '300+']);
  const p = pivot(w, { fields: { x: 'Ciro Aralığı' } });
  assert.deepEqual(p.categories.map((c) => c.label), ['0–200', '200–300', '300+']); // natural order
  assert.equal(p.series[0].values.reduce((a, b) => a + b, 0), 49);
});

test('row formulas: types, empty values and division by zero', () => {
  const defs = [
    { id: 'a', kind: 'formula', level: 'row', expr: '[Ciro] - [Hedef]', name: 'Sapma' },
    { id: 'b', kind: 'formula', level: 'row', expr: 'EĞER([Ciro] > 250; "Büyük"; "Küçük")', name: 'Boy' },
    { id: 'c', kind: 'formula', level: 'row', expr: '[Ciro] / [Adet]', name: 'Birim' },
    { id: 'd', kind: 'formula', level: 'row', expr: '[Sapma] > 0', name: 'Üstünde' }, // uses an earlier derived column
  ];
  const { table: w, results } = applyDerived(table(), defs);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results.map((r) => r.error)));
  const col = (n) => w.columns.find((c) => c.name === n);
  assert.equal(col('Sapma').type, 'integer');
  assert.equal(col('Sapma').role, 'measure');
  assert.equal(col('Sapma').currency, 'TRY');
  assert.equal(col('Boy').type, 'category');
  assert.equal(col('Boy').role, 'dimension');
  assert.equal(col('Üstünde').type, 'boolean');
  assert.deepEqual(w.rows[0].slice(5), [-20, 'Küçük', 50, false]);
  const birim = results.find((r) => r.id === 'c');
  assert.equal(birim.stats.divZero, 24); // Marmara rows have Adet 0
  assert.equal(w.rows[1][7], null);
  // A broken definition is skipped; the others still apply.
  const bad = applyDerived(table(), [{ id: 'x', kind: 'formula', expr: '[Yok] * 2', name: 'X' }, defs[0]]);
  assert.equal(bad.results[0].ok, false);
  assert.match(bad.results[0].error, /\[Yok\] adında kolon yok/);
  assert.equal(bad.results[1].ok, true);
});

test('group formulas: ratio of sums, not the mean of row ratios', () => {
  const t = {
    columns: [C('Bölge', 'category', 'dimension'), C('Ciro', 'currency', 'measure'), C('Hedef', 'currency', 'measure')],
    rows: [['A', 10, 1], ['A', 90, 100], ['B', 50, 50]],
  };
  const { table: w } = applyDerived(t, [{ id: 'g', kind: 'formula', level: 'group', expr: '[Ciro] / [Hedef] * 100', format: 'percent', name: 'Gerçekleşme' }]);
  const col = w.columns.at(-1);
  assert.equal(col.type, 'percent');
  assert.equal(col.aggregate.kind, 'formula');
  assert.ok(w.rows.every((r) => r[3] === null)); // no row values
  const p = pivot(w, { fields: { x: 'Bölge', y: 'Gerçekleşme' }, sort: 'label-asc' });
  assert.ok(Math.abs(p.series[0].values[0] - (100 / 101) * 100) < 1e-9); // A: 100/101, not mean(1000 %, 90 %)
  assert.equal(p.series[0].values[1], 100);
  assert.ok(Math.abs(total(w, 'Gerçekleşme') - (150 / 151) * 100) < 1e-9);
  // Division by zero in a group -> empty
  const z = applyDerived({ ...t, rows: [['A', 1, 0]] }, [{ id: 'g', kind: 'formula', level: 'group', expr: '[Ciro] / [Hedef]', name: 'R' }]);
  assert.equal(total(z.table, 'R'), null);
  // KPI and table use the same rule
  assert.ok(Math.abs(kpi(w, { fields: { y: 'Gerçekleşme' } }).value - (150 / 151) * 100) < 1e-9);
  const tr = tableRows(w, { fields: { x: 'Bölge', y: ['Ciro', 'Gerçekleşme'] }, aggregation: ['sum', 'sum'] });
  assert.ok(Math.abs(tr.totals[2] - (150 / 151) * 100) < 1e-9);
  assert.ok(!tableRows(w, { fields: {} }).header.includes('Gerçekleşme')); // raw rows leave it out
  const pts = scatterPoints(w, { fields: { x: 'Ciro', y: 'Gerçekleşme', detail: 'Bölge' }, aggregation: 'sum' });
  assert.equal(pts.length, 2);
});

test('window calculations: cumulative, share, previous period, same period last year', () => {
  const defs = ['cumulative', 'share', 'mom', 'yoy'].map((op) => ({ id: op, kind: 'window', base: 'Ciro', op, name: op }));
  const { table: w } = applyDerived(table(), defs);
  assert.equal(w.columns.find((c) => c.name === 'cumulative').type, 'currency');
  assert.equal(w.columns.find((c) => c.name === 'share').type, 'percent');
  const p = pivot(w, { fields: { x: 'Tarih', y: ['Ciro', 'cumulative', 'mom', 'yoy'] }, grain: 'month' });
  const [ciro, cum, mom, yoy] = p.series.map((s) => s.values);
  assert.deepEqual(ciro.slice(0, 3), [300, 320, 340]);
  assert.deepEqual(cum.slice(0, 3), [300, 620, 960]);
  assert.equal(mom[0], null);
  assert.ok(Math.abs(mom[1] - (20 / 300) * 100) < 1e-9);
  assert.equal(yoy[11], null); // no previous year
  assert.ok(Math.abs(yoy[12] - ((540 - 300) / 300) * 100) < 1e-9); // Jan 2026 vs Jan 2025
  const s = pivot(w, { fields: { x: 'Bölge', y: 'share' } });
  const shares = s.series[0].values;
  assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 100) < 1e-9);
  // Growth needs a time axis; over the whole table share is 100 % and growth empty.
  assert.ok(pivot(w, { fields: { x: 'Bölge', y: 'mom' } }).series[0].values.every((v) => v === null));
  assert.equal(total(w, 'share'), 100);
  assert.equal(total(w, 'mom'), null);
  assert.equal(total(w, 'cumulative'), total(w, 'Ciro'));
  // KPI on a time axis: last period growth
  const k = kpi(w, { fields: { x: 'Tarih', y: 'mom' }, grain: 'month' });
  assert.ok(Math.abs(k.value - (20 / 740) * 100) < 1e-9);
});

test('applyWindow edge cases', () => {
  assert.deepEqual(applyWindow([null, 1, null, 2], [], 'cumulative'), [null, 1, 1, 3]);
  assert.deepEqual(applyWindow([0, 0], [], 'share'), [null, null]);
  assert.deepEqual(applyWindow([0, 5], [{}, {}], 'mom', { timeX: true }), [null, null]); // from 0: no growth %
  assert.deepEqual(applyWindow([10, -5], [{}, {}], 'mom', { timeX: true }), [null, -150]);
});

test('definition checks', () => {
  const cols = table().columns;
  assert.match(definitionError({ kind: 'datePart', source: 'Ciro', part: 'year', name: 'Y' }, cols), /tarih kolonu değil/);
  assert.match(definitionError({ kind: 'datePart', source: 'Tarih', part: 'year', name: 'ciro' }, cols), /zaten var/);
  assert.match(definitionError({ kind: 'datePart', source: 'Tarih', part: 'year', name: '' }, cols), /boş olamaz/);
  assert.match(definitionError({ kind: 'datePart', source: 'Tarih', part: 'year', name: 'A[b]' }, cols), /köşeli parantez/);
  assert.match(definitionError({ kind: 'bucket', source: 'Bölge', edges: [1], name: 'B' }, cols), /sayı kolonu değil/);
  assert.match(definitionError({ kind: 'bucket', source: 'Ciro', edges: 'x', name: 'B' }, cols), /sınırlarını/);
  assert.match(definitionError({ kind: 'window', base: 'Ciro', op: 'nope', name: 'W' }, cols), /Bilinmeyen hesap/);
  assert.match(definitionError({ kind: 'formula', expr: '[Ciro] +', name: 'F' }, cols), /karakterde/);
  assert.match(definitionError({ kind: 'what', name: 'F' }, cols), /Bilinmeyen/);
  const p = previewDerived(table(), { kind: 'formula', expr: '[Ciro] * 2', name: 'Çift' }, 3);
  assert.deepEqual(p.sample, [200, 400, 220]);
  assert.equal(previewDerived(table(), { kind: 'formula', expr: '[Ciro] *', name: 'F' }).ok, false);
});

test('usages, dependents, ids and JSON round trip', () => {
  const defs = [
    { id: 'd1', kind: 'formula', expr: '[Ciro] - [Hedef]', name: 'Sapma' },
    { id: 'd2', kind: 'formula', expr: '[Sapma] * 2', name: 'Çift Sapma' },
    { id: 'd3', kind: 'bucket', source: 'Sapma', edges: [0], name: 'Sapma Aralığı' },
  ];
  assert.deepEqual(dependents(defs, 'Sapma').map((d) => d.id), ['d2', 'd3']);
  assert.equal(nextDerivedId(defs), 'd4');
  const dash = { widgets: [{ id: 'w1', fields: { x: 'Bölge', y: 'Sapma' } }, { id: 'w2', fields: { y: ['Ciro'] } }], filters: { dims: [{ column: 'Sapma Aralığı', values: null }] } };
  assert.deepEqual(usagesOf(dash, 'Sapma').widgets.map((w) => w.id), ['w1']);
  assert.equal(usagesOf(dash, 'Sapma Aralığı').filters, 1);
  // Definitions hold no data: JSON round trip gives the same columns.
  const a = applyDerived(table(), defs).table;
  const b = applyDerived(table(), JSON.parse(JSON.stringify(defs))).table;
  assert.deepEqual(b.rows, a.rows);
  assert.deepEqual(b.columns.map((c) => c.name), a.columns.map((c) => c.name));
});

test('suggestions on the sample data carry reasons and are valid', async () => {
  const { clean } = await loadCleanSample();
  const list = suggestDerived(clean);
  const names = list.map((s) => s.def.name);
  for (const n of ['Gerçekleşme Oranı', 'Hedeften Sapma', 'Yıl-Ay', 'Çeyrek', 'Ay Adı', 'Yıl', 'Kümülatif Ciro (TL)', 'Ciro (TL) Payı %', 'Ciro (TL) Önceki Döneme Göre %', 'Ciro (TL) Geçen Yıla Göre %', 'Ciro (TL) Aralığı', 'Ciro (TL) Büyüklüğü', 'Ciro (TL) / Adet']) {
    assert.ok(names.includes(n), `${n} missing`);
  }
  assert.equal(list[0].def.name, 'Gerçekleşme Oranı'); // a target column puts achievement first
  assert.ok(list.every((s) => s.reason && s.calc && s.group));
  assert.match(list.find((s) => s.def.name === 'Çeyrek').reason, /Tarih.*tarih kolonu var → Çeyrek ekleyerek dönemsel kırılım/);
  assert.equal(list.find((s) => s.def.name === 'Gerçekleşme Oranı').def.level, 'group');
  // No difference between unrelated units (TL − Adet)
  assert.ok(!names.some((n) => /Ciro \(TL\) − Adet/.test(n)));
  // Every suggestion applies without error
  const { results } = applyDerived(clean, list.map((s, i) => ({ ...s.def, id: `s${i}` })));
  assert.ok(results.every((r) => r.ok), JSON.stringify(results.filter((r) => !r.ok)));
  // Already added -> not suggested again; names stay unique
  const again = suggestDerived(applyDerived(clean, [{ id: 'q', ...list.find((s) => s.def.name === 'Çeyrek').def }]).table, [{ id: 'q', ...list.find((s) => s.def.name === 'Çeyrek').def }]);
  assert.ok(!again.some((s) => s.def.part === 'quarter'));
  assert.ok(sameDefinition({ kind: 'formula', expr: '[a] / [b]', level: 'group' }, { kind: 'formula', expr: '[a]/[b]', level: 'group' }));
});

test('no date, no target: only what the data supports', () => {
  const t = { columns: [C('Ürün', 'category', 'dimension'), C('Tutar', 'decimal', 'measure')], rows: Array.from({ length: 40 }, (_, i) => [`Ü${i % 5}`, (i + 1) * 37]) };
  const list = suggestDerived(t);
  assert.ok(!list.some((s) => s.group === 'Tarihten'));
  assert.ok(!list.some((s) => s.def.op === 'mom' || s.def.op === 'yoy' || s.def.op === 'cumulative'));
  assert.ok(list.some((s) => s.def.op === 'share'));
  assert.ok(list.some((s) => s.def.kind === 'bucket'));
});
