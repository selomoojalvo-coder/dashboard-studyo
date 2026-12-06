// Bar chart: vertical or horizontal; grouped, stacked or 100% stacked.
//   widget.options.horizontal: true -> categories on the vertical axis
//   widget.options.stack: 'group' (default) | 'stack' | 'percent'
import { percentStack } from './aggregate.js?v=10.0';
import { baseOption, axisStyle, categoryLabels, gridFor, axisTooltip, colorOf, fmtFull, fmtShort, pivotModel, pivotData, pivotSummary } from './common.js?v=10.0';

export const kind = 'echarts';

export function prepare(tbl, widget) {
  const model = pivotModel(tbl, widget);
  model.stack = widget.options?.stack ?? 'group';
  model.horizontal = Boolean(widget.options?.horizontal);
  if (model.stack === 'percent' && !model.empty) model.shares = percentStack(model.pivot.series);
  return model;
}

export const data = pivotData;
export const summary = pivotSummary;

export function option(model, ctx) {
  const p = model.pivot;
  const percent = model.stack === 'percent';
  const stacked = model.stack !== 'group';
  const single = p.series.length === 1;
  const valueFmt = percent ? { format: 'percent' } : model.fmt;
  const labels = p.categories.map((c) => c.label);
  const ax = axisStyle(ctx);

  const series = p.series.map((s, i) => {
    const values = percent ? model.shares[i].values : s.values;
    return {
      type: 'bar',
      name: s.name,
      stack: stacked ? 'total' : undefined,
      barMaxWidth: 44,
      itemStyle: { color: colorOf(ctx, i, s.other), borderRadius: stacked ? 0 : model.horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0] },
      emphasis: { focus: single ? 'none' : 'series' },
      // One series: "Diğer" bar in grey.
      data: values.map((v, k) => (single && p.categories[k].other ? { value: v, itemStyle: { color: ctx.palette.other } } : v)),
      label: single && model.horizontal && labels.length <= 15 ? { show: true, position: 'right', color: ctx.theme.t2, formatter: (d) => fmtShort(d.value, valueFmt) } : undefined,
    };
  });

  const catAxis = { ...ax, type: 'category', data: labels, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, ...(p.x.kind === 'time' ? {} : categoryLabels(ctx, labels.length, { horizontal: model.horizontal, width: model.horizontal ? 110 : 90 })) } };
  const valAxis = { ...ax, type: 'value', max: percent ? 100 : undefined, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, valueFmt) } };
  if (model.horizontal) catAxis.inverse = true; // first (largest) category on top

  return {
    ...baseOption(ctx),
    legend: single ? { show: false } : baseOption(ctx).legend,
    grid: gridFor(ctx, { legend: !single, right: single && model.horizontal ? 56 : 16 }),
    tooltip: {
      ...baseOption(ctx).tooltip,
      ...axisTooltip((pt) => {
        const s = p.series[pt.seriesIndex];
        const raw = s.values[pt.dataIndex];
        return percent ? `${fmtFull(pt.value, valueFmt)} · ${fmtFull(raw, model.fmt)}` : fmtFull(raw, model.fmt);
      }),
    },
    xAxis: model.horizontal ? valAxis : catAxis,
    yAxis: model.horizontal ? catAxis : valAxis,
    series,
  };
}
