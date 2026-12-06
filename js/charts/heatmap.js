// Heatmap: fields.x (columns, time or category) × fields.series (rows) with a
// measure. Sequential scale; a diverging scale when values cross zero or when
// widget.options.scale === 'diverging'.
import { describePivot } from './describe.js?v=11.1';
import { baseOption, axisStyle, categoryLabels, fmtFull, fmtShort, pivotModel, pivotData, tipRow, escapeHtml } from './common.js?v=11.1';

export const kind = 'echarts';
export const widthSensitive = true; // cell labels depend on the chart width

// Cell values are written inside the cells only when every label fits: a
// short value ("39,8 mn ₺") needs about 52 px at 10 px type. Otherwise the
// value is in the tooltip (tap or hover) and in "Tablo olarak göster".
export const LABEL_MIN_CELL = 52;
export function cellLabelsFit({ columns, rows, width, narrow = false }) {
  if (narrow || !width || rows * columns > 120) return false;
  const plot = width - 130; // y axis labels and margins
  return plot / columns >= LABEL_MIN_CELL;
}

export function prepare(tbl, widget) {
  const model = pivotModel(tbl, widget, { seriesTopN: widget.seriesTopN ?? 15 });
  const all = model.pivot.series.flatMap((s) => s.values).filter(Number.isFinite);
  model.min = all.length ? all.reduce((a, b) => (b < a ? b : a), Infinity) : 0;
  model.max = all.length ? all.reduce((a, b) => (b > a ? b : a), -Infinity) : 0;
  model.diverging = widget.options?.scale === 'diverging' || (model.min < 0 && model.max > 0);
  return model;
}

export const data = pivotData;

export function summary(model) {
  const p = model.pivot;
  if (model.empty) return 'Gösterilecek veri yok.';
  let hi = null;
  let lo = null;
  p.series.forEach((s) => s.values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (!hi || v > hi.v) hi = { v, s: s.name, c: p.categories[i].label };
    if (!lo || v < lo.v) lo = { v, s: s.name, c: p.categories[i].label };
  }));
  const head = describePivot({ ...p, series: [] }, model.fmt).replace('Gösterilecek veri yok.', '');
  return `${head}${p.series.length} satır × ${p.categories.length} kolon. En yüksek hücre: ${hi.s} / ${hi.c} (${fmtFull(hi.v, model.fmt)}); en düşük: ${lo.s} / ${lo.c} (${fmtFull(lo.v, model.fmt)}).`.trim();
}

export function option(model, ctx) {
  const p = model.pivot;
  const ax = axisStyle(ctx);
  const cells = [];
  p.series.forEach((s, yi) => s.values.forEach((v, xi) => cells.push([xi, yi, Number.isFinite(v) ? v : '-'])));
  const bound = Math.max(Math.abs(model.min), Math.abs(model.max));
  const colors = model.diverging ? ctx.palette.diverging : ctx.palette.ramp;
  const showLabels = cellLabelsFit({ columns: p.categories.length, rows: p.series.length, width: ctx.width, narrow: ctx.narrow });
  const base = baseOption(ctx);
  return {
    ...base,
    grid: { left: 8, right: 12, top: 8, bottom: 52, containLabel: true },
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (pt) => `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(p.series[pt.value[1]].name)} · ${escapeHtml(p.categories[pt.value[0]].label)}</div>${tipRow('', 'Değer', pt.value[2] === '-' ? 'veri yok' : fmtFull(pt.value[2], model.fmt))}`,
    },
    xAxis: { ...ax, type: 'category', data: p.categories.map((c) => c.label), splitArea: { show: false }, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, ...(p.x.kind === 'time' ? {} : categoryLabels(ctx, p.categories.length, { width: 80 })) } },
    yAxis: { ...ax, type: 'category', data: p.series.map((s) => s.name), inverse: true, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, width: 100, overflow: 'truncate' } },
    visualMap: {
      type: 'continuous',
      min: model.diverging ? -bound : model.min,
      max: model.diverging ? bound : model.max,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemHeight: ctx.narrow ? 160 : 220,
      itemWidth: 12,
      inRange: { color: colors },
      textStyle: { color: ctx.theme.t2 },
      formatter: (v) => fmtShort(v, model.fmt),
    },
    series: [{
      type: 'heatmap',
      data: cells,
      itemStyle: { borderColor: ctx.theme.surface, borderWidth: 1 },
      label: { show: showLabels, fontSize: 10, formatter: (d) => (d.value[2] === '-' ? '' : fmtShort(d.value[2], model.fmt)) },
      emphasis: { itemStyle: { borderColor: ctx.theme.t1, borderWidth: 1.5 } },
    }],
  };
}
