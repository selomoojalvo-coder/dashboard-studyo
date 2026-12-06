// js/charts/recommend.js: ranked chart types for picked fields, field mapping,
// and adapting a widget to another type (incompatible fields, nearest mapping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendCharts, recommendationText, mappingFor, classify, fieldKind, widgetFromSelection, adaptWidget, defaultAggregation, autoTitle, lowerLabel, widgetFieldNames } from '../js/charts/recommend.js';
import { applyDerived } from '../js/derive/apply.js';
import { chartType } from '../js/charts/registry.js';

const C = (name, type, role) => ({ name, type, role });
function table() {
  const columns = [
    C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension'), C('İl', 'category', 'dimension'), C('Fırsat Aşaması', 'category', 'dimension'),
    C('Ciro', 'currency', 'measure'), C('Hedef', 'currency', 'measure'), C('Adet', 'integer', 'measure'), C('Birim Fiyat', 'currency', 'measure'),
    C('Gerçekleşme %', 'percent', 'measure'), C('Müşteri No', 'id', 'id'),
  ];
  const regions = ['Ege', 'Marmara', 'Akdeniz', 'Karadeniz'];
  const stages = ['Aday', 'Teklif', 'Müzakere', 'Kazanıldı'];
  const rows = [];
  for (let i = 0; i < 200; i++) {
    rows.push([`2026-${String((i % 12) + 1).padStart(2, '0')}-01`, regions[i % 4], `İl ${i % 20}`, stages[i % 4], 100 + i, 120, 1 + (i % 5), 50, 90, `M${i}`]);
  }
  const defs = [
    { id: 'a', kind: 'window', base: 'Ciro', op: 'mom', name: 'Büyüme' },
    { id: 'b', kind: 'window', base: 'Ciro', op: 'share', name: 'Pay' },
    { id: 'c', kind: 'formula', level: 'group', expr: '[Ciro] / [Hedef] * 100', format: 'percent', name: 'Oran' },
  ];
  return applyDerived({ columns, rows }, defs).table;
}
const T = table();
const top = (names) => recommendCharts(names, T)[0];

test('field kinds', () => {
  const k = (n) => fieldKind(T.columns.find((c) => c.name === n));
  assert.equal(k('Tarih'), 'time');
  assert.equal(k('Ciro'), 'measure');
  assert.equal(k('Oran'), 'measure');
  assert.equal(k('Bölge'), 'dimension');
  assert.equal(k('Müşteri No'), 'other');
  const sel = classify(['Ciro', 'Tarih', 'Bölge', 'Yok'], T);
  assert.deepEqual([sel.time, sel.measure, sel.dimension, sel.all.length], [['Tarih'], ['Ciro'], ['Bölge'], 3]);
});

test('ranking rules with reasons', () => {
  assert.equal(recommendationText(top(['Tarih', 'Ciro'])), 'Önerilen: çizgi — zaman serisi');
  assert.equal(top(['Bölge', 'Ciro']).type, 'bar');
  assert.equal(top(['Fırsat Aşaması']).type, 'funnel');
  assert.equal(top(['Adet', 'Ciro']).type, 'scatter');
  assert.equal(top(['Ciro', 'Hedef']).type, 'gauge');
  assert.equal(top(['Ciro']).type, 'kpi');
  assert.equal(top(['Bölge', 'Ürün', 'Ciro'].filter((n) => T.columns.some((c) => c.name === n))).type, 'bar');
  assert.equal(top(['Bölge', 'Fırsat Aşaması', 'Ciro']).type, 'bar'); // two categories -> grouped bar
  assert.equal(top(['Tarih', 'Ciro', 'Adet']).type, 'line');
  assert.ok(recommendCharts(['Tarih', 'Ciro', 'Adet'], T).find((r) => r.type === 'combo').score >= 85);
  assert.equal(top(['Bölge', 'Pay']).type, 'bar');
  assert.ok(recommendCharts(['Bölge', 'Pay'], T).find((r) => r.type === 'donut').score > recommendCharts(['Bölge', 'Ciro'], T).find((r) => r.type === 'donut').score);
  // Pie: few slices fine, many slices discouraged
  assert.ok(recommendCharts(['Bölge', 'Ciro'], T).find((r) => r.type === 'pie').score >= 70);
  assert.ok(recommendCharts(['İl', 'Ciro'], T).find((r) => r.type === 'pie').score < 50);
  // Valid first, every entry has a reason
  const all = recommendCharts(['Tarih', 'Ciro'], T);
  assert.ok(all.every((r) => r.reason));
  const firstInvalid = all.findIndex((r) => !r.valid);
  assert.ok(all.slice(firstInvalid).every((r) => !r.valid));
  assert.match(all.find((r) => r.type === 'scatter').reason, /İki ölçü ister/);
  assert.deepEqual(recommendCharts([], T), []);
});

test('growth measures need a time axis', () => {
  const recs = recommendCharts(['Bölge', 'Büyüme'], T);
  assert.ok(recs.every((r) => !r.valid));
  assert.match(recs[0].reason, /büyüme ölçüsü; tarih ekseni ister/);
  assert.ok(['line', 'bar'].includes(top(['Tarih', 'Büyüme']).type));
  // Calculated measures on a scatter need a category per point
  assert.match(mappingFor('scatter', classify(['Ciro', 'Oran'], T), T).error, /kategori/);
  assert.ok(mappingFor('scatter', classify(['Ciro', 'Oran', 'Bölge'], T), T).fields.detail === 'Bölge');
});

test('mappings per type', () => {
  const m = (type, names) => mappingFor(type, classify(names, T), T);
  assert.deepEqual(m('line', ['Tarih', 'Ciro', 'Bölge']).fields, { x: 'Tarih', y: 'Ciro', series: 'Bölge' });
  assert.deepEqual(m('bar', ['Bölge', 'Ciro', 'Adet']).fields, { x: 'Bölge', y: ['Ciro', 'Adet'] });
  assert.deepEqual(m('combo', ['Tarih', 'Ciro', 'Gerçekleşme %']).fields, { x: 'Tarih', y: ['Ciro', 'Gerçekleşme %'] });
  assert.deepEqual(m('funnel', ['Bölge', 'Fırsat Aşaması']).fields, { x: 'Fırsat Aşaması' });
  assert.deepEqual(m('heatmap', ['Tarih', 'Bölge', 'Ciro']).fields, { x: 'Tarih', series: 'Bölge', y: 'Ciro' });
  assert.deepEqual(m('kpi', ['Tarih', 'Ciro', 'Hedef']).fields, { y: 'Ciro', target: 'Hedef', x: 'Tarih' });
  assert.deepEqual(m('gauge', ['Hedef', 'Ciro']).fields, { y: 'Ciro', target: 'Hedef' });
  assert.deepEqual(m('scatter', ['Adet', 'Ciro', 'Hedef', 'İl']).fields, { x: 'Adet', y: 'Ciro', size: 'Hedef', detail: 'İl' });
  assert.deepEqual(m('table', ['Bölge', 'Ciro', 'Adet']).fields, { x: 'Bölge', y: ['Ciro', 'Adet'] });
  assert.deepEqual(m('table', ['Müşteri No', 'Ciro']).fields, { columns: ['Müşteri No', 'Ciro'] });
  assert.match(m('pie', ['Tarih', 'Ciro']).error, /kategori/);
  assert.match(m('combo', ['Tarih', 'Ciro']).error, /İki ölçü/);
  assert.match(m('heatmap', ['Bölge', 'Ciro']).error, /İki eksen/);
});

test('new widgets from a selection draw without errors', () => {
  for (const [type, names] of [['line', ['Tarih', 'Ciro']], ['bar', ['İl', 'Ciro']], ['pie', ['Bölge', 'Ciro']], ['funnel', ['Fırsat Aşaması']], ['kpi', ['Tarih', 'Ciro', 'Hedef']], ['gauge', ['Ciro', 'Hedef']], ['scatter', ['Adet', 'Ciro', 'Bölge']], ['heatmap', ['Tarih', 'Bölge', 'Ciro']], ['treemap', ['Bölge', 'İl', 'Ciro']], ['waterfall', ['Bölge', 'Ciro']], ['table', ['Bölge', 'Ciro', 'Oran']], ['bar', ['Bölge', 'Oran']], ['line', ['Tarih', 'Büyüme']]]) {
    const { widget, error } = widgetFromSelection(type, names, T, { id: 'x' });
    assert.ok(!error, `${type}: ${error}`);
    const model = chartType(type).module.prepare(T, widget);
    assert.ok(!model.empty, `${type} empty`);
  }
  const bar = widgetFromSelection('bar', ['İl', 'Ciro'], T).widget;
  assert.equal(bar.topN, 10); // 20 cities -> top 10 + Diğer, horizontal
  assert.equal(bar.options.horizontal, true);
  assert.equal(bar.title, 'İl bazında Ciro');
  assert.equal(widgetFromSelection('bar', ['Bölge'], T).widget.aggregation, 'count');
  assert.deepEqual(defaultAggregation(T, ['Ciro', 'Gerçekleşme %', 'Birim Fiyat', 'Oran']), ['sum', 'avg', 'avg', 'sum']);
});

test('changing the chart type: warns about incompatible fields and proposes the nearest mapping', () => {
  const w = { id: 'w1', type: 'line', title: 'T', fields: { x: 'Tarih', y: 'Ciro', series: 'Bölge' }, aggregation: 'sum', size: 'L', options: { smooth: true } };
  let r = adaptWidget(w, 'pie', T);
  assert.ok(r.ok);
  assert.deepEqual(r.widget.fields, { x: 'Bölge', y: 'Ciro' });
  assert.deepEqual(r.dropped, ['Tarih']);
  assert.match(r.notes[0], /“Tarih” pasta türünde kullanılamıyor, çıkarıldı/);
  assert.deepEqual(r.widget.options, {}); // type options reset
  assert.equal(r.widget.id, 'w1');
  // Scatter needs a second measure: one is added from the table
  r = adaptWidget(w, 'scatter', T);
  assert.ok(r.ok);
  assert.equal(r.added.length, 1);
  assert.match(r.notes.at(-1), /en yakın geçerli eşleme/);
  // Funnel prefers the stage column when a category must be added
  r = adaptWidget({ ...w, type: 'kpi', fields: { y: 'Ciro' } }, 'funnel', T);
  assert.ok(r.ok);
  assert.equal(r.widget.fields.x, 'Fırsat Aşaması');
  // Combo from one measure: a second measure is proposed
  r = adaptWidget({ ...w, fields: { x: 'Tarih', y: 'Ciro' } }, 'combo', T);
  assert.ok(r.ok);
  assert.equal([r.widget.fields.y].flat().length, 2);
  // Growth measure to a category chart: the growth measure is dropped as a last resort
  r = adaptWidget({ ...w, fields: { x: 'Tarih', y: 'Büyüme' } }, 'pie', T);
  assert.ok(r.ok, r.error);
  assert.ok(!widgetFieldNames(r.widget).includes('Büyüme'));
  // Same measures keep their aggregation
  r = adaptWidget({ ...w, fields: { x: 'Bölge', y: 'Ciro' }, aggregation: 'avg' }, 'bar', T);
  assert.equal(r.widget.aggregation, 'avg');
  assert.equal(r.notes.length, 0);
});

test('labels and titles', () => {
  assert.equal(lowerLabel('Çizgi'), 'çizgi');
  assert.equal(lowerLabel('KPI kartı'), 'KPI kartı');
  assert.equal(lowerLabel('İçgörü paneli'), 'içgörü paneli');
  assert.equal(autoTitle('line', { x: 'Tarih', y: 'Ciro', series: 'Bölge' }), 'Tarih ve Bölge kırılımında Ciro');
  assert.equal(autoTitle('kpi', { y: 'Ciro' }), 'Ciro');
  assert.equal(autoTitle('bar', { x: 'Bölge' }), 'Bölge bazında Kayıt sayısı');
});
