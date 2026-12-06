// Waterfall. Categories on x: each value adds to a running total, then a total
// bar. A time column on x: the first period, the change from each period to the
// next, then the last period. Increases and decreases carry ▲/▼ and +/−
// besides their colour.
import { waterfallSteps } from './aggregate.js?v=10.1';
import { describeWaterfall } from './describe.js?v=10.1';
import { baseOption, axisStyle, categoryLabels, gridFor, colorOf, fmtFull, fmtShort, pivotModel, tipRow, escapeHtml } from './common.js?v=10.1';
import { formatSignedValue, formatShort } from '../locale/numbers.js?v=10.1';

export const kind = 'echarts';

export function prepare(tbl, widget) {
  const model = pivotModel(tbl, widget, { fields: { ...widget.fields, series: undefined } });
  const p = model.pivot;
  model.mode = p.x.kind === 'time' ? 'change' : 'contribution';
  const labels = p.categories.map((c) => c.label);
  model.steps = model.empty ? [] : waterfallSteps(labels, p.series[0].values, { mode: model.mode, totalLabel: model.mode === 'change' ? `Son: ${labels.at(-1)}` : 'Toplam' });
  return model;
}

const KIND_TEXT = { base: 'Başlangıç', up: '▲ Artış', down: '▼ Azalış', total: 'Toplam' };

export function data(model) {
  return {
    header: [model.pivot.x.name ?? '', 'Adım', 'Değişim', 'Başlangıç', 'Bitiş'],
    rows: model.steps.map((s) => [s.label, KIND_TEXT[s.kind], s.value, s.start, s.end]),
    formats: [null, null, model.fmt, model.fmt, model.fmt],
  };
}

export const summary = (model) => describeWaterfall(model.steps, model.fmt);

export function option(model, ctx) {
  const ax = axisStyle(ctx);
  const t = ctx.theme;
  const base = [];
  const pos = [];
  const neg = [];
  for (const s of model.steps) {
    const lo = Math.min(s.start, s.end);
    const hi = Math.max(s.start, s.end);
    const color = s.kind === 'up' ? t.up : s.kind === 'down' ? t.dn : colorOf(ctx, 0);
    // Bars are stacked on an invisible base; a step that crosses zero is split
    // into a positive and a negative part (ECharts stacks signs separately).
    if (lo >= 0) {
      base.push(lo);
      pos.push({ value: hi - lo, itemStyle: { color } });
      neg.push(null);
    } else if (hi <= 0) {
      base.push(hi);
      pos.push({ value: lo - hi, itemStyle: { color } });
      neg.push(null);
    } else {
      base.push(0);
      pos.push({ value: hi, itemStyle: { color } });
      neg.push({ value: lo, itemStyle: { color } });
    }
  }
  const steps = model.steps;
  // Bar labels stay short (sign + abbreviated number); the tooltip has the full value.
  const fmtStep = (s) => (s.kind === 'up' || s.kind === 'down' ? `${s.value >= 0 ? '+' : '−'}${formatShort(Math.abs(s.value))}` : formatShort(s.end));
  const b = baseOption(ctx);
  return {
    ...b,
    legend: { show: false },
    grid: gridFor(ctx, {}),
    tooltip: {
      ...b.tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params) => {
        const s = steps[[params].flat()[0].dataIndex];
        const rows = s.kind === 'up' || s.kind === 'down'
          ? tipRow('', KIND_TEXT[s.kind], formatSignedValue(s.value, model.fmt)) + tipRow('', 'Önce', fmtFull(s.start, model.fmt)) + tipRow('', 'Sonra', fmtFull(s.end, model.fmt))
          : tipRow('', KIND_TEXT[s.kind], fmtFull(s.end, model.fmt));
        return `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(s.label)}</div>${rows}`;
      },
    },
    xAxis: { ...ax, type: 'category', data: steps.map((s) => s.label), splitLine: { show: false }, axisLabel: { ...ax.axisLabel, ...categoryLabels(ctx, steps.length, { width: 80 }) } },
    yAxis: { ...ax, type: 'value', scale: false, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, model.fmt) } },
    series: [
      { type: 'bar', name: '​base', stack: 'w', data: base, itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, tooltip: { show: false }, silent: true },
      {
        type: 'bar', name: 'Değişim', stack: 'w', data: pos, barMaxWidth: 40,
        labelLayout: { hideOverlap: true },
        label: { show: steps.length <= 14 && !ctx.narrow, position: 'top', color: t.t2, fontSize: 10, formatter: (d) => fmtStep(steps[d.dataIndex]) },
      },
      { type: 'bar', name: '​neg', stack: 'w', data: neg, barMaxWidth: 40 },
    ],
  };
}
