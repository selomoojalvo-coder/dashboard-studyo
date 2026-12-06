// Shared helpers for chart type modules: formats, theme colours and ECharts
// option pieces. DOM layer (reads CSS variables); no ECharts import.

import { formatValue } from '../locale/numbers.js?v=10.0';
import { requireColumn, pivot, isTimeColumn, OTHER_LABEL } from './aggregate.js?v=10.0';
import { describePivot } from './describe.js?v=10.0';

// ---------- Formats ----------

// Format of a measure: the widget's own setting, else the column type
// (currency / percent), else a plain number. Counts are always numbers.
export function formatFor(tbl, widget, measure, { index = 0, aggregation } = {}) {
  const formats = [widget.format].flat();
  const agg = aggregation ?? [widget.aggregation ?? 'sum'].flat()[index] ?? 'sum';
  const col = measure ? tbl.columns[requireColumn(tbl, measure)] : null;
  let format = formats[index] ?? formats[0];
  if (agg === 'count' || agg === 'distinct') format = 'number';
  if (!format) format = col?.type === 'currency' ? 'currency' : col?.type === 'percent' ? 'percent' : 'number';
  return { format, currency: widget.currency ?? col?.currency ?? 'TRY' };
}

export const fmtFull = (v, o) => formatValue(v, { ...o, short: false });
export const fmtShort = (v, o) => formatValue(v, { ...o, short: true });

// ---------- Theme bridge ----------

const VARS = ['bg', 'surface', 'raise', 'line', 'grid', 'axis', 't1', 't2', 't3', 'title', 'accent', 'up', 'dn', 'tipBg', 'tipT', 'track'];

export function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const out = { id: document.documentElement.dataset.theme || 'light' };
  for (const v of VARS) out[v] = cs.getPropertyValue(`--${v}`).trim() || '#000000';
  return out;
}

// Shared ECharts pieces built from the context.
export function baseOption(ctx) {
  const t = ctx.theme;
  return {
    color: ctx.palette.cat,
    backgroundColor: 'transparent',
    animationDuration: 400,
    textStyle: { fontFamily: getComputedStyle(document.body).fontFamily, color: t.t2, fontSize: ctx.touch ? 12 : 11 },
    // Tooltips open on tap as well as hover; confine keeps them inside the card on phones.
    tooltip: {
      confine: true,
      triggerOn: 'mousemove|click',
      backgroundColor: t.tipBg,
      borderWidth: 0,
      textStyle: { color: t.tipT, fontSize: 12 },
      extraCssText: 'box-shadow:none;border-radius:6px;max-width:280px;white-space:normal;',
    },
    legend: { type: 'scroll', bottom: 0, textStyle: { color: t.t2 }, pageTextStyle: { color: t.t2 }, pageIconColor: t.accent, pageIconInactiveColor: t.axis, itemWidth: 12, itemHeight: 10 },
  };
}

export function axisStyle(ctx) {
  const t = ctx.theme;
  return {
    axisLine: { lineStyle: { color: t.axis } },
    axisTick: { show: false },
    axisLabel: { color: t.t2, hideOverlap: true },
    splitLine: { lineStyle: { color: t.grid } },
    nameTextStyle: { color: t.t2 },
  };
}

// Category axis labels: every label while they fit (up to 12), truncated;
// slanted on narrow screens or with many categories.
export function categoryLabels(ctx, count, { width = 90, horizontal = false } = {}) {
  if (horizontal) return { interval: 0, width, overflow: 'truncate' };
  const all = count <= 12;
  return { interval: all ? 0 : 'auto', hideOverlap: !all, width, overflow: 'truncate', rotate: all && (count > 6 || (ctx.narrow && count > 3)) ? 30 : 0 };
}

// Plot area with room for labels; the legend sits at the bottom when shown.
export function gridFor(ctx, { legend = false, right = 16, left = 8 } = {}) {
  return { left, right, top: 16, bottom: legend ? 40 : 8, containLabel: true };
}

// Tooltip rows: coloured marker, series name, full tr-TR value.
export function tipRow(marker, name, value) {
  return `<div style="display:flex;gap:8px;justify-content:space-between"><span>${marker}${escapeHtml(name)}</span><b style="font-variant-numeric:tabular-nums">${escapeHtml(value)}</b></div>`;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}


// ---------- Pivot-based charts ----------


const allEmpty = (p) => !p.categories.length || p.series.every((s) => s.values.every((v) => v === null || v === undefined));

// Model shared by bar, line, area, heatmap and waterfall.
export function pivotModel(tbl, widget, overrides = {}) {
  const w = { ...widget, ...overrides };
  const p = pivot(tbl, w);
  const s0 = p.series[0];
  const fmt = formatFor(tbl, w, s0?.measure, { aggregation: s0?.aggregation });
  return { pivot: p, fmt, empty: allEmpty(p) };
}

export function pivotData(model) {
  const p = model.pivot;
  return {
    header: [p.x.name ?? '', ...p.series.map((s) => s.name)],
    rows: p.categories.map((c, i) => [c.label, ...p.series.map((s) => s.values[i])]),
    formats: [null, ...p.series.map(() => model.fmt)],
  };
}

export const pivotSummary = (model) => describePivot(model.pivot, model.fmt);

// Colour of a series; "Diğer" is grey.
export const colorOf = (ctx, i, other) => (other ? ctx.palette.other : ctx.palette.cat[i % ctx.palette.cat.length]);

// Axis-trigger tooltip with full tr-TR values (one row per series).
export function axisTooltip(fmtOf) {
  return {
    trigger: 'axis',
    axisPointer: { type: 'shadow' },
    formatter(params) {
      const list = [params].flat();
      if (!list.length) return '';
      const head = `<div style="margin-bottom:4px;font-weight:600">${escapeHtml(list[0].axisValueLabel ?? list[0].name)}</div>`;
      return head + list.filter((p) => !p.seriesName?.startsWith('​')).map((p) => tipRow(p.marker, p.seriesName, fmtOf(p))).join('');
    },
  };
}

// ---------- Cross filter ----------

// Chart types where a tap on a category can filter the other widgets.
const SELECTABLE = new Set(['bar', 'line', 'area', 'combo', 'pie', 'donut', 'funnel', 'treemap']);

// The category key a chart click stands for, or null when the click cannot
// filter (time axis, "Diğer", a chart type without categories).
//   params: the ECharts click event (name, treePathInfo)
export function selectionKey(tbl, widget, params) {
  const x = widget?.fields?.x;
  if (!x || !SELECTABLE.has(widget.type) || widget.compare) return null;
  const col = tbl.columns.find((c) => c.name === x);
  if (!col || isTimeColumn(col)) return null;
  const name = widget.type === 'treemap' ? params?.treePathInfo?.[1]?.name ?? params?.name : params?.name;
  if (name === undefined || name === null || name === '' || name === OTHER_LABEL) return null;
  return String(name);
}

export const isSelectable = (tbl, widget) => selectionKey(tbl, widget, { name: '_', treePathInfo: [null, { name: '_' }] }) !== null;

// Dims every data item except the selected category (the widget that set the
// cross filter keeps its other categories so the pick can be changed).
export function applySelection(option, key, dim = 0.28) {
  if (key === null || key === undefined || !option?.series) return option;
  const fade = (d) => (d !== null && typeof d === 'object' && !Array.isArray(d) ? { ...d, itemStyle: { ...(d.itemStyle ?? {}), opacity: dim } } : { value: d, itemStyle: { opacity: dim } });
  const axes = [option.xAxis, option.yAxis].flat().filter(Boolean);
  const cat = axes.find((a) => a.type === 'category' && Array.isArray(a.data));
  const idx = cat ? cat.data.findIndex((d) => String(d !== null && typeof d === 'object' ? d.value : d) === key) : -1;
  const series = [option.series].flat().map((s) => {
    if (!Array.isArray(s.data)) return s;
    const named = s.data.some((d) => d !== null && typeof d === 'object' && !Array.isArray(d) && 'name' in d);
    if (named) return { ...s, data: s.data.map((d) => (d?.name === key ? d : fade(d))) };
    if (idx >= 0) return { ...s, data: s.data.map((d, i) => (i === idx ? d : fade(d))) };
    return s;
  });
  return { ...option, series };
}

// ---------- Anomaly marks (step 9) ----------

// Pins on the periods the insight panel found anomalous. A chart gets them
// when it shows the analysed measure over the same time column and grain:
// overall anomalies on the measure series, category anomalies on the series
// of that category (when the chart's series column is the analysed breakdown).
// Stacked series are left alone (the pin would not sit on the drawn value).
// marks: { time, grain, measure, breakdown, points: [{ id, label, category, direction }] }
export function applyAnomalyMarks(option, pv, widget, marks, ctx) {
  if (!marks?.points?.length || pv?.x?.kind !== 'time' || pv.x.compare) return option;
  const f = widget.fields ?? {};
  if (f.x !== marks.time || pv.x.grain !== marks.grain) return option;
  const ys = [f.y].flat().filter(Boolean);
  const bySeriesCol = Boolean(f.series) && f.series === marks.breakdown && ys[0] === marks.measure;
  if (!bySeriesCol && (f.series || !ys.includes(marks.measure))) return option;
  const labels = pv.categories.map((c) => c.label);
  const yAxis = [option.yAxis].flat()[0];
  const horizontal = yAxis?.type === 'category';
  const series = [option.series].flat().map((s) => {
    if (!s || s.stack) return s;
    const ps = pv.series.find((p) => p.name === s.name);
    if (!ps) return s;
    const pts = marks.points.filter((p) => (bySeriesCol ? p.category === ps.name : p.category === null && ps.measure === marks.measure));
    const data = pts.map((p) => {
      const i = labels.indexOf(p.label);
      const v = i >= 0 ? ps.values[i] : null;
      if (v === null || v === undefined) return null;
      return { coord: horizontal ? [v, i] : [i, v], value: p.direction === 'up' ? '▲' : '▼', name: `Anomali: ${p.label}`, anomalyId: p.id };
    }).filter(Boolean);
    if (!data.length) return s;
    return {
      ...s,
      markPoint: {
        symbol: 'pin',
        symbolSize: 30,
        label: { formatter: (p) => p.data.value, color: '#fff', fontSize: 10 },
        itemStyle: { color: ctx.theme.dn },
        data,
      },
    };
  });
  return { ...option, series: Array.isArray(option.series) ? series : series[0] };
}
