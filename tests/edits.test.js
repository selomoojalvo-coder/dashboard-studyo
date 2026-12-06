// Dashboard edits (js/templates/edits.js) and undo / redo (js/core/history.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWidget, duplicateWidget, removeWidget, moveWidget, reorderWidgets, updateWidget, setDerived, dropColumn, historyState, restoreState, uniqueWidgetId } from '../js/templates/edits.js';
import { createHistory } from '../js/core/history.js';
import { buildDashboard, customizationsLost, mapSlots, describeFields, dataKeyOf } from '../js/templates/mapper.js';
import { templateById } from '../js/templates/definitions.js';
import { applyDerived } from '../js/derive/apply.js';
import { chartType } from '../js/charts/registry.js';
import { loadCleanSample } from './helpers/sample-clean.js';

const dash = () => ({
  schemaVersion: 1, template: 't', widgets: [{ id: 'a', type: 'bar', title: 'A', fields: { x: 'Bölge', y: 'Ciro' } }, { id: 'b', type: 'kpi', title: 'B', fields: { y: 'Ciro' } }, { id: 'c', type: 'line', title: 'C', fields: { x: 'Tarih', y: 'Sapma' } }],
  filters: { date: { preset: 'all' }, dims: [{ column: 'Sapma Aralığı', values: ['0–1.000'] }], cross: { column: 'Bölge', value: 'Ege', source: 'a' } },
  derived: [], customized: false,
});
const ids = (d) => d.widgets.map((w) => w.id);

test('add, duplicate, remove, move, reorder, update', () => {
  const d0 = dash();
  let d = addWidget(d0, { type: 'pie', title: 'P', fields: { x: 'Bölge' } });
  assert.deepEqual(ids(d), ['a', 'b', 'c', 'pie-1']);
  assert.equal(d.customized, true);
  assert.equal(d0.widgets.length, 3); // the old object is not changed
  assert.deepEqual(ids(addWidget(d0, { id: 'a', type: 'bar' }, { index: 0 })), ['bar-1', 'a', 'b', 'c']); // id clash -> new id
  d = duplicateWidget(d0, 'a');
  assert.deepEqual(ids(d), ['a', 'bar-1', 'b', 'c']);
  assert.equal(d.widgets[1].title, 'A (kopya)');
  assert.notEqual(d.widgets[1].fields, d.widgets[0].fields); // deep copy
  d = removeWidget(d0, 'a');
  assert.deepEqual(ids(d), ['b', 'c']);
  assert.equal(d.filters.cross, null); // its cross filter goes with it
  assert.deepEqual(ids(moveWidget(d0, 'c', 0)), ['c', 'a', 'b']);
  assert.deepEqual(ids(moveWidget(d0, 'a', 99)), ['b', 'c', 'a']);
  assert.equal(moveWidget(d0, 'a', 0), d0);
  assert.deepEqual(ids(reorderWidgets(d0, ['b', 'a'])), ['b', 'a', 'c']);
  assert.equal(reorderWidgets(d0, ['a', 'b', 'c']), d0);
  d = updateWidget(d0, 'a', { type: 'pie', fields: { x: 'İl', y: 'Ciro' } });
  assert.equal(d.widgets[0].id, 'a');
  assert.equal(d.filters.cross, null); // the cross filter was on its old field
  assert.equal(uniqueWidgetId({ widgets: [{ id: 'bar-1' }] }, 'bar-1'), 'bar-2');
});

test('dropping a column removes its widgets and filters', () => {
  const d = dropColumn(dash(), 'Sapma Aralığı');
  assert.deepEqual(d.filters.dims, []);
  const e = dropColumn(dash(), 'Sapma');
  assert.deepEqual(ids(e), ['a', 'b']);
  const f = dropColumn(dash(), 'Bölge');
  assert.deepEqual(ids(f), ['b', 'c']);
  assert.equal(f.filters.cross, null);
});

test('history: undo / redo, limit 20, new edit clears redo', () => {
  const h = createHistory({ limit: 20 });
  let state = 0;
  const edit = (label) => { h.record(state, label); state++; };
  for (let i = 0; i < 25; i++) edit(`e${i}`);
  assert.equal(h.size(), 20);
  assert.equal(h.undoLabel(), 'e24');
  let n = 0;
  while (h.canUndo()) { state = h.undo(state).state; n++; }
  assert.equal(n, 20);
  assert.equal(state, 5); // the 5 oldest edits fell out
  assert.equal(h.redoLabel(), 'e5');
  state = h.redo(state).state;
  assert.equal(state, 6);
  edit('new');
  assert.equal(h.canRedo(), false);
  assert.equal(h.undo(state).label, 'new');
  assert.equal(createHistory().undo(1), null);
});

test('undo restores widgets and derived columns but keeps the filters', () => {
  const h = createHistory();
  let d = dash();
  const commit = (next, label) => { h.record(historyState(d), label); d = next; };
  commit(setDerived(d, [{ id: 'd1', kind: 'formula', expr: '1', name: 'Bir' }]), 'kolon');
  commit(removeWidget(d, 'b'), 'sil');
  d = { ...d, filters: { ...d.filters, date: { preset: 'last3' } } }; // a filter change is not recorded
  const s1 = h.undo(historyState(d));
  d = restoreState(d, s1.state);
  assert.deepEqual(ids(d), ['a', 'b', 'c']);
  assert.equal(d.filters.date.preset, 'last3');
  d = restoreState(d, h.undo(historyState(d)).state);
  assert.deepEqual(d.derived, []);
  assert.equal(d.customized, false);
  d = restoreState(d, h.redo(historyState(d)).state);
  assert.equal(d.derived.length, 1);
  // A cross filter whose widget is gone after a restore is dropped
  const x = restoreState({ ...dash(), filters: { ...dash().filters, cross: { column: 'Bölge', value: 'Ege', source: 'zz' } } }, historyState(dash()));
  assert.equal(x.filters.cross, null);
});

test('template switch keeps derived columns on the same data and warns about edits', async () => {
  const { clean } = await loadCleanSample();
  const mapping = mapSlots(describeFields(clean));
  const key = dataKeyOf(clean);
  const d = buildDashboard(templateById('executive'), mapping, null, { dataKey: key });
  assert.deepEqual(d.derived, []);
  const edited = setDerived(addWidget(d, { type: 'bar', title: 'X', fields: { x: 'Bölge', y: 'Ciro (TL)' } }), [{ id: 'd1', kind: 'datePart', source: 'Tarih', part: 'quarter', name: 'Çeyrek' }]);
  assert.deepEqual(customizationsLost(edited, 'trend'), ['Widget’larda yaptığın değişiklikler']);
  const next = buildDashboard(templateById('trend'), mapping, edited, { dataKey: key });
  assert.equal(next.derived.length, 1);
  assert.equal(next.customized, false);
  assert.deepEqual(buildDashboard(templateById('trend'), mapping, edited, { dataKey: 'other' }).derived, []);
});

test('edited dashboard JSON round trip draws the same widgets', async () => {
  const { clean } = await loadCleanSample();
  const mapping = mapSlots(describeFields(clean));
  let d = buildDashboard(templateById('executive'), mapping, null, { dataKey: dataKeyOf(clean) });
  d = setDerived(d, [
    { id: 'd1', kind: 'formula', level: 'group', expr: '[Ciro (TL)] / [Hedef (TL)] * 100', format: 'percent', name: 'Gerçekleşme Oranı' },
    { id: 'd2', kind: 'datePart', source: 'Tarih', part: 'monthName', name: 'Ay Adı' },
  ]);
  d = addWidget(d, { type: 'bar', title: 'Aylara göre gerçekleşme', fields: { x: 'Ay Adı', y: 'Gerçekleşme Oranı' }, aggregation: 'sum', size: 'M' });
  d = moveWidget(d, d.widgets.at(-1).id, 0);
  const restored = JSON.parse(JSON.stringify(d));
  assert.deepEqual(restored, d); // no data rows, nothing lost in JSON
  const a = applyDerived(clean, d.derived).table;
  const b = applyDerived(clean, restored.derived).table;
  for (let i = 0; i < d.widgets.length; i++) {
    const w = d.widgets[i];
    const ma = chartType(w.type).module.prepare(a, w);
    const mb = chartType(restored.widgets[i].type).module.prepare(b, restored.widgets[i]);
    assert.deepEqual(chartType(w.type).module.data(mb, w), chartType(w.type).module.data(ma, w), w.title);
  }
  assert.equal(restored.widgets[0].title, 'Aylara göre gerçekleşme');
  assert.ok(!JSON.stringify(restored).includes('Marmara')); // no data values in the configuration
});
