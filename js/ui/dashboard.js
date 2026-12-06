// Step 5: the dashboard. Draws the chosen template's widgets from the clean
// data (plus the calculated columns) under a sticky global filter bar. Date
// and dimension filters and the cross filter (a tap on a category in a chart
// or a table row) update every widget together.
// Step 8: customisation. "Düzenle" shows each card's tools (drag handle,
// up / down, settings, duplicate, delete); "Widget ekle" opens the wizard;
// "Hesaplanan kolonlar" the derived column panel; undo / redo keep the last
// 20 edits (filters are not part of the history).
// Step 9: the insight panel's analyses run in the worker on the filtered
// data (the dashboard table is sent once per data change, then only the
// filters). Anomalies are pinned on matching time charts; "Tabloda göster"
// filters only the table widgets (a temporary chip, not saved).
// Step 10: the data toolbar: new data for the same configuration (append or
// replace, with column matching), CSV export, save / saved dashboards (rules
// only, auto-saved in the browser) and the offline snapshot. Widgets that
// read a column the data no longer has are marked.
import { el } from './dom.js?v=11.0';
import { createWidget } from '../charts/widget.js?v=11.0';
import { createFilterBar } from './filter-bar.js?v=11.0';
import { mountPalettePicker } from './palette-picker.js?v=11.0';
import { loadSortable } from './dnd.js?v=11.0';
import { openWidgetWizard, openWidgetSettings } from './widget-editor.js?v=11.0';
import { openDerivedPanel } from './derived-panel.js?v=11.0';
import { templateById } from '../templates/definitions.js?v=11.0';
import { evaluateTemplate, dataKeyOf, describeFields } from '../templates/mapper.js?v=11.0';
import { filterForDashboard, toggleCross, dateExtent, filterableColumns } from '../templates/filters.js?v=11.0';
import { addWidget, duplicateWidget, removeWidget, moveWidget, reorderWidgets, updateWidget, setDerived, dropColumn, historyState, restoreState } from '../templates/edits.js?v=11.0';
import { applyDerived } from '../derive/apply.js?v=11.0';
import { createHistory } from '../core/history.js?v=11.0';
import { formatCount } from '../locale/numbers.js?v=11.0';
import { workerHost } from '../core/worker-host.js?v=11.0';
import { configFromWidget, TABLE_MISSING } from '../analysis/engine.js?v=11.0';
import { widgetColumns } from '../io/remap.js?v=11.0';
import { openDataFlow } from './data-flow.js?v=11.0';
import { openExportSheet } from './export-sheet.js?v=11.0';
import { openSaveSheet, openSavedList } from './saved-sheets.js?v=11.0';
import { openSnapshotSheet } from './snapshot.js?v=11.0';
import { currentConfig, dashboardName, saved, onAutosave } from './autosave.js?v=11.0';
import { THEMES, currentTheme, setTheme } from './theme.js?v=11.0';
import { debugLog } from '../core/debug.js?v=11.0';

const TAG = '[Dashboard Stüdyosu]';

export function createDashboardView({ store, router }) {
  const root = el('div', { class: 'dash' });
  const cards = new Map(); // widget id -> { w, ctrl, tools }
  let bar = null;
  let builtFor = null; // { template, dataKey, clean }
  let statusEl = null;
  let gridEl = null;
  let liveEl = null;
  let undoBtn = null;
  let redoBtn = null;
  let editBtn = null;
  let editing = false;
  let sortable = null;
  let lastTables = null;
  let filterMemo = null;
  let lastBase = null; // template + data of the last build (history survives leaving the step)
  const history = createHistory({ limit: 20 });
  // The palette picker subscribes to the store, so it is mounted once and reused.
  const pickerHost = el('div');
  let pickerMounted = false;

  // Working table: clean + calculated columns, memoised on both inputs.
  let workCache = { clean: null, derived: null, table: null, results: [] };
  function working() {
    const clean = store.get('clean');
    const derived = getDashboard()?.derived ?? [];
    if (workCache.clean !== clean || workCache.derived !== derived) {
      const { table, results } = applyDerived(clean, derived);
      workCache = { clean, derived, table, results };
      // Row indices of a table focus belong to the old table.
      focus = null;
      marks = null;
      for (const r of results) if (!r.ok) console.warn(`${TAG} Hesaplanan kolon atlandı: ${r.name}: ${r.error}`);
    }
    return workCache.table;
  }
  // ---------- Analyses (step 9) ----------

  let focus = null; // { id, label, set: Set(rows), count }
  let focusTables = new WeakMap(); // filtered table -> focused table
  let marks = null; // anomaly marks of the first insight panel
  let lastResult = null;
  let focusEl = null;
  let focusRowsCtrl = null;
  let tableSent = null; // { clean, derived, key, promise }
  let tableSeq = 0;
  const pendingAnalyses = new Map(); // widget id -> { timer, resolve }

  // Sends the dashboard table (clean data + calculated column definitions)
  // to the worker when it changed; the worker builds the same working table.
  function ensureTable() {
    const clean = store.get('clean');
    const derived = getDashboard()?.derived ?? [];
    if (!tableSent || tableSent.clean !== clean || tableSent.derived !== derived) {
      const key = `a${++tableSeq}`;
      const s = clean.summary ?? null;
      const quality = s ? { rawRows: s.rawRows, cleanRows: s.cleanRows, removedRows: s.removedRows, changedRows: s.changedRows ?? 0, changedCells: s.changedCells ?? 0, convertedCells: s.convertedCells ?? 0, flaggedCells: s.flaggedCells ?? 0 } : null;
      const sent = { clean, derived, key };
      sent.promise = workerHost.request('analysisTable', { key, clean: { columns: clean.columns, rows: clean.rows }, derived, quality })
        .catch((err) => {
          if (tableSent === sent) tableSent = null;
          throw err;
        });
      tableSent = sent;
    }
    return tableSent;
  }

  async function runRemote(w) {
    const d = getDashboard();
    const config = configFromWidget(working(), w);
    const payload = { filters: d.filters, timeColumn: d.slots?.time ?? null, config };
    for (let attempt = 0; ; attempt++) {
      const t = ensureTable();
      try {
        await t.promise;
        const t0 = performance.now();
        const res = await workerHost.request('analyze', { key: t.key, ...payload });
        debugLog(`Analiz (worker): ${res.rows} satır · ${(performance.now() - t0).toFixed(0)} ms`);
        return res;
      } catch (err) {
        // The worker restarted (or got another table): send the table again once.
        if (attempt === 0 && (err.message === TABLE_MISSING || err.message === 'Worker terminated')) {
          tableSent = null;
          continue;
        }
        throw err;
      }
    }
  }

  // ctx.analyze for insight panels: debounced (150 ms) per widget; a newer
  // call settles the older one with null (the panel ignores it).
  function analyze(w) {
    return new Promise((resolve, reject) => {
      const prev = pendingAnalyses.get(w.id);
      if (prev) {
        clearTimeout(prev.timer);
        prev.resolve(null);
      }
      const timer = setTimeout(() => {
        pendingAnalyses.delete(w.id);
        runRemote(w).then((res) => {
          onAnalysis(w, res);
          resolve(res);
        }, reject);
      }, 150);
      pendingAnalyses.set(w.id, { timer, resolve });
    });
  }

  function onAnalysis(w, res) {
    const first = getDashboard()?.widgets.find((x) => x.type === 'insights');
    if (!first || first.id !== w.id) return;
    lastResult = res;
    const next = res.marks?.points?.length ? res.marks : null;
    if (JSON.stringify(next) === JSON.stringify(marks)) return;
    marks = next;
    if (builtFor) applyFilters({ redraw: false });
  }

  const findInsight = (id) => lastResult?.anomaly.find((x) => x.id === id) ?? null;

  // "Tabloda göster": only the table widgets show these rows.
  function setFocus(f) {
    if (!f || !f.rows?.length) focus = null;
    else {
      const rows = working().rows;
      focus = { id: f.id, label: f.label, set: new Set(f.rows.map((i) => rows[i]).filter(Boolean)), count: f.rows.length };
    }
    focusTables = new WeakMap();
    applyFilters({ redraw: false });
    if (focus) {
      announce(`Yalnızca tablolar süzüldü: ${focus.label}, ${formatCount(focus.count)} satır.`);
      const firstTable = [...cards.values()].find((x) => x.w.type === 'table');
      (firstTable?.ctrl.el ?? focusEl)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else announce('Tablo süzmesi kaldırıldı.');
  }

  const onAnomaly = (id) => {
    const x = findInsight(id);
    if (x?.rows?.length) setFocus({ id: x.id, label: x.data?.category ? `${x.data.label} · ${x.data.category}` : x.data?.label ?? 'Anomali', rows: x.rows });
  };

  function focusedTable(base) {
    if (!focusTables.has(base)) focusTables.set(base, { ...base, rows: base.rows.filter((r) => focus.set.has(r)) });
    return focusTables.get(base);
  }

  function renderFocus(tables) {
    if (!focusEl) return;
    focusRowsCtrl?.destroy();
    focusRowsCtrl = null;
    if (!focus) {
      focusEl.hidden = true;
      focusEl.replaceChildren();
      return;
    }
    const shown = focusedTable(tables.all).rows.length;
    const hasTable = getDashboard().widgets.some((w) => w.type === 'table');
    focusEl.hidden = false;
    focusEl.replaceChildren(
      el('div', { class: 'chips', role: 'list', 'aria-label': 'Tablo süzmesi' }, [
        el('span', { role: 'listitem', class: 'chip chip-focus' }, [
          el('button', { type: 'button', class: 'chip-btn', id: 'dash-focus-chip', 'aria-label': `Anomali süzmesini kaldır: ${focus.label}`, onclick: () => setFocus(null) }, [
            el('span', { class: 'chip-kind', text: 'Anomali' }),
            el('span', { class: 'chip-text', text: `${focus.label} · ${formatCount(shown)} satır` }),
            el('span', { class: 'chip-x', 'aria-hidden': 'true', text: '✕' }),
          ]),
        ]),
        el('span', { class: 'muted', text: hasTable ? 'Yalnızca tablolar süzülüyor; diğer grafikler değişmez.' : 'Dashboard’da tablo yok; satırlar aşağıda.' }),
      ]),
    );
    if (!hasTable) {
      const host = el('div', { class: 'wgrid' });
      focusEl.append(host);
      focusRowsCtrl = createWidget(host, { id: 'focus-rows', type: 'table', title: `İlgili satırlar: ${focus.label}`, fields: {}, size: 'full', options: { pageSize: 10 } }, focusedTable(tables.all), {});
    }
  }

  const filterColsCache = new WeakMap();
  function filterColumnsOf(table) {
    if (!filterColsCache.has(table)) filterColsCache.set(table, filterableColumns(describeFields(table)));
    return filterColsCache.get(table);
  }

  function teardown() {
    for (const x of cards.values()) x.ctrl.destroy();
    cards.clear();
    for (const p of pendingAnalyses.values()) { clearTimeout(p.timer); p.resolve(null); }
    pendingAnalyses.clear();
    focusRowsCtrl?.destroy();
    focusRowsCtrl = null;
    focus = null;
    filterMemo = null;
    sortable?.destroy();
    sortable = null;
    bar?.destroy();
    bar = null;
    builtFor = null;
  }

  const getDashboard = () => store.get('dashboard');
  const setFilters = (filters) => store.set('dashboard', { ...getDashboard(), filters });
  const onSelect = (sel) => setFilters(toggleCross(getDashboard().filters, sel));

  // ---------- Edits and history ----------

  function announce(text) {
    if (liveEl) {
      liveEl.textContent = '';
      // A new text node so screen readers repeat identical messages.
      setTimeout(() => { liveEl.textContent = text; }, 30);
    }
  }

  function syncDerived(d) {
    const derived = d?.derived ?? [];
    if (store.get('derived') !== derived) store.set('derived', derived);
  }

  function commit(next, label) {
    const current = getDashboard();
    if (!next || next === current) return;
    history.record(historyState(current), label);
    store.set('dashboard', next);
    syncDerived(next);
    updateHistoryButtons();
    announce(label);
  }

  function undo() {
    const current = getDashboard();
    const step = history.undo(historyState(current));
    if (!step) return;
    const next = restoreState(current, step.state);
    store.set('dashboard', next);
    syncDerived(next);
    updateHistoryButtons();
    announce(`Geri alındı: ${step.label}`);
  }

  function redo() {
    const current = getDashboard();
    const step = history.redo(historyState(current));
    if (!step) return;
    const next = restoreState(current, step.state);
    store.set('dashboard', next);
    syncDerived(next);
    updateHistoryButtons();
    announce(`Yinelendi: ${step.label}`);
  }

  function updateHistoryButtons() {
    if (!undoBtn) return;
    undoBtn.disabled = !history.canUndo();
    redoBtn.disabled = !history.canRedo();
    undoBtn.setAttribute('aria-label', history.canUndo() ? `Geri al: ${history.undoLabel()}` : 'Geri al');
    redoBtn.setAttribute('aria-label', history.canRedo() ? `Yinele: ${history.redoLabel()}` : 'Yinele');
    undoBtn.title = undoBtn.getAttribute('aria-label');
    redoBtn.title = redoBtn.getAttribute('aria-label');
  }

  // Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo (not while typing or in a panel).
  document.addEventListener('keydown', (e) => {
    if (!root.isConnected || !builtFor) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (document.documentElement.classList.contains('sheet-open')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  });

  const titleOf = (w) => w.title || 'Başlıksız widget';

  function openSettings(id) {
    const w = getDashboard().widgets.find((x) => x.id === id);
    if (!w) return;
    openWidgetSettings({
      table: working(),
      previewTable: lastTables?.all ?? working(),
      widget: w,
      onSave: (next) => commit(updateWidget(getDashboard(), id, next), `“${titleOf(next)}” değiştirildi`),
    });
  }

  function move(id, delta) {
    const d = getDashboard();
    const i = d.widgets.findIndex((w) => w.id === id);
    const to = i + delta;
    if (i < 0 || to < 0 || to >= d.widgets.length) return;
    const w = d.widgets[i];
    commit(moveWidget(d, id, to), `“${titleOf(w)}” taşındı`);
    announce(`“${titleOf(w)}” ${to + 1}. sıraya taşındı (toplam ${d.widgets.length}).`);
    // Keep the focus on the same button of the moved card.
    requestAnimationFrame(() => cards.get(id)?.tools.querySelector(delta < 0 ? '.wt-up' : '.wt-down')?.focus());
  }

  function toolsFor(w) {
    const btn = (cls, text, label, fn) => el('button', { type: 'button', class: `btn btn-icon ${cls}`, 'aria-label': label, title: label, text, onclick: fn });
    const tools = el('div', { class: 'wtools', role: 'toolbar' }, [
      // Drag handle for touch and mouse; keyboard users have the arrows.
      el('span', { class: 'wdrag', 'aria-hidden': 'true', title: 'Sürükleyerek taşı', text: '⠿' }),
      btn('wt-up', '▲', 'Yukarı taşı', () => move(tools.dataset.wid, -1)),
      btn('wt-down', '▼', 'Aşağı taşı', () => move(tools.dataset.wid, 1)),
      btn('wt-edit', '⚙', 'Ayarlar', () => openSettings(tools.dataset.wid)),
      btn('wt-copy', '⧉', 'Kopyala', () => {
        const d = getDashboard();
        const src = d.widgets.find((x) => x.id === tools.dataset.wid);
        commit(duplicateWidget(d, tools.dataset.wid), `“${titleOf(src)}” kopyalandı`);
      }),
      btn('wt-del', '🗑', 'Sil', () => {
        const d = getDashboard();
        const src = d.widgets.find((x) => x.id === tools.dataset.wid);
        const i = d.widgets.indexOf(src);
        commit(removeWidget(d, tools.dataset.wid), `“${titleOf(src)}” silindi`);
        announce(`“${titleOf(src)}” silindi. Geri almak için “Geri al” düğmesine bas.`);
        requestAnimationFrame(() => {
          const ids = getDashboard().widgets.map((x) => x.id);
          const nextId = ids[Math.min(i, ids.length - 1)];
          (nextId ? cards.get(nextId)?.tools.querySelector('.wt-edit') : root.querySelector('#dash-add'))?.focus();
        });
      }),
    ]);
    tools.dataset.wid = w.id;
    return tools;
  }

  function labelTools(entry, index, count) {
    const { tools, w } = entry;
    tools.setAttribute('aria-label', `“${titleOf(w)}” düzenleme (${index + 1} / ${count})`);
    tools.querySelector('.wt-up').disabled = index === 0;
    tools.querySelector('.wt-down').disabled = index === count - 1;
  }

  async function setEditing(on) {
    editing = on;
    editBtn.setAttribute('aria-pressed', String(on));
    editBtn.textContent = on ? 'Düzenlemeyi bitir' : 'Düzenle';
    gridEl.classList.toggle('editing', on);
    root.classList.toggle('is-editing', on);
    applyFilters();
    if (on) {
      announce('Düzenleme açık. Her kartta taşıma, ayarlar, kopyala ve sil düğmeleri var. Kartları tutamaçtan sürükleyebilir ya da ok düğmeleriyle taşıyabilirsin.');
      try {
        const Sortable = await loadSortable();
        if (!editing || sortable) return;
        sortable = Sortable.create(gridEl, {
          handle: '.wdrag',
          draggable: '.widget',
          animation: 150,
          forceFallback: true, // the same pointer-based drag on iPad, iPhone and desktop
          fallbackTolerance: 4,
          ghostClass: 'w-ghost',
          chosenClass: 'w-chosen',
          dragClass: 'w-drag',
          onEnd(e) {
            if (e.oldIndex === e.newIndex) return;
            const ids = [...gridEl.querySelectorAll(':scope > .widget')].map((c) => c.dataset.wid);
            const d = getDashboard();
            const moved = d.widgets.find((w) => w.id === e.item.dataset.wid);
            commit(reorderWidgets(d, ids), `“${titleOf(moved ?? {})}” taşındı`);
            announce(`“${titleOf(moved ?? {})}” ${e.newIndex + 1}. sıraya taşındı.`);
          },
        });
      } catch (err) {
        console.warn(`${TAG} SortableJS yüklenemedi; sıralama ok düğmeleriyle yapılabilir.`, err);
      }
    } else {
      sortable?.destroy();
      sortable = null;
      announce('Düzenleme kapandı.');
    }
  }

  // ---------- Drawing ----------

  // Filters every widget's table and redraws. Measured: the target is
  // < 200 ms for 10.000 rows (filtering + preparing every widget).
  const tableFor = (tables, w) => {
    const base = tables.source === w.id ? tables.noCross : tables.all;
    return focus && w.type === 'table' ? focusedTable(base) : base;
  };
  const changeWidget = (id) => (next) => commit(updateWidget(getDashboard(), id, next), `“${titleOf(next)}” ayarları değiştirildi`);
  const optsFor = (tables, w, d) => {
    const o = { onSelect: editing ? null : onSelect, selection: tables.source === w.id ? d.filters.cross.value : null };
    if (w.type === 'insights') {
      o.analyze = analyze;
      o.changeWidget = changeWidget(w.id);
      o.focusRows = setFocus;
      o.focusId = focus?.id ?? null;
    } else {
      o.anomalies = marks;
      o.onAnomaly = editing ? null : onAnomaly;
    }
    return o;
  };

  // Brings the cards in line with d.widgets: new ones are created, removed
  // ones destroyed, changed ones updated, and the DOM order follows the list.
  function reconcile(d, tables, redraw) {
    const ids = new Set(d.widgets.map((w) => w.id));
    for (const [id, entry] of cards) {
      if (!ids.has(id)) {
        entry.ctrl.destroy();
        cards.delete(id);
      }
    }
    d.widgets.forEach((w, i) => {
      let entry = cards.get(w.id);
      if (!entry) {
        const opts = optsFor(tables, w, d);
        const ctrl = createWidget(gridEl, w, tableFor(tables, w), opts);
        ctrl.el.dataset.wid = w.id;
        entry = { w, ctrl, tools: toolsFor(w), opts };
        ctrl.el.prepend(entry.tools);
        cards.set(w.id, entry);
      } else {
        const tbl = tableFor(tables, w);
        const opts = optsFor(tables, w, d);
        const prev = entry.opts ?? {};
        if (redraw || entry.w !== w || entry.tbl !== tbl || entry.sel !== opts.selection || entry.editing !== editing || prev.anomalies !== opts.anomalies || prev.focusId !== opts.focusId) {
          entry.w = w;
          entry.ctrl.update(w, tbl, opts);
        }
        entry.opts = opts;
      }
      markMissing(entry, w);
      entry.tbl = tableFor(tables, w);
      entry.sel = entry.opts.selection;
      entry.editing = editing;
      labelTools(entry, i, d.widgets.length);
      // appendChild moves an existing node: the DOM follows the list order.
      if (gridEl.children[i] !== entry.ctrl.el) gridEl.insertBefore(entry.ctrl.el, gridEl.children[i] ?? null);
    });
    const empty = gridEl.querySelector('.dash-nowidgets');
    if (!d.widgets.length && !empty) {
      gridEl.append(el('div', { class: 'card dash-nowidgets' }, [
        el('p', { text: 'Dashboard’da widget kalmadı.' }),
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Widget ekle', onclick: openWizard }),
      ]));
    } else if (d.widgets.length && empty) empty.remove();
  }

  // A widget that reads a column the current data does not have (new data
  // without that column): a note on the card says which and what to do.
  function markMissing(entry, w) {
    const names = new Set(working().columns.map((c) => c.name));
    const miss = widgetColumns(w).filter((c) => !names.has(c));
    const key = miss.join('|');
    if (entry.missingKey === key) return;
    entry.missingKey = key;
    entry.ctrl.el.querySelector(':scope > .wmissing')?.remove();
    entry.ctrl.el.classList.toggle('has-missing', miss.length > 0);
    if (!miss.length) return;
    const note = el('p', { class: 'wmissing', role: 'note' }, [
      el('span', { 'aria-hidden': 'true', text: '⚠ ' }),
      el('strong', { text: `Eksik kolon: ${miss.join(', ')}. ` }),
      'Yeni veride bu kolon yok. ',
      el('button', { type: 'button', class: 'btn-link', text: 'Ayarlar’dan başka kolon seç', onclick: () => openSettings(w.id) }),
    ]);
    entry.ctrl.el.querySelector(':scope > .whead')?.after(note);
  }

  function applyFilters({ redraw = true } = {}) {
    const d = getDashboard();
    const clean = store.get('clean');
    if (!d || !clean || !bar) return;
    const table = working();
    const t0 = performance.now();
    // Same table and filters -> same filtered tables (unchanged widgets are not redrawn).
    const key = { table, filters: d.filters, time: d.slots?.time ?? null };
    const tables = filterMemo && filterMemo.table === key.table && filterMemo.filters === key.filters && filterMemo.time === key.time
      ? filterMemo.tables
      : filterForDashboard(table, d.filters, { timeColumn: key.time });
    filterMemo = { ...key, tables };
    lastTables = tables;
    const t1 = performance.now();
    reconcile(d, tables, redraw);
    renderFocus(tables);
    const t2 = performance.now();
    const shown = tables.all.rows.length;
    statusEl.textContent = shown === clean.rows.length ? `${formatCount(shown)} satırın tamamı gösteriliyor.` : `${formatCount(shown)} / ${formatCount(clean.rows.length)} satır gösteriliyor.`;
    debugLog(`Filtre: ${shown}/${clean.rows.length} satır · süzme ${(t1 - t0).toFixed(1)} ms · widget hazırlama ${(t2 - t1).toFixed(1)} ms`);
    countEl.textContent = `${formatCount(clean.rows.length)} satır temiz veri · ${formatCount(d.widgets.length)} widget${d.derived?.length ? ` · ${formatCount(d.derived.length)} hesaplanan kolon` : ''}`;
    bar.render({
      table,
      filters: d.filters,
      timeColumn: d.slots?.time ?? null,
      extent: d.slots?.time ? dateExtent(table, d.slots.time) : null,
      columns: filterColumnsOf(table),
    });
  }

  function emptyState(text) {
    teardown();
    root.replaceChildren(el('div', { class: 'dash-empty' }, [
      el('p', { text }),
      el('button', { type: 'button', class: 'btn btn-primary', text: 'Şablon seç', onclick: () => router.go(3) }),
    ]));
  }

  function openWizard() {
    openWidgetWizard({
      table: working(),
      previewTable: lastTables?.all ?? working(),
      onSave: (w) => {
        const next = addWidget(getDashboard(), w);
        commit(next, `“${titleOf(w)}” eklendi`);
        const added = next.widgets.at(-1);
        requestAnimationFrame(() => {
          const card = cards.get(added.id)?.ctrl.el;
          card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          card?.querySelector('h3')?.setAttribute('tabindex', '-1');
          card?.querySelector('h3')?.focus({ preventScroll: true });
        });
      },
    });
  }

  function openDerived() {
    openDerivedPanel({
      clean: store.get('clean'),
      getDashboard,
      commit: (derived, label, { drop = [] } = {}) => {
        let next = setDerived(getDashboard(), derived);
        for (const name of drop) next = dropColumn(next, name);
        commit(next, label);
      },
    });
  }

  let countEl = null;
  let titleEl = null;
  let subEl = null;

  function themeField() {
    const sel = el('select', { id: 'dash-theme' }, THEMES.map((t) => el('option', { value: t.id, text: t.label })));
    sel.value = currentTheme();
    sel.addEventListener('change', () => setTheme(sel.value));
    const sync = (e) => {
      if (!sel.isConnected) document.removeEventListener('themechange', sync);
      else if (sel.value !== e.detail.theme) sel.value = e.detail.theme;
    };
    document.addEventListener('themechange', sync);
    return el('div', { class: 'field dash-theme' }, [el('label', { for: sel.id, text: 'Tema' }), sel]);
  }

  // ---------- Data tools (step 10) ----------

  const derivedNames = () => new Set((getDashboard()?.derived ?? []).map((x) => x.name));

  function exportContext() {
    const d = getDashboard();
    const table = working();
    return {
      name: dashboardName(d),
      dashboard: d,
      raw: store.get('raw'),
      clean: store.get('clean'),
      working: table,
      filtered: lastTables?.all ?? table,
      derivedNames: derivedNames(),
      extent: d.slots?.time ? dateExtent(table, d.slots.time) : null,
    };
  }

  // Insights for the CSV: the first insight panel's last result, or one
  // computed now on the filtered data with the template's main slots.
  async function insightsForExport() {
    if (lastResult) return lastResult;
    const d = getDashboard();
    const s = d.slots ?? {};
    return runRemote({ id: 'export-insights', type: 'insights', fields: { y: s.measure ?? null, x: s.time ?? null, series: s.primary ?? null, target: s.target ?? null } });
  }

  function openRefresh() {
    openDataFlow({ store, router, kind: 'refresh', config: currentConfig(store), id: getDashboard().id ?? null, name: getDashboard().name ?? null });
  }

  function openExport() {
    openExportSheet({ ...exportContext(), insights: insightsForExport });
  }

  function openSnapshot() {
    const d = getDashboard();
    const entries = d.widgets.map((w) => cards.get(w.id)).filter(Boolean).map((x) => ({ w: x.w, ctrl: x.ctrl }));
    openSnapshotSheet({ ...exportContext(), entries });
  }

  function build() {
    const d = getDashboard();
    const clean = store.get('clean');
    if (!clean) return emptyState('Önce veriyi yükleyip temizle.');
    if (!d?.template || d.dataKey !== dataKeyOf(clean)) return emptyState('Bu veri için henüz şablon seçilmedi.');
    const prev = builtFor ?? lastBase;
    const sameBase = prev && prev.template === d.template && prev.dataKey === d.dataKey;
    teardown();
    if (!sameBase) history.clear();
    syncDerived(d);
    const template = templateById(d.template);
    const fit = template ? evaluateTemplate(template, { slots: d.slots, values: d.slotValues ?? {} }) : null;

    bar = createFilterBar({ onChange: setFilters });
    statusEl = el('p', { class: 'dash-status', role: 'status', 'aria-live': 'polite' });
    liveEl = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'assertive' });
    focusEl = el('div', { class: 'dash-focus', hidden: true });
    gridEl = el('div', { class: `wgrid dash-grid${editing ? ' editing' : ''}` });
    countEl = el('p', { class: 'hint' });
    editBtn = el('button', { type: 'button', class: 'btn', id: 'dash-edit', 'aria-pressed': 'false', text: 'Düzenle', onclick: () => setEditing(!editing) });
    undoBtn = el('button', { type: 'button', class: 'btn', id: 'dash-undo', disabled: true, onclick: undo }, [el('span', { 'aria-hidden': 'true', text: '↶' }), el('span', { class: 'btn-text', text: 'Geri al' })]);
    redoBtn = el('button', { type: 'button', class: 'btn', id: 'dash-redo', disabled: true, onclick: redo }, [el('span', { 'aria-hidden': 'true', text: '↷' }), el('span', { class: 'btn-text', text: 'Yinele' })]);
    titleEl = el('h3', { id: 'dash-name', text: dashboardName(d) });
    subEl = el('p', { class: 'hint dash-sub', text: d.name && template ? `Şablon: ${template.name}` : '' });
    const dataBtn = (id, icon, text, fn) => el('button', { type: 'button', class: 'btn', id, onclick: fn }, [el('span', { class: 'dt-ico', 'aria-hidden': 'true', text: icon }), el('span', { class: 'btn-text', text })]);
    root.replaceChildren(...[
      el('div', { class: 'dash-head' }, [
        el('div', { class: 'dash-title' }, [
          titleEl,
          subEl,
          countEl,
        ]),
        el('div', { class: 'dash-actions' }, [
          el('button', { type: 'button', class: 'btn', id: 'dash-change', text: 'Şablonu değiştir', onclick: () => router.go(3) }),
        ]),
      ]),
      el('div', { class: 'dash-tools dash-data', role: 'toolbar', 'aria-label': 'Veri, dışa aktarma ve kayıt' }, [
        dataBtn('dash-refresh', '⟳', 'Yeni veri yükle', openRefresh),
        dataBtn('dash-csv', '⤓', 'CSV indir', openExport),
        dataBtn('dash-save', '✓', 'Dashboard’u kaydet', () => openSaveSheet({ store, router })),
        dataBtn('dash-saved', '☰', `Kayıtlı dashboard’lar (${saved.list().length})`, () => openSavedList({ store, router })),
        dataBtn('dash-snapshot', '⎙', 'Çevrimdışı anlık görüntü', openSnapshot),
      ]),
      el('div', { class: 'dash-tools', role: 'toolbar', 'aria-label': 'Dashboard düzenleme' }, [
        editBtn,
        el('button', { type: 'button', class: 'btn', id: 'dash-add', onclick: openWizard }, [el('span', { 'aria-hidden': 'true', text: '+' }), 'Widget ekle']),
        el('button', { type: 'button', class: 'btn', id: 'dash-derived', onclick: openDerived }, [el('span', { class: 'fx', 'aria-hidden': 'true', text: 'ƒ' }), 'Hesaplanan kolonlar']),
        el('span', { class: 'dash-tools-sep', 'aria-hidden': 'true' }),
        undoBtn,
        redoBtn,
      ]),
      liveEl,
      bar.el,
      statusEl,
      focusEl,
      fit?.dropped.length
        ? el('details', { class: 'tpl-notes-box' }, [
          el('summary', { text: `${formatCount(fit.dropped.length)} widget verinde karşılığı olmadığı için gösterilmiyor` }),
          el('ul', { class: 'tpl-notes' }, fit.dropped.map((x) => el('li', { text: x.text }))),
        ])
        : null,
      gridEl,
      el('details', { class: 'card dash-look' }, [
        el('summary', { text: 'Renk paleti ve tema' }),
        themeField(),
        el('p', { class: 'hint', text: 'Okabe-Ito renk körlüğüne uygundur. Palet ve tema dashboard’la birlikte kaydedilir.' }),
        pickerHost,
      ]),
    ].filter(Boolean));
    if (!pickerMounted) {
      mountPalettePicker(pickerHost, store);
      pickerMounted = true;
    }
    builtFor = { template: d.template, dataKey: d.dataKey, clean };
    updateHistoryButtons();
    if (editing) setEditing(true);
    else applyFilters({ redraw: false });
  }

  function show() {
    const d = getDashboard();
    const clean = store.get('clean');
    if (builtFor && builtFor.template === d?.template && builtFor.dataKey === d?.dataKey && builtFor.clean === clean && root.isConnected) applyFilters();
    else build();
  }

  // The saved count on the toolbar follows the automatic save.
  onAutosave(() => {
    const b = root.querySelector('#dash-saved .btn-text');
    if (b) b.textContent = `Kayıtlı dashboard’lar (${saved.list().length})`;
  });

  store.subscribe('dashboard', (d) => {
    if (!root.isConnected && !builtFor) return;
    if (router.steps[router.current()].id !== 'dashboard') return;
    if (!builtFor || builtFor.template !== d?.template || builtFor.dataKey !== d?.dataKey || builtFor.clean !== store.get('clean')) build();
    else {
      if (titleEl) {
        titleEl.textContent = dashboardName(d);
        subEl.textContent = d.name && templateById(d.template) ? `Şablon: ${templateById(d.template).name}` : '';
        const savedBtn = root.querySelector('#dash-saved .btn-text');
        if (savedBtn) savedBtn.textContent = `Kayıtlı dashboard’lar (${saved.list().length})`;
      }
      applyFilters({ redraw: false });
    }
  });

  return {
    el: root,
    show,
    hide() {
      if (editing) {
        editing = false;
        sortable?.destroy();
        sortable = null;
      }
      // Keep the base so returning to the dashboard keeps the history.
      lastBase = builtFor ?? lastBase;
      teardown();
      filterMemo = null;
    },
  };
}
