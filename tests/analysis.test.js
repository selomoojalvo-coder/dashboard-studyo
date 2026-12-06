// js/analysis/: statistics, period series, trend, anomalies, executive
// summary, Turkish narrative and the worker handlers (step 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linearRegression, median, mad, quartiles, robustScores, neighbourMedians, pctChange, movingAverage } from '../js/analysis/stats.js';
import { periodSeries, chooseGrain, samePeriodLastYear } from '../js/analysis/series.js';
import { analyzeTrend, r2Class, seasonality } from '../js/analysis/trend.js';
import { analyzeAnomalies, Z_THRESHOLD } from '../js/analysis/anomaly.js';
import { analyzeSummary, paretoColumn } from '../js/analysis/summary.js';
import { writeInsight, NarrativeError, resultText, resultRows } from '../js/analysis/narrative.js';
import { runAnalysis, configFromWidget, createAnalysisHandlers, TABLE_MISSING, analysisChoices } from '../js/analysis/engine.js';
import { emptyFilters } from '../js/templates/filters.js';
import { loadCleanSample } from './helpers/sample-clean.js';

const C = (name, type, role, currency = null) => ({ name, type, role, currency });
const COLS = [C('Tarih', 'date', 'time'), C('Bölge', 'category', 'dimension'), C('Ciro', 'currency', 'measure', 'TRY'), C('Hedef', 'currency', 'measure', 'TRY')];

// Seeded random numbers (mulberry32), so every run sees the same "noise".
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (y, m, d = 1) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

// One row per month and region: values[i] is the month total, split over regions.
function monthly(values, { start = [2024, 0], regions = ['A'], target = null, day = 1 } = {}) {
  const rows = [];
  values.forEach((v, i) => {
    regions.forEach((r, k) => {
      const share = Array.isArray(v) ? v[k] : v / regions.length;
      rows.push([iso(start[0], start[1] + i, day), r, share, target ? target / regions.length : null]);
    });
  });
  return { columns: COLS, rows };
}

const cfg = (extra = {}) => ({ measure: 'Ciro', time: 'Tarih', breakdown: null, target: null, grain: 'auto', aggregation: 'sum', ...extra });
const kinds = (list) => list.map((x) => x.kind);
const byKind = (list, kind) => list.find((x) => x.kind === kind);

// ---------- Statistics ----------

test('stats: least squares, median, MAD, quartiles, moving average', () => {
  const fit = linearRegression([1, 3, 5, 7, 9]);
  assert.equal(fit.slope, 2);
  assert.equal(fit.intercept, 1);
  assert.equal(fit.r2, 1);
  assert.equal(linearRegression([5, 5, 5, 5]).r2, 0, 'a flat line explains nothing: no trend');
  assert.equal(linearRegression([4]), null);
  assert.equal(median([3, 1, 2, null, 10]), 2.5);
  assert.equal(mad([1, 2, 3, 4, 100]), 1);
  assert.deepEqual(quartiles([1, 2, 3, 4, 5, 6, 7, 8, 9]), { q1: 3, median: 5, q3: 7, iqr: 4, n: 9 });
  assert.deepEqual(movingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
  assert.equal(pctChange(50, 75), 50);
  assert.equal(pctChange(0, 10), null);
  assert.deepEqual(neighbourMedians([10, 10, 100, 10, 10], 1), [10, 55, 10, 55, 10]);
  const s = robustScores([10, 11, 9, 10, 50, 10, 11, 9, 10], 3);
  assert.ok(Math.abs(s.z[4]) > 10, 'the spike stands out');
  assert.ok(s.z.filter((z, i) => i !== 4).every((z) => Math.abs(z) < Z_THRESHOLD), 'the others do not');
});

test('series: grain by range, empty months filled, incomplete last month found', () => {
  assert.equal(chooseGrain(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 31)), 'day');
  assert.equal(chooseGrain(Date.UTC(2026, 0, 1), Date.UTC(2026, 5, 1)), 'week');
  assert.equal(chooseGrain(Date.UTC(2025, 5, 1), Date.UTC(2026, 10, 30)), 'month');
  assert.equal(chooseGrain(Date.UTC(2020, 0, 1), Date.UTC(2026, 0, 1)), 'quarter');
  assert.equal(samePeriodLastYear(Date.UTC(2026, 10, 1), 'month'), Date.UTC(2025, 10, 1));

  const t = { columns: COLS, rows: [['2026-01-05', 'A', 10, null], ['2026-03-20', 'A', 30, null], [null, 'A', 99, null]] };
  const s = periodSeries(t, { measure: 'Ciro', time: 'Tarih' });
  assert.equal(s.grain, 'week');
  const m = periodSeries(t, { measure: 'Ciro', time: 'Tarih', grain: 'month' });
  assert.deepEqual(m.periods.map((p) => [p.label, p.value]), [['Oca 2026', 10], ['Şub 2026', 0], ['Mar 2026', 30]], 'an empty month is 0 for a sum');
  assert.equal(m.undated, 1);

  // Daily rows up to 18 November: November is incomplete and left out.
  const daily = [];
  for (let d = Date.UTC(2026, 0, 1); d <= Date.UTC(2026, 10, 18); d += 86_400_000) daily.push([new Date(d).toISOString().slice(0, 10), 'A', 1, null]);
  const p = periodSeries({ columns: COLS, rows: daily }, { measure: 'Ciro', time: 'Tarih', grain: 'month' });
  assert.equal(p.partial.last, true);
  assert.equal(p.partial.first, false);
  assert.deepEqual(p.usable, { from: 0, to: 10 });
  // Data recorded once a month (on the 1st) is complete, not cut short.
  assert.equal(periodSeries(monthly([1, 2, 3]), { measure: 'Ciro', time: 'Tarih', grain: 'month' }).partial.last, false);
});

// ---------- Trend ----------

test('trend: a known rising series is "up" and strong; slope and R² as computed', () => {
  const r = rng(1);
  const values = Array.from({ length: 24 }, (_, i) => 1000 + 50 * i + (r() - 0.5) * 40);
  const { facts } = analyzeTrend(periodSeries(monthly(values), { measure: 'Ciro', time: 'Tarih' }));
  const d = byKind(facts, 'trend.direction').data;
  assert.equal(d.direction, 'up');
  assert.equal(d.strengthId, 'strong');
  assert.ok(Math.abs(d.slope - 50) < 5, `slope ≈ 50 per month (${d.slope})`);
  assert.ok(d.r2 > 0.95);
  const fl = byKind(facts, 'trend.firstLast').data;
  assert.equal(fl.pct, pctChange(values[0], values[23]));
});

test('trend: a falling series is "down"; a flat one and a noisy one have no clear trend', () => {
  const down = analyzeTrend(periodSeries(monthly(Array.from({ length: 12 }, (_, i) => 500 - 20 * i)), { measure: 'Ciro', time: 'Tarih' }));
  assert.equal(byKind(down.facts, 'trend.direction').data.direction, 'down');
  const flat = analyzeTrend(periodSeries(monthly(Array.from({ length: 12 }, () => 300)), { measure: 'Ciro', time: 'Tarih' }));
  assert.equal(byKind(flat.facts, 'trend.direction').data.direction, 'flat');
  const r = rng(7);
  const noisy = analyzeTrend(periodSeries(monthly(Array.from({ length: 24 }, () => 1000 * (0.6 + 0.8 * r()))), { measure: 'Ciro', time: 'Tarih' }));
  const nd = byKind(noisy.facts, 'trend.direction').data;
  assert.ok(['none', 'weak'].includes(nd.strengthId), `noise is not a strong trend (R² = ${nd.r2})`);
  assert.equal(r2Class(0.75).id, 'strong');
  assert.equal(r2Class(0.05).id, 'none');
});

test('trend: moving average, previous period, same month last year', () => {
  const values = Array.from({ length: 14 }, (_, i) => 100 + i * 10);
  const { facts, chart } = analyzeTrend(periodSeries(monthly(values), { measure: 'Ciro', time: 'Tarih' }));
  const ma = byKind(facts, 'trend.movingAverage').data;
  assert.equal(ma.last, (210 + 220 + 230) / 3);
  assert.equal(ma.prev, (180 + 190 + 200) / 3);
  assert.equal(byKind(facts, 'trend.previous').data.pct, pctChange(220, 230));
  const yoy = byKind(facts, 'trend.yoy').data;
  assert.equal(yoy.label, 'Şub 2025');
  assert.equal(yoy.lyLabel, 'Şub 2024');
  assert.equal(yoy.pct, pctChange(110, 230));
  assert.equal(chart.labels.length, 14);
  assert.equal(chart.ma[13], ma.last);
});

test('trend: seasonality hint with three years of December peaks; none in a flat series', () => {
  const values = Array.from({ length: 36 }, (_, i) => (i % 12 === 11 ? 1500 : i % 12 === 1 ? 700 : 1000) + i * 5);
  const s = seasonality(values, values.map((_, i) => Date.UTC(2023, i, 1)), 'month');
  assert.equal(s.found, true);
  assert.equal(s.peak.name, 'Aralık');
  assert.equal(s.trough.name, 'Şubat');
  const { facts } = analyzeTrend(periodSeries(monthly(values, { start: [2023, 0] }), { measure: 'Ciro', time: 'Tarih' }));
  const f = byKind(facts, 'trend.season');
  assert.match(writeInsight(f).text, /^Mevsimsellik ipucu: Aralık dönemleri trendin %\d+ üzerinde/);
  const flat = seasonality(Array(24).fill(100), Array.from({ length: 24 }, (_, i) => Date.UTC(2023, i, 1)), 'month');
  assert.equal(flat.found, false);
});

test('trend: fastest growing and shrinking categories (last 3 vs previous 3 periods)', () => {
  const values = Array.from({ length: 8 }, (_, i) => [100 + (i >= 5 ? 50 : 0), 100 - (i >= 5 ? 40 : 0), 100]);
  const { facts } = analyzeTrend(periodSeries(monthly(values, { regions: ['Kuzey', 'Güney', 'Doğu'] }), { measure: 'Ciro', time: 'Tarih', breakdown: 'Bölge' }), { breakdown: 'Bölge' });
  const d = byKind(facts, 'trend.categories').data;
  assert.equal(d.top.label, 'Kuzey');
  assert.equal(d.top.pct, 50);
  assert.equal(d.bottom.label, 'Güney');
  assert.equal(d.bottom.pct, -40);
});

// ---------- Not enough data ----------

test('not enough data: the analyses say what is missing instead of guessing', () => {
  const three = runAnalysis(monthly([10, 20, 30]), cfg({ grain: 'month' }));
  const t = byKind(three.trend, 'insufficient');
  assert.equal(t.text, 'Trend için en az 6 ay gerekir, veride 3 var.');
  assert.ok(!kinds(three.trend).includes('trend.direction'), 'no slope from 3 points');
  assert.match(byKind(three.anomaly, 'insufficient').text, /^Zaman serisinde anomali taraması için en az 7 ay gerekir, veride 3 var\.$/);

  const one = runAnalysis(monthly([10]), cfg({ grain: 'month' }));
  assert.equal(byKind(one.trend, 'insufficient').text, 'Trend için en az 6 ay gerekir, veride 1 var.');
  assert.ok(!byKind(one.summary, 'summary.total').data.change, 'no change with a single period');

  const eighteen = runAnalysis(monthly(Array.from({ length: 18 }, (_, i) => 100 + i)), cfg());
  assert.ok(eighteen.trend.some((x) => x.text === 'Mevsimsellik için en az 24 ay gerekir, veride 18 var.'));

  const fourCats = runAnalysis(monthly(Array.from({ length: 3 }, () => [1, 2, 3, 4]), { regions: ['A', 'B', 'C', 'D'] }), cfg({ breakdown: 'Bölge', grain: 'month' }));
  assert.equal(byKind(fourCats.summary, 'insufficient').text, 'Yoğunlaşma (Pareto) için en az 5 farklı değerli bir kırılım gerekir; en çok değerli kolonda (Bölge) 4 değer var.');

  const noTime = runAnalysis(monthly([1, 2, 3]), cfg({ time: null }));
  assert.equal(noTime.trend[0].kind, 'trend.noTime');
  assert.match(noTime.trend[0].text, /tarih kolonu gerekir/);

  const empty = runAnalysis({ columns: COLS, rows: [] }, cfg());
  assert.equal(empty.summary[0].text, 'Filtrelere uyan satır yok (0 satır); analiz yapılamadı.');
});

// ---------- Anomalies ----------

test('anomalies: a planted jump and drop are found with expected value, deviation and severity', () => {
  const r = rng(3);
  const values = Array.from({ length: 24 }, () => 1000 + (r() - 0.5) * 100);
  values[9] = 2000; // jump
  values[17] = 400; // drop
  const t = monthly(values);
  const { facts, marks } = analyzeAnomalies(t, periodSeries(t, { measure: 'Ciro', time: 'Tarih' }), { measure: 'Ciro' });
  const time = facts.filter((f) => f.kind === 'anomaly.time');
  assert.deepEqual(time.map((f) => f.data.label).sort(), ['Haz 2025', 'Eki 2024'].sort());
  const jump = time.find((f) => f.data.label === 'Eki 2024').data;
  assert.equal(jump.direction, 'up');
  assert.ok(Math.abs(jump.expected - 1000) < 60, `expected ≈ 1000 (${jump.expected})`);
  assert.ok(jump.devPct > 80 && jump.devPct < 120);
  assert.equal(jump.severity, 'high');
  const drop = time.find((f) => f.data.label === 'Haz 2025').data;
  assert.equal(drop.direction, 'down');
  assert.equal(marks.length, 2);
  assert.ok(time.every((f) => f.rows.length === 1), 'rows behind each anomaly (one per month here)');
});

test('anomalies: no false alarm on a noisy series without spikes', () => {
  for (const seed of [11, 12, 13, 14, 15]) {
    const r = rng(seed);
    const values = Array.from({ length: 24 }, () => 1000 + (r() - 0.5) * 200);
    const t = monthly(values);
    const { facts } = analyzeAnomalies(t, periodSeries(t, { measure: 'Ciro', time: 'Tarih' }), { measure: 'Ciro' });
    assert.ok(!facts.some((f) => f.kind === 'anomaly.time'), `seed ${seed}`);
    const none = facts.find((f) => f.kind === 'anomaly.none' && f.data.scope === 'time');
    assert.ok(none.data.maxZ < Z_THRESHOLD);
  }
});

test('anomalies: a category departing from its own history; IQR outlier rows', () => {
  const values = Array.from({ length: 12 }, (_, i) => [100 + (i % 3), 200 + (i % 2) * 3, i === 7 ? 600 : 50 + (i % 2)]);
  const t = monthly(values, { regions: ['A', 'B', 'C'] });
  t.rows.push(['2024-03-10', 'A', 5000, null]); // one huge row
  const series = periodSeries(t, { measure: 'Ciro', time: 'Tarih', breakdown: 'Bölge' });
  const { facts } = analyzeAnomalies(t, series, { measure: 'Ciro', breakdown: 'Bölge' });
  const cat = facts.filter((f) => f.kind === 'anomaly.category');
  assert.ok(cat.some((f) => f.data.category === 'C' && f.data.label === 'Ağu 2024' && f.data.direction === 'up'), 'C in August');
  const iqr = facts.find((f) => f.kind === 'anomaly.values' && f.data.column === 'Ciro');
  assert.ok(iqr.data.count >= 1);
  const row = facts.find((f) => f.kind === 'anomaly.value' && f.data.column === 'Ciro');
  assert.equal(row.data.actual, 5000);
  assert.equal(row.rows[0], t.rows.length - 1, 'points at the row index');
  assert.equal(row.data.severity, 'high');
});

// ---------- Summary ----------

test('summary: total and change, rankings with shares, Pareto, target and below-target breakdowns', () => {
  const regions = ['A', 'B', 'C', 'D', 'E', 'F'];
  const values = Array.from({ length: 6 }, (_, i) => [60, 50, 40, 30, 20, 10].map((v) => v + i));
  const t = monthly(values, { regions });
  t.rows.forEach((r) => { r[3] = r[1] === 'A' ? 50 : 40; });
  const series = periodSeries(t, { measure: 'Ciro', time: 'Tarih', grain: 'month' });
  const { facts } = analyzeSummary(t, series, { measure: 'Ciro', breakdown: 'Bölge', target: 'Hedef', quality: { rawRows: 40, cleanRows: 36, removedRows: 4, changedRows: 3, changedCells: 5, flaggedCells: 1 } });
  const total = byKind(facts, 'summary.total').data;
  assert.equal(total.value, t.rows.reduce((s, r) => s + r[2], 0));
  assert.equal(total.change.label, 'Haz 2024');
  const rank = byKind(facts, 'summary.ranking').data;
  assert.deepEqual(rank.top.map((x) => x.label), ['A', 'B', 'C']);
  assert.deepEqual(rank.bottom.map((x) => x.label), ['F', 'E', 'D']);
  assert.ok(Math.abs(rank.top.reduce((s, x) => s + x.share, 0) + rank.bottom.reduce((s, x) => s + x.share, 0) - 100) < 1e-9);
  const pareto = byKind(facts, 'summary.pareto').data;
  assert.equal(pareto.column, 'Bölge');
  assert.equal(pareto.topN, 2, 'ceil(6 × 20 %)');
  const tgt = byKind(facts, 'summary.target').data;
  assert.equal(tgt.ratio, (total.value / t.rows.reduce((s, r) => s + r[3], 0)) * 100);
  assert.deepEqual(tgt.below.worst.map((x) => x.label), ['F', 'E', 'D']);
  assert.match(writeInsight(byKind(facts, 'summary.quality')).text, /40 ham satırdan 4 satır çıkarıldı, 3 satırda 5 hücre düzeltildi, 1 hücre aykırı/);
});

// ---------- Narrative ----------

test('narrative: every sentence comes from a calculation and has a number', () => {
  assert.throws(() => writeInsight({ id: 'x', kind: 'summary.total', data: { agg: 'sum', value: 1, rows: 1 } }), NarrativeError, 'no calculation, no sentence');
  assert.throws(() => writeInsight({ id: 'x', kind: 'nope', data: {}, calc: { method: 'm', formula: 'f', inputs: [] } }), NarrativeError);
  const x = writeInsight({ id: 't', tab: 'trend', kind: 'trend.previous', data: { label: 'Kas 2026', prevLabel: 'Eki 2026', a: 36_275_565, b: 71_864_812, pct: 98.11, unit: 'ay' }, calc: { method: 'm', formula: 'f', inputs: [{ label: 'a', value: 36_275_565, as: 'value' }] } }, { fmt: { format: 'currency', currency: 'TRY' } });
  assert.equal(x.text, 'Son ay (Kas 2026) önceki aya (Eki 2026) göre ▲ +%98,1 (36,3 mn ₺ → 71,9 mn ₺).');
  assert.equal(x.calc.inputs[0].text, '₺36.275.565', 'inputs in full');
  assert.deepEqual(x.shown.map((s) => s.text), ['+%98,1', '36,3 mn ₺', '71,9 mn ₺']);
  const w = writeInsight({ id: 'w', tab: 'trend', kind: 'trend.previous', data: { label: 'Ç3 2026', prevLabel: 'Ç2 2026', a: 10, b: 8, pct: -20, unit: 'çeyrek' }, calc: { method: 'm', formula: 'f', inputs: [] } });
  assert.equal(w.text, 'Son çeyrek (Ç3 2026) önceki çeyreğe (Ç2 2026) göre ▼ −%20 (10 → 8).', 'Turkish case ending, true minus sign');
});

// ---------- The sample file ----------

test('sample: the planted anomalies are found and every insight is a calculated Turkish sentence', async () => {
  const { clean } = await loadCleanSample();
  const r = runAnalysis(clean, cfg({ measure: 'Ciro (TL)', breakdown: 'Bölge', target: 'Hedef (TL)' }), { quality: clean.summary });
  const all = [...r.summary, ...r.trend, ...r.anomaly];
  for (const x of all) {
    assert.ok(x.calc.method && x.calc.formula, `${x.id}: calculation`);
    assert.ok(/\d/.test(x.text), `${x.id}: has a number`);
    assert.ok(!/\d\.\d{1,2}(?!\d)/.test(x.text), `${x.id}: no English decimal point: ${x.text}`);
    for (const s of x.shown) assert.ok(x.text.includes(s.text), `${x.id}: shows ${s.text}`);
  }
  assert.ok(r.summary.length >= 3 && r.summary.length <= 6, '3–6 summary points');
  const time = r.anomaly.filter((x) => x.kind === 'anomaly.time').map((x) => x.data.label);
  assert.deepEqual(time.sort(), ['Haz 2026', 'Kas 2026']);
  const cat = r.anomaly.filter((x) => x.kind === 'anomaly.category').map((x) => `${x.data.category} ${x.data.label}`);
  assert.ok(cat.includes('Güneydoğu Haz 2026') && cat.includes('Marmara Kas 2026'), cat.join(', '));
  // The 10 planted rows (×40 quantity / ×80 unit price) are the 10 most extreme revenues.
  const planted = [174, 1057, 2194, 2247, 2667, 2855, 3223, 3258, 3587, 4703];
  const ciro = r.anomaly.filter((x) => x.kind === 'anomaly.value' && x.data.column === 'Ciro (TL)');
  assert.equal(ciro.length, 5);
  assert.ok(ciro.every((x) => planted.includes(x.data.rowNo) && x.severity === 'high'));
  const ratio = r.anomaly.find((x) => x.kind === 'anomaly.value' && x.data.column === 'Gerçekleşme %');
  assert.equal(ratio.data.rowNo, 1057);
  assert.match(ratio.text, /^Gerçekleşme % = %106\.222 \(satır 1\.057/);
  assert.ok(r.trend.some((x) => x.text === 'Mevsimsellik için en az 24 ay gerekir, veride 18 var.'));
  // Copy text and CSV rows carry every insight with its calculation.
  const text = resultText(r);
  for (const x of all) assert.ok(text.includes(x.text));
  const rows = resultRows(r);
  assert.equal(rows.length, all.length + 1);
  assert.equal(rows[0].length, 9);
});

test('cleaning summary counts corrected rows apart from format conversions', async () => {
  const { clean } = await loadCleanSample();
  assert.equal(clean.summary.removedRows, 41);
  assert.equal(clean.summary.changedRows, 1010);
  assert.equal(clean.summary.changedCells, 1112);
  assert.ok(clean.summary.convertedCells > 30000);
});

// ---------- Worker handlers ----------

test('worker handlers: the table once, then filters; filtered analyses; table missing', async () => {
  const { clean } = await loadCleanSample();
  const shared = {};
  const h = createAnalysisHandlers(shared);
  assert.throws(() => h.analyze({ key: 'k1', filters: emptyFilters(), config: cfg() }), new RegExp(TABLE_MISSING));
  assert.deepEqual(h.analysisTable({ key: 'k1', clean: { columns: clean.columns, rows: clean.rows }, derived: [], quality: clean.summary }), { key: 'k1', rows: 5000 });
  const config = configFromWidget(clean, { fields: { x: 'Tarih', y: 'Ciro (TL)', series: 'Bölge', target: 'Hedef (TL)' } });
  const all = h.analyze({ key: 'k1', filters: emptyFilters(), timeColumn: 'Tarih', config });
  assert.equal(all.rows, 5000);
  const marmara = h.analyze({ key: 'k1', filters: { ...emptyFilters(), dims: [{ column: 'Bölge', values: ['Marmara'] }] }, timeColumn: 'Tarih', config });
  assert.ok(marmara.rows < 5000 && marmara.rows > 1000);
  assert.equal(marmara.totalRows, 5000);
  assert.match(marmara.summary[0].text, new RegExp(`\\(${new Intl.NumberFormat('tr-TR').format(marmara.rows)} satır\\)`));
  // Row indices point into the whole table (for "Tabloda göster").
  const a = all.anomaly.find((x) => x.kind === 'anomaly.time');
  assert.ok(a.rows.every((i) => clean.rows[i][0].startsWith(a.data.label === 'Haz 2026' ? '2026-06' : '2026-11')));
  // The result crosses the worker boundary.
  assert.doesNotThrow(() => structuredClone(all));
  assert.ok(analysisChoices(clean).measures.includes('Ciro (TL)'));
});

test('sample: an aggregate measure and Pareto column choice', async () => {
  const { clean } = await loadCleanSample();
  assert.equal(paretoColumn(clean, 'Bölge').name, 'Müşteri No', 'Bölge has 6 values: the id column is used');
  const pct = configFromWidget(clean, { fields: { y: 'Gerçekleşme %' } });
  assert.equal(pct.aggregation, 'avg', 'a rate is averaged, not summed');
  const r = runAnalysis(clean, pct);
  assert.match(r.summary[0].text, /^Ortalama Gerçekleşme %: /);
});
