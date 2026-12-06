// Treemap: area by value; fields.x is the first level, fields.series the
// optional second level. Up to 12 first-level groups, the rest in "Diğer".
import { pivot } from './aggregate.js?v=11.0';
import { describeShares } from './describe.js?v=11.0';
import { baseOption, colorOf, fmtFull, fmtShort, formatFor, tipRow, escapeHtml } from './common.js?v=11.0';
import { formatValue } from '../locale/numbers.js?v=11.0';

export const kind = 'echarts';
const TOP = 12;

export function prepare(tbl, widget) {
  const p = pivot(tbl, { ...widget, sort: 'value-desc', topN: widget.topN ?? TOP });
  const nodes = p.categories.map((c, i) => {
    const children = p.series
      .map((s) => ({ name: s.name, value: s.values[i] }))
      .filter((x) => Number.isFinite(x.value) && x.value > 0)
      .sort((a, b) => b.value - a.value);
    const value = children.reduce((a, x) => a + x.value, 0);
    return { name: c.label, value, other: Boolean(c.other), children: widget.fields?.series ? children : undefined };
  }).filter((n) => n.value > 0);
  const s0 = p.series[0];
  const totalValue = nodes.reduce((a, n) => a + n.value, 0);
  return { nodes, total: totalValue, xName: p.x.name, seriesName: widget.fields?.series ?? null, fmt: formatFor(tbl, widget, s0?.measure, { aggregation: s0?.aggregation }), empty: !nodes.length };
}

export function data(model) {
  const rows = [];
  for (const n of model.nodes) {
    if (n.children) for (const c of n.children) rows.push([n.name, c.name, c.value]);
    else rows.push([n.name, n.value]);
  }
  return {
    header: model.seriesName ? [model.xName, model.seriesName, 'Değer'] : [model.xName, 'Değer'],
    rows,
    formats: model.seriesName ? [null, null, model.fmt] : [null, model.fmt],
  };
}

export const summary = (model) => describeShares(model.nodes.map((n) => n.name), model.nodes.map((n) => n.value), model.fmt);

export function option(model, ctx) {
  const share = (v) => formatValue((v / model.total) * 100, { format: 'percent' });
  let k = 0;
  const data = model.nodes.map((n) => {
    const color = n.other ? ctx.palette.other : colorOf(ctx, k++);
    return { ...n, itemStyle: { color }, children: n.children?.map((c) => ({ ...c })) };
  });
  const base = baseOption(ctx);
  return {
    ...base,
    tooltip: {
      ...base.tooltip,
      trigger: 'item',
      formatter: (pt) => {
        const path = (pt.treePathInfo ?? []).slice(1).map((x) => x.name).join(' › ');
        return `<div style="font-weight:600;margin-bottom:4px">${escapeHtml(path || pt.name)}</div>${tipRow('', 'Değer', fmtFull(pt.value, model.fmt))}${tipRow('', 'Toplam içinde pay', share(pt.value))}`;
      },
    },
    series: [{
      type: 'treemap',
      data,
      top: 4, left: 4, right: 4, bottom: 4,
      roam: false,
      nodeClick: false,
      breadcrumb: { show: false },
      leafDepth: model.seriesName ? 2 : 1,
      label: { color: '#fff', textBorderColor: 'rgba(0,0,0,.4)', textBorderWidth: 2, fontSize: 11, overflow: 'truncate', formatter: (d) => `${d.name}\n${fmtShort(d.value, model.fmt)}` },
      upperLabel: { show: Boolean(model.seriesName), height: 20, color: ctx.theme.t1, fontWeight: 600, formatter: (d) => d.name },
      itemStyle: { borderColor: ctx.theme.surface, borderWidth: 2, gapWidth: 2 },
      levels: [
        { itemStyle: { borderColor: ctx.theme.surface, borderWidth: 3, gapWidth: 3 } },
        { itemStyle: { borderColor: 'rgba(255,255,255,.55)', gapWidth: 1, borderWidth: 1 } },
      ],
    }],
  };
}
