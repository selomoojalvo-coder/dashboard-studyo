// Step 5: the dashboard. Draws the chosen template's widgets from the clean
// data under a sticky global filter bar. Date and dimension filters and the
// cross filter (a tap on a category in a chart or a table row) update every
// widget together. Customisation (adding / editing widgets) comes in step 8.
import { el } from './dom.js?v=7.1';
import { createWidget } from '../charts/widget.js?v=7.1';
import { createFilterBar } from './filter-bar.js?v=7.1';
import { mountPalettePicker } from './palette-picker.js?v=7.1';
import { templateById } from '../templates/definitions.js?v=7.1';
import { evaluateTemplate, dataKeyOf } from '../templates/mapper.js?v=7.1';
import { filterForDashboard, toggleCross, dateExtent, filterableColumns } from '../templates/filters.js?v=7.1';
import { analyzeTemplates } from './templates.js?v=7.1';
import { formatCount } from '../locale/numbers.js?v=7.1';

const TAG = '[Dashboard Stüdyosu]';

export function createDashboardView({ store, router }) {
  const root = el('div', { class: 'dash' });
  let widgets = []; // [{ w, ctrl }]
  let bar = null;
  let builtFor = null; // { dashboard widgets array, clean table }
  let statusEl = null;
  let gridEl = null;
  // The palette picker subscribes to the store, so it is mounted once and reused.
  const pickerHost = el('div');
  let pickerMounted = false;

  function teardown() {
    for (const x of widgets) x.ctrl.destroy();
    widgets = [];
    bar?.destroy();
    bar = null;
    builtFor = null;
  }

  const getDashboard = () => store.get('dashboard');
  const setFilters = (filters) => store.set('dashboard', { ...getDashboard(), filters });
  const onSelect = (sel) => setFilters(toggleCross(getDashboard().filters, sel));

  // Filters every widget's table and redraws. Measured: the target is
  // < 200 ms for 10.000 rows (filtering + preparing every widget).
  const tableFor = (tables, id) => (tables.source === id ? tables.noCross : tables.all);
  const optsFor = (tables, id, d) => ({ onSelect, selection: tables.source === id ? d.filters.cross.value : null });

  function applyFilters({ redraw = true } = {}) {
    const d = getDashboard();
    const clean = store.get('clean');
    if (!d || !clean || !bar) return;
    const t0 = performance.now();
    const tables = filterForDashboard(clean, d.filters, { timeColumn: d.slots?.time ?? null });
    const t1 = performance.now();
    if (redraw) for (const x of widgets) x.ctrl.update(x.w, tableFor(tables, x.w.id), optsFor(tables, x.w.id, d));
    else for (const w of d.widgets) widgets.push({ w, ctrl: createWidget(gridEl, w, tableFor(tables, w.id), optsFor(tables, w.id, d)) });
    const t2 = performance.now();
    const shown = tables.all.rows.length;
    statusEl.textContent = shown === clean.rows.length ? `${formatCount(shown)} satırın tamamı gösteriliyor.` : `${formatCount(shown)} / ${formatCount(clean.rows.length)} satır gösteriliyor.`;
    console.info(`${TAG} Filtre: ${shown}/${clean.rows.length} satır · süzme ${(t1 - t0).toFixed(1)} ms · widget hazırlama ${(t2 - t1).toFixed(1)} ms`);
    bar.render({
      table: clean,
      filters: d.filters,
      timeColumn: d.slots?.time ?? null,
      extent: d.slots?.time ? dateExtent(clean, d.slots.time) : null,
      columns: filterableColumns(analyzeTemplates(clean).fields),
    });
  }

  function emptyState(text) {
    teardown();
    root.replaceChildren(el('div', { class: 'dash-empty' }, [
      el('p', { text }),
      el('button', { type: 'button', class: 'btn btn-primary', text: 'Şablon seç', onclick: () => router.go(3) }),
    ]));
  }

  function build() {
    const d = getDashboard();
    const clean = store.get('clean');
    if (!clean) return emptyState('Önce veriyi yükleyip temizle.');
    if (!d?.widgets?.length || d.dataKey !== dataKeyOf(clean)) return emptyState('Bu veri için henüz şablon seçilmedi.');
    teardown();
    const template = templateById(d.template);
    const fit = template ? evaluateTemplate(template, { slots: d.slots, values: d.slotValues ?? {} }) : null;

    bar = createFilterBar({ onChange: setFilters });
    statusEl = el('p', { class: 'dash-status', role: 'status', 'aria-live': 'polite' });
    gridEl = el('div', { class: 'wgrid dash-grid' });
    root.replaceChildren(...[
      el('div', { class: 'dash-head' }, [
        el('div', { class: 'dash-title' }, [
          el('h3', { text: template?.name ?? 'Dashboard' }),
          el('p', { class: 'hint', text: `${formatCount(clean.rows.length)} satır temiz veri · ${formatCount(d.widgets.length)} widget` }),
        ]),
        el('div', { class: 'dash-actions' }, [
          el('button', { type: 'button', class: 'btn', id: 'dash-change', text: 'Şablonu değiştir', onclick: () => router.go(3) }),
        ]),
      ]),
      bar.el,
      statusEl,
      fit?.dropped.length
        ? el('details', { class: 'tpl-notes-box' }, [
          el('summary', { text: `${formatCount(fit.dropped.length)} widget verinde karşılığı olmadığı için gösterilmiyor` }),
          el('ul', { class: 'tpl-notes' }, fit.dropped.map((x) => el('li', { text: x.text }))),
        ])
        : null,
      gridEl,
      el('details', { class: 'card dash-look' }, [
        el('summary', { text: 'Renk paleti' }),
        el('p', { class: 'hint', text: 'Okabe-Ito renk körlüğüne uygundur. Tema üstteki menüden değişir.' }),
        pickerHost,
      ]),
    ].filter(Boolean));
    if (!pickerMounted) {
      mountPalettePicker(pickerHost, store);
      pickerMounted = true;
    }
    builtFor = { widgets: d.widgets, clean };
    applyFilters({ redraw: false });
  }

  function show() {
    const d = getDashboard();
    const clean = store.get('clean');
    if (builtFor && builtFor.widgets === d?.widgets && builtFor.clean === clean && root.isConnected) applyFilters();
    else build();
  }

  store.subscribe('dashboard', (d, { previous }) => {
    if (!root.isConnected && !builtFor) return;
    if (router.steps[router.current()].id !== 'dashboard') return;
    if (!builtFor || d?.widgets !== builtFor.widgets) build();
    else if (d.filters !== previous?.filters) applyFilters();
  });

  return {
    el: root,
    show,
    hide: teardown,
  };
}
