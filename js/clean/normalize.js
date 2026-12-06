// Cell-level helpers shared by issue detection and the cleaner: invisible
// characters, spacing, the spelling key and typed reading of one cell.
// Pure module: no DOM, no store. Runs in the worker and in Node tests.

import { isBlankValue, isNullToken, lowerTR } from '../locale/text.js?v=11.0';
import { coerceValue, typeFamily } from '../profile/type-detect.js?v=11.0';
import { readDateParts, partsToTime, formatShortDate } from '../locale/dates.js?v=11.0';
import { formatNumber, formatPercent } from '../locale/numbers.js?v=11.0';

// Zero-width characters, soft hyphen, BOM and control characters (tab and line
// breaks are whitespace, handled by fixSpaces).
const INVISIBLE = /[​-‍⁠﻿­\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const INVISIBLE_G = new RegExp(INVISIBLE.source, 'g');
// Unusual spaces (no-break, figure, narrow, ideographic, en/em...) become a plain space.
const ODD_SPACE = /[  -   　]/;
const ODD_SPACE_G = new RegExp(ODD_SPACE.source, 'g');

export function hasInvisible(s) {
  return typeof s === 'string' && (INVISIBLE.test(s) || ODD_SPACE.test(s));
}

export function stripInvisible(s) {
  if (typeof s !== 'string') return s;
  return s.replace(INVISIBLE_G, '').replace(ODD_SPACE_G, ' ');
}

// Leading/trailing and repeated whitespace. Free text keeps single line breaks.
export function fixSpaces(s, { keepLines = false } = {}) {
  if (typeof s !== 'string') return s;
  if (!keepLines) return s.replace(/\s+/g, ' ').trim();
  return s
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[^\S\r\n]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim();
}

// Text after both fixes: what the value "really" says.
export function tidy(s, opts) {
  return fixSpaces(stripInvisible(s), opts);
}

// Grouping key for spelling variants: tidy, tr-TR lower case, and the dotted /
// dotless i difference ignored (lowerTR('ISTANBUL') is 'ıstanbul', lowerTR('İstanbul') is 'istanbul').
export function spellingKey(s) {
  return lowerTR(tidy(String(s ?? ''))).replace(/ı/g, 'i');
}

export function isBlankCell(v) {
  return isBlankValue(typeof v === 'string' ? stripInvisible(v) : v);
}

// Typed values in clean data: numbers, ISO dates ("2026-12-06", date-time
// "2026-12-06T09:30:00"), booleans and strings; missing = null.
export function isoFromTime(ms, type) {
  const iso = new Date(ms).toISOString();
  return type === 'datetime' ? iso.slice(0, 19) : iso.slice(0, 10);
}

// Reads one cell with the column's type.
//   { kind: 'empty' } | { kind: 'token' } | { kind: 'mismatch' }
//   | { kind: 'ok', value, mixed, fromText }
// Text-family columns return the trimmed text. Dates written in the other
// day/month order (only one reading valid) are read in their own order and
// reported as mixed.
export function readCell(value, column) {
  if (isBlankCell(value)) return { kind: 'empty' };
  if (isNullToken(value)) return { kind: 'token' };
  const { type, format = {} } = column;
  const family = typeFamily(type);
  if (family === 'text') return { kind: 'ok', value: typeof value === 'string' ? value.trim() : String(value), mixed: false, fromText: false };
  if (family === 'empty') return { kind: 'mismatch' };
  const fromText = typeof value === 'string';
  const r = coerceValue(value, type, format);
  if (r.status === 'ok') {
    const v = family === 'date' ? isoFromTime(r.value, type) : r.value;
    return { kind: 'ok', value: v, mixed: Boolean(r.mixed), fromText };
  }
  if (family === 'date' && fromText) {
    const parts = readDateParts(value);
    if (parts && parts.form === 'numeric' && (parts.order === 'dmy' || parts.order === 'mdy')) {
      const t = partsToTime(parts, parts.order);
      if (Number.isFinite(t)) return { kind: 'ok', value: isoFromTime(t, type), mixed: true, fromText };
    }
  }
  return { kind: 'mismatch' };
}

// Short display of a typed value for previews ("12.313", "%67,3", "01.06.2025").
export function displayValue(value, column) {
  if (value === null || value === undefined) return '(boş)';
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  if (typeof value === 'number') {
    if (column?.type === 'percent') return formatPercent(value, { maxDigits: 2 });
    const text = formatNumber(value, { maxDigits: 4 });
    return column?.type === 'currency' && column.format?.currency ? `${text} ${column.format.currency}` : text;
  }
  if (typeFamily(column?.type) === 'date' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const short = formatShortDate(Date.parse(`${value.slice(0, 10)}T00:00:00Z`));
    return column.type === 'datetime' && value.length > 10 ? `${short} ${value.slice(11, 16)}` : short;
  }
  return String(value);
}

// Raw text for previews: quotes show leading/trailing spaces; invisible
// characters are named.
export function showRaw(value) {
  if (value === null || value === undefined) return '(boş)';
  const s = String(value);
  if (s === '') return '(boş)';
  const named = s.replace(new RegExp(`${INVISIBLE.source}|${ODD_SPACE.source}`, 'g'), (ch) => `⟨U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`);
  return `“${named}”`;
}
