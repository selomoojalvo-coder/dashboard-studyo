// js/templates/: slot mapping, template fit rules, instantiation, dashboard
// configuration and the global / cross filter logic. Plus the step 7 widget
// additions (year comparison, gauge ratio, insight panel, cross-filter helpers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { nameKey, nameHas, describeFields, mapSlots, stageOrder, evaluateTemplate, rankTemplates, instantiate, buildDashboard, customizationsLost, dataKeyOf, defaultFilterDims, DASHBOARD_SCHEMA } from '../js/templates/mapper.js';
import { TEMPLATES, templateById } from '../js/templates/definitions.js';
import {
  presetRange, dateExtent, compileFilter, filterTable, filterForDashboard, setDatePreset, setDimValues, addDim, removeDim,
  toggleCross, clearAll, activeChips, removeChip, dimOptions, filterableColumns, categoryKey, emptyFilters, MAX_DIM_FILTERS,
} from '../js/templates/filters.js';
import { pivot } from '../js/charts/aggregate.js';
import { chartType } from '../js/charts/registry.js';
import { selectionKey, applySelection } from '../js/charts/common.js';
import { loadCleanSample } from './helpers/sample-clean.js';
import { runAnalysis } from '../js/analysis/engine.js';

const C = (name, type, role, currency = null) => ({ name, type, role, currency });

// Small synthetic table builder: columns + rows.
const tbl = (columns, rows) => ({ columns, rows });
const mappingOf = (table) => mapSlots(describeFields(table));

// A table with no date, no target and no stage.
const plain = tbl(
  [C('Ürün', 'category', 'dimension'), C('Kanal', 'category', 'dimension'), C('Tutar', 'decimal', 'measure'), C('Adet', 'integer', 'measure')],
  Array.from({ length: 60 }, (_, i) => [['A', 'B', 'C', 'D'][i % 4], ['X', 'Y', 'Z'][i % 3], 100 + i, 1 + (i % 5)]),
);

// ---------- Names ----------

test('nameKey / nameHas: Turkish letters folded, short keywords are whole words', () => {
  assert.equal(nameKey('Fırsat AŞAMASI'), 'firsat asamasi');
  assert.equal(nameKey('İl'), 'il');
  assert.ok(nameHas('Bölge', ['bolge']));
  assert.ok(nameHas('Satış Bölgesi', ['bolge']));
  assert.ok(nameHas('İl', ['il']));
  assert.ok(!nameHas('Fil Sayısı', ['il']), '"il" must not match inside a word');
  assert.ok(nameHas('Bütçe (TL)', ['butce']));
  assert.ok(nameHas('Sales Target', ['target']));
  assert.ok(nameHas('DURUM', ['durum']));
});

// ---------- Slot mapping ----------

test('mapSlots on the sample: every slot by the rules, with reasons', async () => {
  const { clean } = await loadCleanSample();
  const m = mappingOf(clean);
  assert.deepEqual(m.slots, {
    time: 'Tarih',
    measure: 'Ciro (TL)', // largest total (the target column is left out)
    measure2: 'Adet', // Birim Fiyat is a price: its sum means nothing
    target: 'Hedef (TL)',
    ratio: 'Gerçekleşme %',
    primary: 'Bölge', // 3–12 values; 6 values, the most filled
    secondary: 'Ürün Grubu',
    region: 'Bölge',
    rep: 'Satış Temsilcisi',
    stage: 'Fırsat Aşaması',
    id: 'Müşteri No',
  });
  assert.match(m.reasons.measure, /En büyük toplamlı ölçü/);
  assert.match(m.reasons.target, /hedef/);
  assert.match(m.reasons.stage, /aşama/);
  assert.deepEqual(m.values.stageOrder, ['Potansiyel', 'Teklif', 'Müzakere', 'Kazanıldı'], 'lost stage left out of the funnel');
  assert.equal(m.values.ratioBelow, 90);
  assert.equal(m.values.ratioAtLeast, 100);
  assert.ok(m.values.columns.includes('Ciro (TL)') && !m.values.columns.includes('Açıklama'), 'ignored columns are not offered');
});

test('mapSlots: percent columns are never the main measure; largest total wins', () => {
  const t = tbl([C('Oran %', 'percent', 'measure'), C('Küçük', 'integer', 'measure'), C('Büyük', 'decimal', 'measure'), C('Grup', 'category', 'dimension')],
    [[90, 1, 1000, 'a'], [95, 2, 2000, 'b'], [99, 3, 3000, 'c']]);
  const m = mappingOf(t);
  assert.equal(m.slots.measure, 'Büyük');
  assert.equal(m.slots.measure2, 'Küçük');
  assert.equal(m.slots.ratio, 'Oran %');
  assert.equal(m.values.ratioRule, 'alt çeyrek ▼, üst çeyrek ▲');
});

test('mapSlots: primary needs 3–12 values; target / stage by name; overrides win', () => {
  const t = tbl(
    [C('Durum', 'category', 'dimension'), C('İki', 'category', 'dimension'), C('Çok', 'category', 'dimension'), C('Satış', 'decimal', 'measure'), C('Bütçe', 'decimal', 'measure')],
    Array.from({ length: 40 }, (_, i) => [['Aday', 'Teklif', 'Kazanıldı', 'İptal'][i % 4], ['E', 'H'][i % 2], `k${i % 20}`, 10 + i, 50]),
  );
  const m = mappingOf(t);
  assert.equal(m.slots.stage, 'Durum');
  assert.equal(m.slots.target, 'Bütçe');
  assert.equal(m.slots.measure, 'Satış', 'the target is never the main measure even with a larger total');
  assert.equal(m.slots.primary, null, '2 and 20 values are outside 3–12; the stage column is not a breakdown');
  assert.deepEqual(m.values.stageOrder, ['Aday', 'Teklif', 'Kazanıldı']);
  const o = mapSlots(describeFields(t), { primary: 'Çok', target: null, measure: 'Yok' });
  assert.equal(o.slots.primary, 'Çok');
  assert.equal(o.reasons.primary, 'Kullanıcı seçimi');
  assert.equal(o.slots.target, null, 'null empties a slot');
  assert.equal(o.slots.measure, 'Satış', 'an unknown column falls back to the rule');
});

test('stageOrder: known stages in process order, otherwise by frequency', () => {
  const v = (...names) => names.map((value, i) => ({ value, count: 100 - i }));
  assert.deepEqual(stageOrder(v('Kazanıldı', 'Teklif', 'Kaybedildi', 'Potansiyel', 'Müzakere')), ['Potansiyel', 'Teklif', 'Müzakere', 'Kazanıldı']);
  assert.deepEqual(stageOrder(v('Won', 'Lead', 'Proposal', 'Lost')), ['Lead', 'Proposal', 'Won']);
  assert.deepEqual(stageOrder(v('Kırmızı', 'Mavi', 'Yeşil')), ['Kırmızı', 'Mavi', 'Yeşil']);
});

// ---------- Fit rules ----------

test('fit: the sample fits all five templates; Satış Performansı is recommended', async () => {
  const { clean } = await loadCleanSample();
  const ranked = rankTemplates(TEMPLATES, mappingOf(clean));
  assert.equal(TEMPLATES.length, 5);
  assert.ok(ranked.every((x) => x.fit.ok && x.fit.score === 100 && !x.fit.dropped.length));
  assert.deepEqual(ranked.filter((x) => x.recommended).map((x) => x.template.id), ['sales']);
});

test('fit: no date column -> trend template unusable, with the reason', () => {
  const m = mappingOf(plain);
  const fit = evaluateTemplate(templateById('trend'), m);
  assert.equal(fit.ok, false);
  assert.equal(fit.score, 0);
  assert.deepEqual(fit.missing.map((x) => x.slot), ['time']);
  assert.match(fit.reason, /^Tarih kolonu yok\. Trend Odaklı şablonu kullanılamaz\.$/);
});

test('fit: no target -> sales unusable; executive drops nothing it cannot replace', () => {
  const m = mappingOf(plain);
  const sales = evaluateTemplate(templateById('sales'), m);
  assert.equal(sales.ok, false);
  assert.match(sales.reason, /Hedef ölçüsü yok/);
  const ex = evaluateTemplate(templateById('executive'), m);
  assert.ok(ex.ok);
  // KPIs without a date or id have fallbacks; the trend needs a date.
  assert.deepEqual(ex.dropped.map((d) => d.id), ['ex-trend']);
  assert.match(ex.dropped[0].text, /^Tarih kolonu yok; ana trend gösterilmiyor\.$/);
  const ranked = rankTemplates(TEMPLATES, m);
  assert.equal(ranked.find((x) => x.recommended).template.id, 'category', 'every slot of the category template is filled');
});

test('fit: no dimension -> category unusable; operational always usable', () => {
  const t = tbl([C('Tutar', 'decimal', 'measure')], [[1], [2], [3]]);
  const m = mappingOf(t);
  assert.equal(evaluateTemplate(templateById('category'), m).ok, false);
  assert.match(evaluateTemplate(templateById('category'), m).reason, /3–12 farklı değerli bir boyut kolonu yok/);
  assert.ok(evaluateTemplate(templateById('operational'), m).ok);
  const empty = mappingOf(tbl([C('Not', 'text', 'dimension')], [['a']]));
  assert.ok(evaluateTemplate(templateById('operational'), empty).ok, 'even without any measure');
  assert.equal(evaluateTemplate(templateById('executive'), empty).ok, false);
});

test('fit: sales without a stage column drops only the funnel, and says why', async () => {
  const { clean } = await loadCleanSample();
  const m = mapSlots(describeFields(clean), { stage: null });
  const fit = evaluateTemplate(templateById('sales'), m);
  assert.ok(fit.ok);
  assert.deepEqual(fit.dropped.map((d) => d.id), ['sa-funnel']);
  assert.match(fit.dropped[0].text, /^Aşama kolonu yok .*; huni gösterilmiyor\.$/);
  assert.ok(!instantiate(templateById('sales'), m).some((w) => w.type === 'funnel'));
});

// ---------- Instantiation ----------

test('instantiate: slots replaced by columns, titles filled, fallbacks used', async () => {
  const { clean } = await loadCleanSample();
  const m = mappingOf(clean);
  const sales = instantiate(templateById('sales'), m);
  const byId = Object.fromEntries(sales.map((w) => [w.id, w]));
  assert.deepEqual(byId['sa-combo'].fields, { x: 'Tarih', y: ['Ciro (TL)', 'Hedef (TL)'] });
  assert.equal(byId['sa-region'].title, 'Bölge sıralaması', '{x} names the resolved field');
  assert.deepEqual(byId['sa-funnel'].options.order, ['Potansiyel', 'Teklif', 'Müzakere', 'Kazanıldı']);
  assert.ok(!byId['sa-k3b'] && byId['sa-k3'], 'fallback KPI only when its slot is empty');
  for (const w of sales) assert.ok(!JSON.stringify(w).includes('$'), `${w.id}: no slot reference left`);

  const ex = instantiate(templateById('executive'), mappingOf(plain));
  const ids = ex.map((w) => w.id);
  assert.ok(ids.includes('ex-k2') && !ids.includes('ex-k2b'), 'Adet is the second measure');
  assert.ok(ids.includes('ex-k4b') && !ids.includes('ex-k4'), 'no id column: median KPI instead');
  const top = ex.find((w) => w.id === 'ex-top');
  assert.deepEqual(top.fields, { x: 'Kanal', y: ['Tutar', 'Adet'] }, 'optional measures dropped from the list');
  assert.equal(top.title, 'Kanal sıralaması (ilk 10)');
  const op = instantiate(templateById('operational'), mappingOf(plain)).find((w) => w.id === 'op-table');
  assert.deepEqual(op.options.conditional, [{ column: 'Tutar', type: 'bar' }, { type: 'threshold' }], 'rules without a column do nothing');
  assert.deepEqual(instantiate(templateById('sales'), m, { preview: true }).map((w) => w.id), ['sa-k1', 'sa-k2', 'sa-combo', 'sa-region']);
});

test('every template widget prepares in Node with the sample data', async () => {
  const { clean } = await loadCleanSample();
  const m = mappingOf(clean);
  for (const t of TEMPLATES) {
    for (const w of instantiate(t, m)) {
      const mod = chartType(w.type).module;
      const model = mod.prepare(clean, w);
      assert.equal(model.empty, false, `${t.id}/${w.id}`);
      assert.ok(mod.summary(model, w).length > 5, `${t.id}/${w.id}: summary`);
    }
  }
});

// ---------- Dashboard configuration ----------

test('buildDashboard: JSON with schemaVersion, column names only, default filters', async () => {
  const { clean } = await loadCleanSample();
  const m = mappingOf(clean);
  const key = dataKeyOf(clean);
  const d = buildDashboard(templateById('sales'), m, { palette: { id: 'okabe' }, theme: 'oled' }, { dataKey: key });
  assert.equal(d.schemaVersion, DASHBOARD_SCHEMA);
  assert.equal(d.template, 'sales');
  assert.deepEqual(d.palette, { id: 'okabe' });
  assert.equal(d.theme, 'oled');
  assert.deepEqual(d.filters, { date: { preset: 'all' }, dims: [{ column: 'Bölge', values: null }, { column: 'Satış Temsilcisi', values: null }, { column: 'Fırsat Aşaması', values: null }], cross: null });
  const json = JSON.stringify(d);
  assert.deepEqual(JSON.parse(json), d, 'plain JSON');
  assert.ok(!json.includes('Elif Kaya') && !json.includes('41864'), 'no data values in the configuration');
  assert.deepEqual(defaultFilterDims(templateById('executive'), m), ['Bölge', 'Ürün Grubu', 'Satış Temsilcisi']);
});

test('switching templates: date and dimension filters carry over on the same data; the cross filter is lost and warned about', async () => {
  const { clean } = await loadCleanSample();
  const m = mappingOf(clean);
  const key = dataKeyOf(clean);
  let d = buildDashboard(templateById('sales'), m, null, { dataKey: key });
  d = { ...d, filters: toggleCross(setDatePreset(setDimValues(d.filters, 'Bölge', ['Ege']), 'last3'), { column: 'Satış Temsilcisi', value: 'Elif Kaya', source: 'sa-rep' }) };
  assert.deepEqual(customizationsLost(d, 'sales'), [], 'same template: nothing lost');
  assert.deepEqual(customizationsLost(d, 'trend'), ['Grafikten seçtiğin “Elif Kaya” süzmesi']);
  assert.deepEqual(customizationsLost({ ...d, customized: true, filters: { ...d.filters, cross: null } }, 'trend'), ['Widget’larda yaptığın değişiklikler']);
  const next = buildDashboard(templateById('trend'), m, d, { dataKey: key });
  assert.deepEqual(next.filters.date, { preset: 'last3' });
  assert.deepEqual(next.filters.dims[0], { column: 'Bölge', values: ['Ege'] });
  assert.equal(next.filters.cross, null);
  const other = buildDashboard(templateById('trend'), m, d, { dataKey: 'another file' });
  assert.deepEqual(other.filters.date, { preset: 'all' }, 'new data: filters start fresh');
});

// ---------- Filters ----------

const D = (s) => Date.UTC(...s.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))));

test('date presets are anchored to the last date in the data', () => {
  const ext = { min: D('2025-06-01'), max: D('2026-11-30') };
  assert.equal(presetRange('all', ext), null);
  assert.deepEqual(presetRange('thisMonth', ext), { from: '2026-11-01', to: '2026-11-30', label: 'Bu ay (Kasım 2026)' });
  assert.deepEqual(presetRange('last3', ext), { from: '2026-09-01', to: '2026-11-30', label: 'Son 3 ay (Eylül 2026 – Kasım 2026)' });
  assert.deepEqual(presetRange('thisYear', ext), { from: '2026-01-01', to: '2026-11-30', label: 'Bu yıl (2026)' });
  assert.equal(presetRange('last3', { min: 0, max: D('2026-02-10') }).from, '2025-12-01', 'crosses the year boundary');
  assert.deepEqual(presetRange('custom', ext, { from: '2026-01-15', to: '2026-03-01' }), { from: '2026-01-15', to: '2026-03-01', label: '15 Oca 2026 – 1 Mar 2026' });
});

const ft = tbl(
  [C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension'), C('Kanal', 'category', 'dimension'), C('Ciro', 'decimal', 'measure'), C('Aktif', 'boolean', 'dimension')],
  [
    ['2026-09-30', 'Ege', 'Bayi', 10, true],
    ['2026-10-01', 'Ege', 'Mağaza', 20, false],
    ['2026-11-01', 'Marmara', 'Bayi', 30, true],
    ['2026-11-30', 'Marmara', null, 40, null],
    [null, 'İç Anadolu', 'Bayi', 50, true],
    ['2026-08-15', null, 'Mağaza', 60, false],
  ],
);

test('compileFilter: date range (whole last day), dimensions, cross filter, blank values', () => {
  const rows = (filters, o = {}) => filterTable(ft, filters, { timeColumn: 'Tarih', ...o }).rows.map((r) => r[3]);
  assert.equal(compileFilter(ft, emptyFilters(), { timeColumn: 'Tarih' }), null, 'no filter: no test');
  assert.equal(filterTable(ft, emptyFilters()), ft, 'no filter: same table');
  assert.deepEqual(rows({ ...emptyFilters(), date: { preset: 'thisMonth' } }), [30, 40]);
  assert.deepEqual(rows({ ...emptyFilters(), date: { preset: 'last3' } }), [10, 20, 30, 40], 'rows without a date leave a date filter');
  assert.deepEqual(rows({ ...emptyFilters(), dims: [{ column: 'Bölge', values: ['Ege', '(Boş)'] }] }), [10, 20, 60]);
  assert.deepEqual(rows({ ...emptyFilters(), dims: [{ column: 'Bölge', values: [] }] }), [], 'Hiçbiri');
  assert.deepEqual(rows({ ...emptyFilters(), dims: [{ column: 'Aktif', values: ['Evet'] }] }), [10, 30, 50]);
  const both = { date: { preset: 'last3' }, dims: [{ column: 'Kanal', values: ['Bayi'] }, { column: 'Bölge', values: null }], cross: { column: 'Bölge', value: 'Marmara', source: 'w1' } };
  assert.deepEqual(rows(both), [30]);
  assert.deepEqual(rows(both, { skipCross: true }), [10, 30]);
  assert.deepEqual(rows({ ...emptyFilters(), dims: [{ column: 'Yok', values: ['x'] }] }), [10, 20, 30, 40, 50, 60], 'unknown columns are ignored');
  assert.equal(categoryKey(null), '(Boş)');
  assert.equal(categoryKey(false), 'Hayır');
  assert.deepEqual(dateExtent(ft, 'Tarih'), { min: D('2026-08-15'), max: D('2026-11-30') });
});

test('filterForDashboard: the widget that set the cross filter keeps its other categories', () => {
  const f = { date: { preset: 'all' }, dims: [{ column: 'Kanal', values: ['Bayi'] }], cross: { column: 'Bölge', value: 'Ege', source: 'bar1' } };
  const t = filterForDashboard(ft, f, { timeColumn: 'Tarih' });
  assert.equal(t.source, 'bar1');
  assert.deepEqual(t.all.rows.map((r) => r[3]), [10]);
  assert.deepEqual(t.noCross.rows.map((r) => r[3]), [10, 30, 50]);
  const none = filterForDashboard(ft, { ...f, cross: null }, { timeColumn: 'Tarih' });
  assert.equal(none.source, null);
  assert.equal(none.all, none.noCross);
});

test('filter state changes: add / remove dims (max 3), cross toggle, chips and removal', () => {
  let f = emptyFilters();
  f = addDim(f, 'Bölge');
  f = addDim(f, 'Kanal');
  f = addDim(f, 'Bölge');
  assert.deepEqual(f.dims.map((d) => d.column), ['Bölge', 'Kanal'], 'no duplicates');
  f = addDim(addDim(f, 'Aktif'), 'Fazla');
  assert.equal(f.dims.length, MAX_DIM_FILTERS);
  assert.deepEqual(addDim(f, 'Yeni', { replace: 'Kanal' }).dims.map((d) => d.column), ['Bölge', 'Yeni', 'Aktif']);
  f = removeDim(f, 'Aktif');
  f = setDimValues(f, 'Bölge', ['Ege', 'Marmara', 'İç Anadolu']);
  f = setDatePreset(f, 'thisYear');
  f = toggleCross(f, { column: 'Kanal', value: 'Bayi', source: 'w2' });
  const chips = activeChips(f, { extent: dateExtent(ft, 'Tarih') });
  assert.deepEqual(chips.map((c) => c.label), ['Bu yıl (2026)', 'Bölge: Ege, Marmara +1', 'Kanal: Bayi']);
  assert.equal(toggleCross(f, { column: 'Kanal', value: 'Bayi', source: 'w2' }).cross, null, 'same category again clears it');
  assert.equal(toggleCross(f, { column: 'Kanal', value: 'Mağaza', source: 'w2' }).cross.value, 'Mağaza');
  assert.equal(removeChip(f, 'cross').cross, null);
  assert.deepEqual(removeChip(f, 'date').date, { preset: 'all' });
  assert.equal(removeChip(f, 'dim:Bölge').dims[0].values, null);
  const cleared = clearAll(f);
  assert.deepEqual(activeChips(cleared, { extent: dateExtent(ft, 'Tarih') }), []);
  assert.deepEqual(cleared.dims.map((d) => d.column), ['Bölge', 'Kanal'], 'clearing keeps the filter controls');
  assert.deepEqual(dimOptions(ft, 'Bölge').map((o) => `${o.value}:${o.count}`), ['Ege:2', 'Marmara:2', '(Boş):1', 'İç Anadolu:1']);
  assert.deepEqual(filterableColumns(describeFields(ft)), ['Bölge', 'Kanal', 'Aktif']);
});

test('performance: 10.000 rows filter and every sales widget prepares under 200 ms', async () => {
  const { clean } = await loadCleanSample();
  const big = { columns: clean.columns, rows: [...clean.rows, ...clean.rows] };
  assert.equal(big.rows.length, 10000);
  const m = mappingOf(big);
  const widgets = instantiate(templateById('sales'), m);
  const run = (filters) => {
    const t0 = performance.now();
    const tables = filterForDashboard(big, filters, { timeColumn: 'Tarih' });
    for (const w of widgets) chartType(w.type).module.prepare(tables.source === w.id ? tables.noCross : tables.all, w);
    return performance.now() - t0;
  };
  run(emptyFilters()); // warm up
  const f = { date: { preset: 'thisYear' }, dims: [{ column: 'Bölge', values: ['Marmara', 'Ege'] }], cross: { column: 'Kanal', value: 'Bayi', source: 'x' } };
  const ms = Math.min(run(emptyFilters()), run(f));
  assert.ok(ms < 200, `${ms.toFixed(1)} ms`);
});

// ---------- Widget additions ----------

test('pivot compare year: months on x, one series per year', () => {
  const t = tbl([C('Tarih', 'date', 'time'), C('Ciro', 'decimal', 'measure')], [['2025-01-10', 10], ['2025-02-01', 5], ['2026-01-20', 30], ['2026-01-21', 2]]);
  const p = pivot(t, { fields: { x: 'Tarih', y: 'Ciro' }, compare: 'year' });
  assert.deepEqual(p.categories.map((c) => c.label), ['Oca', 'Şub']);
  assert.deepEqual(p.series.map((s) => [s.name, s.values]), [['2025', [10, 5]], ['2026', [32, null]]]);
  assert.equal(p.x.compare, 'year');
});

test('gauge ratio and the insight panel are computed from sums', async () => {
  const t = tbl([C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension'), C('Ciro', 'decimal', 'measure'), C('Hedef', 'decimal', 'measure')],
    [['2026-01-05', 'A', 60, 50], ['2026-08-05', 'A', 30, 50], ['2026-08-28', 'B', 60, 20]]);
  const g = chartType('gauge').module.prepare(t, { type: 'gauge', fields: { y: 'Ciro', target: 'Hedef' }, options: { ratio: true } });
  assert.equal(g.value, 125, '150 / 120 × 100, not the mean of row ratios');
  assert.equal(g.target, 100);
  // The insight panel (step 9) reads its settings from the widget; the
  // analysis itself is tested in analysis.test.js.
  const ins = chartType('insights').module.prepare(t, { type: 'insights', fields: { x: 'Tarih', y: 'Ciro', series: 'Bölge', target: 'Hedef' } });
  assert.deepEqual(ins.config, { measure: 'Ciro', time: 'Tarih', breakdown: 'Bölge', target: 'Hedef', grain: 'auto', aggregation: 'sum' });
  const r = runAnalysis(t, ins.config);
  const target = r.summary.find((x) => x.id === 'summary-target');
  assert.match(target.text, /^Hedef gerçekleşmesi %125 ▲/, '150 / 120 × 100 over the sums');
  assert.equal(chartType('insights').module.prepare({ ...t, rows: [] }, { fields: { y: 'Ciro' } }).empty, true, 'no data, no claims');
});

test('cross-filter helpers: which clicks filter, and dimming the others', () => {
  const t = tbl([C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension')], []);
  assert.equal(selectionKey(t, { type: 'bar', fields: { x: 'Bölge' } }, { name: 'Ege' }), 'Ege');
  assert.equal(selectionKey(t, { type: 'bar', fields: { x: 'Bölge' } }, { name: 'Diğer' }), null, '"Diğer" cannot be filtered');
  assert.equal(selectionKey(t, { type: 'line', fields: { x: 'Tarih' } }, { name: 'Oca 2026' }), null, 'time axis');
  assert.equal(selectionKey(t, { type: 'kpi', fields: { x: 'Bölge' } }, { name: 'Ege' }), null);
  assert.equal(selectionKey(t, { type: 'treemap', fields: { x: 'Bölge' } }, { name: 'Bayi', treePathInfo: [{ name: '' }, { name: 'Ege' }, { name: 'Bayi' }] }), 'Ege');
  const opt = applySelection({ xAxis: { type: 'category', data: ['Ege', 'Marmara'] }, series: [{ type: 'bar', data: [1, 2] }] }, 'Marmara');
  assert.deepEqual(opt.series[0].data, [{ value: 1, itemStyle: { opacity: 0.28 } }, 2]);
  const pie = applySelection({ series: [{ type: 'pie', data: [{ name: 'Ege', value: 1 }, { name: 'Marmara', value: 2 }] }] }, 'Ege');
  assert.deepEqual(pie.series[0].data[1].itemStyle, { opacity: 0.28 });
  assert.deepEqual(pie.series[0].data[0], { name: 'Ege', value: 1 });
});

test('heatmap: cell values are written only when they fit in the cells', async () => {
  const { cellLabelsFit } = await import('../js/charts/heatmap.js');
  // The reported case: 18 months × 3 regions in a ~560 px card -> labels overlapped.
  assert.equal(cellLabelsFit({ columns: 18, rows: 3, width: 560 }), false);
  assert.equal(cellLabelsFit({ columns: 18, rows: 3, width: 1300 }), true);
  assert.equal(cellLabelsFit({ columns: 6, rows: 6, width: 560 }), true);
  assert.equal(cellLabelsFit({ columns: 6, rows: 6, width: 560, narrow: true }), false, 'phones: tooltip only');
  assert.equal(cellLabelsFit({ columns: 12, rows: 15, width: 2000 }), false, 'too many cells');
  assert.equal(cellLabelsFit({ columns: 4, rows: 2, width: 0 }), false, 'unknown width');
});

// ---------- Step 11: data that is not sales ----------

test('isAdditive: readings, scores and "(1-5)" scales are averaged; quantities are summed', async () => {
  const { isAdditive } = await import('../js/templates/mapper.js');
  const f = (name, type = 'decimal') => ({ name, type });
  for (const n of ['Sıcaklık (°C)', 'Nem', 'CO2 (ppm)', 'Memnuniyet', 'Yönetici Desteği (1-5)', 'Tavsiye Puanı (0-10)', 'Kıdem (yıl)', 'Birim Fiyat']) assert.equal(isAdditive(f(n)), false, n);
  for (const n of ['Enerji (kWh)', 'Ciro (TL)', 'Adet', 'Tutar', 'Temsilci Sayısı']) assert.equal(isAdditive(f(n)), true, n);
  assert.equal(isAdditive(f('Oran', 'percent')), false);
});

test('instantiate: a survey (nothing to sum) shows averages; shares count records', () => {
  const t = tbl(
    [C('Departman', 'category', 'dimension'), C('Şehir', 'category', 'dimension'), C('Memnuniyet (1-5)', 'integer', 'measure'), C('Kıdem (yıl)', 'decimal', 'measure')],
    Array.from({ length: 80 }, (_, i) => [['Satış', 'Finans', 'Operasyon', 'Pazarlama'][i % 4], ['İstanbul', 'Ankara', 'İzmir'][i % 3], 1 + (i % 5), (i % 17) + 0.5]),
  );
  const m = mappingOf(t);
  assert.equal(m.slots.measure, 'Memnuniyet (1-5)', 'first measure column when none can be summed');
  assert.deepEqual(m.values.nonAdditive, ['Memnuniyet (1-5)', 'Kıdem (yıl)']);
  const ws = instantiate(templateById('category'), m);
  const kpis = ws.filter((w) => w.type === 'kpi');
  assert.deepEqual(kpis.map((w) => [w.title, w.aggregation]), [['Ortalama Memnuniyet (1-5)', 'avg'], ['Departman sayısı', 'distinct'], ['Medyan Memnuniyet (1-5)', 'median']]);
  for (const w of ws.filter((x) => ['pie', 'donut', 'treemap'].includes(x.type) || x.options?.stack === 'percent')) {
    assert.equal(w.aggregation, 'count', w.id);
    assert.equal(w.fields.y, undefined, w.id);
  }
  const stacked = ws.find((w) => w.id === 'ca-stack');
  assert.equal(stacked.aggregation, 'avg');
  assert.equal(stacked.options?.stack, undefined, 'averages are not stacked');
  assert.ok(ws.filter((w) => w.fields?.y === 'Memnuniyet (1-5)').every((w) => w.aggregation !== 'sum'));
});

test('pivot: counting rows with a series column gives one series per value', () => {
  const t = tbl([C('A', 'category', 'dimension'), C('B', 'category', 'dimension')], [['x', 'p'], ['x', 'q'], ['x', 'q'], ['y', 'p']]);
  const p = pivot(t, { fields: { x: 'A', series: 'B' }, aggregation: 'count' });
  const byName = Object.fromEntries(p.series.map((s) => [s.name, s.values]));
  assert.deepEqual(p.categories.map((c) => c.label), ['x', 'y']);
  assert.deepEqual(byName, { q: [2, 0], p: [1, 1] });
});

test('instantiate: a short time span drops yearly / quarterly charts and fills the row', () => {
  const day = (i) => new Date(Date.UTC(2026, 8, 1) + i * 864e5).toISOString().slice(0, 10);
  const t = tbl(
    [C('Tarih', 'date', 'time'), C('Cihaz', 'category', 'dimension'), C('Enerji (kWh)', 'decimal', 'measure')],
    Array.from({ length: 240 }, (_, i) => [day(i % 60), ['S1', 'S2', 'S3', 'S4'][i % 4], 1 + (i % 7)]),
  );
  const m = mappingOf(t);
  assert.equal(m.values.timeSpanDays, 59);
  const ws = instantiate(templateById('trend'), m);
  const ids = ws.map((w) => w.id);
  assert.ok(!ids.includes('tr-yoy') && !ids.includes('tr-quarter'));
  assert.equal(ws.find((w) => w.id === 'tr-line').grain, 'auto');
  assert.equal(ws.find((w) => w.id === 'tr-k4').aggregation, 'median');
  // Sales sample (18 months) keeps every chart.
  const full = instantiate(templateById('trend'), { ...m, values: { ...m.values, timeSpanDays: 540 } });
  assert.ok(full.some((w) => w.id === 'tr-yoy') && full.some((w) => w.id === 'tr-quarter'));
  // A lone half-width chart grows to the full row.
  const ex = instantiate(templateById('executive'), mappingOf(tbl([C('Grup', 'category', 'dimension'), C('Tutar', 'decimal', 'measure')], Array.from({ length: 30 }, (_, i) => [['a', 'b', 'c', 'd'][i % 4], i]))));
  assert.equal(ex.find((w) => w.id === 'ex-donut').size, 'full');
});
