// Insight panel: a few facts computed from the (filtered) data, each with the
// calculation that produced it. Only facts the data supports are shown; the
// full executive summary, trend and anomaly analysis come in step 9.
//   widget.fields: { y: measure, x: time column (optional),
//                    series: breakdown column (optional), target: target column (optional) }
import { pivot, total, timeOf, bucketStart, columnIndex } from './aggregate.js?v=8.0';
import { formatFor, fmtFull } from './common.js?v=8.0';
import { formatValue, formatSignedPercent, formatCount } from '../locale/numbers.js?v=8.0';
import { el } from '../ui/dom.js?v=8.0';

export const kind = 'html';

function nextBucket(ms, grain) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case 'day': return ms + 86_400_000;
    case 'week': return ms + 7 * 86_400_000;
    case 'month': return Date.UTC(y, m + 1, 1);
    case 'quarter': return Date.UTC(y, m + 3, 1);
    default: return Date.UTC(y + 1, 0, 1);
  }
}

// Pure: { facts: [{ id, text, calc }], empty }.
export function prepare(tbl, widget) {
  const f = widget.fields ?? {};
  const y = [f.y].flat()[0];
  const facts = [];
  const fmt = formatFor(tbl, widget, y, { aggregation: 'sum' });
  const pct = (v) => formatValue(v, { format: 'percent' });
  const rows = tbl.rows.length;
  if (!rows || !y) return { facts, empty: true };

  const sum = total(tbl, y, 'sum');
  if (Number.isFinite(sum)) {
    facts.push({ id: 'total', text: `${formatCount(rows)} satırda toplam ${y}: ${fmtFull(sum, fmt)}.`, calc: `Σ ${y}` });
  }

  // Target attainment over the same rows.
  if (f.target && columnIndex(tbl, f.target) >= 0 && Number.isFinite(sum)) {
    const t = total(tbl, f.target, 'sum');
    if (Number.isFinite(t) && t !== 0) {
      const r = (sum / t) * 100;
      const mark = r >= 100 ? '▲' : '▼';
      facts.push({ id: 'target', text: `Hedefin ${pct(r)}’i gerçekleşti ${mark} (${fmtFull(sum, fmt)} / ${fmtFull(t, fmt)}).`, calc: `Σ ${y} / Σ ${f.target} × 100` });
    }
  }

  // Largest category and its share of the positive total.
  if (f.series && columnIndex(tbl, f.series) >= 0) {
    const p = pivot(tbl, { fields: { x: f.series, y }, aggregation: 'sum', sort: 'value-desc' });
    const vals = p.series[0]?.values ?? [];
    const positive = vals.reduce((a, v) => a + (Number.isFinite(v) && v > 0 ? v : 0), 0);
    if (p.categories.length >= 2 && positive > 0 && vals[0] > 0) {
      const share = (vals[0] / positive) * 100;
      facts.push({ id: 'top', text: `${p.categories[0].label}, ${pct(share)} payla en büyük ${f.series} (${formatCount(p.categories.length)} değer arasında).`, calc: `${p.categories[0].label} toplamı / tüm ${f.series} toplamı × 100` });
    }
  }

  // Last period against the one before it, and the strongest period.
  if (f.x && columnIndex(tbl, f.x) >= 0) {
    const p = pivot(tbl, { fields: { x: f.x, y }, aggregation: 'sum' });
    const vals = p.series[0]?.values ?? [];
    const n = vals.length;
    if (p.x.kind === 'time' && n >= 2 && Number.isFinite(vals[n - 1]) && Number.isFinite(vals[n - 2]) && vals[n - 2] !== 0) {
      const ch = ((vals[n - 1] - vals[n - 2]) / Math.abs(vals[n - 2])) * 100;
      const xi = columnIndex(tbl, f.x);
      let maxT = -Infinity;
      for (const r of tbl.rows) {
        const t = timeOf(r[xi]);
        if (t !== null && t > maxT) maxT = t;
      }
      const lastStart = p.categories[n - 1].time;
      const partial = Number.isFinite(maxT) && bucketStart(maxT, p.x.grain) === lastStart && nextBucket(lastStart, p.x.grain) - maxT > 86_400_000;
      const mark = ch >= 0 ? '▲' : '▼';
      facts.push({
        id: 'change',
        text: `Son dönem (${p.categories[n - 1].label}) önceki döneme (${p.categories[n - 2].label}) göre ${mark} ${formatSignedPercent(ch)}.${partial ? ' Son dönem tam değil, karşılaştırma eksik dönemle yapıldı.' : ''}`,
        calc: '(son dönem − önceki dönem) / önceki dönem × 100',
      });
      let best = 0;
      vals.forEach((v, i) => {
        if (Number.isFinite(v) && v > vals[best]) best = i;
      });
      facts.push({ id: 'best', text: `En yüksek dönem: ${p.categories[best].label} (${fmtFull(vals[best], fmt)}).`, calc: `${formatCount(n)} dönem toplamının en büyüğü` });
    }
  }
  return { facts, empty: !facts.length };
}

export function data(model) {
  return { header: ['İçgörü', 'Hesap'], rows: model.facts.map((x) => [x.text, x.calc]), formats: [null, null] };
}

export const summary = (model) => (model.empty ? 'Gösterilecek içgörü yok.' : model.facts.map((x) => x.text).join(' '));

export function render(host, model) {
  host.replaceChildren(el('div', { class: 'ins' }, [
    el('ul', {}, model.facts.map((x) => el('li', {}, [
      el('span', { text: x.text }),
      el('span', { class: 'ins-calc', text: `Hesap: ${x.calc}` }),
    ]))),
  ]));
}
