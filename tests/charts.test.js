// Step 6: aggregation, "Diğer" grouping, tr-TR value formatting, palettes and
// chart text summaries (pure modules in js/charts/ and js/locale/numbers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregate, pivot, collapseOther, limitSlices, movingAverage, percentStack, waterfallSteps,
  scatterPoints, correlation, kpi, tableRows, searchRows, sortRows, paginate, total,
  bucketStart, bucketLabel, autoGrain, timeOf, OTHER_LABEL, BLANK_LABEL,
} from '../js/charts/aggregate.js';
import { formatValue, formatShort, formatSignedPercent, formatSignedValue } from '../js/locale/numbers.js';
import {
  contrastRatio, derivePalette, checkBaseColor, ensureContrast, resolvePalette, PALETTES, hexToOklch, oklchToHex,
  rampFrom, divergingScale, seriesColor, parseHex,
} from '../js/charts/palettes.js';
import { describePivot, describeShares, describeWaterfall, describeScatter, describeKpi } from '../js/charts/describe.js';

const columns = [
  { name: 'Tarih', type: 'date', role: 'time' },
  { name: 'Bölge', type: 'category', role: 'dimension' },
  { name: 'Kanal', type: 'category', role: 'dimension' },
  { name: 'Ciro', type: 'currency', role: 'measure', currency: 'TRY' },
  { name: 'Adet', type: 'integer', role: 'measure' },
];
const rows = [
  ['2026-01-05', 'Marmara', 'Bayi', 100, 1],
  ['2026-01-20', 'Ege', 'Online', 50, 2],
  ['2026-02-03', 'Marmara', 'Online', 200, 3],
  ['2026-02-14', 'İç Anadolu', 'Bayi', 30, 1],
  ['2026-03-01', 'Ege', 'Bayi', 70, null],
  ['2026-03-09', 'Akdeniz', 'Online', null, 4],
  [null, 'Marmara', 'Bayi', 10, 1],
];
const table = { columns, rows };

// ---------- Aggregations ----------

test('aggregate: the seven aggregations, nulls ignored', () => {
  const v = [4, null, 1, 7, 1, undefined, ''];
  assert.equal(aggregate(v, 'sum'), 13);
  assert.equal(aggregate(v, 'avg'), 13 / 4);
  assert.equal(aggregate(v, 'count'), 4);
  assert.equal(aggregate(v, 'distinct'), 3);
  assert.equal(aggregate(v, 'min'), 1);
  assert.equal(aggregate(v, 'max'), 7);
  assert.equal(aggregate(v, 'median'), 2.5);
  assert.equal(aggregate([3, 1, 2], 'median'), 2);
  assert.equal(aggregate([null, null], 'sum'), null, 'no numbers -> null, not 0');
  assert.equal(aggregate([], 'count'), 0);
  assert.equal(aggregate(['a', 'b', 'a', null], 'distinct'), 2);
  assert.throws(() => aggregate([1], 'mode'));
});

test('pivot: group by a category, sorted by value, sum', () => {
  const p = pivot(table, { fields: { x: 'Bölge', y: 'Ciro' }, aggregation: 'sum' });
  assert.equal(p.x.kind, 'category');
  assert.deepEqual(p.categories.map((c) => c.label), ['Marmara', 'Ege', 'İç Anadolu', 'Akdeniz']);
  assert.deepEqual(p.series[0].values, [310, 120, 30, null]);
  assert.equal(p.rowsUsed, 7);
});

test('pivot: average, median, count, distinct per group', () => {
  const avg = pivot(table, { fields: { x: 'Bölge', y: 'Ciro' }, aggregation: 'avg', sort: 'label-asc' });
  assert.deepEqual(avg.categories.map((c) => c.label), ['Akdeniz', 'Ege', 'İç Anadolu', 'Marmara'], 'tr-TR collation: İ after I-less E');
  assert.deepEqual(avg.series[0].values, [null, 60, 30, 310 / 3]);
  const cnt = pivot(table, { fields: { x: 'Kanal', y: 'Ciro' }, aggregation: 'count', sort: 'label-asc' });
  assert.deepEqual(cnt.series[0].values, [4, 2], 'Bayi has 4 filled Ciro values, Online 2');
  const rowsPer = pivot(table, { fields: { x: 'Kanal' } });
  assert.deepEqual(rowsPer.series[0].values, [4, 3], 'no measure -> row count');
  const dist = pivot(table, { fields: { x: 'Kanal', y: 'Bölge' }, aggregation: 'distinct', sort: 'label-asc' });
  assert.deepEqual(dist.series[0].values, [3, 3]);
  const med = pivot(table, { fields: { x: 'Kanal', y: 'Ciro' }, aggregation: 'median', sort: 'label-asc' });
  assert.deepEqual(med.series[0].values, [50, 125]);
});

test('pivot: series column, series sorted by total; several measures', () => {
  const p = pivot(table, { fields: { x: 'Bölge', y: 'Ciro', series: 'Kanal' } });
  assert.deepEqual(p.series.map((s) => s.name), ['Online', 'Bayi'], 'Online 250 > Bayi 210');
  assert.deepEqual(p.series[0].values, [200, 50, null, null]);
  assert.deepEqual(p.series[1].values, [110, 70, 30, null]);
  const m = pivot(table, { fields: { x: 'Kanal', y: ['Ciro', 'Adet'] }, aggregation: ['sum', 'avg'], sort: 'label-asc' });
  assert.deepEqual(m.series.map((s) => [s.name, s.aggregation]), [['Ciro', 'sum'], ['Adet', 'avg']]);
  assert.deepEqual(m.series[1].values, [1, 3]);
});

test('pivot: date column buckets by month, rows without a date are left out', () => {
  const p = pivot(table, { fields: { x: 'Tarih', y: 'Ciro' } });
  assert.equal(p.x.kind, 'time');
  assert.equal(p.x.grain, 'week', '63 days of data -> auto grain');
  const m = pivot(table, { fields: { x: 'Tarih', y: 'Ciro' }, grain: 'month' });
  assert.deepEqual(m.categories.map((c) => c.label), ['Oca 2026', 'Şub 2026', 'Mar 2026']);
  assert.deepEqual(m.series[0].values, [150, 230, 70]);
  assert.equal(m.rowsUsed, 6);
  const q = pivot(table, { fields: { x: 'Tarih', y: 'Ciro' }, grain: 'quarter' });
  assert.deepEqual(q.categories.map((c) => c.label), ['Ç1 2026']);
});

test('time helpers: buckets, labels, auto grain', () => {
  const t = timeOf('2026-12-06T09:30:00');
  assert.equal(new Date(t).toISOString(), '2026-12-06T09:30:00.000Z');
  assert.equal(new Date(bucketStart(t, 'week')).toISOString().slice(0, 10), '2026-11-30', 'week starts on Monday');
  assert.equal(bucketLabel(bucketStart(t, 'month'), 'month'), 'Ara 2026');
  assert.equal(bucketLabel(bucketStart(t, 'quarter'), 'quarter'), 'Ç4 2026');
  assert.equal(autoGrain(timeOf('2025-06-01'), timeOf('2026-11-30')), 'month');
  assert.equal(autoGrain(timeOf('2016-01-01'), timeOf('2026-11-30')), 'year');
  assert.equal(timeOf('06.12.2026'), null);
});

// ---------- "Diğer" ----------

const many = {
  columns: [{ name: 'İl', type: 'category' }, { name: 'Ciro', type: 'decimal' }],
  rows: [['A', 90], ['B', 80], ['C', 70], ['D', 60], ['E', 50], ['F', 40], ['G', 30], ['H', 20], ['I', 10], ['I', 6]],
};

test('Diğer: top N keeps N groups and merges the rest', () => {
  const p = pivot(many, { fields: { x: 'İl', y: 'Ciro' }, topN: 3 });
  assert.deepEqual(p.categories.map((c) => c.label), ['A', 'B', 'C', OTHER_LABEL]);
  assert.deepEqual(p.series[0].values, [90, 80, 70, 60 + 50 + 40 + 30 + 20 + 16]);
  assert.equal(p.categories[3].members, 6);
  assert.ok(p.categories[3].other);
});

test('Diğer: average of the merged rows, not an average of averages', () => {
  const p = pivot(many, { fields: { x: 'İl', y: 'Ciro' }, aggregation: 'avg', topN: 8 });
  // I has two rows (10, 6) -> avg 8; "Diğer" holds only I -> 8. With topN 7, Diğer = H + I rows: (20+10+6)/3 = 12.
  const q = pivot(many, { fields: { x: 'İl', y: 'Ciro' }, aggregation: 'avg', topN: 7 });
  assert.equal(p.series[0].values.at(-1), 8);
  assert.equal(q.series[0].values.at(-1), 12);
});

test('Diğer: pie with more than 7 slices shows the 6 largest + Diğer', () => {
  const p = pivot(many, { fields: { x: 'İl', y: 'Ciro' } });
  assert.equal(p.categories.length, 9);
  const groups = p.categories.map((c, i) => ({ ...c, values: new Map([['0', [p.series[0].values[i]]]]) }));
  const sliced = limitSlices(groups, 7);
  assert.equal(sliced.length, 7);
  assert.equal(sliced[6].label, OTHER_LABEL);
  assert.deepEqual(sliced[6].values.get('0'), [30, 20, 16]);
  assert.equal(limitSlices(groups.slice(0, 7), 7).length, 7, 'exactly 7 slices stay as they are');
  assert.equal(collapseOther(groups, 20).length, 9);
});

test('Diğer: series beyond seriesTopN merge into one series', () => {
  const p = pivot(table, { fields: { x: 'Kanal', y: 'Ciro', series: 'Bölge' }, seriesTopN: 2, sort: 'label-asc' });
  assert.deepEqual(p.series.map((s) => s.name), ['Marmara', 'Ege', OTHER_LABEL]);
  assert.deepEqual(p.series[2].values, [30, null]);
});

test('blank category values get their own group', () => {
  const t = { columns: [{ name: 'K', type: 'category' }, { name: 'V', type: 'integer' }], rows: [['a', 1], [null, 2], ['', 3]] };
  const p = pivot(t, { fields: { x: 'K', y: 'V' } });
  assert.deepEqual(p.categories.map((c) => c.label), [BLANK_LABEL, 'a']);
  assert.deepEqual(p.series[0].values, [5, 1]);
});

// ---------- Derived series ----------

test('moving average, 100% stack, waterfall', () => {
  assert.deepEqual(movingAverage([1, 2, 3, 4, null, 6], 3), [null, null, 2, 3, 3.5, 5]);
  const st = percentStack([{ values: [1, 0, 3] }, { values: [3, 0, null] }]);
  assert.deepEqual(st.map((s) => s.values), [[25, 0, 100], [75, 0, 0]]);
  const w = waterfallSteps(['A', 'B', 'C'], [10, -4, 6]);
  assert.deepEqual(w.map((s) => [s.start, s.end, s.kind]), [[0, 10, 'up'], [10, 6, 'down'], [6, 12, 'up'], [0, 12, 'total']]);
  const c = waterfallSteps(['Oca', 'Şub', 'Mar'], [100, 80, 130], { mode: 'change', totalLabel: 'Mar' });
  assert.deepEqual(c.map((s) => [s.kind, s.value]), [['base', 100], ['down', -20], ['up', 50], ['total', 130]]);
});

test('scatter points (raw and grouped) and correlation', () => {
  const raw = scatterPoints(table, { fields: { x: 'Adet', y: 'Ciro' } });
  assert.equal(raw.length, 5, 'rows missing x or y are skipped');
  const g = scatterPoints(table, { fields: { x: 'Adet', y: 'Ciro', detail: 'Bölge', series: 'Kanal' } });
  const marmara = g.find((p) => p.label === 'Marmara');
  assert.deepEqual([marmara.x, marmara.y, marmara.series], [5, 310, 'Bayi']);
  assert.equal(correlation([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }]), 1);
  assert.equal(correlation([{ x: 1, y: 2 }, { x: 2, y: 4 }]), null);
});

test('kpi: last period vs previous, sparkline, target progress', () => {
  const k = kpi(table, { fields: { x: 'Tarih', y: 'Ciro' }, grain: 'month', target: 100 });
  assert.deepEqual(k.spark, [150, 230, 70]);
  assert.equal(k.value, 70);
  assert.equal(k.previous, 230);
  assert.equal(k.change, -160);
  assert.ok(Math.abs(k.changePct - (-160 / 230) * 100) < 1e-9);
  assert.equal(k.progress, 70);
  const whole = kpi(table, { fields: { y: 'Ciro' } });
  assert.equal(whole.value, 460);
  assert.equal(whole.changePct, null);
  assert.equal(total(table, null), 7);
});

test('table rows: grouped with a total row that re-aggregates; search, sort, paging', () => {
  const t = tableRows(table, { fields: { x: 'Kanal', y: ['Ciro', 'Adet'] }, aggregation: ['avg', 'sum'] });
  assert.deepEqual(t.header, ['Kanal', 'Ciro', 'Adet']);
  assert.deepEqual(t.totals, ['Toplam', 460 / 6, 12], 'average over all rows, not of group averages');
  const found = searchRows(t.rows, 'ONLİNE');
  assert.equal(found.length, 1);
  const tr = [{ cells: ['İzmir'] }, { cells: ['Istanbul'] }, { cells: ['Çorum'] }, { cells: [null] }];
  assert.equal(searchRows(tr, 'ıstanbul').length, 1);
  assert.deepEqual(sortRows(tr, 0).map((r) => r.cells[0]), ['Çorum', 'Istanbul', 'İzmir', null]);
  assert.deepEqual(sortRows(tr, 0, 'desc').map((r) => r.cells[0]), ['İzmir', 'Istanbul', 'Çorum', null], 'missing values stay last');
  const pg = paginate(Array.from({ length: 23 }, (_, i) => i), 3, 10);
  assert.deepEqual([pg.page, pg.pages, pg.rows, pg.from, pg.to], [3, 3, [20, 21, 22], 21, 23]);
  assert.equal(paginate([], 1, 10).from, 0);
});

// ---------- Formatting ----------

test('format: number, currency and percent in tr-TR', () => {
  assert.equal(formatValue(1234567.891), '1.234.567,9');
  assert.equal(formatValue(1234.5, { format: 'number' }), '1.234,5');
  assert.equal(formatValue(0.125, { format: 'number' }), '0,13');
  assert.equal(formatValue(950.5, { format: 'currency' }), '₺950,50');
  assert.equal(formatValue(1234.5, { format: 'currency' }), '₺1.235');
  assert.equal(formatValue(1234, { format: 'currency', currency: 'USD' }), '$1.234');
  assert.equal(formatValue(1234, { format: 'currency', currency: 'EUR' }), '€1.234');
  assert.equal(formatValue(12.5, { format: 'percent' }), '%12,5');
  assert.equal(formatValue(128.8, { format: 'percent' }), '%129');
  assert.equal(formatValue(null), '–');
  assert.equal(formatValue(NaN, { format: 'currency' }), '–');
});

test('format: short units (bin, mn, mr)', () => {
  assert.equal(formatShort(9876), '9.876');
  assert.equal(formatShort(45000), '45 bin');
  assert.equal(formatShort(1234567), '1,2 mn');
  assert.equal(formatShort(-2500000000), '-2,5 mr');
  assert.equal(formatShort(123456789), '123 mn');
  assert.equal(formatValue(45678901, { format: 'currency', short: true }), '45,7 mn ₺');
  assert.equal(formatValue(5000, { format: 'currency', short: true }), '₺5.000');
});

test('format: signed change keeps a sign besides the colour', () => {
  assert.equal(formatSignedPercent(12.34), '+%12,3');
  assert.equal(formatSignedPercent(-5), '−%5');
  assert.equal(formatSignedPercent(0), '±%0');
  assert.equal(formatSignedValue(-1500000, { format: 'currency', short: true }), '−1,5 mn ₺');
});

// ---------- Palettes ----------

test('palettes: at least 6 categorical palettes incl. Okabe-Ito, 8 colours each', () => {
  const fixed = PALETTES.filter((p) => p.cat);
  assert.ok(fixed.length >= 6);
  assert.ok(PALETTES.some((p) => p.id === 'okabe-ito'));
  for (const p of fixed) {
    assert.equal(p.cat.length, 8, p.id);
    assert.ok(p.cat.every((c) => parseHex(c)), p.id);
    assert.equal(new Set(p.cat).size, 8, `${p.id}: duplicate colour`);
  }
});

test('palettes: OKLCH round trip and contrast', () => {
  for (const hex of ['#1c5cab', '#e69f00', '#00748c', '#ffffff', '#000000']) {
    assert.equal(oklchToHex(hexToOklch(hex)), hex);
  }
  assert.equal(Math.round(contrastRatio('#000', '#fff')), 21);
  const fixed = ensureContrast('#ffe680', '#ffffff', 3);
  assert.ok(contrastRatio(fixed, '#ffffff') >= 3);
  assert.equal(ensureContrast('#1c5cab', '#ffffff', 3), '#1c5cab', 'already fine -> unchanged');
  assert.ok(contrastRatio(ensureContrast('#1c3c6b', '#000000', 3), '#000000') >= 3, 'lighter on black');
});

test('palettes: derived from a base colour, base first, all distinct, contrast checked', () => {
  const c = derivePalette('#1c5cab', { background: '#ffffff' });
  assert.equal(c.length, 8);
  assert.equal(c[0], '#1c5cab');
  assert.equal(new Set(c).size, 8);
  const pass = c.slice(1).filter((x) => contrastRatio(x, '#ffffff') >= 3).length;
  assert.ok(pass >= 5, `only ${pass}/7 derived colours reach 3:1 on white`);
  const dark = derivePalette('#1c5cab', { background: '#000000' });
  assert.ok(dark.slice(1).every((x) => contrastRatio(x, '#000000') >= 3), 'derived colours stand out on OLED black');
  const weak = checkBaseColor('#ffd966', '#ffffff');
  assert.equal(weak.graphicOk, false);
  assert.ok(contrastRatio(weak.suggestion, '#ffffff') >= 3);
  assert.ok(contrastRatio(weak.textSuggestion, '#ffffff') >= 4.5);
  assert.equal(checkBaseColor('#1c5cab', '#ffffff').textOk, true);
});

test('palettes: resolve per theme; ramp, diverging and the grey "Diğer"', () => {
  const t = resolvePalette({ id: 'theme' }, 'graphite', '#ffffff');
  assert.equal(t.cat[0], '#e8711c');
  assert.equal(t.ramp.length, 5);
  const o = resolvePalette({ id: 'okabe-ito' }, 'oled', '#000000');
  assert.equal(o.cat[0], '#e69f00');
  assert.equal(o.other, '#6b7280');
  const c = resolvePalette({ id: 'custom', base: '#7a1fa2' }, 'light', '#ffffff');
  assert.equal(c.cat[0], '#7a1fa2');
  assert.equal(seriesColor(c, 9), c.cat[1]);
  assert.equal(seriesColor(c, 0, { other: true }), '#b5b8bd');
  const r = rampFrom('#1c5cab', { background: '#ffffff' });
  assert.ok(contrastRatio(r[0], '#ffffff') < contrastRatio(r[4], '#ffffff'), 'ramp goes light -> dark on light themes');
  const d = divergingScale({ mid: '#f7f7f7' });
  assert.equal(d.length, 7);
  assert.equal(d[3], '#f7f7f7');
  assert.equal(resolvePalette({ id: 'nope' }, 'nope').id, 'theme');
});

// ---------- Text summaries ----------

test('describe: category, time, shares, waterfall, scatter and KPI summaries', () => {
  const p = pivot(table, { fields: { x: 'Bölge', y: 'Ciro' } });
  const s = describePivot(p, { format: 'currency' });
  assert.match(s, /Ciro \(toplam\), Bölge kırılımında/);
  assert.match(s, /En yüksek Marmara \(₺310,00\), en düşük İç Anadolu \(₺30,00\)/);
  assert.match(s, /Toplam ₺460,00/);
  const t = describePivot(pivot(table, { fields: { x: 'Tarih', y: 'Ciro' }, grain: 'month' }), { format: 'currency' });
  assert.match(t, /Oca 2026 – Mar 2026, 3 dönem/);
  assert.match(t, /değişim −%53,3/);
  assert.equal(describePivot({ categories: [], series: [], x: {} }), 'Gösterilecek veri yok.');
  assert.match(describeShares(['A', 'B'], [75, 25]), /A %75 \(75\), B %25 \(25\)/);
  assert.match(describeWaterfall(waterfallSteps(['A', 'B'], [10, -4])), /1 artış, 1 azalış\. En büyük adım: A \(\+10\)\. Toplam: 6\./);
  assert.match(describeScatter([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 7 }], { x: 'Adet', y: 'Ciro' }), /r = 0,99 \(güçlü pozitif/);
  const k = kpi(table, { fields: { x: 'Tarih', y: 'Ciro' }, grain: 'month' });
  assert.match(describeKpi(k, { label: 'Ciro', format: 'currency' }), /Ciro: ₺70,00 \(Mar 2026\)\. Önceki döneme \(Şub 2026: ₺230,00\) göre −%69,6\./);
});

// ---------- Widget contract ----------

test('every example widget prepares, summarises and exports in Node (no DOM)', async () => {
  const { CHART_TYPES, chartType } = await import('../js/charts/registry.js');
  const { WIDGET_EXAMPLES: GALLERY_SECTIONS } = await import('./helpers/widget-examples.js');
  const { galleryTable } = await import('./helpers/synthetic-sales.js');
  const tbl = galleryTable();
  const used = new Set();
  for (const w of GALLERY_SECTIONS.flatMap((s) => s.widgets)) {
    const mod = chartType(w.type).module;
    used.add(w.type);
    const source = w.filterEmpty ? { columns: tbl.columns, rows: [] } : tbl;
    const model = mod.prepare(source, w);
    assert.equal(model.empty, Boolean(w.filterEmpty), `${w.id}: empty state`);
    const text = mod.summary(model, w);
    assert.ok(typeof text === 'string' && text.length > 10, `${w.id}: summary`);
    if (!model.empty) {
      const d = mod.data(model, w);
      // The insight panel has its own copy / CSV export and no data table.
      if (w.type === 'insights') { assert.equal(d, null); continue; }
      assert.ok(d.header.length && d.rows.length, `${w.id}: data`);
      assert.ok(d.rows.every((r) => r.length === d.header.length), `${w.id}: row width`);
    }
  }
  assert.deepEqual([...used].sort(), CHART_TYPES.map((t) => t.id).sort(), 'the examples cover every chart type');
});

test('pie in the gallery: 21 cities -> 6 + Diğer; combo needs two measures', async () => {
  const pie = await import('../js/charts/pie.js');
  const combo = await import('../js/charts/combo.js');
  const { galleryTable } = await import('./helpers/synthetic-sales.js');
  const tbl = galleryTable();
  const m = pie.prepare(tbl, { type: 'pie', fields: { x: 'İl', y: 'Ciro (TL)' } });
  assert.equal(m.slices.length, 7);
  assert.equal(m.slices[6].name, OTHER_LABEL);
  assert.ok(m.slices[6].other);
  const sum = m.slices.reduce((a, s) => a + s.value, 0);
  assert.ok(Math.abs(sum - total(tbl, 'Ciro (TL)')) < 1e-3, 'slices add up to the table total');
  assert.throws(() => combo.prepare(tbl, { type: 'combo', fields: { x: 'Tarih', y: 'Ciro (TL)' } }), /iki ölçü/);
});
