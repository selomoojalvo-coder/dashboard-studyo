// Funnel: stages of a process (e.g. Fırsat Aşaması) by count or value.
//   widget.options.order: stage names in process order; otherwise largest first
import { pivot } from './aggregate.js?v=11.1';
import { baseOption, colorOf, fmtFull, fmtShort, formatFor, tipRow, escapeHtml } from './common.js?v=11.1';
import { formatValue, formatCount } from '../locale/numbers.js?v=11.1';

export const kind = 'echarts';

export function prepare(tbl, widget) {
  const p = pivot(tbl, { ...widget, fields: { ...widget.fields, series: undefined }, sort: 'value-desc', topN: undefined });
  const s = p.series[0];
  let stages = p.categories.map((c, i) => ({ name: c.label, value: s?.values[i] ?? 0 })).filter((x) => Number.isFinite(x.value) && x.value > 0);
  const order = widget.options?.order;
  if (Array.isArray(order) && order.length) {
    const pos = new Map(order.map((name, i) => [name, i]));
    stages = stages.filter((x) => pos.has(x.name)).sort((a, b) => pos.get(a.name) - pos.get(b.name));
  }
  return { stages, xName: p.x.name, fmt: formatFor(tbl, widget, s?.measure, { aggregation: s?.aggregation }), empty: !stages.length };
}

export function data(model) {
  const first = model.stages[0]?.value;
  return {
    header: [model.xName ?? 'Aşama', 'Değer', 'İlk aşamaya oranı (%)'],
    rows: model.stages.map((s) => [s.name, s.value, first ? (s.value / first) * 100 : null]),
    formats: [null, model.fmt, { format: 'percent' }],
  };
}

export function summary(model) {
  if (model.empty) return 'Gösterilecek veri yok.';
  const first = model.stages[0];
  const last = model.stages.at(-1);
  return `${formatCount(model.stages.length)} aşama. ${first.name}: ${fmtFull(first.value, model.fmt)}; ${last.name}: ${fmtFull(last.value, model.fmt)} (ilk aşamanın ${formatValue((last.value / first.value) * 100, { format: 'percent' })}).`;
}

export function option(model, ctx) {
  const first = model.stages[0]?.value || 1;
  const base = baseOption(ctx);
  return {
    ...base,
    legend: { show: false },
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (pt) => `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(pt.name)}</div>${tipRow('', 'Değer', fmtFull(pt.value, model.fmt))}${tipRow('', 'İlk aşamaya göre', formatValue((pt.value / first) * 100, { format: 'percent' }))}`,
    },
    series: [{
      type: 'funnel',
      sort: 'none', // prepare() already put the stages in order
      left: '8%', right: '8%', top: 8, bottom: 8,
      minSize: '18%',
      gap: 2,
      data: model.stages.map((s, i) => ({ name: s.name, value: s.value, itemStyle: { color: colorOf(ctx, i) } })),
      itemStyle: { borderColor: ctx.theme.surface, borderWidth: 1 },
      label: { position: 'inside', color: '#fff', textBorderColor: 'rgba(0,0,0,.45)', textBorderWidth: 2, formatter: (d) => `${d.name}: ${fmtShort(d.value, model.fmt)}` },
    }],
  };
}
