// tr-TR case mapping, comparison (Intl.Collator) and boolean values. Pure module.
// Case helpers, comparison, boolean words and blank placeholders.

export const LOCALE = 'tr-TR';

// Always map case with the Turkish locale (İ/i, I/ı). Locale-aware case
// mapping is slow and data repeats the same few thousand words over many rows,
// so results are kept (pure ASCII without capitals needs no mapping at all).
const lowerCache = new Map();
const PLAIN = /^[\x00-\x40\x5b-\x7f]*$/;
export function lowerTR(value) {
  const s = String(value ?? '');
  if (s.length < 64 && PLAIN.test(s)) return s;
  let out = lowerCache.get(s);
  if (out === undefined) {
    if (lowerCache.size > 50000) lowerCache.clear();
    out = s.toLocaleLowerCase(LOCALE);
    lowerCache.set(s, out);
  }
  return out;
}

export function upperTR(value) {
  return String(value ?? '').toLocaleUpperCase(LOCALE);
}

// Key for case-insensitive equality: trimmed, inner whitespace collapsed, tr-TR lower case.
export function foldTR(value) {
  return lowerTR(String(value ?? '').trim().replace(/\s+/g, ' '));
}

const collator = new Intl.Collator(LOCALE);
export const compareTR = (a, b) => collator.compare(String(a ?? ''), String(b ?? ''));

// File name from a title: "Bölgelere göre ciro" -> "bolgelere-gore-ciro".
export function slugTR(text, fallback = 'grafik') {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  return lowerTR(text).replace(/[çğıöşüâîû]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || fallback;
}

// Sort helper for arrays of strings.
export function sortTR(values) {
  return [...values].sort(compareTR);
}

// ---------- Boolean values ----------

// Pairs of words that mean yes/no. Compared after foldTR (tr-TR lower case),
// so "EVET", "Evet" and "evet" match; ASCII spellings (hayir, dogru) too.
export const BOOLEAN_PAIRS = Object.freeze([
  ['evet', 'hayır'],
  ['evet', 'hayir'],
  ['var', 'yok'],
  ['e', 'h'],
  ['doğru', 'yanlış'],
  ['dogru', 'yanlis'],
  ['true', 'false'],
  ['yes', 'no'],
  ['y', 'n'],
  ['1', '0'],
]);

const TRUE_WORDS = new Map();
const FALSE_WORDS = new Map();
BOOLEAN_PAIRS.forEach(([yes, no], i) => {
  if (!TRUE_WORDS.has(yes)) TRUE_WORDS.set(yes, i);
  if (!FALSE_WORDS.has(no)) FALSE_WORDS.set(no, i);
});

// "Evet" -> true, "HAYIR" -> false, "İ" -> null. Native booleans pass through.
// Numbers 1/0 are booleans only as text or native numbers exactly 1 or 0.
export function parseBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : null;
  const key = foldTR(value);
  if (TRUE_WORDS.has(key)) return true;
  if (FALSE_WORDS.has(key)) return false;
  return null;
}

// True when the text is a word-style boolean (not "1"/"0").
export function isBooleanWord(value) {
  if (typeof value === 'boolean') return true;
  if (typeof value !== 'string') return false;
  const key = foldTR(value);
  return key !== '1' && key !== '0' && (TRUE_WORDS.has(key) || FALSE_WORDS.has(key));
}

// ---------- Blank values ----------

// Placeholders that mean "no value" in exported reports. "yok" is not here:
// it is a boolean word (Var/Yok).
export const NULL_TOKENS = Object.freeze(['-', '--', '—', '–', 'n/a', 'na', 'null', 'nan', '#n/a', '#yok', 'none', '?']);
const NULL_SET = new Set(NULL_TOKENS);

export function isBlankValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return Number.isNaN(value);
  if (typeof value !== 'string') return false;
  return value.trim() === '';
}

const NULL_MAX_LENGTH = Math.max(...NULL_TOKENS.map((t) => t.length));
export function isNullToken(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  return s.length > 0 && s.length <= NULL_MAX_LENGTH && NULL_SET.has(foldTR(s));
}
