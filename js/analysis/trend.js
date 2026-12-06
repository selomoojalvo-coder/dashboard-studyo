// Trend analysis: least-squares slope and R², first-to-last change, moving
// average, growth on the previous period and on the same period last year,
// a seasonality hint, and the fastest growing / shrinking categories.
// Returns facts (numbers + how they were computed); narrative.js writes the
// sentences. Pure module: no DOM, no store.

import { linearRegression, movingAverage, pctChange, mean, isNum } from './stats.js?v=10.1';
import { usableSlice, samePeriodLastYear, GRAIN_WORDS, GRAIN_RULES } from './series.js?v=10.1';
import { MONTH_NAMES_TR } from '../locale/dates.js?v=10.1';
import { compareTR } from '../locale/text.js?v=10.1';
import { BLANK_LABEL } from '../charts/aggregate.js?v=10.1';

export const MIN_TREND_PERIODS = 6;
export const MA_WINDOW = 3;
// R² classes: how much of the period-to-period variation the line explains.
export const R2_CLASSES = Object.freeze([
  { min: 0.7, id: 'strong', label: 'güçlü' },
  { min: 0.4, id: 'moderate', label: 'orta' },
  { min: 0.1, id: 'weak', label: 'zayıf' },
  { min: -Infinity, id: 'none', label: 'yok' },
]);
// Periods needed before a period has its counterpart one year earlier.
export const YOY_MIN = Object.freeze({ day: 365, week: 53, month: 13, quarter: 5 });
// Periods needed for a seasonality hint: two full cycles (weekdays for daily data).
export const SEASON_MIN = Object.freeze({ day: 28, week: 104, month: 24, quarter: 8 });
// A seasonal pattern is reported when the indices differ by at least this many
// points and the peak / trough positions keep their side of the trend in every cycle.
export const SEASON_MIN_SPREAD = 20;

const WEEKDAYS_TR = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

export const r2Class = (r2) => R2_CLASSES.find((c) => r2 >= c.min);

export function insufficient(tab, topic, need, have, unit, extra = {}) {
  return {
    id: `${tab}-${topic}-insufficient`,
    tab,
    kind: 'insufficient',
    data: { topic, need, have, unit, ...extra },
    calc: { method: 'Yeterli veri kuralı', formula: `en az ${need} ${unit} gerekir`, inputs: [{ label: 'Veride', value: have, as: 'count' }, { label: 'Gereken', value: need, as: 'count' }] },
  };
}

function grainRuleText() {
  return GRAIN_RULES.map((r) => (Number.isFinite(r.maxDays) ? `≤ ${r.maxDays} gün → ${GRAIN_WORDS[r.grain]}` : `daha uzun → ${GRAIN_WORDS[r.grain]}`)).join('; ');
}

// Position of a period inside its cycle (month of year, quarter, weekday).
function cyclePosition(ms, grain) {
  const d = new Date(ms);
  if (grain === 'month') return { pos: d.getUTCMonth(), cycle: d.getUTCFullYear(), count: 12, name: (p) => MONTH_NAMES_TR[p], unit: 'ay' };
  if (grain === 'quarter') return { pos: Math.floor(d.getUTCMonth() / 3), cycle: d.getUTCFullYear(), count: 4, name: (p) => `${p + 1}. çeyrek`, unit: 'çeyrek' };
  if (grain === 'day') {
    const wd = (d.getUTCDay() + 6) % 7;
    return { pos: wd, cycle: Math.floor((ms / 86_400_000 + 3) / 7), count: 7, name: (p) => WEEKDAYS_TR[p], unit: 'gün' };
  }
  return { pos: Math.floor(((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) / 7), cycle: d.getUTCFullYear(), count: 53, name: (p) => `${p + 1}. hafta`, unit: 'hafta' };
}

// Seasonal indices: each value divided by the trend line at that point,
// averaged per cycle position (× 100). 100 = on the trend.
export function seasonality(values, times, grain) {
  const fit = linearRegression(values);
  if (!fit) return null;
  const byPos = new Map();
  values.forEach((v, i) => {
    const f = fit.intercept + fit.slope * i;
    if (!isNum(v) || !(f > 0)) return;
    const c = cyclePosition(times[i], grain);
    if (!byPos.has(c.pos)) byPos.set(c.pos, []);
    byPos.get(c.pos).push({ ratio: v / f, cycle: c.cycle });
  });
  const meta = cyclePosition(times[0], grain);
  const indices = [...byPos].filter(([, list]) => list.length >= 2).map(([pos, list]) => ({
    pos,
    name: meta.name(pos),
    index: mean(list.map((x) => x.ratio)) * 100,
    ratios: list.map((x) => x.ratio),
    cycles: list.length,
  }));
  if (indices.length < Math.min(meta.count, 4)) return null;
  indices.sort((a, b) => b.index - a.index);
  const peak = indices[0];
  const trough = indices[indices.length - 1];
  const spread = peak.index - trough.index;
  const consistent = peak.ratios.every((r) => r > 1) && trough.ratios.every((r) => r < 1);
  return { peak, trough, spread, consistent, found: spread >= SEASON_MIN_SPREAD && consistent, positions: indices.length, unit: meta.unit };
}

// series: periodSeries() result. Returns { facts, chart }.
export function analyzeTrend(series, { breakdown = null } = {}) {
  const facts = [];
  const tab = 'trend';
  const g = series.grain;
  const unit = GRAIN_WORDS[g];
  const all = series.periods;
  const { values, periods } = usableSlice(series);
  const n = values.length;

  facts.push({
    id: 'trend-grain',
    tab,
    kind: 'trend.grain',
    data: { grain: g, auto: series.grainAuto, periods: all.length, days: series.days, from: all[0].label, to: all[all.length - 1].label },
    calc: {
      method: series.grainAuto ? 'Dönem, verinin kapsadığı gün sayısına göre seçildi.' : 'Dönemi kullanıcı seçti.',
      formula: series.grainAuto ? grainRuleText() : `seçilen dönem: ${unit}`,
      inputs: [{ label: 'Veri aralığı', value: series.days, as: 'count', suffix: ' gün' }, { label: 'Dönem sayısı', value: all.length, as: 'count' }],
    },
  });
  if (series.partial.last || series.partial.first) {
    const which = series.partial.last && series.partial.first ? 'both' : series.partial.last ? 'last' : 'first';
    facts.push({
      id: 'trend-partial',
      tab,
      kind: 'trend.partial',
      data: { which, first: all[0].label, last: all[all.length - 1].label, minTime: series.extent.min, maxTime: series.extent.max, unit },
      calc: { method: 'Veri, dönemin başında veya sonunda olağan tarih aralığından daha erken kesiliyorsa o dönem eksik sayılır ve trend ile anomali hesaplarına katılmaz.', formula: 'dönem bitişi − son tarih > 1,5 × tarihler arası tipik aralık', inputs: [] },
    });
  }
  if (series.undated) {
    facts.push({
      id: 'trend-undated',
      tab,
      kind: 'trend.undated',
      data: { rows: series.undated },
      calc: { method: 'Tarihi boş satırlar bir döneme yerleştirilemez; zaman serisine katılmadı (toplamlarda yer alır).', formula: 'tarihi boş satır sayısı', inputs: [{ label: 'Satır', value: series.undated, as: 'count' }] },
    });
  }

  const chart = { labels: all.map((p) => p.label), times: all.map((p) => p.time), values: all.map((p) => p.value), usable: series.usable, ma: null, fit: null, grain: g };

  if (n < MIN_TREND_PERIODS) {
    facts.push(insufficient(tab, 'trend', MIN_TREND_PERIODS, n, unit, { label: 'Trend' }));
    return { facts, chart };
  }

  // Direction and strength: least-squares line through the complete periods.
  const fit = linearRegression(values);
  const avg = fit.meanY;
  const slopePct = avg ? (fit.slope / Math.abs(avg)) * 100 : null;
  const cls = r2Class(fit.r2);
  const direction = cls.id === 'none' ? 'flat' : fit.slope > 0 ? 'up' : 'down';
  facts.push({
    id: 'trend-direction',
    tab,
    kind: 'trend.direction',
    data: { slope: fit.slope, slopePct, r2: fit.r2, strength: cls.label, strengthId: cls.id, direction, n, unit, mean: avg },
    calc: {
      method: 'Tam dönemlere en küçük kareler doğrusu oturtuldu. Eğim dönem başına değişimdir; R² doğrunun dönemler arası farkın ne kadarını açıkladığını gösterir (≥ 0,7 güçlü, 0,4–0,7 orta, 0,1–0,4 zayıf, < 0,1 belirgin trend yok).',
      formula: 'eğim = Σ(x − x̄)(y − ȳ) / Σ(x − x̄)²; R² = [Σ(x − x̄)(y − ȳ)]² / [Σ(x − x̄)² · Σ(y − ȳ)²]; eğim % = eğim / ortalama × 100',
      inputs: [{ label: 'Dönem sayısı', value: n, as: 'count' }, { label: 'Eğim', value: fit.slope, as: 'value' }, { label: 'Dönem ortalaması', value: avg, as: 'value' }, { label: 'R²', value: fit.r2, as: 'r2' }],
    },
  });
  chart.fit = all.map((_, i) => (i >= series.usable.from && i < series.usable.to ? fit.intercept + fit.slope * (i - series.usable.from) : null));

  // First to last complete period.
  const first = periods[0];
  const last = periods[n - 1];
  const fl = pctChange(first.value, last.value);
  if (fl !== null) {
    facts.push({
      id: 'trend-first-last',
      tab,
      kind: 'trend.firstLast',
      data: { from: first.label, to: last.label, a: first.value, b: last.value, pct: fl, unit },
      calc: { method: 'İlk ve son tam dönemin değerleri karşılaştırıldı.', formula: '(son − ilk) / |ilk| × 100', inputs: [{ label: first.label, value: first.value, as: 'value' }, { label: last.label, value: last.value, as: 'value' }] },
    });
  }

  // Moving average: last window against the window before it.
  const ma = movingAverage(all.map((p) => p.value), MA_WINDOW);
  chart.ma = ma.map((v, i) => (i >= series.usable.from + MA_WINDOW - 1 && i < series.usable.to ? v : null));
  const lastI = series.usable.to - 1;
  const prevI = lastI - MA_WINDOW;
  if (prevI >= series.usable.from + MA_WINDOW - 1 && isNum(ma[lastI]) && isNum(ma[prevI])) {
    const ch = pctChange(ma[prevI], ma[lastI]);
    facts.push({
      id: 'trend-ma',
      tab,
      kind: 'trend.movingAverage',
      data: { window: MA_WINDOW, last: ma[lastI], prev: ma[prevI], pct: ch, unit, lastFrom: all[lastI - MA_WINDOW + 1].label, lastTo: all[lastI].label, prevFrom: all[prevI - MA_WINDOW + 1].label, prevTo: all[prevI].label },
      calc: { method: `${MA_WINDOW} dönemlik hareketli ortalama: son ${MA_WINDOW} tam dönemin ortalaması, kendinden önceki ${MA_WINDOW} dönemin ortalamasıyla karşılaştırıldı.`, formula: `ort(son ${MA_WINDOW}) ; (ort(son ${MA_WINDOW}) − ort(önceki ${MA_WINDOW})) / |ort(önceki ${MA_WINDOW})| × 100`, inputs: [{ label: `${all[lastI - MA_WINDOW + 1].label} – ${all[lastI].label}`, value: ma[lastI], as: 'value' }, { label: `${all[prevI - MA_WINDOW + 1].label} – ${all[prevI].label}`, value: ma[prevI], as: 'value' }] },
    });
  }

  // Previous period.
  const prev = periods[n - 2];
  const pop = pctChange(prev.value, last.value);
  if (pop !== null) {
    facts.push({
      id: 'trend-pop',
      tab,
      kind: 'trend.previous',
      data: { label: last.label, prevLabel: prev.label, a: prev.value, b: last.value, pct: pop, unit },
      calc: { method: 'Son tam dönem bir önceki dönemle karşılaştırıldı.', formula: '(son dönem − önceki dönem) / |önceki dönem| × 100', inputs: [{ label: prev.label, value: prev.value, as: 'value' }, { label: last.label, value: last.value, as: 'value' }] },
    });
  }

  // Same period last year.
  const yoyNeed = YOY_MIN[g];
  const lyTime = samePeriodLastYear(last.time, g);
  const ly = periods.find((p) => p.time === lyTime);
  if (ly && pctChange(ly.value, last.value) !== null) {
    const pct = pctChange(ly.value, last.value);
    facts.push({
      id: 'trend-yoy',
      tab,
      kind: 'trend.yoy',
      data: { label: last.label, lyLabel: ly.label, a: ly.value, b: last.value, pct, unit },
      calc: { method: 'Son tam dönem geçen yılın aynı dönemiyle karşılaştırıldı.', formula: '(son dönem − geçen yıl aynı dönem) / |geçen yıl aynı dönem| × 100', inputs: [{ label: ly.label, value: ly.value, as: 'value' }, { label: last.label, value: last.value, as: 'value' }] },
    });
  } else if (n < yoyNeed) {
    facts.push(insufficient(tab, 'yoy', yoyNeed, n, unit, { label: 'Geçen yılla karşılaştırma' }));
  }

  // Seasonality hint.
  const seasonNeed = SEASON_MIN[g];
  if (n < seasonNeed) {
    facts.push(insufficient(tab, 'season', seasonNeed, n, unit, { label: 'Mevsimsellik' }));
  } else {
    const s = seasonality(values, periods.map((p) => p.time), g);
    if (s) {
      facts.push({
        id: 'trend-season',
        tab,
        kind: 'trend.season',
        data: { ...s, peakName: s.peak.name, troughName: s.trough.name, peakIndex: s.peak.index, troughIndex: s.trough.index, cycles: Math.min(s.peak.cycles, s.trough.cycles) },
        calc: {
          method: `Her dönem trend doğrusuna bölündü ve ${s.unit} konumuna göre ortalandı (100 = trend üzerinde). Fark en az ${SEASON_MIN_SPREAD} puansa ve en yüksek / en düşük konum her döngüde trendin aynı tarafında kalıyorsa mevsimsellik ipucu verilir.`,
          formula: 'endeks = ort(değer / trend değeri) × 100; fark = en yüksek endeks − en düşük endeks',
          inputs: [{ label: s.peak.name, value: s.peak.index, as: 'num' }, { label: s.trough.name, value: s.trough.index, as: 'num' }, { label: 'Fark (puan)', value: s.spread, as: 'num' }],
        },
      });
    }
  }

  // Fastest growing and shrinking categories: last 3 complete periods against the 3 before.
  if (series.categories && series.categories.length >= 2) {
    const { from, to } = series.usable;
    const w = MA_WINDOW;
    if (to - from >= 2 * w) {
      const sumOf = (vals, a, b) => vals.slice(a, b).reduce((s, v) => s + (isNum(v) ? v : 0), 0);
      const rows = series.categories.filter((c) => c.label !== BLANK_LABEL).map((c) => {
        const recent = sumOf(c.values, to - w, to);
        const before = sumOf(c.values, to - 2 * w, to - w);
        return { label: c.label, recent, before, pct: before > 0 ? pctChange(before, recent) : null };
      }).filter((r) => r.pct !== null);
      if (rows.length >= 2) {
        rows.sort((a, b) => b.pct - a.pct || compareTR(a.label, b.label));
        const top = rows[0];
        const bottom = rows[rows.length - 1];
        const rangeText = `${all[to - w].label} – ${all[to - 1].label} / ${all[to - 2 * w].label} – ${all[to - w - 1].label}`;
        facts.push({
          id: 'trend-categories',
          tab,
          kind: 'trend.categories',
          data: { breakdown, top, bottom, count: rows.length, shrinking: rows.filter((r) => r.pct < 0).length, growing: rows.filter((r) => r.pct > 0).length, window: w, unit, range: rangeText },
          calc: {
            method: `Her ${breakdown} değeri için son ${w} tam dönemin toplamı, kendinden önceki ${w} dönemin toplamıyla karşılaştırıldı.`,
            formula: `(son ${w} dönem − önceki ${w} dönem) / önceki ${w} dönem × 100`,
            inputs: [
              { label: `${top.label}: son ${w}`, value: top.recent, as: 'value' }, { label: `${top.label}: önceki ${w}`, value: top.before, as: 'value' },
              { label: `${bottom.label}: son ${w}`, value: bottom.recent, as: 'value' }, { label: `${bottom.label}: önceki ${w}`, value: bottom.before, as: 'value' },
            ],
          },
        });
      }
    }
  }
  return { facts, chart };
}
