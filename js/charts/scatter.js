// Scatter: fields.x and fields.y are measures; fields.size scales the dots,
// fields.series colours them. With fields.detail, rows are grouped per value
// of that column first (one dot per group).
import { scatterPoints } from './aggregate.js?v=11.1';
import { describeScatter } from './describe.js?v=11.1';
import { baseOption, axisStyle, gridFor, colorOf, fmtFull, fmtShort, formatFor, tipRow, escapeHtml } from './common.js?v=11.1';
import { compareTR } from '../locale/text.js?v=11.1';
import { formatCount } from '../locale/numbers.js?v=11.1';

export const kind = 'echarts';

// Row-level scatters of large tables draw an even sample: tens of thousands of
// dots are unreadable and slow on a phone. The summary (correlation) still
// uses every point.
export const MAX_DRAWN_POINTS = 4000;
export function samplePoints(points, max = MAX_DRAWN_POINTS) {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out = new Array(max);
  for (let i = 0; i < max; i++) out[i] = points[Math.floor(i * step)];
  return out;
}

export function prepare(tbl, widget) {
  const f = widget.fields ?? {};
  const all = scatterPoints(tbl, widget);
  const points = samplePoints(all);
  const aggs = [widget.aggregation ?? 'sum'].flat();
  const grouped = Boolean(f.detail);
  const fmt = (m, i) => (m ? formatFor(tbl, { ...widget, format: undefined }, m, { aggregation: grouped ? aggs[i] ?? aggs[0] : 'sum' }) : null);
  const groups = [...new Set(points.map((p) => p.series))].sort((a, b) => (a === null ? 1 : b === null ? -1 : compareTR(a, b)));
  return { points, groups, x: f.x, y: [f.y].flat()[0], size: f.size ?? null, detail: f.detail ?? null, series: f.series ?? null, fx: fmt(f.x, 0), fy: fmt([f.y].flat()[0], 1), fz: fmt(f.size, 2), all, sampled: points.length < all.length, empty: !points.length };
}

export function data(model) {
  const header = [...(model.detail ? [model.detail] : []), model.x, model.y, ...(model.size ? [model.size] : []), ...(model.series ? [model.series] : [])];
  return {
    header,
    rows: model.points.map((p) => [...(model.detail ? [p.label] : []), p.x, p.y, ...(model.size ? [p.size] : []), ...(model.series ? [p.series] : [])]),
    formats: [...(model.detail ? [null] : []), model.fx, model.fy, ...(model.size ? [model.fz] : []), ...(model.series ? [null] : [])],
  };
}

export const summary = (model) => {
  const text = describeScatter(model.all ?? model.points, { x: model.x, y: model.y });
  return model.sampled ? `${text} Grafikte ${formatCount(model.points.length)} / ${formatCount(model.all.length)} nokta (eşit aralıklı örneklem) çizildi.` : text;
};

export function option(model, ctx) {
  const ax = axisStyle(ctx);
  const sizes = model.points.map((p) => p.size).filter(Number.isFinite);
  const zMax = sizes.reduce((a, b) => (b > a ? b : a), 0);
  const symbolSize = (p) => (model.size && zMax > 0 && Number.isFinite(p.size) && p.size > 0 ? 8 + 30 * Math.sqrt(p.size / zMax) : ctx.touch ? 10 : 8);
  const large = model.points.length > 2000;
  const legend = model.groups.length > 1;
  const base = baseOption(ctx);
  return {
    ...base,
    legend: legend ? base.legend : { show: false },
    grid: gridFor(ctx, { legend }),
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (pt) => {
        const p = pt.data.p;
        const head = p.label || p.series ? `<div style="font-weight:600;margin-bottom:4px">${escapeHtml([p.label, p.series].filter(Boolean).join(' · '))}</div>` : '';
        return head + tipRow('', model.x, fmtFull(p.x, model.fx)) + tipRow('', model.y, fmtFull(p.y, model.fy)) + (model.size ? tipRow('', model.size, fmtFull(p.size, model.fz)) : '');
      },
    },
    xAxis: { ...ax, type: 'value', name: model.x, nameLocation: 'middle', nameGap: 26, scale: true, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, model.fx) } },
    yAxis: { ...ax, type: 'value', name: model.y, nameLocation: 'end', scale: true, axisLabel: { ...ax.axisLabel, formatter: (v) => fmtShort(v, model.fy) } },
    series: model.groups.map((g, i) => ({
      type: 'scatter',
      name: g ?? 'Değer',
      large,
      symbolSize: large ? 4 : undefined,
      itemStyle: { color: colorOf(ctx, i), opacity: 0.78, borderColor: ctx.theme.surface, borderWidth: large ? 0 : 0.5 },
      data: model.points.filter((p) => p.series === g).map((p) => ({ value: [p.x, p.y], p, symbolSize: large ? undefined : symbolSize(p) })),
    })),
  };
}
