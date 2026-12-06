// Executive summary: total of the main measure and its change on the previous
// period, strongest and weakest categories, concentration (Pareto: share of
// the top 20 %), target attainment with the breakdowns below target, and a
// data quality note from the cleaning log. Returns facts; narrative.js writes
// the sentences. Pure module: no DOM, no store.

import { pivot, total, columnIndex, isCalcColumn, BLANK_LABEL } from '../charts/aggregate.js?v=11.1';
import { pctChange, isNum } from './stats.js?v=11.1';
import { usableSlice } from './series.js?v=11.1';
import { insufficient } from './trend.js?v=11.1';
import { categoryKey } from '../templates/filters.js?v=11.1';
import { compareTR } from '../locale/text.js?v=11.1';

export const PARETO_SHARE = 20; // top 20 % of the values
export const PARETO_MIN_VALUES = 5;
export const PARETO_PREFERRED_VALUES = 10;
export const PARETO_LEVELS = Object.freeze([
  { min: 80, label: 'çok yüksek yoğunlaşma (80/20 kuralına uyuyor)' },
  { min: 60, label: 'yüksek yoğunlaşma' },
  { min: 40, label: 'orta düzey yoğunlaşma' },
  { min: -Infinity, label: 'dağınık yapı' },
]);

const additive = (agg) => agg === 'sum' || agg === 'count';

// Group totals of a column: [{ label, value }] in descending order.
function groups(table, column, measure, agg) {
  const p = pivot(table, { fields: { x: column, y: measure ?? undefined }, aggregation: agg, sort: 'value-desc' });
  const vals = p.series[0]?.values ?? [];
  return p.categories.map((c, i) => ({ label: c.label, value: vals[i] }));
}

// The column for the concentration analysis: the breakdown when it has at
// least 10 values, else the id column, else the dimension with most values.
export function paretoColumn(table, breakdown) {
  const distinct = (j) => new Set(table.rows.map((r) => r[j]).filter((v) => v !== null && v !== undefined && v !== '').map(String)).size;
  const cands = table.columns.map((c, j) => ({ c, j })).filter(({ c }) => (c.role === 'dimension' || c.role === 'id') && !isCalcColumn(c));
  const info = cands.map(({ c, j }) => ({ name: c.name, role: c.role, n: distinct(j) }));
  const b = info.find((x) => x.name === breakdown);
  if (b && b.n >= PARETO_PREFERRED_VALUES) return { ...b, reason: 'breakdown' };
  const id = info.filter((x) => x.role === 'id' && x.n >= PARETO_PREFERRED_VALUES).sort((x, y) => y.n - x.n)[0];
  if (id) return { ...id, reason: 'id' };
  const best = info.sort((x, y) => y.n - x.n)[0] ?? null;
  return best ? { ...best, reason: 'most' } : null;
}

// table: filtered table. series: periodSeries() or null. options:
//   measure, aggregation, breakdown, target, quality (clean summary)
export function analyzeSummary(table, series, { measure, aggregation = 'sum', breakdown = null, target = null, quality = null } = {}) {
  const tab = 'summary';
  const facts = [];
  const rows = table.rows.length;
  const agg = measure ? aggregation : 'count';
  const value = measure ? total(table, measure, agg) : rows;

  // 1. Total and the change on the previous complete period.
  let change = null;
  if (series) {
    const { values, periods } = usableSlice(series);
    const n = values.length;
    if (n >= 2) {
      const pct = pctChange(values[n - 2], values[n - 1]);
      if (pct !== null) change = { label: periods[n - 1].label, prevLabel: periods[n - 2].label, a: values[n - 2], b: values[n - 1], pct, skippedPartial: series.partial.last ? series.periods[series.periods.length - 1].label : null };
    }
  }
  if (isNum(value)) {
    const inputs = [{ label: 'Satır sayısı', value: rows, as: 'count' }, { label: agg === 'sum' ? 'Toplam' : 'Değer', value, as: 'value' }];
    if (change) inputs.push({ label: change.prevLabel, value: change.a, as: 'value' }, { label: change.label, value: change.b, as: 'value' });
    facts.push({
      id: 'summary-total',
      tab,
      kind: 'summary.total',
      data: { measure, agg, value, rows, change, unit: series ? series.grain : null },
      calc: {
        method: `Filtrelenmiş ${rows} satır üzerinden hesaplandı.${change ? ' Değişim son iki tam dönem arasındadır.' : ''}${change?.skippedPartial ? ` Eksik son dönem (${change.skippedPartial}) karşılaştırmaya alınmadı.` : ''}`,
        formula: `${agg === 'sum' ? `Σ ${measure}` : agg === 'count' ? 'satır sayısı' : `${agg}(${measure})`}${change ? '; değişim = (son dönem − önceki dönem) / |önceki dönem| × 100' : ''}`,
        inputs,
      },
    });
  }

  // 2. Strongest and weakest categories.
  if (breakdown && columnIndex(table, breakdown) >= 0) {
    const g = groups(table, breakdown, measure, agg);
    const ranked = g.filter((x) => x.label !== BLANK_LABEL && isNum(x.value));
    const positive = g.reduce((s, x) => s + (isNum(x.value) && x.value > 0 ? x.value : 0), 0);
    if (ranked.length >= 2) {
      const k = ranked.length >= 6 ? 3 : Math.max(1, Math.floor(ranked.length / 2));
      const share = (v) => (additive(agg) && positive > 0 ? (v / positive) * 100 : null);
      const top = ranked.slice(0, k).map((x) => ({ ...x, share: share(x.value) }));
      const bottom = ranked.slice(-k).reverse().map((x) => ({ ...x, share: share(x.value) }));
      facts.push({
        id: 'summary-ranking',
        tab,
        kind: 'summary.ranking',
        data: { breakdown, top, bottom, k, count: ranked.length, shares: additive(agg) },
        calc: {
          method: `${breakdown} değerleri ${measure ?? 'satır sayısına'} göre sıralandı${additive(agg) ? '; pay, pozitif toplam içindeki yüzdedir' : ''}.${g.some((x) => x.label === BLANK_LABEL) ? ' Boş değerler sıralamaya alınmadı.' : ''}`,
          formula: additive(agg) ? `pay = değer / Σ pozitif değerler × 100` : 'büyükten küçüğe sıralama',
          inputs: [...top, ...bottom].map((x) => ({ label: x.label, value: x.value, as: 'value' })).concat(additive(agg) ? [{ label: 'Pozitif toplam', value: positive, as: 'value' }] : []),
        },
      });
    }
  }

  // 3. Concentration (Pareto).
  if (additive(agg)) {
    const pc = paretoColumn(table, breakdown);
    if (!pc || pc.n < PARETO_MIN_VALUES) {
      facts.push(insufficient(tab, 'pareto', PARETO_MIN_VALUES, pc?.n ?? 0, 'farklı değer', { label: 'Yoğunlaşma (Pareto)', column: pc?.name ?? null }));
    } else {
      const g = groups(table, pc.name, measure, agg).filter((x) => x.label !== BLANK_LABEL && isNum(x.value) && x.value > 0);
      const positive = g.reduce((s, x) => s + x.value, 0);
      if (g.length >= PARETO_MIN_VALUES && positive > 0) {
        const topN = Math.ceil((g.length * PARETO_SHARE) / 100);
        const topSum = g.slice(0, topN).reduce((s, x) => s + x.value, 0);
        const share = (topSum / positive) * 100;
        const level = PARETO_LEVELS.find((l) => share >= l.min).label;
        facts.push({
          id: 'summary-pareto',
          tab,
          kind: 'summary.pareto',
          data: { column: pc.name, values: g.length, topN, topSum, positive, share, level, measure },
          calc: {
            method: `${pc.name} değerleri ${measure ?? 'satır sayısına'} göre büyükten küçüğe sıralandı; ilk %${PARETO_SHARE}'nin (yukarı yuvarlanarak ${topN} değer) toplam içindeki payı hesaplandı. Pay ≥ %80 çok yüksek, %60–80 yüksek, %40–60 orta, altı dağınık.`,
            formula: `pay = Σ ilk ${topN} değer / Σ tüm pozitif değerler × 100`,
            inputs: [{ label: 'Değer sayısı', value: g.length, as: 'count' }, { label: `İlk ${topN} toplamı`, value: topSum, as: 'value' }, { label: 'Toplam', value: positive, as: 'value' }],
          },
        });
      }
    }
  }

  // 4. Target attainment and breakdowns below target.
  if (target && measure && columnIndex(table, target) >= 0 && agg === 'sum') {
    const t = total(table, target, 'sum');
    if (isNum(t) && t !== 0 && isNum(value)) {
      const ratio = (value / t) * 100;
      let below = null;
      if (breakdown && columnIndex(table, breakdown) >= 0) {
        const mi = columnIndex(table, measure);
        const ti = columnIndex(table, target);
        const bi = columnIndex(table, breakdown);
        const acc = new Map();
        for (const r of table.rows) {
          const k = categoryKey(r[bi]);
          if (k === BLANK_LABEL) continue;
          const e = acc.get(k) ?? { label: k, m: 0, t: 0 };
          if (isNum(r[mi])) e.m += r[mi];
          if (isNum(r[ti])) e.t += r[ti];
          acc.set(k, e);
        }
        const list = [...acc.values()].filter((e) => e.t > 0).map((e) => ({ ...e, ratio: (e.m / e.t) * 100 }));
        const under = list.filter((e) => e.ratio < 100).sort((a, b) => a.ratio - b.ratio || compareTR(a.label, b.label));
        below = { count: under.length, of: list.length, worst: under.slice(0, 3) };
      }
      facts.push({
        id: 'summary-target',
        tab,
        kind: 'summary.target',
        data: { measure, target, value, targetValue: t, ratio, breakdown, below },
        calc: {
          method: `Gerçekleşme oranı toplamlar üzerinden hesaplandı (satır oranlarının ortalaması değil).${below ? ` Her ${breakdown} için aynı oran ayrı hesaplandı; %100'ün altındakiler listelendi.` : ''}`,
          formula: `gerçekleşme = Σ ${measure} / Σ ${target} × 100`,
          inputs: [{ label: `Σ ${measure}`, value, as: 'value' }, { label: `Σ ${target}`, value: t, as: 'value' }]
            .concat((below?.worst ?? []).flatMap((e) => [{ label: `${e.label}: Σ ${measure}`, value: e.m, as: 'value' }, { label: `${e.label}: Σ ${target}`, value: e.t, as: 'value' }])),
        },
      });
    }
  }

  // 5. Data quality (whole file, not filtered).
  if (quality) {
    facts.push({
      id: 'summary-quality',
      tab,
      kind: 'summary.quality',
      data: { ...quality },
      calc: {
        method: 'Temizlik günlüğünden alındı; filtrelerden bağımsızdır ve dosyanın tamamını anlatır. Ham veri değişmedi.',
        formula: 'değişen satır = en az bir hücresi düzeltilen satırlar; çıkarılan = ham satır − temiz satır',
        inputs: [
          { label: 'Ham satır', value: quality.rawRows, as: 'count' },
          { label: 'Temiz satır', value: quality.cleanRows, as: 'count' },
          { label: 'Çıkarılan satır', value: quality.removedRows, as: 'count' },
          { label: 'Değişen satır', value: quality.changedRows, as: 'count' },
          { label: 'Değişen hücre', value: quality.changedCells, as: 'count' },
          { label: 'Aykırı olarak işaretlenen hücre', value: quality.flaggedCells, as: 'count' },
        ],
      },
    });
  }
  return { facts };
}
