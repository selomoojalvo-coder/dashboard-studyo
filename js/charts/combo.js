// Combo chart: bars on the left axis, a line on the right axis
// (e.g. ciro + gerçekleşme %).
//   widget.fields.y: [barMeasure, lineMeasure]
//   widget.aggregation / widget.format: one value or [bar, line]
import { pivot } from './aggregate.js?v=10.0';
import { describePivot } from './describe.js?v=10.0';
import { baseOption, axisStyle, gridFor, axisTooltip, colorOf, fmtFull, fmtShort, formatFor } from './common.js?v=10.0';

export const kind = 'echarts';

export function prepare(tbl, widget) {
  const y = [widget.fields?.y].flat().slice(0, 2);
  if (y.length < 2) throw new Error('Combo grafik iki ölçü ister (bar ve çizgi).');
  const p = pivot(tbl, { ...widget, fields: { ...widget.fields, y, series: undefined } });
  const fmts = p.series.map((s, i) => formatFor(tbl, widget, s.measure, { index: i, aggregation: s.aggregation }));
  const empty = !p.categories.length || p.series.every((s) => s.values.every((v) => v === null));
  return { pivot: p, fmts, empty };
}

export function data(model) {
  const p = model.pivot;
  return {
    header: [p.x.name ?? '', ...p.series.map((s) => s.name)],
    rows: p.categories.map((c, i) => [c.label, ...p.series.map((s) => s.values[i])]),
    formats: [null, ...model.fmts],
  };
}

export function summary(model) {
  const p = model.pivot;
  return p.series.map((s, i) => describePivot({ ...p, series: [s] }, model.fmts[i])).join(' ');
}

export function option(model, ctx) {
  const p = model.pivot;
  const ax = axisStyle(ctx);
  const [barS, lineS] = p.series;
  const [barF, lineF] = model.fmts;
  return {
    ...baseOption(ctx),
    grid: { ...gridFor(ctx, { legend: true }), top: 30 },
    tooltip: { ...baseOption(ctx).tooltip, ...axisTooltip((pt) => fmtFull(pt.value, model.fmts[pt.seriesIndex])) },
    xAxis: { ...ax, type: 'category', data: p.categories.map((c) => c.label), splitLine: { show: false } },
    yAxis: [
      { ...ax, type: 'value', name: barS.name, nameTextStyle: { color: ctx.theme.t2, align: 'left' }, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, barF) } },
      { ...ax, type: 'value', name: lineS.name, nameTextStyle: { color: ctx.theme.t2, align: 'right' }, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, lineF) } },
    ],
    series: [
      { type: 'bar', name: barS.name, data: barS.values, yAxisIndex: 0, barMaxWidth: 40, itemStyle: { color: colorOf(ctx, 0), borderRadius: [3, 3, 0, 0] } },
      { type: 'line', name: lineS.name, data: lineS.values, yAxisIndex: 1, symbolSize: 6, lineStyle: { width: 2.5, color: colorOf(ctx, 1) }, itemStyle: { color: colorOf(ctx, 1) }, z: 3 },
    ],
  };
}
