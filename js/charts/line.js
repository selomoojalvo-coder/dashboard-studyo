// Line and area charts: several series, optional moving average, LTTB
// down-sampling for long series.
//   widget.type 'line' | 'area'
//   widget.options.movingAverage: window size (e.g. 3) adds a dashed average line
//   widget.options.smooth, widget.options.stack (area only: true stacks the areas)
import { movingAverage } from './aggregate.js?v=11.1';
import { baseOption, axisStyle, gridFor, axisTooltip, colorOf, fmtFull, fmtShort, pivotModel, pivotData, pivotSummary } from './common.js?v=11.1';
import { formatCount } from '../locale/numbers.js?v=11.1';

export const kind = 'echarts';

export function prepare(tbl, widget) {
  const model = pivotModel(tbl, widget);
  model.area = widget.type === 'area';
  model.smooth = Boolean(widget.options?.smooth);
  model.stack = model.area && Boolean(widget.options?.stack);
  const win = Number(widget.options?.movingAverage);
  model.ma = Number.isInteger(win) && win > 1 && !model.empty
    ? model.pivot.series.slice(0, 3).map((s) => ({ name: `${s.name} · ${formatCount(win)} dönem hareketli ort.`, of: s.name, values: movingAverage(s.values, win), window: win }))
    : [];
  return model;
}

export function data(model) {
  const d = pivotData(model);
  for (const m of model.ma) {
    d.header.push(m.name);
    d.rows.forEach((r, i) => r.push(m.values[i]));
    d.formats.push(model.fmt);
  }
  return d;
}

export function summary(model) {
  const text = pivotSummary(model);
  return model.ma.length ? `${text} Kesikli çizgi: son ${formatCount(model.ma[0].window)} dönemin ortalaması.` : text;
}

export function option(model, ctx) {
  const p = model.pivot;
  const n = p.categories.length;
  const ax = axisStyle(ctx);
  const many = n > 60;
  const series = p.series.map((s, i) => ({
    type: 'line',
    name: s.name,
    data: s.values,
    smooth: model.smooth,
    stack: model.stack ? 'total' : undefined,
    showSymbol: !many,
    symbolSize: 6,
    connectNulls: false,
    sampling: 'lttb', // Largest-Triangle-Three-Buckets keeps peaks when points outnumber pixels
    lineStyle: { width: 2, color: colorOf(ctx, i, s.other) },
    itemStyle: { color: colorOf(ctx, i, s.other) },
    areaStyle: model.area ? { opacity: model.stack ? 0.55 : 0.18 } : undefined,
    emphasis: { focus: p.series.length > 1 ? 'series' : 'none' },
  }));
  model.ma.forEach((m, i) => {
    series.push({
      type: 'line',
      name: m.name,
      data: m.values,
      smooth: true,
      showSymbol: false,
      sampling: 'lttb',
      lineStyle: { width: 1.5, type: 'dashed', color: colorOf(ctx, i, false), opacity: 0.85 },
      itemStyle: { color: colorOf(ctx, i, false) },
      z: 3,
    });
  });
  const legend = series.length > 1;
  return {
    ...baseOption(ctx),
    legend: legend ? baseOption(ctx).legend : { show: false },
    grid: gridFor(ctx, { legend }),
    tooltip: { ...baseOption(ctx).tooltip, ...axisTooltip((pt) => fmtFull(pt.value, model.fmt)), axisPointer: { type: 'line', lineStyle: { color: ctx.theme.axis } } },
    xAxis: { ...ax, type: 'category', boundaryGap: false, data: p.categories.map((c) => c.label), splitLine: { show: false } },
    yAxis: { ...ax, type: 'value', axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, model.fmt) } },
    series,
  };
}
