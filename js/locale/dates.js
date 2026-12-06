// Date formats, Turkish month names, Excel serial dates (1900/1904). Pure module.
//
// Dates are returned as UTC timestamps (ms) so they do not shift with the
// device's time zone. A date text is read into parts first (readDateParts);
// numeric dates like 06.12.2026 keep both possible orders until the column
// decides (detectDateOrder). If no value in the column settles it, the order
// is 'unknown' and the user is asked; nothing is guessed silently.

import { foldTR, LOCALE } from './text.js?v=11.0';

export const DAY_MS = 86_400_000;

// ---------- Month names ----------

const MONTHS_TR = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const MONTHS_TR_SHORT = ['oca', 'şub', 'mar', 'nis', 'may', 'haz', 'tem', 'ağu', 'eyl', 'eki', 'kas', 'ara'];
const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTHS_EN_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// ASCII spellings seen in exports without Turkish characters.
function asciiTR(word) {
  return word.replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
}

const MONTH_INDEX = new Map();
for (const list of [MONTHS_TR, MONTHS_TR_SHORT, MONTHS_EN, MONTHS_EN_SHORT]) {
  list.forEach((name, i) => {
    MONTH_INDEX.set(name, i);
    MONTH_INDEX.set(asciiTR(name), i);
  });
}
MONTH_INDEX.set('sept', 8);

// "Aralık" / "ARA" / "Ara." / "aralik" -> 11; unknown -> -1
export function monthIndex(word) {
  const key = foldTR(word).replace(/\.$/, '');
  return MONTH_INDEX.has(key) ? MONTH_INDEX.get(key) : -1;
}

export const MONTH_NAMES_TR = Object.freeze(MONTHS_TR.map((m) => m.charAt(0).toLocaleUpperCase(LOCALE) + m.slice(1)));

// ---------- Calendar helpers ----------

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y, m) {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
}

function validDate(y, m, d) {
  return m >= 0 && m <= 11 && d >= 1 && d <= daysInMonth(y, m);
}

function expandYear(y) {
  if (y >= 100) return y;
  return y < 50 ? 2000 + y : 1900 + y; // 26 -> 2026, 85 -> 1985
}

function toUTC(y, m, d, h = 0, mi = 0, s = 0) {
  return Date.UTC(y, m, d, h, mi, s);
}

// ---------- Reading text ----------

const TIME = '(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2})(?:[.,]\\d+)?)?\\s*(Z|[+-]\\d{2}:?\\d{2})?)?';
const ISO_RE = new RegExp(`^(\\d{4})([-./])(\\d{1,2})\\2(\\d{1,2})${TIME}$`);
const NUMERIC_RE = new RegExp(`^(\\d{1,2})([./-])(\\d{1,2})\\2(\\d{4}|\\d{2})${TIME}$`);
const TEXT_DMY_RE = /^(\d{1,2})[.\s-]*\s*(\p{L}+)\.?[\s,-]+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/u;
const TEXT_MY_RE = /^(\p{L}+)\.?[\s'-]+(\d{4}|'?\d{2})$/u;

function timeParts(m, at) {
  const h = m[at] === undefined ? null : Number(m[at]);
  if (h === null) return { hasTime: false, h: 0, mi: 0, s: 0 };
  const mi = Number(m[at + 1]);
  const s = m[at + 2] === undefined ? 0 : Number(m[at + 2]);
  if (h > 23 || mi > 59 || s > 59) return null;
  return { hasTime: true, h, mi, s };
}

// Parts of a date text, or null.
//   { form, order, y, a, b, hasTime, h, mi, s, precision }
// form: 'iso' | 'numeric' | 'text' | 'month'
// order (numeric form): 'dmy' (a > 12), 'mdy' (b > 12), 'either' (both ≤ 12, a≠b),
//   'same' (a = b); a and b are the first two numbers as written.
// For other forms order is 'fixed' and a = day, b = month (1-based).
export function readDateParts(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (s.length < 6 || s.length > 40) return null;

  let m = ISO_RE.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[3]);
    const d = Number(m[4]);
    const t = timeParts(m, 5);
    if (!t || !validDate(y, mo - 1, d)) return null;
    return { form: 'iso', order: 'fixed', y, a: d, b: mo, precision: 'day', ...t };
  }

  m = NUMERIC_RE.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    const y = expandYear(Number(m[4]));
    const t = timeParts(m, 5);
    if (!t) return null;
    const asDMY = validDate(y, b - 1, a);
    const asMDY = validDate(y, a - 1, b);
    if (!asDMY && !asMDY) return null;
    let order;
    if (asDMY && asMDY) order = a === b ? 'same' : 'either';
    else order = asDMY ? 'dmy' : 'mdy';
    return { form: 'numeric', order, sep: m[2], y, a, b, precision: 'day', twoDigitYear: m[4].length === 2, ...t };
  }

  m = TEXT_DMY_RE.exec(s);
  if (m) {
    const month = monthIndex(m[2]);
    const d = Number(m[1]);
    const y = Number(m[3]);
    if (month < 0 || !validDate(y, month, d)) return null;
    const hasTime = m[4] !== undefined;
    const h = hasTime ? Number(m[4]) : 0;
    const mi = hasTime ? Number(m[5]) : 0;
    const sec = m[6] ? Number(m[6]) : 0;
    if (h > 23 || mi > 59 || sec > 59) return null;
    return { form: 'text', order: 'fixed', y, a: d, b: month + 1, precision: 'day', hasTime, h, mi, s: sec };
  }

  m = TEXT_MY_RE.exec(s);
  if (m) {
    const month = monthIndex(m[1]);
    if (month < 0) return null;
    const y = expandYear(Number(m[2].replace("'", '')));
    return { form: 'month', order: 'fixed', y, a: 1, b: month + 1, precision: 'month', hasTime: false, h: 0, mi: 0, s: 0 };
  }
  return null;
}

// Timestamp (UTC ms) of parts in a given order ('dmy' | 'mdy'), or NaN.
export function partsToTime(p, order = 'dmy') {
  if (!p) return NaN;
  let d = p.a;
  let mo = p.b;
  if (p.form === 'numeric' && order === 'mdy') {
    d = p.b;
    mo = p.a;
  }
  if (!validDate(p.y, mo - 1, d)) return NaN;
  return toUTC(p.y, mo - 1, d, p.h, p.mi, p.s);
}

// Decides the day/month order of a column from its parts.
// { order: 'dmy'|'mdy'|'unknown', counts, mixed, reason, examples }
export function detectDateOrder(partsList) {
  const counts = { dmy: 0, mdy: 0, either: 0 };
  const examples = { dmy: null, mdy: null, either: [] };
  for (const p of partsList) {
    if (!p || p.form !== 'numeric') continue;
    if (p.order === 'dmy' || p.order === 'mdy') {
      counts[p.order]++;
      examples[p.order] ??= p;
    } else if (p.order === 'either') {
      counts.either++;
      if (examples.either.length < 3) examples.either.push(p);
    }
  }
  const numeric = counts.dmy + counts.mdy + counts.either;
  if (numeric === 0) return { order: 'dmy', counts, mixed: false, needed: false, reason: 'Gün/ay sırası belirsiz değer yok' };
  if (counts.dmy > 0 && counts.mdy === 0) {
    return { order: 'dmy', counts, mixed: false, needed: true, reason: `${counts.dmy} değerde ilk sayı 12'den büyük, yani gün önce yazılmış (gg.aa.yyyy)` };
  }
  if (counts.mdy > 0 && counts.dmy === 0) {
    return { order: 'mdy', counts, mixed: false, needed: true, reason: `${counts.mdy} değerde ikinci sayı 12'den büyük, yani ay önce yazılmış (aa/gg/yyyy)` };
  }
  if (counts.dmy > 0 && counts.mdy > 0) {
    const order = counts.dmy >= counts.mdy ? 'dmy' : 'mdy';
    return { order, counts, mixed: true, needed: true, reason: `Kolonda iki sıra da var (${counts.dmy} gün önce, ${counts.mdy} ay önce); çoğunluk seçildi` };
  }
  return { order: 'unknown', counts, mixed: false, needed: true, suggestion: 'dmy', reason: 'Tüm değerlerde iki sayı da 12 veya küçük; gün/ay sırası verilerden anlaşılamıyor' };
}

// ---------- Excel serial dates ----------

// Excel serial -> UTC ms. 1900 system includes Excel's leap-year bug: serial 60
// is the non-existent 29 Feb 1900 (NaN), serials before it are one day off.
export function excelSerialToTime(serial, date1904 = false) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial < 0) return NaN;
  const days = Math.floor(serial);
  const fraction = serial - days;
  let unixDays;
  if (date1904) unixDays = days - 24107;
  else if (days === 60) return NaN;
  else if (days < 60) unixDays = days - 25568;
  else unixDays = days - 25569;
  return unixDays * DAY_MS + Math.round(fraction * DAY_MS / 1000) * 1000;
}

// Plausible serials for detection: 1 Jan 1950 .. 31 Dec 2100 (1900 system).
export const EXCEL_SERIAL_MIN = 18264;
export const EXCEL_SERIAL_MAX = 73415;
export function isPlausibleSerial(n) {
  return typeof n === 'number' && n >= EXCEL_SERIAL_MIN && n <= EXCEL_SERIAL_MAX;
}

// ---------- Display and frequency ----------

const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export function formatDate(ms, { time = false } = {}) {
  if (!Number.isFinite(ms)) return '–';
  return (time ? dateTimeFmt : dateFmt).format(ms);
}
export function formatMonth(ms) {
  return Number.isFinite(ms) ? monthFmt.format(ms) : '–';
}
export function formatShortDate(ms) {
  return Number.isFinite(ms) ? shortFmt.format(ms) : '–';
}

export const FREQUENCY_LABELS = Object.freeze({
  daily: 'günlük',
  weekly: 'haftalık',
  monthly: 'aylık',
  quarterly: 'çeyreklik',
  yearly: 'yıllık',
  irregular: 'düzensiz',
  single: 'tek tarih',
});

// Frequency from distinct days: median gap between consecutive dates.
// Returns { frequency, medianGapDays, reason }.
export function detectFrequency(times) {
  const days = [...new Set(times.filter(Number.isFinite).map((t) => Math.floor(t / DAY_MS)))].sort((x, y) => x - y);
  if (days.length < 2) return { frequency: 'single', medianGapDays: null, reason: 'Yalnızca bir farklı tarih var' };
  const gaps = [];
  for (let i = 1; i < days.length; i++) gaps.push(days[i] - days[i - 1]);
  gaps.sort((x, y) => x - y);
  const median = gaps[Math.floor(gaps.length / 2)];
  let frequency = 'irregular';
  if (median <= 1) frequency = 'daily';
  else if (median >= 6 && median <= 8) frequency = 'weekly';
  else if (median >= 27 && median <= 32) frequency = 'monthly';
  else if (median >= 88 && median <= 93) frequency = 'quarterly';
  else if (median >= 364 && median <= 367) frequency = 'yearly';
  return { frequency, medianGapDays: median, reason: `Ardışık farklı tarihler arasındaki ortanca aralık ${median} gün` };
}
