// Pie and donut. More than 7 slices: the 6 largest + "Diğer" (grey).
// The donut shows the total in its centre. Negative values cannot be a slice:
// they are left out and the summary says so.
import { pivot, OTHER_LABEL } from './aggregate.js?v=10.0';
import { describeShares } from './describe.js?v=10.0';
import { baseOption, colorOf, fmtFull, fmtShort, formatFor, tipRow, escapeHtml } from './common.js?v=10.0';
import { formatValue, formatCount } from '../locale/numbers.js?v=10.0';

export const kind = 'echarts';
export const MAX_SLICES = 7;

export function prepare(tbl, widget) {
  const base = { ...widget, fields: { ...widget.fields, series: undefined }, sort: 'value-desc', topN: undefined };
  let p = pivot(tbl, base);
  if (p.categories.length > MAX_SLICES) p = pivot(tbl, { ...base, topN: MAX_SLICES - 1 });
  const s = p.series[0];
  const slices = [];
  let negatives = 0;
  p.categories.forEach((c, i) => {
    const v = s?.values[i];
    if (!Number.isFinite(v) || v === 0) return;
    if (v < 0) {
      negatives++;
      return;
    }
    slices.push({ name: c.label, value: v, other: Boolean(c.other) });
  });
  const totalValue = slices.reduce((a, x) => a + x.value, 0);
  return { slices, total: totalValue, negatives, fmt: formatFor(tbl, widget, s?.measure, { aggregation: s?.aggregation }), donut: widget.type === 'donut', xName: p.x.name, empty: !slices.length };
}

export function data(model) {
  return {
    header: [model.xName ?? '', 'Değer', 'Pay (%)'],
    rows: model.slices.map((s) => [s.name, s.value, (s.value / model.total) * 100]),
    formats: [null, model.fmt, { format: 'percent' }],
  };
}

export function summary(model) {
  const text = describeShares(model.slices.map((s) => s.name), model.slices.map((s) => s.value), model.fmt);
  return model.negatives ? `${text} ${formatCount(model.negatives)} negatif değer pastada gösterilemez, hesaba katılmadı.` : text;
}

export function option(model, ctx) {
  const share = (v) => formatValue((v / model.total) * 100, { format: 'percent' });
  let n = 0;
  const data = model.slices.map((s) => ({ name: s.name, value: s.value, itemStyle: { color: s.other ? ctx.palette.other : colorOf(ctx, n++) } }));
  const narrow = ctx.narrow;
  const base = baseOption(ctx);
  return {
    ...base,
    legend: { ...base.legend, show: narrow || data.length > 5 },
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (pt) => `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(pt.name)}</div>${tipRow('', 'Değer', fmtFull(pt.value, model.fmt))}${tipRow('', 'Pay', share(pt.value))}`,
    },
    graphic: model.donut
      ? [{
          type: 'group',
          left: 'center',
          top: narrow || data.length > 5 ? '36%' : '41%',
          children: [
            { type: 'text', style: { text: fmtShort(model.total, model.fmt), fill: ctx.theme.t1, font: `650 ${narrow ? 16 : 18}px ${base.textStyle.fontFamily}`, textAlign: 'center' }, left: 'center' },
            { type: 'text', top: narrow ? 22 : 25, style: { text: 'Toplam', fill: ctx.theme.t2, font: `12px ${base.textStyle.fontFamily}`, textAlign: 'center' }, left: 'center' },
          ],
        }]
      : [],
    series: [{
      type: 'pie',
      name: 'Pay',
      radius: model.donut ? ['48%', '72%'] : [0, '72%'],
      center: ['50%', narrow || data.length > 5 ? '44%' : '50%'],
      data,
      avoidLabelOverlap: true,
      itemStyle: { borderColor: ctx.theme.surface, borderWidth: 2 },
      label: narrow ? { show: false } : { color: ctx.theme.t2, formatter: (d) => `${d.name}\n${share(d.value)}`, overflow: 'truncate', width: 110 },
      labelLine: { lineStyle: { color: ctx.theme.axis } },
    }],
  };
}

export { OTHER_LABEL };
