// Text summaries of charts, for screen readers and the "Tablo olarak göster"
// caption. Every sentence states a computed fact (CLAUDE.md §5: no invention).
// Pure module: no DOM.

import { formatValue, formatSignedPercent, formatCount, formatNumber } from '../locale/numbers.js?v=10.1';
import { aggregationLabel, correlation } from './aggregate.js?v=10.1';
import { lowerTR } from '../locale/text.js?v=10.1';

const fmt = (v, o) => formatValue(v, { ...o, short: false });
const cap = (t) => t.charAt(0).toLocaleUpperCase('tr-TR') + t.slice(1);

function extremes(labels, values) {
  let hi = -1;
  let lo = -1;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (hi < 0 || v > values[hi]) hi = i;
    if (lo < 0 || v < values[lo]) lo = i;
  });
  return hi < 0 ? null : { hi: { label: labels[hi], value: values[hi] }, lo: { label: labels[lo], value: values[lo] } };
}

const measureText = (s) => (s.measure ? `${s.measure} (${lowerTR(aggregationLabel(s.aggregation))})` : 'Satır sayısı');

// pivot: result of aggregate.pivot(); o: { format, currency }.
export function describePivot(pivot, o = {}) {
  const cats = pivot.categories;
  const labels = cats.map((c) => c.label);
  if (!cats.length || !pivot.series.length) return 'Gösterilecek veri yok.';
  const parts = [];
  const xName = pivot.x.name;
  const multi = pivot.series.length > 1;
  const head = multi
    ? `${pivot.series.length} seri: ${pivot.series.slice(0, 6).map((s) => s.name).join(', ')}${pivot.series.length > 6 ? '…' : ''}.`
    : `${measureText(pivot.series[0])}${xName ? `, ${xName} kırılımında` : ''}.`;
  parts.push(head);

  if (pivot.x.kind === 'time') {
    parts.push(`${labels[0]} – ${labels.at(-1)}, ${formatCount(cats.length)} dönem.`);
  } else if (xName) {
    const other = cats.find((c) => c.other);
    parts.push(`${formatCount(cats.length)} kategori${other ? ` (${formatCount(other.members)} kategori "${other.label}" altında)` : ''}.`);
  }

  for (const s of pivot.series.slice(0, multi ? 3 : 1)) {
    const prefix = multi ? `${s.name}: ` : '';
    const ex = extremes(labels, s.values);
    if (!ex) continue;
    if (pivot.x.kind === 'time') {
      const filled = s.values.map((v, i) => [v, i]).filter(([v]) => Number.isFinite(v));
      const [first, fi] = filled[0];
      const [last, li] = filled.at(-1);
      let change = '';
      if (filled.length > 1 && first !== 0) change = `, değişim ${formatSignedPercent(((last - first) / Math.abs(first)) * 100)}`;
      parts.push(`${prefix}ilk dönem (${labels[fi]}) ${fmt(first, o)}, son dönem (${labels[li]}) ${fmt(last, o)}${change}; en yüksek ${ex.hi.label} ${fmt(ex.hi.value, o)}, en düşük ${ex.lo.label} ${fmt(ex.lo.value, o)}.`);
    } else if (xName && cats.length > 1) {
      parts.push(`${prefix}en yüksek ${ex.hi.label} (${fmt(ex.hi.value, o)}), en düşük ${ex.lo.label} (${fmt(ex.lo.value, o)}).`);
    } else {
      parts.push(`${prefix}${fmt(ex.hi.value, o)}.`);
    }
  }
  // A total only makes sense when values add up.
  const s0 = pivot.series[0];
  if (!multi && ['sum', 'count'].includes(s0.aggregation) && cats.length > 1) {
    const sum = s0.values.reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
    parts.push(`Toplam ${fmt(sum, o)}.`);
  }
  return parts.map(cap).join(' ');
}

// Pie / donut: shares of the total.
export function describeShares(labels, values, o = {}) {
  const sum = values.reduce((a, v) => a + (Number.isFinite(v) && v > 0 ? v : 0), 0);
  if (!labels.length || !sum) return 'Gösterilecek veri yok.';
  const order = values.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const top = order.slice(0, 3).map(([v, i]) => `${labels[i]} ${formatValue((v / sum) * 100, { format: 'percent' })} (${fmt(v, o)})`);
  return `Toplam ${fmt(sum, o)}, ${formatCount(labels.length)} dilim. En büyük paylar: ${top.join(', ')}.`;
}

export function describeWaterfall(steps, o = {}) {
  if (!steps.length) return 'Gösterilecek veri yok.';
  const moves = steps.filter((s) => s.kind === 'up' || s.kind === 'down');
  const ups = moves.filter((s) => s.kind === 'up').length;
  const downs = moves.length - ups;
  const end = steps.at(-1);
  const big = [...moves].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  const base = steps[0].kind === 'base' ? `Başlangıç ${steps[0].label}: ${fmt(steps[0].value, o)}. ` : '';
  const bigText = big ? ` En büyük adım: ${big.label} (${big.value >= 0 ? '+' : '−'}${fmt(Math.abs(big.value), o)}).` : '';
  return `${base}${formatCount(ups)} artış, ${formatCount(downs)} azalış.${bigText} ${end.label}: ${fmt(end.end, o)}.`;
}

export function describeScatter(points, { x, y, format } = {}) {
  if (!points.length) return 'Gösterilecek veri yok.';
  const r = correlation(points);
  let rel = '';
  if (r !== null) {
    const strength = Math.abs(r) >= 0.7 ? 'güçlü' : Math.abs(r) >= 0.4 ? 'orta' : 'zayıf';
    rel = ` Pearson korelasyonu r = ${formatNumber(r, { maxDigits: 2 })} (${strength} ${r >= 0 ? 'pozitif' : 'negatif'} ilişki).`;
  }
  return `${formatCount(points.length)} nokta; yatay eksen ${x}, dikey eksen ${y}.${rel}`;
}

export function describeKpi(k, { label, format, currency } = {}) {
  if (!Number.isFinite(k.value)) return `${label}: veri yok.`;
  const o = { format, currency };
  const parts = [`${label}: ${fmt(k.value, o)}${k.periods.length ? ` (${k.periods.at(-1)})` : ''}.`];
  if (Number.isFinite(k.changePct)) parts.push(`Önceki döneme (${k.periods.at(-2)}: ${fmt(k.previous, o)}) göre ${formatSignedPercent(k.changePct)}.`);
  if (Number.isFinite(k.progress)) parts.push(`Hedef ${fmt(k.target, o)}; gerçekleşme ${formatValue(k.progress, { format: 'percent' })}.`);
  return parts.join(' ');
}

export function describeGauge(value, { label, min, max, format, currency } = {}) {
  if (!Number.isFinite(value)) return `${label}: veri yok.`;
  const o = { format, currency };
  return `${label}: ${fmt(value, o)}; ölçek ${fmt(min, o)} – ${fmt(max, o)}.`;
}
