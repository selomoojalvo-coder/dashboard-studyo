// TR/EN number, percent and currency recognition and formatting. Pure module.
//
// A number text is read under both conventions at once:
//   TR  1.234.567,89   (dot = thousands, comma = decimal)
//   EN  1,234,567.89   (comma = thousands, dot = decimal)
// readNumber() returns the value under each convention (null when the text is
// not valid under it). The column decides the convention: detectNumberStyle()
// counts values that are valid only as TR, only as EN, or both, so a lone
// ambiguous "1.234" is read the way the rest of its column is written.

import { LOCALE } from './text.js?v=11.1';

// ---------- Display ----------

const integer = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });

// 5041 -> "5.041"
export function formatCount(n) {
  return integer.format(n);
}

// 1536 -> "1,5 KB" (binary units, tr-TR decimal comma)
export function formatBytes(bytes) {
  const units = ['bayt', 'KB', 'MB', 'GB'];
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? integer.format(value) : oneDecimal.format(value)} ${units[unit]}`;
}

const numberFormats = new Map();
function nf(options) {
  const key = JSON.stringify(options);
  if (!numberFormats.has(key)) numberFormats.set(key, new Intl.NumberFormat(LOCALE, options));
  return numberFormats.get(key);
}

// Digits shown: integers without decimals, small values with more precision.
function digitsFor(value, max) {
  if (Number.isInteger(value)) return 0;
  const abs = Math.abs(value);
  if (abs >= 100) return Math.min(1, max);
  if (abs >= 1) return Math.min(2, max);
  return max;
}

// 1234567.891 -> "1.234.567,89"
export function formatNumber(value, { maxDigits = 2 } = {}) {
  if (!Number.isFinite(value)) return '–';
  return nf({ maximumFractionDigits: digitsFor(value, maxDigits) }).format(value);
}

// Percent points: 12.5 -> "%12,5"
export function formatPercent(points, { maxDigits = 1 } = {}) {
  if (!Number.isFinite(points)) return '–';
  return nf({ style: 'percent', maximumFractionDigits: maxDigits }).format(points / 100);
}

// 1234.5, 'TRY' -> "₺1.234,50"; without a code the plain number is shown.
export function formatCurrency(value, code) {
  if (!Number.isFinite(value)) return '–';
  if (!code) return formatNumber(value);
  return nf({ style: 'currency', currency: code, maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2 }).format(value);
}

// Short form for large values: 1234567 -> "1,2 milyon". Full value goes in the text summary.
export function formatCompact(value) {
  if (!Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  const units = [
    [1e9, 'milyar'],
    [1e6, 'milyon'],
    [1e3, 'bin'],
  ];
  for (const [size, word] of units) {
    if (abs >= size) return `${oneDecimal.format(value / size)} ${word}`;
  }
  return formatNumber(value);
}

// ---------- Widget values (step 6) ----------

// Short units used on axes and KPI cards: bin, mn (milyon), mr (milyar).
const SHORT_UNITS = [
  [1e9, 'mr'],
  [1e6, 'mn'],
  [1e3, 'bin'],
];

// 1234567 -> "1,2 mn"; values under 10.000 stay whole ("9.876").
export function formatShort(value) {
  if (!Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  for (const [size, word] of SHORT_UNITS) {
    if (abs >= size && abs >= 1e4) return `${nf({ maximumFractionDigits: abs / size >= 100 ? 0 : 1 }).format(value / size)} ${word}`;
  }
  return formatNumber(value);
}

// Kinds a widget can show: 'number', 'currency', 'percent' (percent points:
// 12.5 means %12,5). currency is an ISO code (default TRY).
//   short: true -> abbreviated (axes, KPI); false -> full value (tooltip, table)
export function formatValue(value, { format = 'number', currency = 'TRY', short = false, maxDigits } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  if (format === 'percent') return formatPercent(value, { maxDigits: maxDigits ?? (Math.abs(value) >= 100 ? 0 : 1) });
  if (format === 'currency') {
    const code = currency || 'TRY';
    if (short && Math.abs(value) >= 1e4) {
      const symbol = nf({ style: 'currency', currency: code }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? code;
      return `${formatShort(value)} ${symbol}`;
    }
    // Short form below 10.000: no kuruş from 100 up, none for whole numbers ("₺0", "₺378").
    if (short) return nf({ style: 'currency', currency: code, maximumFractionDigits: Math.abs(value) >= 100 || Number.isInteger(value) ? 0 : 2 }).format(value);
    return formatCurrency(value, code);
  }
  return short ? formatShort(value) : formatNumber(value, maxDigits === undefined ? undefined : { maxDigits });
}

// Signed change: 12.34 -> "+%12,3", -5 -> "−%5" (true minus sign, readable by screen readers).
export function formatSignedPercent(points, { maxDigits = 1 } = {}) {
  if (!Number.isFinite(points)) return '–';
  const body = formatPercent(Math.abs(points), { maxDigits });
  return `${points > 0 ? '+' : points < 0 ? '−' : '±'}${body}`;
}

// Signed value in a widget format: "+1,2 mn ₺", "−340".
export function formatSignedValue(value, options = {}) {
  if (!Number.isFinite(value)) return '–';
  const body = formatValue(Math.abs(value), options);
  return `${value > 0 ? '+' : value < 0 ? '−' : '±'}${body}`;
}

// ---------- Recognition ----------

// Currency markers, as written in data, mapped to ISO codes.
export const CURRENCY_MARKERS = Object.freeze({
  '₺': 'TRY', TL: 'TRY', TRY: 'TRY', YTL: 'TRY',
  $: 'USD', USD: 'USD', US$: 'USD',
  '€': 'EUR', EUR: 'EUR',
  '£': 'GBP', GBP: 'GBP',
});

const SPACES = /[\s    ]+/g;
const MINUS = /[−‒–]/g; // − ‒ – used as minus signs
const CURRENCY_PREFIX = /^(₺|US\$|\$|€|£|TRY|YTL|TL|USD|EUR|GBP)\s?/i;
const CURRENCY_SUFFIX = /\s?(₺|\$|€|£|TRY|YTL|TL|USD|EUR|GBP)\.?$/i;

function currencyCode(marker) {
  const upper = marker.toLocaleUpperCase(LOCALE);
  return CURRENCY_MARKERS[upper] ?? CURRENCY_MARKERS[marker] ?? null;
}

// Splits a text into sign, currency/percent markers and the numeric body.
// Returns null when the text cannot be a number.
// { kind: 'number'|'percent'|'currency', currency, negative, body }
export function splitNumberText(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s || s.length > 40) return null;
  s = s.replace(MINUS, '-');

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true; // accounting style: (1.234,50)
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-') || s.startsWith('+')) {
    negative = negative || s.startsWith('-');
    s = s.slice(1).trim();
  }

  let kind = 'number';
  let currency = null;
  let m = CURRENCY_PREFIX.exec(s);
  if (m) {
    currency = currencyCode(m[1]);
    kind = 'currency';
    s = s.slice(m[0].length);
  } else if ((m = CURRENCY_SUFFIX.exec(s))) {
    currency = currencyCode(m[1]);
    kind = 'currency';
    s = s.slice(0, m.index);
  }
  if (kind === 'number') {
    if (s.startsWith('%')) {
      kind = 'percent';
      s = s.slice(1).trim();
    } else if (s.endsWith('%')) {
      kind = 'percent';
      s = s.slice(0, -1).trim();
    }
  }
  // A sign can also follow the marker: "₺-12", "% -3" or trail the number: "12-".
  if (s.startsWith('-') || s.startsWith('+')) {
    negative = negative || s.startsWith('-');
    s = s.slice(1);
  } else if (s.endsWith('-') && /\d-$/.test(s)) {
    negative = true;
    s = s.slice(0, -1);
  }
  s = s.trim();
  if (!/^[\d.,'\s    ]+$/.test(s) || !/\d/.test(s)) return null;
  return { kind, currency, negative, body: s };
}

const GROUPED = (sep) => new RegExp(`^[1-9]\\d{0,2}(?:\\${sep}\\d{3})+$`);
const DOT_GROUPS = GROUPED('.');
const COMMA_GROUPS = GROUPED(',');
const SPACE_GROUPS = /^[1-9]\d{0,2}(?:[ '    ]\d{3})+$/;

// Integer part with optional thousands separator `sep`.
function readInteger(text, sep) {
  if (/^\d+$/.test(text)) return Number(text);
  if (sep === '.' && DOT_GROUPS.test(text)) return Number(text.replace(/\./g, ''));
  if (sep === ',' && COMMA_GROUPS.test(text)) return Number(text.replace(/,/g, ''));
  if (SPACE_GROUPS.test(text)) return Number(text.replace(/[^\d]/g, ''));
  return null;
}

function readWith(body, decimal) {
  const thousands = decimal === ',' ? '.' : ',';
  const at = body.lastIndexOf(decimal);
  let intPart = body;
  let fracPart = '';
  if (at >= 0) {
    if (body.indexOf(decimal) !== at) return null; // two decimal marks
    intPart = body.slice(0, at);
    fracPart = body.slice(at + 1);
    if (!/^\d+$/.test(fracPart)) return null;
    if (intPart === '') intPart = '0'; // ",5" / ".5"
  }
  const whole = readInteger(intPart, thousands);
  if (whole === null) return null;
  return fracPart ? whole + Number(`0.${fracPart}`) : whole;
}

// Reads a numeric body under both conventions: { tr, en } (null = not valid).
export function readNumberBody(body) {
  const s = body.replace(SPACES, ' ').trim();
  return { tr: readWith(s, ','), en: readWith(s, '.') };
}

// Full reading of one value. Native numbers are taken as they are.
// Returns null when the value is not a number; otherwise
// { kind, currency, tr, en } with signed values.
export function readNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? { kind: 'number', currency: null, tr: value, en: value, native: true } : null;
  const parts = splitNumberText(value);
  if (!parts) return null;
  const { tr, en } = readNumberBody(parts.body);
  if (tr === null && en === null) return null;
  const sign = parts.negative ? -1 : 1;
  return {
    kind: parts.kind,
    currency: parts.currency,
    tr: tr === null ? null : sign * tr,
    en: en === null ? null : sign * en,
    native: false,
  };
}

// Classifies a reading: 'tr' (valid only as TR), 'en', 'same' (both give the
// same value, e.g. "125") or 'ambiguous' (both valid, different values: "1.234").
export function readingStyle(reading) {
  if (!reading) return null;
  if (reading.tr !== null && reading.en === null) return 'tr';
  if (reading.en !== null && reading.tr === null) return 'en';
  return reading.tr === reading.en ? 'same' : 'ambiguous';
}

// Decides a column's number style from its readings.
// Returns { style: 'tr'|'en', counts, ambiguousOnly, mixed, reason }.
export function detectNumberStyle(readings) {
  const counts = { tr: 0, en: 0, same: 0, ambiguous: 0 };
  let ambiguousDot = 0;
  let ambiguousComma = 0;
  for (const r of readings) {
    const style = readingStyle(r);
    if (!style) continue;
    counts[style]++;
    if (style === 'ambiguous') {
      // "1.234" or "1,234": which mark was used decides the fallback.
      if (r.tr > r.en) ambiguousDot++;
      else ambiguousComma++;
    }
  }
  let style;
  let reason;
  if (counts.tr > counts.en) {
    style = 'tr';
    reason = `${formatCount(counts.tr)} değer yalnızca TR biçiminde (1.234,56) geçerli`;
  } else if (counts.en > counts.tr) {
    style = 'en';
    reason = `${formatCount(counts.en)} değer yalnızca EN biçiminde (1,234.56) geçerli`;
  } else if (counts.ambiguous > 0) {
    // Only "1.234"-like values: three digits after a single mark reads as thousands.
    style = ambiguousDot >= ambiguousComma ? 'tr' : 'en';
    reason = style === 'tr' ? 'Tüm değerler “1.234” gibi; nokta binlik ayracı sayıldı' : 'Tüm değerler “1,234” gibi; virgül binlik ayracı sayıldı';
  } else {
    style = 'tr';
    reason = 'Ondalık veya binlik ayracı yok';
  }
  const minority = style === 'tr' ? counts.en : counts.tr;
  return {
    style,
    counts,
    ambiguousOnly: counts.tr === 0 && counts.en === 0 && counts.ambiguous > 0,
    mixed: minority > 0,
    minority,
    reason,
  };
}

// Value of a reading in a column of the given style. Values valid only in the
// other style are still read (and reported as mixed format by the caller).
export function valueInStyle(reading, style) {
  if (!reading) return NaN;
  const primary = style === 'en' ? reading.en : reading.tr;
  const other = style === 'en' ? reading.tr : reading.en;
  return primary ?? other ?? NaN;
}

// Convenience: parse one text in a known style. parseNumber('1.234,5', 'tr') -> 1234.5
export function parseNumber(value, style = 'tr') {
  return valueInStyle(readNumber(value), style);
}
