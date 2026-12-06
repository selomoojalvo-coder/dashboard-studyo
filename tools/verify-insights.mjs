// Checks every number in the insight panel's sentences against values
// computed here independently, straight from sample-data/satis_ornek_temiz.csv
// with plain loops (no analysis module is used for the expected values).
//   node tools/verify-insights.mjs
// The analysis itself runs on the app's own pipeline (raw CSV -> profile ->
// default cleaning -> clean table), the same way the dashboard does.
import { readFileSync } from 'node:fs';
import { parseFile, createRaw } from '../js/io/loader.js';
import { profileTable } from '../js/profile/profiler.js';
import { detectIssues, createPlan } from '../js/clean/issues.js';
import { cleanTable } from '../js/clean/cleaner.js';
import { runAnalysis } from '../js/analysis/engine.js';
import { fakePapa } from '../tests/helpers/fake-papa.js';

const root = new URL('../sample-data/', import.meta.url);

// ---------- The app's analysis ----------
const bytes = readFileSync(new URL('satis_ornek.csv', root));
const raw = createRaw(await parseFile({ name: 'satis_ornek.csv', bytes }, { getPapa: async () => fakePapa }));
const profile = profileTable(raw);
const clean = cleanTable(raw, profile, createPlan(detectIssues(raw, profile)));
const config = { measure: 'Ciro (TL)', time: 'Tarih', breakdown: 'Bölge', target: 'Hedef (TL)', grain: 'auto', aggregation: 'sum' };
const result = runAnalysis(clean, config, { quality: clean.summary });

// ---------- Independent values from the clean CSV ----------
const text = readFileSync(new URL('satis_ornek_temiz.csv', root), 'utf8').replace(/^﻿/, '');
const lines = text.trim().split(/\r?\n/);
const head = lines[0].split(',');
const rows = lines.slice(1).map((l) => {
  const cells = l.split(','); // the clean file has no quoted fields
  return Object.fromEntries(head.map((h, i) => [h, cells[i] === '' ? null : cells[i]]));
});
const num = (v) => (v === null ? null : Number(v));
const sum = (a) => a.reduce((s, v) => s + v, 0);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (s, q) => {
  const p = (s.length - 1) * q;
  const lo = Math.floor(p);
  return s[lo] + (s[Math.ceil(p)] - s[lo]) * (p - lo);
};
const pct = (a, b) => ((b - a) / Math.abs(a)) * 100;
const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const label = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

const total = sum(rows.map((r) => num(r['Ciro (TL)']) ?? 0));
const targetTotal = sum(rows.map((r) => num(r['Hedef (TL)']) ?? 0));
const months = [...new Set(rows.filter((r) => r.Tarih).map((r) => r.Tarih.slice(0, 7)))].sort();
const monthTotal = (ym, pred = () => true) => sum(rows.filter((r) => r.Tarih?.startsWith(ym) && pred(r)).map((r) => num(r['Ciro (TL)']) ?? 0));
const series = months.map((m) => monthTotal(m));
const n = series.length;
const regions = [...new Set(rows.map((r) => r['Bölge']).filter(Boolean))];
const regionTotal = (g) => sum(rows.filter((r) => r['Bölge'] === g).map((r) => num(r['Ciro (TL)']) ?? 0));
const positive = sum(rows.map((r) => r['Bölge']).filter((x, i, a) => a.indexOf(x) === i).map((g) => (g === null ? sum(rows.filter((r) => r['Bölge'] === null).map((r) => num(r['Ciro (TL)']) ?? 0)) : regionTotal(g))).filter((v) => v > 0));
const ranked = regions.map((g) => ({ g, v: regionTotal(g) })).sort((a, b) => b.v - a.v);
const byCustomer = new Map();
for (const r of rows) if (r['Müşteri No'] && num(r['Ciro (TL)']) > 0) byCustomer.set(r['Müşteri No'], (byCustomer.get(r['Müşteri No']) ?? 0) + num(r['Ciro (TL)']));
const custVals = [...byCustomer.values()].filter((v) => v > 0).sort((a, b) => b - a);
const topN = Math.ceil(custVals.length * 0.2);
const regionRatio = regions.map((g) => {
  const rr = rows.filter((r) => r['Bölge'] === g);
  return { g, ratio: (sum(rr.map((r) => num(r['Ciro (TL)']) ?? 0)) / sum(rr.map((r) => num(r['Hedef (TL)']) ?? 0))) * 100 };
}).filter((x) => x.ratio < 100).sort((a, b) => a.ratio - b.ratio);
// Least squares on the months.
const xm = (n - 1) / 2;
const ym = sum(series) / n;
const sxy = sum(series.map((y, i) => (i - xm) * (y - ym)));
const sxx = sum(series.map((_, i) => (i - xm) ** 2));
const syy = sum(series.map((y) => (y - ym) ** 2));
const slope = sxy / sxx;
const r2 = (sxy * sxy) / (sxx * syy);
const ma = (end) => (series[end] + series[end - 1] + series[end - 2]) / 3;
const neighbours = (vals, i) => median(vals.filter((v, j) => j !== i && Math.abs(j - i) <= 3));
const zOf = (vals, i) => {
  const res = vals.map((v, j) => v - neighbours(vals, j));
  const scale = 1.4826 * median(res.map(Math.abs));
  return { expected: neighbours(vals, i), z: res[i] / scale };
};
const iqrOf = (col) => {
  const v = rows.map((r) => num(r[col])).filter((x) => x !== null).sort((a, b) => a - b);
  const q1 = quantile(v, 0.25);
  const q3 = quantile(v, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  const out = v.filter((x) => x < lo || x > hi);
  return { n: v.length, q1, q3, iqr, lo, hi, count: out.length, extreme: v.filter((x) => (x > q3 ? (x - q3) / iqr : (q1 - x) / iqr) >= 3).length };
};
const regionSeries = (g) => months.map((m) => monthTotal(m, (r) => r['Bölge'] === g));
const last3 = (vals) => vals[n - 1] + vals[n - 2] + vals[n - 3];
const prev3 = (vals) => vals[n - 4] + vals[n - 5] + vals[n - 6];

// Expected numbers, in the order each sentence shows them.
function expected(x) {
  const d = x.data;
  switch (x.id) {
    case 'summary-total': return [total, rows.length, pct(series[n - 2], series[n - 1]), series[n - 2], series[n - 1]];
    case 'summary-ranking': return [3, ...ranked.slice(0, 3).map((r) => (r.v / positive) * 100), 3, ...ranked.slice(-3).reverse().map((r) => (r.v / positive) * 100), ranked.length];
    case 'summary-pareto': return [topN, custVals.length, (sum(custVals.slice(0, topN)) / sum(custVals)) * 100];
    case 'summary-target': return [(total / targetTotal) * 100, total, targetTotal, regionRatio.length, regions.length, ...regionRatio.slice(0, 3).map((r) => r.ratio)];
    case 'summary-quality': return [5041, 41, null, null, null]; // README: 5.041 rows, 40 duplicates + 1 blank row
    case 'trend-grain': return [548, n];
    case 'trend-undated': return [rows.filter((r) => !r.Tarih).length];
    case 'trend-direction': return [slope, (slope / Math.abs(ym)) * 100, r2, n];
    case 'trend-first-last': return [pct(series[0], series[n - 1]), series[0], series[n - 1]];
    case 'trend-ma': return [3, ma(n - 1), 3, pct(ma(n - 4), ma(n - 1)), ma(n - 4)];
    case 'trend-pop': return [pct(series[n - 2], series[n - 1]), series[n - 2], series[n - 1]];
    case 'trend-yoy': return [pct(series[n - 13], series[n - 1]), series[n - 13], series[n - 1]];
    case 'trend-season-insufficient': return [24, n];
    case 'trend-categories': {
      const g = regions.map((r) => ({ r, a: last3(regionSeries(r)), b: prev3(regionSeries(r)) })).map((x) => ({ ...x, p: pct(x.b, x.a) })).sort((a, b) => b.p - a.p);
      const t = g[0];
      const bt = g[g.length - 1];
      return [t.p, 3, t.a, 3, t.b, bt.p, 3, bt.a, 3, bt.b];
    }
    default: break;
  }
  if (x.kind === 'anomaly.time') {
    const i = months.findIndex((m) => label(m) === d.label);
    const { expected: e, z } = zOf(series, i);
    return [series[i], e, pct(e, series[i]), z];
  }
  if (x.kind === 'anomaly.category') {
    const vals = regionSeries(d.category);
    const i = months.findIndex((m) => label(m) === d.label);
    const { expected: e, z } = zOf(vals, i);
    return [vals[i], e, pct(e, vals[i]), z];
  }
  if (x.kind === 'anomaly.values') {
    const q = iqrOf(d.column);
    return [q.count, q.n, q.extreme, q.lo, q.hi];
  }
  if (x.kind === 'anomaly.value') {
    const q = iqrOf(d.column);
    const v = num(rows[d.rowNo - 1][d.column]);
    const fence = v > q.hi ? q.hi : q.lo;
    return [d.rowNo, v, fence, pct(fence, v), v > q.q3 ? (v - q.q3) / q.iqr : (q.q1 - v) / q.iqr];
  }
  return undefined;
}

let checked = 0;
let numbers = 0;
const problems = [];
for (const x of [...result.summary, ...result.trend, ...result.anomaly]) {
  const exp = expected(x);
  if (!exp) {
    problems.push(`${x.id}: bağımsız hesap yok`);
    continue;
  }
  if (exp.length !== x.shown.length) {
    problems.push(`${x.id}: ${x.shown.length} sayı gösteriliyor, ${exp.length} bekleniyordu`);
    continue;
  }
  x.shown.forEach((s, i) => {
    if (exp[i] === null) return; // not independently derivable from the clean file
    numbers++;
    const ok = Math.abs(s.value - exp[i]) <= 1e-6 * Math.max(1, Math.abs(exp[i]));
    if (!ok) problems.push(`${x.id}: "${s.text}" = ${s.value}, bağımsız hesap ${exp[i]}`);
  });
  checked++;
  console.log(`✓ ${x.text}`);
}
console.log(`\n${checked} yorum, ${numbers} sayı bağımsız hesapla karşılaştırıldı.`);
if (problems.length) {
  console.error(`\n${problems.length} sorun:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('Tüm sayılar tuttu.');
