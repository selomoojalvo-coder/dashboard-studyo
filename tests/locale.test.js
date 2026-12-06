// js/locale/: TR/EN numbers, percent, currency, dates, booleans and tr-TR text (CLAUDE.md §4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readNumber, readingStyle, detectNumberStyle, parseNumber, valueInStyle, formatNumber, formatPercent, formatCurrency, formatCompact } from '../js/locale/numbers.js';
import { readDateParts, partsToTime, detectDateOrder, excelSerialToTime, detectFrequency, monthIndex, formatDate } from '../js/locale/dates.js';
import { parseBoolean, isBooleanWord, lowerTR, upperTR, foldTR, compareTR, sortTR, isBlankValue, isNullToken } from '../js/locale/text.js';

const iso = (t) => new Date(t).toISOString().slice(0, 10);

// ---------- Numbers ----------

test('number: TR 1.234.567,89 and EN 1,234,567.89', () => {
  assert.equal(parseNumber('1.234.567,89', 'tr'), 1234567.89);
  assert.equal(readingStyle(readNumber('1.234.567,89')), 'tr');
  assert.equal(parseNumber('1,234,567.89', 'en'), 1234567.89);
  assert.equal(readingStyle(readNumber('1,234,567.89')), 'en');
  assert.equal(parseNumber('12,5', 'tr'), 12.5);
  assert.equal(parseNumber('0.125', 'en'), 0.125);
  assert.equal(parseNumber('-1.234,5'), -1234.5);
  assert.equal(parseNumber('(1.234,50)'), -1234.5, 'accounting negative');
  assert.equal(parseNumber('1 234,5'), 1234.5, 'space as thousands separator');
});

test('number: ambiguous single values follow the column', () => {
  const r = readNumber('1.234');
  assert.equal(readingStyle(r), 'ambiguous');
  assert.equal(valueInStyle(r, 'tr'), 1234);
  assert.equal(valueInStyle(r, 'en'), 1.234);
  // A TR column: "1.234" means one thousand two hundred thirty-four.
  const trColumn = ['12,5', '1.234', '3.456,78', '7'].map(readNumber);
  assert.equal(detectNumberStyle(trColumn).style, 'tr');
  const enColumn = ['12.5', '1,234', '3,456.78'].map(readNumber);
  assert.equal(detectNumberStyle(enColumn).style, 'en');
  // Only "1.234"-like values: dot read as thousands, flagged as ambiguous.
  const onlyAmbiguous = detectNumberStyle(['1.234', '62.200', '5.000'].map(readNumber));
  assert.equal(onlyAmbiguous.style, 'tr');
  assert.equal(onlyAmbiguous.ambiguousOnly, true);
});

test('number: mixed TR/EN in one column is reported', () => {
  const res = detectNumberStyle(['1.234,5', '2.345,6', '3,456.7'].map(readNumber));
  assert.equal(res.style, 'tr');
  assert.equal(res.mixed, true);
  assert.equal(res.minority, 1);
});

test('number: negatives — not numbers', () => {
  for (const v of ['abc', '12a', '1.2.3,4,5', '', 'İstanbul', '12.5.3']) assert.equal(readNumber(v), null, v);
  assert.equal(readNumber('abc'), null);
  assert.equal(readNumber('0532 123 45 67'), null);
  assert.equal(readNumber('12:30'), null);
  assert.equal(readNumber('1,2,3'), null, 'commas not in groups of three');
  assert.equal(readNumber('0.123').tr, null, 'leading zero group is not a thousands group');
});

test('percent: %12,5  % 12,5  12,5%  12.5%', () => {
  for (const [text, style] of [['%12,5', 'tr'], ['% 12,5', 'tr'], ['12,5%', 'tr'], ['12.5%', 'en']]) {
    const r = readNumber(text);
    assert.equal(r.kind, 'percent', text);
    assert.equal(valueInStyle(r, style), 12.5, text);
  }
  assert.equal(readNumber('%-3').tr, -3);
  assert.equal(readNumber('12,5').kind, 'number');
});

test('currency: ₺1.234,50  1.234,50 TL  TRY  $  €  USD  EUR, before or after', () => {
  const cases = [
    ['₺1.234,50', 'TRY', 1234.5, 'tr'],
    ['1.234,50 TL', 'TRY', 1234.5, 'tr'],
    ['1.234,50 TRY', 'TRY', 1234.5, 'tr'],
    ['TRY 1.234,50', 'TRY', 1234.5, 'tr'],
    ['$1,234.50', 'USD', 1234.5, 'en'],
    ['1,234.50 USD', 'USD', 1234.5, 'en'],
    ['€12,50', 'EUR', 12.5, 'tr'],
    ['EUR 12', 'EUR', 12, 'tr'],
    ['12 tl', 'TRY', 12, 'tr'],
  ];
  for (const [text, code, value, style] of cases) {
    const r = readNumber(text);
    assert.equal(r.kind, 'currency', text);
    assert.equal(r.currency, code, text);
    assert.equal(valueInStyle(r, style), value, text);
  }
  assert.equal(readNumber('TL'), null);
});

test('number display uses tr-TR', () => {
  assert.equal(formatNumber(1234567.891), '1.234.567,9');
  assert.equal(formatNumber(12.345), '12,35');
  assert.equal(formatPercent(12.5), '%12,5');
  assert.match(formatCurrency(1234.5, 'TRY'), /₺1\.234,50|₺1\.235/);
  assert.equal(formatCompact(1_250_000), '1,3 milyon');
  assert.equal(formatCompact(950), '950');
});

// ---------- Dates ----------

test('dates: 06.12.2026  06/12/2026  2026-12-06  6 Aralık 2026  Ara 2026', () => {
  assert.equal(iso(partsToTime(readDateParts('06.12.2026'), 'dmy')), '2026-12-06');
  assert.equal(iso(partsToTime(readDateParts('06/12/2026'), 'dmy')), '2026-12-06');
  assert.equal(iso(partsToTime(readDateParts('2026-12-06'))), '2026-12-06');
  assert.equal(iso(partsToTime(readDateParts('6 Aralık 2026'))), '2026-12-06');
  assert.equal(iso(partsToTime(readDateParts('6 Ara 2026'))), '2026-12-06');
  const month = readDateParts('Ara 2026');
  assert.equal(month.precision, 'month');
  assert.equal(iso(partsToTime(month)), '2026-12-01');
  assert.equal(iso(partsToTime(readDateParts('6 aralik 2026'))), '2026-12-06', 'ASCII month name');
  assert.equal(iso(partsToTime(readDateParts('06.12.26'), 'dmy')), '2026-12-06', 'two-digit year');
});

test('dates: Turkish month names and abbreviations', () => {
  const names = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const short = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  names.forEach((n, i) => {
    assert.equal(monthIndex(n), i, n);
    assert.equal(monthIndex(n.toLocaleUpperCase('tr-TR')), i, `${n} upper case`);
    assert.equal(monthIndex(short[i]), i, short[i]);
  });
  assert.equal(monthIndex('ŞUBAT'), 1);
  assert.equal(monthIndex('Ara.'), 11);
  assert.equal(monthIndex('Pazartesi'), -1);
});

test('dates: date-time values', () => {
  const p = readDateParts('06.12.2026 14:30');
  assert.equal(p.hasTime, true);
  assert.equal(new Date(partsToTime(p, 'dmy')).toISOString(), '2026-12-06T14:30:00.000Z');
  assert.equal(readDateParts('2026-12-06T09:05:07').hasTime, true);
});

test('dates: negatives', () => {
  for (const v of ['31.02.2026', '29.02.2025', '2026-13-01', '45.45.2026', 'Aralık', '12,5', 'Kolon 1', '06.12.2026 25:00', '1234']) {
    assert.equal(readDateParts(v), null, v);
  }
  assert.ok(readDateParts('29.02.2024'), 'leap day exists in 2024');
});

test('day/month order: decided from the column, unknown when it cannot be', () => {
  const dmy = detectDateOrder(['01.06.2025', '13.06.2025', '02.07.2025'].map(readDateParts));
  assert.equal(dmy.order, 'dmy');
  const mdy = detectDateOrder(['06/01/2025', '06/13/2025'].map(readDateParts));
  assert.equal(mdy.order, 'mdy');
  const unknown = detectDateOrder(['01.02.2025', '03.04.2025', '05.06.2025'].map(readDateParts));
  assert.equal(unknown.order, 'unknown', 'never guessed silently');
  assert.equal(unknown.suggestion, 'dmy');
  const mixed = detectDateOrder(['13.06.2025', '14.06.2025', '06/15/2025'].map(readDateParts));
  assert.equal(mixed.order, 'dmy');
  assert.equal(mixed.mixed, true);
  // ISO and text dates never need the question.
  assert.equal(detectDateOrder(['2025-06-01', '1 Haziran 2025'].map(readDateParts)).needed, false);
});

test('Excel serial dates: 1900 system with the leap-year bug, and 1904', () => {
  assert.equal(iso(excelSerialToTime(45809)), '2025-06-01');
  assert.equal(iso(excelSerialToTime(46362)), '2026-12-06');
  assert.equal(iso(excelSerialToTime(1)), '1900-01-01');
  assert.equal(iso(excelSerialToTime(59)), '1900-02-28');
  assert.ok(Number.isNaN(excelSerialToTime(60)), '29 Feb 1900 does not exist');
  assert.equal(iso(excelSerialToTime(61)), '1900-03-01');
  assert.equal(iso(excelSerialToTime(0, true)), '1904-01-01');
  assert.equal(iso(excelSerialToTime(44347, true)), '2025-06-01', '1904 system is 1462 days behind');
  assert.equal(new Date(excelSerialToTime(46362.75)).toISOString(), '2026-12-06T18:00:00.000Z');
  assert.ok(Number.isNaN(excelSerialToTime(-1)));
});

test('date frequency: daily, weekly, monthly', () => {
  const day = 86_400_000;
  const start = Date.UTC(2025, 0, 1);
  assert.equal(detectFrequency(Array.from({ length: 30 }, (_, i) => start + i * day)).frequency, 'daily');
  assert.equal(detectFrequency(Array.from({ length: 10 }, (_, i) => start + i * 7 * day)).frequency, 'weekly');
  assert.equal(detectFrequency(Array.from({ length: 12 }, (_, i) => Date.UTC(2025, i, 1))).frequency, 'monthly');
  assert.equal(detectFrequency([start]).frequency, 'single');
});

test('date display uses tr-TR month names', () => {
  assert.equal(formatDate(Date.UTC(2026, 11, 6)), '6 Aralık 2026');
});

// ---------- Booleans and text ----------

test('booleans: Evet/Hayır, Var/Yok, E/H, Doğru/Yanlış, True/False, 1/0 (tr-TR case)', () => {
  const yes = ['Evet', 'EVET', 'evet', 'Var', 'VAR', 'E', 'e', 'Doğru', 'DOĞRU', 'True', 'TRUE', '1', 1, true];
  const no = ['Hayır', 'HAYIR', 'hayır', 'hayir', 'Yok', 'YOK', 'H', 'h', 'Yanlış', 'YANLIŞ', 'False', '0', 0, false];
  for (const v of yes) assert.equal(parseBoolean(v), true, String(v));
  for (const v of no) assert.equal(parseBoolean(v), false, String(v));
  for (const v of ['Belki', '2', 2, 'İ', 'evetttt', '']) assert.equal(parseBoolean(v), null, String(v));
  assert.equal(isBooleanWord('1'), false);
  assert.equal(isBooleanWord('Evet'), true);
});

test('tr-TR case mapping: İ/i and I/ı', () => {
  assert.equal(lowerTR('İSTANBUL'), 'istanbul');
  assert.equal(lowerTR('ISPARTA'), 'ısparta');
  assert.equal(upperTR('izmir'), 'İZMİR');
  assert.equal(upperTR('ılgın'), 'ILGIN');
  assert.equal(foldTR('  İstanbul  '), foldTR('istanbul'));
  assert.notEqual(foldTR('Istanbul'), foldTR('İstanbul'), 'dotless I is a different letter');
});

test('tr-TR collation: ç after c, ş after s, ı before i', () => {
  assert.deepEqual(sortTR(['şeker', 'su', 'çay', 'cam', 'ılık', 'iğne', 'öğle', 'oda', 'üzüm', 'uzun']), ['cam', 'çay', 'ılık', 'iğne', 'oda', 'öğle', 'su', 'şeker', 'uzun', 'üzüm']);
  assert.ok(compareTR('Çanakkale', 'Denizli') < 0);
});

test('blank values and placeholders', () => {
  for (const v of [null, undefined, '', '   ', NaN]) assert.equal(isBlankValue(v), true, String(v));
  for (const v of ['0', 0, 'yok', false]) assert.equal(isBlankValue(v), false, String(v));
  for (const v of ['-', 'N/A', 'null', '#N/A', 'NaN']) assert.equal(isNullToken(v), true, v);
  assert.equal(isNullToken('Yok'), false, '"Yok" is a boolean word, not a placeholder');
});
