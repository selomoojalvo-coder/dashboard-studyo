// Column statistics: empties, distinct, min/max/mean/median/std, top values,
// date range and frequency, and the small distribution used by the mini chart.
// Pure module.

import { compareTR } from '../locale/text.js?v=11.1';
import { DAY_MS, detectFrequency, formatMonth, formatShortDate } from '../locale/dates.js?v=11.1';
import { formatCompact } from '../locale/numbers.js?v=11.1';

// Numbers: ignores NaN. Standard deviation is the sample deviation (n − 1).
export function numericSummary(values) {
  const nums = [];
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
  const n = nums.length;
  if (n === 0) return { count: 0, sum: 0, min: null, max: null, mean: null, median: null, std: null, q1: null, q3: null };
  nums.sort((a, b) => a - b);
  let sum = 0;
  for (const v of nums) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of nums) sq += (v - mean) ** 2;
  return {
    count: n,
    sum,
    min: nums[0],
    max: nums[n - 1],
    mean,
    median: quantileSorted(nums, 0.5),
    std: n > 1 ? Math.sqrt(sq / (n - 1)) : 0,
    q1: quantileSorted(nums, 0.25),
    q3: quantileSorted(nums, 0.75),
  };
}

// Linear interpolation between closest ranks (same as Excel QUARTILE.INC).
export function quantileSorted(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Equal-width histogram. Few distinct integers get one bar each.
export function histogram(values, maxBins = 12) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return [];
  let min = Infinity;
  let max = -Infinity;
  for (const v of nums) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === max) return [{ from: min, to: max, count: nums.length, label: formatCompact(min) }];
  const distinct = new Set(nums);
  if (distinct.size <= maxBins && nums.every(Number.isInteger)) {
    const counts = new Map();
    for (const v of nums) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([v, c]) => ({ from: v, to: v, count: c, label: formatCompact(v) }));
  }
  const bins = Math.min(maxBins, Math.max(4, Math.ceil(Math.sqrt(nums.length))));
  const width = (max - min) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ from: min + i * width, to: min + (i + 1) * width, count: 0 }));
  for (const v of nums) out[Math.min(bins - 1, Math.floor((v - min) / width))].count++;
  for (const b of out) b.label = `${formatCompact(b.from)} – ${formatCompact(b.to)}`;
  return out;
}

// Most frequent values: { distinct, top: [{ value, count, share }] }.
// Ties are ordered with the Turkish collator.
export function topValues(values, k = 5) {
  const counts = new Map();
  let total = 0;
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
    total++;
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || compareTR(a[0], b[0]))
    .slice(0, k)
    .map(([value, count]) => ({ value, count, share: count / total }));
  return { distinct: counts.size, top };
}

// Text lengths of non-empty values.
export function lengthSummary(values) {
  let n = 0;
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (const v of values) {
    if (typeof v !== 'string' || v === '') continue;
    const len = v.length;
    n++;
    sum += len;
    if (len < min) min = len;
    if (len > max) max = len;
  }
  return n ? { avg: sum / n, min, max } : { avg: 0, min: 0, max: 0 };
}

// Date range, frequency and a bucketed distribution for the mini chart.
export function dateSummary(times) {
  const ts = times.filter((t) => typeof t === 'number' && Number.isFinite(t));
  if (!ts.length) return { count: 0, min: null, max: null, distinctDays: 0, frequency: null, bins: [] };
  let min = Infinity;
  let max = -Infinity;
  for (const t of ts) {
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const freq = detectFrequency(ts);
  const spanDays = (max - min) / DAY_MS;
  let unit = spanDays <= 45 ? 'day' : spanDays <= 7 * 26 ? 'week' : spanDays <= 366 * 4 ? 'month' : 'year';
  // Never finer than the data itself: a monthly series gets monthly buckets.
  const coarsest = { weekly: 'week', monthly: 'month', quarterly: 'month', yearly: 'year' }[freq.frequency];
  const order = ['day', 'week', 'month', 'year'];
  if (coarsest && order.indexOf(coarsest) > order.indexOf(unit)) unit = coarsest;
  const counts = new Map();
  for (const t of ts) {
    const key = bucketStart(t, unit);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Fill empty buckets so gaps show in the chart.
  const bins = [];
  for (let key = bucketStart(min, unit); key <= max; key = nextBucket(key, unit)) {
    bins.push({ from: key, count: counts.get(key) ?? 0, label: unit === 'month' ? formatMonth(key) : unit === 'year' ? String(new Date(key).getUTCFullYear()) : formatShortDate(key) });
    if (bins.length > 400) break;
  }
  return {
    count: ts.length,
    min,
    max,
    distinctDays: new Set(ts.map((t) => Math.floor(t / DAY_MS))).size,
    frequency: freq.frequency,
    frequencyReason: freq.reason,
    bucket: unit,
    bins,
  };
}

function bucketStart(t, unit) {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (unit === 'year') return Date.UTC(y, 0, 1);
  if (unit === 'month') return Date.UTC(y, m, 1);
  const day = Date.UTC(y, m, d.getUTCDate());
  if (unit === 'day') return day;
  const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0
  return day - weekday * DAY_MS;
}

function nextBucket(key, unit) {
  const d = new Date(key);
  if (unit === 'year') return Date.UTC(d.getUTCFullYear() + 1, 0, 1);
  if (unit === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return key + (unit === 'week' ? 7 : 1) * DAY_MS;
}
