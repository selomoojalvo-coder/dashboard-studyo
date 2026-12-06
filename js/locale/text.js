// tr-TR case mapping, comparison (Intl.Collator) and boolean values. Pure module.
// Step 3 adds the case helpers the loader needs; step 4 extends this module.

export const LOCALE = 'tr-TR';

// Always map case with the Turkish locale (İ/i, I/ı).
export function lowerTR(value) {
  return String(value ?? '').toLocaleLowerCase(LOCALE);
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
