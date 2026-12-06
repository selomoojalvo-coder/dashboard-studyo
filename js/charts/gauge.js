// Gauge: one value on a scale.
//   widget.options.min / max; target from widget.target or fields.target
//   (aggregated like the value). Without max: target, else a round number above the value.
import { total } from './aggregate.js?v=6.0';
import { describeGauge } from './describe.js?v=6.0';
import { baseOption, fmtFull, fmtShort, formatFor, colorOf } from './common.js?v=6.0';
import { formatValue } from '../locale/numbers.js?v=6.0';

export const kind = 'echarts';

// 8730 -> 10000, 0.84 -> 1, 117 -> 200
export function niceMax(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

export function prepare(tbl, widget) {
  const f = widget.fields ?? {};
  const agg = [widget.aggregation ?? 'sum'].flat()[0];
  const y = [f.y].flat()[0];
  const value = total(tbl, y, agg);
  let target = Number.isFinite(widget.target) ? widget.target : null;
  if (target === null && f.target) target = total(tbl, f.target, agg);
  const fmt = formatFor(tbl, widget, y, { aggregation: agg });
  const min = widget.options?.min ?? 0;
  const max = widget.options?.max ?? (Number.isFinite(target) ? niceMax(Math.max(target, value ?? 0) * 1.05) : fmt.format === 'percent' && value <= 100 ? 100 : niceMax(value));
  return { value, target, min, max, fmt, label: widget.title ?? y, empty: !Number.isFinite(value) };
}

export function data(model) {
  return {
    header: ['Gösterge', 'Değer', 'Min', 'Maks', 'Hedef'],
    rows: [[model.label, model.value, model.min, model.max, model.target]],
    formats: [null, model.fmt, model.fmt, model.fmt, model.fmt],
  };
}

export function summary(model) {
  const text = describeGauge(model.value, model);
  return Number.isFinite(model.target) && model.target ? `${text} Hedef ${fmtFull(model.target, model.fmt)}; gerçekleşme ${formatValue((model.value / model.target) * 100, { format: 'percent' })}.` : text;
}

export function option(model, ctx) {
  const t = ctx.theme;
  const color = colorOf(ctx, 0);
  const base = baseOption(ctx);
  // Track colour, with a thin dark mark where the target sits.
  let segments = [[1, t.track]];
  if (Number.isFinite(model.target) && model.target > model.min && model.target < model.max) {
    const r = (model.target - model.min) / (model.max - model.min);
    segments = [[Math.max(0, r - 0.005), t.track], [Math.min(1, r + 0.005), t.t1], [1, t.track]];
  }
  return {
    ...base,
    tooltip: { show: false },
    series: [{
      type: 'gauge',
      min: model.min,
      max: model.max,
      startAngle: 210,
      endAngle: -30,
      radius: '92%',
      center: ['50%', '58%'],
      splitNumber: 4,
      progress: { show: true, width: 14, itemStyle: { color } },
      axisLine: { lineStyle: { width: 14, color: segments } },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { length: 8, distance: 4, lineStyle: { color: t.axis, width: 1.5 } },
      axisLabel: { color: t.t2, distance: 18, fontSize: 10, formatter: (v) => fmtShort(v, model.fmt) },
      title: { show: Number.isFinite(model.target), offsetCenter: [0, '24%'], color: t.t2, fontSize: 12 },
      detail: { valueAnimation: true, offsetCenter: [0, '-4%'], color: t.t1, fontSize: ctx.narrow ? 20 : 24, fontWeight: 650, formatter: (v) => fmtShort(v, model.fmt) },
      data: [{ value: model.value, name: Number.isFinite(model.target) ? `Hedef: ${fmtShort(model.target, model.fmt)}` : '' }],
    }],
  };
}
