// Period series for the analyses: the measure per period (day, week, month,
// quarter) with empty periods filled in, incomplete first / last periods
// detected, and the same series per category of a breakdown column.
// Pure module: no DOM, no store.

import { aggregate, bucketStart, bucketLabel, timeOf, columnIndex, isCalcColumn, calcValue } from '../charts/aggregate.js?v=10.1';
import { categoryKey } from '../templates/filters.js?v=10.1';

export const DAY = 86_400_000;

export const GRAIN_WORDS = Object.freeze({ day: 'gün', week: 'hafta', month: 'ay', quarter: 'çeyrek' });
export const ANALYSIS_GRAINS = Object.freeze(['day', 'week', 'month', 'quarter']);

// Grain for the analyses, chosen so that a series has roughly 12–60 periods:
//   ≤ 31 days -> day, ≤ 183 days -> week, ≤ 4 years -> month, longer -> quarter.
export const GRAIN_RULES = Object.freeze([
  { grain: 'day', maxDays: 31 },
  { grain: 'week', maxDays: 183 },
  { grain: 'month', maxDays: 1461 },
  { grain: 'quarter', maxDays: Infinity },
]);

export function chooseGrain(minMs, maxMs) {
  const days = (maxMs - minMs) / DAY;
  return GRAIN_RULES.find((r) => days <= r.maxDays).grain;
}

export function nextBucket(ms, grain) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (grain) {
    case 'day': return ms + DAY;
    case 'week': return ms + 7 * DAY;
    case 'month': return Date.UTC(y, m + 1, 1);
    case 'quarter': return Date.UTC(y, m + 3, 1);
    default: return Date.UTC(y + 1, 0, 1);
  }
}

// The same period one year earlier (null when the grain has none).
export function samePeriodLastYear(ms, grain) {
  const d = new Date(ms);
  switch (grain) {
    case 'month':
    case 'quarter':
      return Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), 1);
    case 'week':
    case 'day':
      return ms - 364 * DAY; // 52 weeks: the same weekday
    default:
      return null;
  }
}

// Value of a list of rows for the measure (calculated measures use the group sums).
function valueOfRows(table, mi, agg, rows) {
  if (mi < 0) return rows.length;
  const col = table.columns[mi];
  if (isCalcColumn(col)) return calcValue(table, col, rows);
  return aggregate(rows.map((r) => r[mi]), agg);
}

// Typical gap between consecutive dates (median), used to tell a period that
// is cut short from data recorded once a month.
function typicalGap(times) {
  const days = [...new Set(times.map((t) => Math.floor(t / DAY)))].sort((a, b) => a - b);
  if (days.length < 2) return DAY;
  const gaps = [];
  for (let i = 1; i < days.length; i++) gaps.push(days[i] - days[i - 1]);
  gaps.sort((a, b) => a - b);
  return gaps[gaps.length >> 1] * DAY;
}

// options: { measure (null = row count), time, grain ('auto' | day | week |
//            month | quarter), aggregation ('sum'), breakdown (column or null) }
// Returns null when the time column is missing or has no date. Otherwise {
//   grain, grainAuto, days, extent: { min, max },
//   periods: [{ time, label, value, count }],
//   usable: { from, to }       index range (to exclusive) of complete periods
//   partial: { first: bool, last: bool }
//   undated: rows without a date (left out),
//   categories: [{ label, values: [...] }] | null   (same periods)
//   rowsOf(i, category?) -> row arrays of a period
// }
export function periodSeries(table, { measure = null, time, grain = 'auto', aggregation = 'sum', breakdown = null } = {}) {
  const ti = columnIndex(table, time);
  if (ti < 0) return null;
  const mi = measure ? columnIndex(table, measure) : -1;
  if (measure && mi < 0) return null;
  const bi = breakdown ? columnIndex(table, breakdown) : -1;
  const agg = mi < 0 ? 'count' : aggregation;

  const stamped = [];
  let undated = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const r of table.rows) {
    const t = timeOf(r[ti]);
    if (t === null) { undated++; continue; }
    stamped.push([t, r]);
    if (t < min) min = t;
    if (t > max) max = t;
  }
  if (!stamped.length) return null;
  const auto = !grain || grain === 'auto';
  const g = auto ? chooseGrain(min, max) : grain;

  const starts = [];
  for (let s = bucketStart(min, g); s <= max; s = nextBucket(s, g)) starts.push(s);
  const index = new Map(starts.map((s, i) => [s, i]));
  const rowsBy = starts.map(() => []);
  const catRows = new Map(); // label -> rows per period
  for (const [t, r] of stamped) {
    const i = index.get(bucketStart(t, g));
    rowsBy[i].push(r);
    if (bi >= 0) {
      const k = categoryKey(r[bi]);
      if (!catRows.has(k)) catRows.set(k, starts.map(() => []));
      catRows.get(k)[i].push(r);
    }
  }
  // An empty period is 0 for sums and counts, missing for the other aggregations.
  const emptyValue = agg === 'sum' || agg === 'count' || agg === 'distinct' ? 0 : null;
  const val = (rows) => (rows.length ? valueOfRows(table, mi, agg, rows) : emptyValue);

  const periods = starts.map((s, i) => ({ time: s, label: bucketLabel(s, g), value: val(rowsBy[i]), count: rowsBy[i].length }));

  // A first or last period the data covers only in part (data starts or ends
  // inside it by more than the usual gap between dates).
  const slack = Math.max(DAY, typicalGap(stamped.map((x) => x[0]))) * 1.5;
  const n = periods.length;
  const lastEnd = nextBucket(starts[n - 1], g);
  const partial = {
    first: n > 1 && min - starts[0] + DAY > slack,
    last: n > 1 && lastEnd - max > slack,
  };
  const usable = { from: partial.first ? 1 : 0, to: partial.last ? n - 1 : n };

  const categories = bi >= 0
    ? [...catRows].map(([label, list]) => ({ label, values: list.map(val), counts: list.map((x) => x.length) }))
    : null;

  return {
    grain: g,
    grainAuto: auto,
    days: Math.round((max - min) / DAY) + 1,
    extent: { min, max },
    periods,
    usable,
    partial,
    undated,
    categories,
    measure,
    timeColumn: time,
    aggregation: agg,
    rowsOf(i, category = null) {
      if (category === null) return rowsBy[i];
      return catRows.get(category)?.[i] ?? [];
    },
  };
}

// Values of the complete periods: { values, periods, offset }.
export function usableSlice(series, values = series.periods.map((p) => p.value)) {
  const { from, to } = series.usable;
  return { values: values.slice(from, to), periods: series.periods.slice(from, to), offset: from };
}
