// KPI card: value, change against the previous period (▲/▼ and +/−, green or
// red), sparkline of every period and, with a target, a progress bar.
//   widget.fields: { y, x (time column, optional), target (column, optional) }
//   widget.target: a fixed target; widget.options.invert: lower is better
import { kpi } from './aggregate.js?v=10.0';
import { describeKpi } from './describe.js?v=10.0';
import { fmtFull, fmtShort, formatFor } from './common.js?v=10.0';
import { formatSignedPercent, formatValue } from '../locale/numbers.js?v=10.0';
import { el } from '../ui/dom.js?v=10.0';

export const kind = 'html';

export function prepare(tbl, widget) {
  const y = [widget.fields?.y].flat()[0];
  const k = kpi(tbl, widget);
  return { ...k, fmt: formatFor(tbl, widget, y, { aggregation: [widget.aggregation ?? 'sum'].flat()[0] }), label: widget.title ?? y ?? 'Adet', invert: Boolean(widget.options?.invert), empty: !Number.isFinite(k.value) };
}

export function data(model) {
  if (!model.periods.length) return { header: ['Gösterge', 'Değer'], rows: [[model.label, model.value]], formats: [null, model.fmt] };
  return { header: ['Dönem', model.label], rows: model.periods.map((p, i) => [p, model.spark[i]]), formats: [null, model.fmt] };
}

export const summary = (model) => describeKpi(model, { label: model.label, ...model.fmt });

const SVG = 'http://www.w3.org/2000/svg';
function sparkline(values, color) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => Number.isFinite(v));
  if (pts.length < 2) return null;
  const w = 120;
  const h = 32;
  const ys = pts.map(([, v]) => v);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const n = values.length - 1 || 1;
  const xy = pts.map(([i, v]) => [(i / n) * (w - 4) + 2, h - 3 - (max === min ? 0.5 : (v - min) / (max - min)) * (h - 6)]);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('class', 'kpi-spark');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'none');
  const area = document.createElementNS(SVG, 'path');
  area.setAttribute('d', `M${xy[0][0]},${h} ${xy.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} L${xy.at(-1)[0]},${h} Z`);
  area.setAttribute('fill', color);
  area.setAttribute('opacity', '0.12');
  const line = document.createElementNS(SVG, 'polyline');
  line.setAttribute('points', xy.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', '1.8');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  line.setAttribute('stroke-linejoin', 'round');
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('cx', xy.at(-1)[0]);
  dot.setAttribute('cy', xy.at(-1)[1]);
  dot.setAttribute('r', '2.6');
  dot.setAttribute('fill', color);
  svg.append(area, line, dot);
  return svg;
}

export function render(host, model, ctx) {
  const parts = [el('div', { class: 'kpi-value', text: fmtShort(model.value, model.fmt), title: fmtFull(model.value, model.fmt) })];
  if (Number.isFinite(model.changePct)) {
    const better = model.invert ? model.change < 0 : model.change > 0;
    const tone = model.change === 0 ? 'flat' : better ? 'up' : 'dn';
    const arrow = model.change > 0 ? '▲' : model.change < 0 ? '▼' : '●';
    parts.push(el('p', { class: `kpi-change ${tone}` }, [
      el('span', { class: 'kpi-arrow', 'aria-hidden': 'true', text: arrow }),
      el('b', { text: formatSignedPercent(model.changePct) }),
      el('span', { class: 'kpi-vs', text: ` önceki döneme göre (${model.periods.at(-2)})` }),
    ]));
  } else if (model.periods.length === 1) {
    parts.push(el('p', { class: 'kpi-change flat', text: 'Karşılaştırma için tek dönem var' }));
  }
  const spark = sparkline(model.spark, ctx.palette.cat[0]);
  if (spark) parts.push(spark);
  if (Number.isFinite(model.progress)) {
    const pct = Math.max(0, Math.min(100, model.progress));
    parts.push(el('div', { class: 'kpi-progress' }, [
      el('div', { class: 'kpi-track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': 'Hedef gerçekleşmesi' }, [
        el('span', { style: `width:${pct}%;background:${model.progress >= 100 ? ctx.theme.up : ctx.palette.cat[0]}` }),
      ]),
      el('span', { class: 'kpi-target', text: `Hedef ${fmtShort(model.target, model.fmt)} · ${formatValue(model.progress, { format: 'percent' })}` }),
    ]));
  }
  if (model.periods.length) parts.push(el('p', { class: 'kpi-period', text: `Dönem: ${model.periods.at(-1)}` }));
  host.replaceChildren(el('div', { class: 'kpi' }, parts));
}
