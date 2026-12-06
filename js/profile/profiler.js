// Table profiling: sampling, type detection on the sample, validation of the
// chosen type on every row, statistics and duplicate rows. Pure module; runs
// in the worker (see createProfileHandlers) and in Node tests.

import { detectColumnType, suggestRole, coerceValue, typeFamily, isType, isRole, LOW_CONFIDENCE } from './type-detect.js?v=10.1';
import { numericSummary, histogram, topValues, lengthSummary, dateSummary } from './stats.js?v=10.1';
import { formatCount } from '../locale/numbers.js?v=10.1';
import { isBlankValue } from '../locale/text.js?v=10.1';

export const PROFILE_SCHEMA = 1;
export const SAMPLE_HEAD = 1000;
export const SAMPLE_RANDOM = 4000;
export const SAMPLE_SEED = 20261206;
const MAX_ROW_EXAMPLES = 20;

// ---------- Sampling ----------

// Small fast PRNG (mulberry32); the same seed always gives the same sample.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Row indices: all rows when there are at most head + random rows, otherwise
// the first `head` rows plus `random` distinct random rows from the rest, sorted.
export function sampleIndices(rowCount, { head = SAMPLE_HEAD, random = SAMPLE_RANDOM, seed = SAMPLE_SEED } = {}) {
  if (rowCount <= head + random) return { indices: Array.from({ length: rowCount }, (_, i) => i), all: true, head: rowCount, random: 0 };
  const rand = mulberry32(seed);
  const picked = new Set();
  const span = rowCount - head;
  while (picked.size < random) picked.add(head + Math.floor(rand() * span));
  const indices = Array.from({ length: head }, (_, i) => i).concat([...picked].sort((a, b) => a - b));
  return { indices, all: false, head, random };
}

// ---------- One column ----------

// Reads every value with the chosen type. Returns parsed values and the rows
// that do not fit (mismatch) or use the other number/date convention (mixed).
export function validateColumn(values, type, format) {
  const parsed = [];
  const texts = [];
  const result = { checked: values.length, blank: 0, ok: 0, mismatches: 0, mismatchRows: [], mismatchExamples: [], mixed: 0, mixedRows: [], mixedExamples: [], currencies: {} };
  for (let i = 0; i < values.length; i++) {
    const raw = values[i];
    const r = coerceValue(raw, type, format);
    if (r.status === 'blank') {
      result.blank++;
      continue;
    }
    texts.push(typeof raw === 'string' ? raw.trim() : String(raw));
    if (r.status === 'mismatch') {
      result.mismatches++;
      if (result.mismatchRows.length < MAX_ROW_EXAMPLES) result.mismatchRows.push(i);
      if (result.mismatchExamples.length < 5) result.mismatchExamples.push({ row: i, value: String(raw) });
      continue;
    }
    result.ok++;
    parsed.push(r.value);
    if (r.mixed) {
      result.mixed++;
      if (result.mixedRows.length < MAX_ROW_EXAMPLES) result.mixedRows.push(i);
      if (result.mixedExamples.length < 5) result.mixedExamples.push({ row: i, value: String(raw) });
    }
    if (r.currency) result.currencies[r.currency] = (result.currencies[r.currency] ?? 0) + 1;
  }
  return { validation: result, parsed, texts };
}

// Statistics for a validated column.
export function columnStats(type, parsed, texts, validation) {
  const rows = validation.checked;
  const filled = rows - validation.blank;
  const stats = { rows, filled, blank: validation.blank, blankRatio: rows ? validation.blank / rows : 0 };
  const family = typeFamily(type);
  if (family === 'number') {
    stats.distinct = new Set(parsed).size;
    stats.numeric = numericSummary(parsed);
    stats.chart = { kind: 'histogram', bins: histogram(parsed).map(({ label, count }) => ({ label, count })) };
  } else if (family === 'date') {
    stats.distinct = new Set(parsed).size;
    const d = dateSummary(parsed);
    stats.date = { min: d.min, max: d.max, distinctDays: d.distinctDays, frequency: d.frequency, frequencyReason: d.frequencyReason, bucket: d.bucket };
    stats.chart = { kind: 'timeline', bins: d.bins.map(({ label, count }) => ({ label, count })) };
  } else if (family === 'boolean') {
    let yes = 0;
    for (const v of parsed) if (v) yes++;
    stats.distinct = new Set(texts).size;
    stats.boolean = { true: yes, false: parsed.length - yes };
    stats.top = topValues(texts, 5).top;
    stats.chart = { kind: 'bars', bins: [{ label: 'Evet', count: yes }, { label: 'Hayır', count: parsed.length - yes }] };
  } else if (family === 'text') {
    const top = topValues(texts, 5);
    stats.distinct = top.distinct;
    stats.top = top.top;
    stats.length = lengthSummary(texts);
    if (type === 'id') stats.duplicates = filled - top.distinct;
    stats.chart = type === 'text'
      ? { kind: 'histogram', bins: histogram(texts.map((t) => [...t].length), 8).map(({ label, count }) => ({ label, count })), note: 'Uzunluk dağılımı (karakter)' }
      : { kind: 'bars', bins: top.top.map((t) => ({ label: t.value, count: t.count })) };
  } else {
    stats.distinct = 0;
  }
  return stats;
}

// Profiles one column. values: all values of the column; sample: row indices
// used for detection (null = all); override: { type?, role?, dateOrder? }.
export function profileColumn({ name, index, values, sample = null, ctx = {}, override = null }) {
  const sampleValues = sample ? sample.map((i) => values[i]) : values;
  const detected = detectColumnType(name, sampleValues, ctx);
  const ov = sanitizeOverride(override);
  const type = ov.type ?? detected.type;
  const format = { ...detected.format };
  if (ov.dateOrder) {
    format.dateOrder = ov.dateOrder;
    format.dateOrderAnswered = true;
  }
  if (typeFamily(type) === 'number' && type !== detected.type) {
    format.numberStyle ??= 'tr';
    if (type === 'percent') format.percentScale ??= 'points';
  }

  const { validation, parsed, texts } = validateColumn(values, type, format);
  const stats = columnStats(type, parsed, texts, validation);

  const roleSuggestion = suggestRole(type, name, { distinct: stats.distinct, nonEmpty: stats.filled, min: stats.numeric?.min, max: stats.numeric?.max });
  const detectedRole = suggestRole(detected.type, name, { distinct: stats.distinct, nonEmpty: stats.filled, min: stats.numeric?.min, max: stats.numeric?.max });
  const role = ov.role ?? roleSuggestion.role;

  const answered = Boolean(ov.dateOrder) && detected.format.dateOrder === 'unknown';
  const warnings = (type === detected.type ? detected.warnings : []).filter((w) => !(answered && w.startsWith('Gün/ay sırası belirsiz')));
  const filled = validation.checked - validation.blank;
  if (validation.mismatches) {
    warnings.push(`${formatCount(validation.mismatches)} satır seçilen tipe uymuyor`);
  }
  if (validation.mixed && !warnings.some((w) => w.startsWith('Karışık sayı') || w.startsWith('Karışık gün'))) {
    warnings.push(`${formatCount(validation.mixed)} satır diğer biçimde yazılmış (karışık biçim)`);
  }
  const currencyCodes = Object.keys(validation.currencies);
  if (type === 'currency' && currencyCodes.length > 1 && !warnings.some((w) => w.startsWith('Birden fazla para'))) {
    warnings.push(`Birden fazla para birimi: ${currencyCodes.join(', ')}. Otomatik çevrim yapılmaz.`);
  }

  // Confidence comes from the sample; the full check can only lower it.
  let confidence = null;
  if (type === detected.type) {
    const fit = filled ? (validation.ok / filled) * 100 : 100;
    // An answered day/month question removes the penalty it caused.
    const base = answered ? Math.min(100, detected.confidence + 15) : detected.confidence;
    confidence = Math.round(Math.min(base, fit));
  }

  const question = typeFamily(type) === 'date' && format.dateOrder === 'unknown'
    ? { kind: 'dateOrder', suggestion: format.dateOrderSuggestion ?? 'dmy', examples: format.dateExamples ?? [] }
    : null;

  return {
    index,
    name,
    type,
    role,
    confidence,
    lowConfidence: confidence !== null && confidence < LOW_CONFIDENCE,
    format,
    detected: { type: detected.type, role: detectedRole.role, confidence: detected.confidence, reasons: detected.reasons },
    roleReason: ov.role ? 'Kullanıcı seçimi' : roleSuggestion.reason,
    override: Object.keys(ov).length ? ov : null,
    validation,
    stats,
    warnings,
    question,
  };
}

function sanitizeOverride(override) {
  const out = {};
  if (!override) return out;
  if (isType(override.type)) out.type = override.type;
  if (isRole(override.role)) out.role = override.role;
  if (override.dateOrder === 'dmy' || override.dateOrder === 'mdy') out.dateOrder = override.dateOrder;
  return out;
}

// ---------- Whole table ----------

export function columnValues(rows, index) {
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) out[i] = rows[i][index];
  return out;
}

// Excel format hints for column j (from io/loader.js).
export function columnContext(source = {}, index) {
  const formats = source.excelFormats ?? {};
  return {
    excelDate: Boolean(formats.dateColumns?.includes(index)),
    excelPercent: Boolean(formats.percentColumns?.includes(index)),
    date1904: Boolean(source.date1904),
  };
}

// Exact duplicate rows (ignoring all-blank rows, which are counted separately).
export function duplicateRows(rows) {
  const seen = new Set();
  let count = 0;
  let blankRows = 0;
  const examples = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((v) => isBlankValue(v))) {
      blankRows++;
      continue;
    }
    const key = row.map((v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : `${typeof v}:${v}`)).join('\u001f');
    if (seen.has(key)) {
      count++;
      if (examples.length < MAX_ROW_EXAMPLES) examples.push(i);
    } else {
      seen.add(key);
    }
  }
  return { count, rows: examples, blankRows };
}

// table: { columns, rows, source }. overrides: { [index]: override }.
export function profileTable(table, { overrides = {}, progress = () => {} } = {}) {
  const { columns, rows, source = {} } = table;
  const sample = sampleIndices(rows.length);
  const out = [];
  for (let j = 0; j < columns.length; j++) {
    out.push(profileColumn({
      name: columns[j],
      index: j,
      values: columnValues(rows, j),
      sample: sample.all ? null : sample.indices,
      ctx: columnContext(source, j),
      override: overrides[j] ?? null,
    }));
    progress((j + 1) / (columns.length + 1));
  }
  const duplicates = duplicateRows(rows);
  progress(1);
  return {
    schema: PROFILE_SCHEMA,
    rowCount: rows.length,
    columnCount: columns.length,
    sample: { size: sample.indices.length, all: sample.all, head: sample.head, random: sample.random, seed: SAMPLE_SEED },
    duplicates,
    columns: out,
  };
}

// ---------- Worker handlers ----------

// The worker keeps the last table so a single column can be recomputed
// without sending all rows again. key identifies the table (raw data).
// shared.cache is also read by the cleaning handlers (clean/cleaner.js).
export function createProfileHandlers(shared = {}) {
  return {
    profile(payload, { progress } = {}) {
      const { key, columns, rows, source, overrides } = payload ?? {};
      if (!Array.isArray(columns) || !Array.isArray(rows)) throw new Error('profile: columns and rows are required');
      shared.cache = { key, table: { columns, rows, source }, sample: sampleIndices(rows.length) };
      return profileTable(shared.cache.table, { overrides, progress });
    },
    profileColumn(payload) {
      const { key, index, override } = payload ?? {};
      const cache = shared.cache;
      if (!cache || cache.key !== key) throw new Error('NO_TABLE');
      const { table, sample } = cache;
      if (!(index >= 0 && index < table.columns.length)) throw new Error(`profileColumn: no column ${index}`);
      return profileColumn({
        name: table.columns[index],
        index,
        values: columnValues(table.rows, index),
        sample: sample.all ? null : sample.indices,
        ctx: columnContext(table.source, index),
        override,
      });
    },
  };
}
