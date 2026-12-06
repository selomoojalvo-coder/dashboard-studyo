// Aggregation for widgets: group by, the seven aggregations, sorting, top N with
// an "Diğer" (other) bucket, time buckets, moving average, waterfall steps,
// 100% stacking and KPI values. Pure module: no DOM, no ECharts, no store.
// Runs in the browser, in the worker and in Node tests.
//
// A table is { columns: [{ name, type, role, currency }], rows: [[...], ...] },
// the shape of store.clean (numbers are numbers, dates ISO strings, missing null).

import { compareTR, foldTR } from '../locale/text.js?v=11.1';
import { MONTH_NAMES_TR } from '../locale/dates.js?v=11.1';

export const OTHER_LABEL = 'Diğer';

export const AGGREGATIONS = Object.freeze([
  { id: 'sum', label: 'Toplam' },
  { id: 'avg', label: 'Ortalama' },
  { id: 'count', label: 'Adet' },
  { id: 'distinct', label: 'Benzersiz adet' },
  { id: 'min', label: 'Min' },
  { id: 'max', label: 'Maks' },
  { id: 'median', label: 'Medyan' },
]);
const AGG_IDS = new Set(AGGREGATIONS.map((a) => a.id));
export const aggregationLabel = (id) => AGGREGATIONS.find((a) => a.id === id)?.label ?? id;

const isMissing = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function median(sorted) {
  const n = sorted.length;
  if (!n) return null;
  const mid = n >> 1;
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// values may hold nulls. count counts filled values; distinct counts distinct
// filled values (text compared as written). The other aggregations use the
// numeric values only and return null when there is none.
export function aggregate(values, agg = 'sum') {
  if (!AGG_IDS.has(agg)) throw new Error(`Unknown aggregation: ${agg}`);
  if (agg === 'count') return values.reduce((n, v) => (isMissing(v) ? n : n + 1), 0);
  if (agg === 'distinct') return new Set(values.filter((v) => !isMissing(v)).map(String)).size;
  const nums = [];
  for (const v of values) {
    const n = toNumber(v);
    if (n !== null) nums.push(n);
  }
  if (!nums.length) return null;
  switch (agg) {
    case 'sum':
      return nums.reduce((a, b) => a + b, 0);
    case 'avg':
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'min':
      return nums.reduce((a, b) => (b < a ? b : a));
    case 'max':
      return nums.reduce((a, b) => (b > a ? b : a));
    case 'median':
      return median(nums.sort((a, b) => a - b));
    default:
      return null;
  }
}

// ---------- Columns ----------

export function columnIndex(table, name) {
  if (name === null || name === undefined) return -1;
  return table.columns.findIndex((c) => c.name === name);
}

export function requireColumn(table, name) {
  const i = columnIndex(table, name);
  if (i < 0) throw new Error(`Kolon bulunamadı: ${name}`);
  return i;
}

const DATE_TYPES = new Set(['date', 'datetime']);
export const isTimeColumn = (col) => Boolean(col) && (DATE_TYPES.has(col.type) || col.role === 'time');

// ---------- Time buckets ----------

export const GRAINS = Object.freeze([
  { id: 'day', label: 'Gün' },
  { id: 'week', label: 'Hafta' },
  { id: 'month', label: 'Ay' },
  { id: 'quarter', label: 'Çeyrek' },
  { id: 'year', label: 'Yıl' },
]);

const SHORT_MONTHS = MONTH_NAMES_TR.map((m) => m.slice(0, 3));

// ISO text ("2026-12-06", "2026-12-06T09:30:00"), Date or epoch ms -> UTC ms.
// Parsed date strings: a column repeats a few thousand distinct dates over
// many rows, so each string is parsed once (cleared when it grows large).
const timeCache = new Map();
export function timeOf(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let t = timeCache.get(v);
  if (t === undefined) {
    if (timeCache.size > 50000) timeCache.clear();
    t = parseTime(v);
    timeCache.set(v, t);
  }
  return t;
}

function parseTime(v) {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
}

// Picks a grain so that a chart shows a readable number of periods.
export function autoGrain(minMs, maxMs) {
  const days = (maxMs - minMs) / 86_400_000;
  if (days <= 45) return 'day';
  if (days <= 200) return 'week';
  if (days <= 1100) return 'month';
  if (days <= 3650) return 'quarter';
  return 'year';
}

// Bucket start (UTC ms) for a time and grain. Weeks start on Monday.
export function bucketStart(ms, grain) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  switch (grain) {
    case 'day':
      return Date.UTC(y, mo, d.getUTCDate());
    case 'week': {
      const day = (d.getUTCDay() + 6) % 7; // Monday = 0
      return Date.UTC(y, mo, d.getUTCDate() - day);
    }
    case 'month':
      return Date.UTC(y, mo, 1);
    case 'quarter':
      return Date.UTC(y, mo - (mo % 3), 1);
    case 'year':
      return Date.UTC(y, 0, 1);
    default:
      throw new Error(`Unknown grain: ${grain}`);
  }
}

export function bucketLabel(ms, grain) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  switch (grain) {
    case 'day':
    case 'week':
      return `${d.getUTCDate()} ${SHORT_MONTHS[mo]} ${y}`;
    case 'month':
      return `${SHORT_MONTHS[mo]} ${y}`;
    case 'quarter':
      return `Ç${Math.floor(mo / 3) + 1} ${y}`;
    default:
      return String(y);
  }
}

// ---------- Group by ----------

// Text key of a category value. Booleans read as Evet/Hayır; missing values
// get their own "(Boş)" group so totals still add up.
export const BLANK_LABEL = '(Boş)';
function categoryKey(v) {
  if (isMissing(v)) return BLANK_LABEL;
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  return String(v);
}

// order: Map(label -> position) of an ordinal column (month names, ranges...).
function sortKeys(groups, sort, valueOf, order = null) {
  const byLabel = order
    ? (a, b) => (order.get(a.label) ?? 1e9) - (order.get(b.label) ?? 1e9) || compareTR(a.label, b.label)
    : (a, b) => compareTR(a.label, b.label);
  const byValue = (a, b) => (valueOf(b) ?? -Infinity) - (valueOf(a) ?? -Infinity) || byLabel(a, b);
  switch (sort) {
    case 'value-asc':
      return groups.sort((a, b) => -byValue(a, b));
    case 'value-desc':
      return groups.sort(byValue);
    case 'label-asc':
      return groups.sort(byLabel);
    case 'label-desc':
      return groups.sort((a, b) => -byLabel(a, b));
    case 'time':
      return groups.sort((a, b) => a.time - b.time);
    default:
      return groups; // 'none': first-seen order
  }
}

// Keeps the first n groups and merges the rest into one "Diğer" group.
// Groups are { label, values: Map<seriesKey, any[]> }; merging the raw values
// keeps average, median, min, max and distinct correct for "Diğer".
export function collapseOther(groups, n, { label = OTHER_LABEL } = {}) {
  if (!Number.isInteger(n) || n < 1 || groups.length <= n) return groups;
  const kept = groups.slice(0, n);
  const other = { key: label, label, other: true, values: new Map(), count: 0 };
  for (const g of groups.slice(n)) {
    other.count += g.count ?? 1;
    for (const [s, list] of g.values) {
      if (!other.values.has(s)) other.values.set(s, []);
      const target = other.values.get(s);
      for (const v of list) target.push(v);
    }
  }
  other.members = groups.length - n;
  return [...kept, other];
}

// Pie rule: more than `max` slices -> the largest max-1 plus "Diğer".
export function limitSlices(groups, max = 7) {
  return groups.length > max ? collapseOther(groups, max - 1) : groups;
}

// ---------- Calculated measures (step 8) ----------
//
// A column with `aggregate` metadata is a measure computed after grouping:
//   { kind: 'formula', compiled }  compiled group formula (derive/expression.js,
//                                  level 'group'): every referenced column is
//                                  summed over the group, then the formula runs
//                                  (Σ Ciro / Σ Hedef, not the mean of row ratios)
//   { kind: 'window', op, base }   base column summed per group, then a running
//                                  calculation across the categories:
//                                  cumulative | share | mom | yoy
// Its row cells are empty; the value only exists for a group of rows.

export const isCalcColumn = (col) => Boolean(col?.aggregate);

// Value of a calculated measure over a list of rows.
export function calcValue(table, col, rows) {
  const a = col.aggregate;
  const sumOf = (name) => {
    const j = columnIndex(table, name);
    return j < 0 ? null : aggregate(rows.map((r) => r[j]), 'sum');
  };
  if (a.kind === 'formula') {
    const cache = new Map();
    return a.compiled.run((name) => {
      if (!cache.has(name)) cache.set(name, sumOf(name));
      return cache.get(name);
    });
  }
  return sumOf(a.base);
}

export const WINDOW_OPS = Object.freeze([
  { id: 'cumulative', label: 'Kümülatif toplam', needsTime: false },
  { id: 'share', label: 'Toplam içindeki pay %', needsTime: false },
  { id: 'mom', label: 'Önceki döneme göre büyüme %', needsTime: true },
  { id: 'yoy', label: 'Geçen yılın aynı dönemine göre büyüme %', needsTime: true },
]);

const growth = (v, prev) => (Number.isFinite(v) && Number.isFinite(prev) && prev !== 0 ? ((v - prev) / Math.abs(prev)) * 100 : null);

// Running calculation over one series' group values (categories in display order).
//   cumulative: running sum (an empty period adds nothing)
//   share:      value / series total × 100
//   mom:        change from the previous period, % (time axis only)
//   yoy:        change from the same period one year earlier, % (time axis only)
export function applyWindow(values, categories, op, { timeX = false, grain = null } = {}) {
  switch (op) {
    case 'cumulative': {
      let run = 0;
      let any = false;
      return values.map((v) => {
        if (Number.isFinite(v)) { run += v; any = true; }
        return any ? run : null;
      });
    }
    case 'share': {
      const sum = values.reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
      return values.map((v) => (Number.isFinite(v) && sum !== 0 ? (v / sum) * 100 : null));
    }
    case 'mom':
      if (!timeX) return values.map(() => null);
      return values.map((v, i) => (i ? growth(v, values[i - 1]) : null));
    case 'yoy': {
      if (!timeX) return values.map(() => null);
      const byTime = new Map(categories.map((c, i) => [c.time, values[i]]));
      return values.map((v, i) => {
        const t = categories[i].time;
        if (!Number.isFinite(t)) return null;
        const d = new Date(t);
        let prev;
        if (grain === 'week' || grain === 'day') prev = byTime.get(t - (grain === 'week' ? 52 * 7 : 364) * 86_400_000);
        else prev = byTime.get(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()));
        return growth(v, prev);
      });
    }
    default:
      return values;
  }
}

// Turns a table into chart data for a widget.
//   widget.fields: { x, y, series }; y may be a list of measures (one series each)
//   widget.aggregation, widget.sort, widget.topN, widget.grain ('auto' default)
// Returns {
//   x: { name, kind: 'time'|'category'|'none', grain },
//   categories: [{ key, label, time?, other? }],
//   series: [{ key, name, measure, values: [number|null], other? }],
//   rowsUsed
// }
// Aggregation cache: the same table (tables are never changed in place; a
// filter or a calculated column gives a new table object) and the same widget
// settings give the same result. Redraws on theme, palette, resize, template
// switch and undo reuse it. Results are shared: callers must not change them.
const pivotCache = new WeakMap();
const PIVOT_CACHE_MAX = 300;
export function pivot(table, widget) {
  const f = widget.fields ?? {};
  const key = JSON.stringify([f.x ?? null, f.y ?? null, f.series ?? null, widget.aggregation ?? null, widget.sort ?? null, widget.topN ?? null, widget.grain ?? null, widget.compare ?? null, widget.seriesTopN ?? null]);
  let byTable = pivotCache.get(table);
  if (!byTable) pivotCache.set(table, (byTable = new Map()));
  if (byTable.has(key)) return byTable.get(key);
  const out = computePivot(table, widget);
  if (byTable.size >= PIVOT_CACHE_MAX) byTable.delete(byTable.keys().next().value);
  byTable.set(key, out);
  return out;
}

function computePivot(table, widget) {
  const f = widget.fields ?? {};
  const measures = [f.y].flat().filter((m) => m !== undefined && m !== null && m !== '');
  const aggs = [widget.aggregation ?? 'sum'].flat();
  const aggOf = (k) => aggs[k] ?? aggs[0];
  const yIdx = measures.map((m) => requireColumn(table, m));
  const xIdx = f.x ? requireColumn(table, f.x) : -1;
  const sIdx = f.series && measures.length <= 1 ? requireColumn(table, f.series) : -1;
  const xCol = xIdx >= 0 ? table.columns[xIdx] : null;
  const timeX = isTimeColumn(xCol);
  const calcCols = yIdx.map((j) => (isCalcColumn(table.columns[j]) ? table.columns[j] : null));
  // Calculated measures collect the rows themselves (see calcValue).
  const cell = (r, k) => (calcCols[k] ? r : r[yIdx[k]]);
  const xOrder = xCol?.order ? new Map(xCol.order.map((v, i) => [String(v), i])) : null;
  // compare: 'year' puts the months of the year on x and one series per year.
  const compareYear = timeX && widget.compare === 'year' && measures.length <= 1;

  let grain = null;
  if (timeX) {
    let min = Infinity;
    let max = -Infinity;
    for (const r of table.rows) {
      const t = timeOf(r[xIdx]);
      if (t === null) continue;
      if (t < min) min = t;
      if (t > max) max = t;
    }
    grain = !widget.grain || widget.grain === 'auto' ? (min <= max ? autoGrain(min, max) : 'month') : widget.grain;
  }

  // Series keys: one per measure, or one per value of the series column.
  const seriesKeys = new Map(); // key -> { key, name, measure }
  if (sIdx < 0 && !compareYear) measures.forEach((m, k) => seriesKeys.set(String(k), { key: String(k), name: m, measure: k }));
  // When counting rows without a measure, count the x column itself (one
  // series, or one per value of the series column).
  const countOnly = !measures.length;
  if (countOnly && !compareYear && sIdx < 0) seriesKeys.set('0', { key: '0', name: 'Adet', measure: 0 });

  const groups = new Map();
  let rowsUsed = 0;
  for (const r of table.rows) {
    let key;
    let time = null;
    if (compareYear) {
      const t = timeOf(r[xIdx]);
      if (t === null) continue;
      const d = new Date(t);
      time = d.getUTCMonth();
      key = String(time);
      const yk = String(d.getUTCFullYear());
      let g = groups.get(key);
      if (!g) {
        g = { key, label: SHORT_MONTHS[time], time, values: new Map(), count: 0 };
        groups.set(key, g);
      }
      g.count++;
      rowsUsed++;
      if (!seriesKeys.has(yk)) seriesKeys.set(yk, { key: yk, name: yk, measure: 0 });
      if (!g.values.has(yk)) g.values.set(yk, []);
      g.values.get(yk).push(countOnly ? 1 : cell(r, 0));
      continue;
    }
    if (xIdx < 0) key = '';
    else if (timeX) {
      const t = timeOf(r[xIdx]);
      if (t === null) continue; // rows without a date cannot be placed on a time axis
      time = bucketStart(t, grain);
      key = String(time);
    } else key = categoryKey(r[xIdx]);

    let g = groups.get(key);
    if (!g) {
      g = { key, label: timeX ? bucketLabel(time, grain) : key, time, values: new Map(), count: 0 };
      groups.set(key, g);
    }
    g.count++;
    rowsUsed++;
    if (countOnly && sIdx < 0) {
      if (!g.values.has('0')) g.values.set('0', []);
      g.values.get('0').push(1);
      continue;
    }
    if (sIdx >= 0) {
      const sk = categoryKey(r[sIdx]);
      if (!seriesKeys.has(sk)) seriesKeys.set(sk, { key: sk, name: sk, measure: 0 });
      if (!g.values.has(sk)) g.values.set(sk, []);
      g.values.get(sk).push(countOnly ? 1 : cell(r, 0));
    } else {
      yIdx.forEach((j, k) => {
        const sk = String(k);
        if (!g.values.has(sk)) g.values.set(sk, []);
        g.values.get(sk).push(cell(r, k));
      });
    }
  }

  const aggFor = (s) => (countOnly ? 'sum' : calcCols[s.measure] ? 'calc' : aggOf(s.measure));
  // Aggregates one list of collected cells for measure k.
  const measureAgg = (list, k) => {
    if (countOnly) return aggregate(list, 'sum');
    if (calcCols[k]) return calcValue(table, calcCols[k], list);
    return aggregate(list, aggOf(k));
  };
  // Ranking value of a group: the first measure aggregated over all its rows.
  const rank = (g) => {
    const all = [];
    for (const list of g.values.values()) for (const v of list) all.push(v);
    return measureAgg(all, 0);
  };
  const cache = new Map();
  const valueOf = (g) => {
    if (!cache.has(g)) cache.set(g, rank(g));
    return cache.get(g);
  };

  let list = [...groups.values()];
  const sort = compareYear ? 'time' : widget.sort ?? (timeX ? 'time' : xOrder ? 'label-asc' : 'value-desc');
  sortKeys(list, timeX && sort === 'none' ? 'time' : sort, valueOf, xOrder);
  if (!timeX && widget.topN) list = collapseOther(list, widget.topN);

  // Series order: by total (largest first) for category series, as declared for measures.
  let seriesList = [...seriesKeys.values()];
  if (compareYear) seriesList.sort((a, b) => Number(a.key) - Number(b.key));
  else if (sIdx >= 0) {
    const totals = new Map(seriesList.map((s) => [s.key, measureAgg(list.flatMap((g) => g.values.get(s.key) ?? []), 0) ?? -Infinity]));
    const sCol = table.columns[sIdx];
    const sOrder = sCol?.order ? new Map(sCol.order.map((v, i) => [String(v), i])) : null;
    if (sOrder) seriesList.sort((a, b) => (sOrder.get(a.name) ?? 1e9) - (sOrder.get(b.name) ?? 1e9) || compareTR(a.name, b.name));
    else seriesList.sort((a, b) => totals.get(b.key) - totals.get(a.key) || compareTR(a.name, b.name));
    if (widget.seriesTopN && seriesList.length > widget.seriesTopN) {
      const keep = seriesList.slice(0, widget.seriesTopN);
      const rest = new Set(seriesList.slice(widget.seriesTopN).map((s) => s.key));
      for (const g of list) {
        const merged = [];
        for (const k of rest) for (const v of g.values.get(k) ?? []) merged.push(v);
        if (merged.length) g.values.set(OTHER_LABEL, merged);
      }
      seriesList = [...keep, { key: OTHER_LABEL, name: OTHER_LABEL, measure: 0, other: true }];
    }
  }

  const categories = list.map((g) => ({ key: g.key, label: g.label, time: g.time ?? undefined, other: g.other || undefined, members: g.members, count: g.count }));
  const seriesValues = (s) => {
    const values = list.map((g) => {
      const vals = g.values.get(s.key);
      if (!vals || !vals.length) return countOnly || aggFor(s) === 'count' || aggFor(s) === 'distinct' ? 0 : null;
      return measureAgg(vals, s.measure);
    });
    const calc = calcCols[s.measure];
    if (!countOnly && calc?.aggregate.kind === 'window') {
      return applyWindow(values, categories, calc.aggregate.op, { timeX: timeX && !compareYear, grain });
    }
    return values;
  };

  return {
    x: compareYear
      ? { name: 'Ay', kind: 'category', grain: 'month', compare: 'year', field: f.x }
      : { name: f.x ?? null, kind: xIdx < 0 ? 'none' : timeX ? 'time' : 'category', grain },
    categories,
    series: seriesList.map((s) => ({
      key: s.key,
      name: s.name,
      measure: measures[s.measure] ?? null,
      aggregation: aggFor(s),
      other: s.other || undefined,
      values: seriesValues(s),
    })),
    rowsUsed,
  };
}

// Single value over a whole table (KPI, gauge).
export function total(table, column, agg = 'sum') {
  if (!column) return table.rows.length;
  const j = requireColumn(table, column);
  const col = table.columns[j];
  if (isCalcColumn(col)) {
    const v = calcValue(table, col, table.rows);
    if (col.aggregate.kind !== 'window') return v;
    // Over the whole table: a running total is the total, a share is 100 %,
    // growth needs periods (null).
    if (col.aggregate.op === 'cumulative') return v;
    if (col.aggregate.op === 'share') return Number.isFinite(v) && v !== 0 ? 100 : null;
    return null;
  }
  return aggregate(table.rows.map((r) => r[j]), agg);
}

// ---------- Derived series ----------

// Trailing moving average; null until `window` values are available. Nulls in
// the input are skipped inside the window (average of the filled values) and
// a window with no filled value gives null.
export function movingAverage(values, window = 3) {
  const w = Math.max(1, Math.floor(window));
  return values.map((_, i) => {
    if (i < w - 1) return null;
    const slice = values.slice(i - w + 1, i + 1).filter((v) => Number.isFinite(v));
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null;
  });
}

// 100% stacking: each category's series values as percent points of the
// category total. Categories that total 0 give 0 for every series.
export function percentStack(series) {
  const n = series[0]?.values.length ?? 0;
  const totals = Array.from({ length: n }, (_, i) => series.reduce((s, x) => s + (Number.isFinite(x.values[i]) ? x.values[i] : 0), 0));
  return series.map((s) => ({ ...s, values: s.values.map((v, i) => (totals[i] ? ((Number.isFinite(v) ? v : 0) / totals[i]) * 100 : 0)) }));
}

// Waterfall steps.
//   mode 'contribution' (categories): each value adds to a running total, then a total bar.
//   mode 'change' (time): first period as a base bar, then the change from the
//   previous period, then the last period as an end bar.
// Returns [{ label, start, end, value, kind: 'base'|'up'|'down'|'total' }].
export function waterfallSteps(labels, values, { mode = 'contribution', totalLabel = 'Toplam' } = {}) {
  const steps = [];
  const nums = values.map((v) => (Number.isFinite(v) ? v : 0));
  if (!nums.length) return steps;
  if (mode === 'change') {
    steps.push({ label: labels[0], start: 0, end: nums[0], value: nums[0], kind: 'base' });
    for (let i = 1; i < nums.length; i++) {
      const delta = nums[i] - nums[i - 1];
      steps.push({ label: labels[i], start: nums[i - 1], end: nums[i], value: delta, kind: delta >= 0 ? 'up' : 'down' });
    }
    steps.push({ label: totalLabel, start: 0, end: nums[nums.length - 1], value: nums[nums.length - 1], kind: 'total' });
    return steps;
  }
  let run = 0;
  nums.forEach((v, i) => {
    steps.push({ label: labels[i], start: run, end: run + v, value: v, kind: v >= 0 ? 'up' : 'down' });
    run += v;
  });
  steps.push({ label: totalLabel, start: 0, end: run, value: run, kind: 'total' });
  return steps;
}

// ---------- Scatter ----------

// Points for a scatter chart. With fields.detail, rows are grouped by that
// column and x / y / size are aggregated per group; otherwise one point per row.
// Each point: { x, y, size, series, label }. Rows missing x or y are skipped.
export function scatterPoints(table, widget, { limit = 5000 } = {}) {
  const f = widget.fields ?? {};
  const xi = requireColumn(table, f.x);
  const yi = requireColumn(table, [f.y].flat()[0]);
  const zi = f.size ? requireColumn(table, f.size) : -1;
  const si = f.series ? requireColumn(table, f.series) : -1;
  const di = f.detail ? requireColumn(table, f.detail) : -1;
  const aggs = [widget.aggregation ?? 'sum'].flat();
  const points = [];
  if (di >= 0) {
    const groups = new Map();
    for (const r of table.rows) {
      const k = categoryKey(r[di]);
      if (!groups.has(k)) groups.set(k, { rows: [], s: si >= 0 ? categoryKey(r[si]) : null });
      groups.get(k).rows.push(r);
    }
    const over = (j, rows, agg) => (isCalcColumn(table.columns[j]) ? calcValue(table, table.columns[j], rows) : aggregate(rows.map((r) => r[j]), agg));
    for (const [label, g] of groups) {
      const x = over(xi, g.rows, aggs[0]);
      const y = over(yi, g.rows, aggs[1] ?? aggs[0]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push({ x, y, size: zi >= 0 ? over(zi, g.rows, aggs[2] ?? aggs[0]) : null, series: g.s, label });
    }
  } else {
    for (const r of table.rows) {
      const x = toNumber(r[xi]);
      const y = toNumber(r[yi]);
      if (x === null || y === null) continue;
      points.push({ x, y, size: zi >= 0 ? toNumber(r[zi]) : null, series: si >= 0 ? categoryKey(r[si]) : null, label: null });
      if (points.length >= limit) break;
    }
  }
  return points;
}

// Pearson correlation; null with fewer than 3 points or no variance.
export function correlation(points) {
  const n = points.length;
  if (n < 3) return null;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const p of points) {
    sxy += (p.x - mx) * (p.y - my);
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// ---------- KPI ----------

// KPI value. With a time column (fields.x), the value is the last period and
// is compared with the period before it; the sparkline holds every period.
// Without one, the value covers the whole table and there is no change.
// target: a number (widget.target) or a column aggregated the same way
// (fields.target) for the same period.
export function kpi(table, widget) {
  const f = widget.fields ?? {};
  const agg = [widget.aggregation ?? 'sum'].flat()[0];
  const out = { value: null, previous: null, change: null, changePct: null, spark: [], periods: [], target: null, progress: null, grain: null };
  const targetCol = f.target ? requireColumn(table, f.target) : -1;
  const xi = f.x ? requireColumn(table, f.x) : -1;

  if (xi >= 0 && isTimeColumn(table.columns[xi])) {
    const p = pivot(table, { fields: { x: f.x, y: f.y }, aggregation: agg, grain: widget.grain });
    const values = p.series[0]?.values ?? [];
    out.grain = p.x.grain;
    out.periods = p.categories.map((c) => c.label);
    out.spark = values;
    const n = values.length;
    if (n) out.value = values[n - 1];
    if (n > 1) out.previous = values[n - 2];
    if (targetCol >= 0 && n) {
      const tp = pivot(table, { fields: { x: f.x, y: f.target }, aggregation: agg, grain: p.x.grain });
      out.target = tp.series[0]?.values.at(-1) ?? null;
    }
  } else {
    out.value = total(table, f.y, agg);
    if (targetCol >= 0) out.target = total(table, f.target, agg);
  }
  if (Number.isFinite(widget.target)) out.target = widget.target;
  if (Number.isFinite(out.value) && Number.isFinite(out.previous)) {
    out.change = out.value - out.previous;
    out.changePct = out.previous !== 0 ? (out.change / Math.abs(out.previous)) * 100 : null;
  }
  if (Number.isFinite(out.value) && Number.isFinite(out.target) && out.target !== 0) out.progress = (out.value / out.target) * 100;
  return out;
}

// ---------- Table widget ----------

// Rows for the table widget: grouped by fields.x (when given) with one column
// per measure in fields.y, or raw rows of fields.columns. Each row is
// { label, cells: [...] } with numbers left as numbers for sorting.
export function tableRows(table, widget) {
  const f = widget.fields ?? {};
  if (f.x) {
    const p = pivot(table, { ...widget, topN: undefined, sort: widget.sort ?? 'value-desc' });
    const header = [f.x, ...p.series.map((s) => s.name)];
    const rows = p.categories.map((c, i) => ({ label: c.label, cells: [c.label, ...p.series.map((s) => s.values[i])] }));
    const totals = p.series.map((s) => {
      // The total row aggregates all rows again (an average of averages would be wrong).
      if (!s.measure) return table.rows.length;
      return total(table, s.measure, s.aggregation);
    });
    return { header, rows, totals: f.series ? null : ['Toplam', ...totals] };
  }
  const names = f.columns ?? table.columns.filter((c) => !isCalcColumn(c)).map((c) => c.name);
  const idx = names.map((n) => requireColumn(table, n));
  return { header: names, rows: table.rows.map((r, i) => ({ label: String(i + 1), cells: idx.map((j) => r[j]) })), totals: null };
}

// Search across all cells with tr-TR folding (İ/ı, case and accents of i).
export function searchRows(rows, query) {
  const fold = (v) => foldTR(v).replace(/ı/g, 'i'); // "ISTANBUL" finds "İstanbul"
  const q = fold(String(query ?? ''));
  if (!q) return rows;
  return rows.filter((r) => r.cells.some((c) => c !== null && c !== undefined && fold(String(c)).includes(q)));
}

// Sorts table rows by a column; numbers numerically, text with the tr-TR collator,
// missing values last in both directions.
export function sortRows(rows, column, dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a.cells[column];
    const y = b.cells[column];
    const mx = isMissing(x);
    const my = isMissing(y);
    if (mx || my) return mx === my ? 0 : mx ? 1 : -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
    return compareTR(String(x), String(y)) * sign;
  });
}

export function paginate(rows, page, size) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { page: p, pages, rows: rows.slice((p - 1) * size, p * size), from: rows.length ? (p - 1) * size + 1 : 0, to: Math.min(p * size, rows.length), total: rows.length };
}
