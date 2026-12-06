// Widget card: draws one widget configuration into a card.
//
// Widget contract (dashboard JSON):
//   { id, type, title, fields: { x, y, series, size }, aggregation, sort, topN,
//     format ('number' | 'currency' | 'percent'), size ('S' | 'M' | 'L' | 'full'),
//     options: { per-type switches, see registry.CHART_TYPES } }
// The widget aggregates the table itself and shows values in tr-TR.
//
// Every card has: a title and a one-line hint saying what is computed, a menu
// (CSV, PNG, "Tablo olarak göster"), a text summary for screen readers, an
// empty state, resizing with its container, tap-to-open tooltips.

import { chartType, chartContext, loadECharts, registerLive, unregisterLive } from './registry.js?v=6.0';
import { aggregationLabel } from './aggregate.js?v=6.0';
import { toCSV } from '../io/exporter.js?v=6.0';
import { lowerTR } from '../locale/text.js?v=6.0';
import { formatValue } from '../locale/numbers.js?v=6.0';
import { el } from '../ui/dom.js?v=6.0';

let menuSeq = 0;

// File name from a title: "Bölgelere göre ciro" -> "bolgelere-gore-ciro".
export function slugTR(text) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  return lowerTR(text).replace(/[çğıöşüâîû]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'grafik';
}

// Numbers in CSV with a decimal comma (Turkish Excel, ';' delimiter); full precision.
function csvValue(v) {
  // Rounded to 6 decimals so float noise (53037755.91000005) does not reach the file.
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number.parseFloat(v.toFixed(6))).replace('.', ',') : '';
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  return v ?? '';
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function hintText(widget) {
  if (widget.hint) return widget.hint;
  const f = widget.fields ?? {};
  const ys = [f.y].flat().filter(Boolean);
  const aggs = [widget.aggregation ?? 'sum'].flat();
  const measure = ys.length ? ys.map((y, i) => `${y} (${lowerTR(aggregationLabel(aggs[i] ?? aggs[0]))})`).join(' + ') : 'Satır sayısı';
  if (widget.type === 'scatter') return [`${f.x} × ${ys[0]}`, f.detail && `${f.detail} başına`, f.size && `boyut: ${f.size}`].filter(Boolean).join(' · ');
  return [measure, f.x && `${f.x} kırılımında`, f.series && `${f.series} serileri`, widget.topN && `ilk ${widget.topN} + Diğer`].filter(Boolean).join(' · ');
}

function dataTable(d, caption) {
  return el('table', {}, [
    el('caption', { class: 'visually-hidden', text: caption }),
    el('thead', {}, [el('tr', {}, d.header.map((h, i) => el('th', { scope: 'col', class: d.formats?.[i] ? 'num' : '', text: h ?? '' })))]),
    el('tbody', {}, d.rows.slice(0, 500).map((r) => el('tr', {}, r.map((v, i) => {
      const f = d.formats?.[i];
      const text = v === null || v === undefined ? '–' : typeof v === 'number' && f ? formatFull(v, f) : String(v);
      return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: f ? 'num' : '', text });
    })))),
  ]);
}

const formatFull = (v, f) => formatValue(v, { ...f, short: false });

// container: element the card is appended to. table: { columns, rows }.
// Returns { el, refresh(), update(widget, table), destroy() }.
export function createWidget(container, widget, table) {
  let w = widget;
  let tbl = table;
  let type = chartType(w.type);
  let model = null;
  let chart = null;
  let lastData = null;
  const titleId = `w-${w.id}-title`;
  const menuId = `w-${w.id}-menu-${++menuSeq}`;

  const titleEl = el('h3', { id: titleId });
  const hintEl = el('p', { class: 'hint' });
  const body = el('div', { class: 'wbody' });
  const summaryEl = el('p', { class: 'wsummary' });
  const tableHost = el('div', { class: 'tw' });
  const details = el('details', { class: 'wdata' }, [el('summary', { text: 'Tablo olarak göster' }), summaryEl, tableHost]);

  const menuBtn = el('button', { type: 'button', class: 'wmenu-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': menuId, 'aria-label': 'Grafik menüsü', text: '⋯' });
  const csvBtn = el('button', { type: 'button', role: 'menuitem', text: 'Verisini CSV indir' });
  const pngBtn = el('button', { type: 'button', role: 'menuitem', text: 'PNG indir' });
  const tableBtn = el('button', { type: 'button', role: 'menuitem', text: 'Tablo olarak göster' });
  const menu = el('div', { class: 'wmenu', id: menuId, role: 'menu', hidden: true }, [csvBtn, pngBtn, tableBtn]);

  const card = el('section', { class: 'card widget', 'aria-labelledby': titleId }, [
    el('div', { class: 'whead' }, [titleEl, menuBtn, menu]),
    hintEl,
    body,
    details,
  ]);
  container.append(card);

  // ----- Menu -----
  const items = () => [...menu.querySelectorAll('button:not([hidden])')];
  function openMenu(open) {
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      items()[0]?.focus();
      document.addEventListener('pointerdown', outside, true);
    } else document.removeEventListener('pointerdown', outside, true);
  }
  function outside(e) {
    if (!menu.contains(e.target) && e.target !== menuBtn) openMenu(false);
  }
  menuBtn.addEventListener('click', () => openMenu(menu.hidden));
  menu.addEventListener('keydown', (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      openMenu(false);
      menuBtn.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === 'Tab') openMenu(false);
  });
  csvBtn.addEventListener('click', () => {
    openMenu(false);
    if (!lastData) return;
    const rows = [lastData.header, ...lastData.rows].map((r) => r.map(csvValue));
    download(`${slugTR(w.title ?? w.id)}.csv`, new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }));
  });
  pngBtn.addEventListener('click', () => {
    openMenu(false);
    if (!chart) return;
    const bg = getComputedStyle(card).backgroundColor;
    const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: bg });
    fetch(url).then((r) => r.blob()).then((b) => download(`${slugTR(w.title ?? w.id)}.png`, b));
  });
  tableBtn.addEventListener('click', () => {
    openMenu(false);
    details.open = !details.open;
    if (details.open) details.querySelector('summary').focus();
  });
  details.addEventListener('toggle', () => {
    tableBtn.textContent = details.open ? 'Tabloyu gizle' : 'Tablo olarak göster';
  });

  // ----- Resize -----
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => chart?.resize()) : null;

  function setSize() {
    card.className = `card widget w-${w.size ?? 'M'} wt-${w.type}`;
  }

  function showEmpty(text) {
    disposeChart();
    body.replaceChildren(el('div', { class: 'wempty', role: 'status' }, [el('span', { 'aria-hidden': 'true', text: '∅' }), el('p', { text })]));
  }

  function disposeChart() {
    if (chart) {
      ro?.disconnect();
      chart.dispose();
      chart = null;
    }
  }

  async function draw() {
    titleEl.textContent = w.title ?? '';
    hintEl.textContent = hintText(w);
    setSize();
    try {
      model = type.module.prepare(tbl, w);
    } catch (err) {
      model = null;
      lastData = null;
      showEmpty(`Bu widget çizilemedi: ${err.message}`);
      summaryEl.textContent = err.message;
      tableHost.replaceChildren();
      csvBtn.hidden = true;
      pngBtn.hidden = true;
      return;
    }
    const summary = type.module.summary(model, w);
    summaryEl.textContent = summary;
    lastData = model.empty ? null : type.module.data(model, w);
    tableHost.replaceChildren(...(lastData ? [dataTable(lastData, `${w.title ?? ''}: veriler`)] : []));
    details.hidden = !lastData;
    csvBtn.hidden = !lastData;
    pngBtn.hidden = type.module.kind !== 'echarts' || model.empty;
    tableBtn.hidden = !lastData;
    if (model.empty) {
      showEmpty('Gösterilecek veri yok. Filtreleri veya alan seçimlerini değiştirmeyi dene.');
      return;
    }
    const ctx = chartContext();
    if (type.module.kind === 'html') {
      disposeChart();
      type.module.render(body, model, ctx, w);
      return;
    }
    let host = body.querySelector('.chart');
    if (!host) {
      host = el('div', { class: 'chart', role: 'img' });
      body.replaceChildren(host);
    }
    host.setAttribute('aria-label', `${w.title ?? ''}. ${summary}`);
    const echarts = await loadECharts();
    if (!chart || chart.isDisposed?.()) {
      chart = echarts.init(host, null, { renderer: 'canvas' });
      ro?.observe(host);
    }
    chart.setOption(type.module.option(model, ctx, w), { notMerge: true });
  }

  const ctrl = {
    el: card,
    get model() {
      return model;
    },
    get chart() {
      return chart;
    },
    refresh: () => draw().catch((err) => {
      console.error('[widget]', w.id, err);
      showEmpty(`Grafik yüklenemedi: ${err.message}`);
    }),
    update(nextWidget = w, nextTable = tbl) {
      if (nextWidget.type !== w.type) disposeChart();
      w = nextWidget;
      tbl = nextTable;
      type = chartType(w.type);
      return ctrl.refresh();
    },
    destroy() {
      unregisterLive(ctrl);
      disposeChart();
      card.remove();
    },
  };
  registerLive(ctrl);
  ctrl.refresh();
  return ctrl;
}
