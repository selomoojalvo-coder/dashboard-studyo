// Derived (calculated) columns: definitions -> working table.
// Pure module: no DOM, no window, no store. Runs in the browser and in Node.
//
// A definition (store.derived, dashboard JSON "derived") holds no data, only:
//   { id, name, kind, ... }
//   kind 'datePart'  { source, part }      year | quarter | month | monthName |
//                                          week | weekday | yearMonth
//   kind 'bucket'    { source, edges }     ranges: [e0, e1) "e0–e1" … [en, ∞) "en+"
//   kind 'formula'   { expr, level, format? }
//                    level 'row':   computed per row (a normal column)
//                    level 'group': computed on the group sums after grouping
//   kind 'window'    { base, op }          cumulative | share | mom | yoy, after grouping
// The working table is clean + derived columns. Clean and raw data never change.

import { compile, datePart, WEEKDAYS, ExpressionError, columnValueType } from './expression.js?v=10.1';
import { MONTH_NAMES_TR } from '../locale/dates.js?v=10.1';
import { foldTR, compareTR } from '../locale/text.js?v=10.1';
import { formatNumber } from '../locale/numbers.js?v=10.1';
import { WINDOW_OPS } from '../charts/aggregate.js?v=10.1';

export const DATE_PARTS = Object.freeze([
  { id: 'yearMonth', label: 'Yıl-ay', type: 'category' },
  { id: 'year', label: 'Yıl', type: 'integer' },
  { id: 'quarter', label: 'Çeyrek', type: 'category', order: ['Ç1', 'Ç2', 'Ç3', 'Ç4'] },
  { id: 'month', label: 'Ay', type: 'integer', order: Array.from({ length: 12 }, (_, i) => i + 1) },
  { id: 'monthName', label: 'Ay adı', type: 'category', order: [...MONTH_NAMES_TR] },
  { id: 'week', label: 'Hafta', type: 'integer', order: Array.from({ length: 53 }, (_, i) => i + 1) },
  { id: 'weekday', label: 'Haftanın günü', type: 'category', order: [...WEEKDAYS] },
]);
export const datePartSpec = (id) => DATE_PARTS.find((p) => p.id === id);

export const KINDS = Object.freeze({
  datePart: 'Tarih parçası',
  bucket: 'Aralık gruplama',
  formula: 'Formül',
  window: 'Dönemsel hesap',
});

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);
const DATE = new Set(['date', 'datetime']);

// ---------- Ranges ----------

// Range label for a value. edges ascending: [0, 1000, 5000] ->
// "0'dan az", "0–1.000", "1.000–5.000", "5.000+".
export function bucketLabels(edges) {
  const f = (v) => formatNumber(v, { maxDigits: 2 });
  const labels = [`${f(edges[0])}’dan az`];
  for (let i = 0; i < edges.length - 1; i++) labels.push(`${f(edges[i])}–${f(edges[i + 1])}`);
  labels.push(`${f(edges[edges.length - 1])}+`);
  return labels;
}

export function bucketOf(value, edges, labels = bucketLabels(edges)) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < edges[0]) return labels[0];
  for (let i = 0; i < edges.length - 1; i++) if (value < edges[i + 1]) return labels[i + 1];
  return labels[labels.length - 1];
}

// Accepts "0; 1.000; 5.000" or [0, 1000, 5000]; returns sorted unique numbers.
export function parseEdges(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[;\s]+/).filter(Boolean);
  const nums = list.map((x) => (typeof x === 'number' ? x : Number(String(x).replace(/\./g, '').replace(',', '.'))));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return [...new Set(nums)].sort((a, b) => a - b);
}

// ---------- Validation ----------

const NAME_MAX = 60;

// Checks a definition against the columns before it. Returns null or a Turkish message.
export function definitionError(def, columns) {
  const name = String(def?.name ?? '').trim();
  if (!name) return 'Kolon adı boş olamaz.';
  if (name.length > NAME_MAX) return `Kolon adı en fazla ${NAME_MAX} karakter olabilir.`;
  if (/[[\]]/.test(name)) return 'Kolon adında köşeli parantez kullanılamaz.';
  if (columns.some((c) => foldTR(c.name) === foldTR(name))) return `“${name}” adında bir kolon zaten var.`;
  const col = (n) => columns.find((c) => c.name === n);
  switch (def.kind) {
    case 'datePart': {
      const c = col(def.source);
      if (!c) return `“${def.source}” kolonu bulunamadı.`;
      if (!DATE.has(c.type)) return `“${def.source}” bir tarih kolonu değil.`;
      if (!datePartSpec(def.part)) return 'Bilinmeyen tarih parçası.';
      return null;
    }
    case 'bucket': {
      const c = col(def.source);
      if (!c) return `“${def.source}” kolonu bulunamadı.`;
      if (!NUMERIC.has(c.type) || c.aggregate) return `“${def.source}” bir sayı kolonu değil.`;
      const edges = parseEdges(def.edges);
      if (!edges || !edges.length) return 'Aralık sınırlarını sayı olarak, noktalı virgülle ayırarak yaz (ör. 0; 1.000; 5.000).';
      if (edges.length > 20) return 'En fazla 20 sınır girilebilir.';
      return null;
    }
    case 'formula':
      try {
        compile(def.expr, columns, { level: def.level === 'group' ? 'group' : 'row' });
        return null;
      } catch (err) {
        if (err instanceof ExpressionError) return err.display;
        throw err;
      }
    case 'window': {
      const c = col(def.base);
      if (!c) return `“${def.base}” kolonu bulunamadı.`;
      if (!NUMERIC.has(c.type) || c.aggregate) return `“${def.base}” toplanabilir bir sayı kolonu değil.`;
      if (!WINDOW_OPS.some((o) => o.id === def.op)) return 'Bilinmeyen hesap.';
      return null;
    }
    default:
      return 'Bilinmeyen türetilmiş kolon türü.';
  }
}

// ---------- Apply ----------

const uniqueSorted = (values, numeric) => {
  const set = [...new Set(values.filter((v) => v !== null && v !== undefined && v !== ''))];
  return numeric ? set.sort((a, b) => a - b) : set.sort(compareTR);
};

// Builds one derived column over `rows` (each row already holds the columns before it).
// Returns { column, values, stats } or throws an Error with a Turkish message.
function build(def, columns, rows) {
  const err = definitionError(def, columns);
  if (err) throw new Error(err);
  const name = def.name.trim();
  const meta = { name, derived: def.id ?? true, kind: def.kind };
  const idx = (n) => columns.findIndex((c) => c.name === n);
  const stats = { empty: 0, divZero: 0 };

  if (def.kind === 'datePart') {
    const spec = datePartSpec(def.part);
    const j = idx(def.source);
    const values = rows.map((r) => datePart(r[j], def.part));
    const order = spec.order ?? uniqueSorted(values, spec.type === 'integer');
    return { column: { ...meta, type: spec.type, role: 'dimension', order: order.map(String) }, values, stats };
  }
  if (def.kind === 'bucket') {
    const edges = parseEdges(def.edges);
    const labels = bucketLabels(edges);
    const j = idx(def.source);
    const values = rows.map((r) => bucketOf(r[j], edges, labels));
    return { column: { ...meta, type: 'category', role: 'dimension', order: labels }, values, stats };
  }
  if (def.kind === 'window') {
    const base = columns[idx(def.base)];
    const type = def.op === 'cumulative' ? base.type : 'percent';
    return {
      column: { ...meta, type, role: 'measure', currency: base.currency ?? null, aggregate: { kind: 'window', op: def.op, base: base.name } },
      values: null,
      stats,
    };
  }
  // formula
  const level = def.level === 'group' ? 'group' : 'row';
  const compiled = compile(def.expr, columns, { level });
  const refCurrency = compiled.refs.map((n) => columns[idx(n)]?.currency).find(Boolean) ?? null;
  const numType = def.format === 'percent' ? 'percent' : def.format === 'currency' ? 'currency' : 'decimal';
  if (level === 'group') {
    return {
      column: { ...meta, type: numType, role: 'measure', currency: refCurrency, aggregate: { kind: 'formula', compiled, refs: compiled.refs } },
      values: null,
      stats,
    };
  }
  const values = rows.map((r) => {
    const v = compiled.run(r);
    return typeof v === 'number' && !Number.isFinite(v) ? null : v;
  });
  stats.divZero = compiled.stats.divZero;
  let column;
  if (compiled.type === 'number') {
    const ints = values.every((v) => v === null || Number.isInteger(v));
    column = { ...meta, type: def.format ? numType : ints ? 'integer' : 'decimal', role: 'measure', currency: refCurrency };
  } else if (compiled.type === 'bool') {
    column = { ...meta, type: 'boolean', role: 'dimension' };
  } else {
    column = { ...meta, type: 'category', role: 'dimension' };
    for (let i = 0; i < values.length; i++) if (values[i] !== null && typeof values[i] !== 'string') values[i] = String(values[i]);
  }
  return { column, values, stats };
}

// clean: { columns, rows }. defs: definitions in order (a definition may use
// the ones before it). Returns { table, results } where results[i] is
// { id, name, ok, error?, stats? }. A failing definition is skipped (its
// column is missing), the others are still applied.
export function applyDerived(clean, defs = []) {
  if (!clean) return { table: null, results: [] };
  if (!defs?.length) return { table: clean, results: [] };
  const columns = [...clean.columns];
  const rows = clean.rows.map((r) => r.slice());
  const results = [];
  for (const def of defs) {
    try {
      const { column, values, stats } = build(def, columns, rows);
      columns.push(column);
      const j = columns.length - 1;
      for (let i = 0; i < rows.length; i++) {
        const v = values ? values[i] : null;
        rows[i][j] = v === undefined ? null : v;
        if (values && (v === null || v === undefined || v === '')) stats.empty++;
      }
      results.push({ id: def.id, name: column.name, ok: true, stats, column });
    } catch (err) {
      results.push({ id: def.id, name: def.name, ok: false, error: err.message });
    }
  }
  return { table: { ...clean, columns, rows }, results };
}

// One definition on top of a working table: the column, its first values and
// the stats, for the editor's live preview. Never throws.
export function previewDerived(table, def, n = 5) {
  try {
    const { column, values, stats } = build(def, table.columns, table.rows);
    if (values) for (const v of values) if (v === null || v === undefined || v === '') stats.empty++;
    return { ok: true, column, sample: values ? values.slice(0, n) : null, stats, valueType: columnValueType(column) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Widgets that use a column (fields.x/y/series/size/target/detail/columns),
// and the date / dimension filters that use it.
export function usagesOf(dashboard, name) {
  const widgets = [];
  for (const w of dashboard?.widgets ?? []) {
    const f = w.fields ?? {};
    const used = Object.values(f).flat().includes(name) || (w.options?.conditional ?? []).some((c) => c.column === name);
    if (used) widgets.push(w);
  }
  const filters = (dashboard?.filters?.dims ?? []).filter((d) => d.column === name).length + (dashboard?.filters?.cross?.column === name ? 1 : 0);
  return { widgets, filters };
}

// Definitions that depend on a column (directly; for cascading deletes).
export function dependents(defs, name) {
  return defs.filter((d) => d.source === name || d.base === name || (d.kind === 'formula' && new RegExp(`\\[${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'i').test(d.expr ?? '')));
}

export function nextDerivedId(defs) {
  let n = defs.length + 1;
  while (defs.some((d) => d.id === `d${n}`)) n++;
  return `d${n}`;
}
