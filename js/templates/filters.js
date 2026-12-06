// Global filters: date range presets, up to 3 dimension filters and a cross
// filter (a category picked in a chart). Pure module: no DOM, no store.
//
// Filter state (store.dashboard.filters):
//   {
//     date:  { preset: 'all' | 'thisMonth' | 'last3' | 'thisYear' | 'custom', from?, to? },  ISO dates
//     dims:  [{ column, values: [key, ...] | null }]     null = all values
//     cross: { column, value, source } | null           source = widget id
//   }
// Values are compared as category keys: the text of the value, "(Boş)" for
// missing values, Evet/Hayır for booleans (the same keys charts show).

import { timeOf, columnIndex, BLANK_LABEL } from '../charts/aggregate.js?v=11.1';
import { MONTH_NAMES_TR } from '../locale/dates.js?v=11.1';
import { compareTR } from '../locale/text.js?v=11.1';

export const MAX_DIM_FILTERS = 3;

export const DATE_PRESETS = Object.freeze([
  { id: 'all', label: 'Tümü' },
  { id: 'thisMonth', label: 'Bu ay' },
  { id: 'last3', label: 'Son 3 ay' },
  { id: 'thisYear', label: 'Bu yıl' },
  { id: 'custom', label: 'Özel aralık' },
]);

export const emptyFilters = () => ({ date: { preset: 'all' }, dims: [], cross: null });

export function categoryKey(v) {
  if (v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) return BLANK_LABEL;
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  return String(v);
}

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthName = (ms) => {
  const d = new Date(ms);
  return `${MONTH_NAMES_TR[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

// Earliest and latest date of a time column (UTC ms), or null.
export function dateExtent(table, column) {
  const j = columnIndex(table, column);
  if (j < 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const r of table.rows) {
    const t = timeOf(r[j]);
    if (t === null) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return min <= max ? { min, max } : null;
}

// Range of a preset, anchored to the latest date in the data (not today):
// a file that ends in November shows November as "Bu ay" (user decision,
// 2026-12-06). Returns { from, to, label } with ISO dates (both inclusive),
// or null for "Tümü".
export function presetRange(preset, extent, custom = {}) {
  if (!extent || preset === 'all' || !preset) return null;
  const end = new Date(extent.max);
  const y = end.getUTCFullYear();
  const m = end.getUTCMonth();
  const to = iso(extent.max);
  switch (preset) {
    case 'thisMonth':
      return { from: iso(Date.UTC(y, m, 1)), to, label: `Bu ay (${monthName(extent.max)})` };
    case 'last3': {
      const start = Date.UTC(y, m - 2, 1);
      return { from: iso(start), to, label: `Son 3 ay (${monthName(start)} – ${monthName(extent.max)})` };
    }
    case 'thisYear':
      return { from: iso(Date.UTC(y, 0, 1)), to, label: `Bu yıl (${y})` };
    case 'custom': {
      const from = custom.from || iso(extent.min);
      const until = custom.to || to;
      return { from, to: until, label: `${formatDay(from)} – ${formatDay(until)}` };
    }
    default:
      return null;
  }
}

function formatDay(isoDate) {
  const [yy, mm, dd] = String(isoDate).split('-').map(Number);
  if (!yy || !mm || !dd) return String(isoDate);
  return `${dd} ${MONTH_NAMES_TR[mm - 1].slice(0, 3)} ${yy}`;
}

// Compiles a filter state into a row test. Built once per filter change so
// that each row costs a few comparisons (10.000 rows stay far under 200 ms).
//   options.timeColumn: column the date range applies to
//   options.skipCross: leave the cross filter out (the widget that set it)
export function compileFilter(table, filters, { timeColumn = null, skipCross = false } = {}) {
  const tests = [];
  const f = filters ?? emptyFilters();
  const extent = timeColumn ? dateExtent(table, timeColumn) : null;
  const range = timeColumn ? presetRange(f.date?.preset, extent, f.date) : null;
  if (range) {
    const j = columnIndex(table, timeColumn);
    const from = timeOf(range.from);
    const to = timeOf(range.to) + DAY - 1; // whole last day
    if (j >= 0) tests.push((r) => {
      const t = timeOf(r[j]);
      return t !== null && t >= from && t <= to;
    });
  }
  for (const d of f.dims ?? []) {
    if (!d || !Array.isArray(d.values)) continue; // null = every value
    const j = columnIndex(table, d.column);
    if (j < 0) continue;
    const allowed = new Set(d.values);
    tests.push((r) => allowed.has(categoryKey(r[j])));
  }
  if (f.cross && !skipCross) {
    const j = columnIndex(table, f.cross.column);
    if (j >= 0) {
      const v = f.cross.value;
      tests.push((r) => categoryKey(r[j]) === v);
    }
  }
  if (!tests.length) return null;
  if (tests.length === 1) return tests[0];
  return (r) => {
    for (const t of tests) if (!t(r)) return false;
    return true;
  };
}

// The table with only the rows that pass the filters. Same columns; the rows
// array is new, the row arrays themselves are shared (never mutated).
export function filterTable(table, filters, options = {}) {
  const test = compileFilter(table, filters, options);
  if (!test) return table;
  return { ...table, columns: table.columns, rows: table.rows.filter(test) };
}

// Tables for a whole dashboard in one pass: `all` for every widget, and
// `noCross` for the widget that set the cross filter (it keeps its other
// categories visible so the pick can be changed).
export function filterForDashboard(table, filters, options = {}) {
  const base = filterTable(table, { ...filters, cross: null }, options);
  if (!filters?.cross) return { all: base, noCross: base, source: null };
  const all = filterTable(base, { date: { preset: 'all' }, dims: [], cross: filters.cross }, options);
  return { all, noCross: base, source: filters.cross.source ?? null };
}

// ---------- State changes (each returns a new state) ----------

export function setDatePreset(filters, preset, custom = {}) {
  const date = preset === 'custom' ? { preset, from: custom.from ?? null, to: custom.to ?? null } : { preset };
  return { ...filters, date };
}

export function setDimValues(filters, column, values) {
  const dims = (filters.dims ?? []).map((d) => (d.column === column ? { column, values: values === null ? null : [...values] } : d));
  return { ...filters, dims };
}

// Adds a dimension filter (at most MAX_DIM_FILTERS); with `replace`, swaps
// that column for the new one in the same place.
export function addDim(filters, column, { replace = null } = {}) {
  const dims = [...(filters.dims ?? [])];
  if (dims.some((d) => d.column === column)) return filters;
  if (replace) {
    const i = dims.findIndex((d) => d.column === replace);
    if (i >= 0) {
      dims[i] = { column, values: null };
      return { ...filters, dims };
    }
  }
  if (dims.length >= MAX_DIM_FILTERS) return filters;
  return { ...filters, dims: [...dims, { column, values: null }] };
}

export function removeDim(filters, column) {
  return { ...filters, dims: (filters.dims ?? []).filter((d) => d.column !== column) };
}

// A tap on a category: sets the cross filter, or clears it when the same
// category is tapped again.
export function toggleCross(filters, { column, value, source }) {
  const c = filters.cross;
  if (c && c.column === column && c.value === value) return { ...filters, cross: null };
  return { ...filters, cross: { column, value, source: source ?? null } };
}

export function clearAll(filters) {
  return { ...filters, date: { preset: 'all' }, dims: (filters.dims ?? []).map((d) => ({ column: d.column, values: null })), cross: null };
}

// ---------- Chips ----------

// Active filters as chips: { id, kind, label, title }. removeChip() undoes one.
export function activeChips(filters, { extent = null } = {}) {
  const chips = [];
  const f = filters ?? emptyFilters();
  const range = presetRange(f.date?.preset, extent, f.date);
  if (range) chips.push({ id: 'date', kind: 'date', label: range.label, title: `Tarih: ${range.from} – ${range.to}` });
  for (const d of f.dims ?? []) {
    if (!Array.isArray(d.values)) continue;
    const shown = d.values.length === 0 ? 'hiçbiri' : d.values.length <= 2 ? d.values.join(', ') : `${d.values.slice(0, 2).join(', ')} +${d.values.length - 2}`;
    chips.push({ id: `dim:${d.column}`, kind: 'dim', column: d.column, label: `${d.column}: ${shown}`, title: `${d.column}: ${d.values.join(', ') || 'hiçbiri'}` });
  }
  if (f.cross) chips.push({ id: 'cross', kind: 'cross', column: f.cross.column, label: `${f.cross.column}: ${f.cross.value}`, title: `Grafikten seçildi: ${f.cross.column} = ${f.cross.value}` });
  return chips;
}

export function removeChip(filters, chipId) {
  if (chipId === 'date') return { ...filters, date: { preset: 'all' } };
  if (chipId === 'cross') return { ...filters, cross: null };
  if (chipId.startsWith('dim:')) return setDimValues(filters, chipId.slice(4), null);
  return filters;
}

// Values offered in a dimension filter: every key in the column with its row
// count, most frequent first (capped for very wide columns).
export function dimOptions(table, column, { limit = 500 } = {}) {
  const j = columnIndex(table, column);
  if (j < 0) return [];
  const counts = new Map();
  for (const r of table.rows) {
    const k = categoryKey(r[j]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || compareTR(a.value, b.value)).slice(0, limit);
}

// Dimension columns that can be offered as filters: 2–200 distinct values.
export function filterableColumns(fields) {
  return fields.filter((f) => (f.role === 'dimension' || f.type === 'boolean') && f.distinct >= 2 && f.distinct <= 200).map((f) => f.name);
}
