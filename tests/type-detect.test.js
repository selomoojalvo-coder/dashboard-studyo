// js/profile/type-detect.js: one positive and one negative case per type,
// TR/EN number style, day/month ambiguity, identity columns, Turkish text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectColumnType, suggestRole, coerceValue, nameHints, nameTokens, TYPES, ROLES, LOW_CONFIDENCE } from '../js/profile/type-detect.js';

const detect = (values, name = 'Kolon', ctx) => detectColumnType(name, values, ctx);
const repeat = (list, n) => Array.from({ length: n }, (_, i) => list[i % list.length]);
const notType = (values, type, name) => assert.notEqual(detect(values, name).type, type, `${name ?? 'Kolon'} must not be ${type}`);

test('vocabulary: 11 types and 5 roles', () => {
  assert.deepEqual(TYPES.map((t) => t.id), ['integer', 'decimal', 'currency', 'percent', 'date', 'datetime', 'boolean', 'category', 'text', 'id', 'empty']);
  assert.deepEqual(ROLES.map((r) => r.id), ['measure', 'dimension', 'time', 'id', 'ignore']);
});

test('integer: positive and negative', () => {
  const r = detect(repeat(['1', '2', '3', '15', '40', '7'], 60), 'Adet');
  assert.equal(r.type, 'integer');
  assert.ok(r.confidence >= 90);
  notType(repeat(['1,5', '2', '3,25'], 30), 'integer', 'Miktar');
});

test('decimal: positive (TR and EN) and negative', () => {
  assert.equal(detect(repeat(['1,5', '2,25', '3,75', '10'], 40), 'Ağırlık').type, 'decimal');
  assert.equal(detect(repeat(['1.5', '2.25', '3.75', '10'], 40), 'Weight').type, 'decimal');
  notType(repeat(['1', '2', '3'], 30), 'decimal', 'Adet');
});

test('currency: symbols, codes, name hint; negative', () => {
  const sym = detect(repeat(['₺1.234,50', '₺99,90', '₺12.000,00'], 30), 'Tutar');
  assert.equal(sym.type, 'currency');
  assert.equal(sym.format.currency, 'TRY');
  assert.equal(sym.format.numberStyle, 'tr');
  const name = detect(repeat(['41.864,20', '31.811,49', '12.321,00'], 30), 'Ciro (TL)');
  assert.equal(name.type, 'currency');
  assert.equal(name.format.currency, 'TRY');
  const usd = detect(repeat(['$1,234.50', '$99.90'], 30), 'Price');
  assert.equal(usd.format.currency, 'USD');
  assert.equal(usd.format.numberStyle, 'en');
  notType(repeat(['12', '13', '14'], 30), 'currency', 'Adet');
});

test('currency: several currencies in one column are flagged, not converted', () => {
  const r = detect(repeat(['₺1.234,50', '€99,90', '$10'], 30), 'Tutar');
  assert.equal(r.type, 'currency');
  assert.ok(r.warnings.some((w) => /Birden fazla para birimi/.test(w) && /çevrim yapılmaz/.test(w)));
  assert.equal(r.format.currencies.length, 3);
});

test('percent: % sign forms, 0–1 ratios with a name hint; negative', () => {
  for (const values of [['%12,5', '%7', '%100,6'], ['% 12,5', '% 7'], ['12,5%', '7%'], ['12.5%', '7.25%']]) {
    const r = detect(repeat(values, 30), 'Gerçekleşme');
    assert.equal(r.type, 'percent', values.join(' '));
    assert.equal(r.format.percentScale, 'points');
  }
  const ratio = detect(repeat(['0,125', '0,4', '0,93', '1,05'], 30), 'Dönüşüm oranı');
  assert.equal(ratio.type, 'percent');
  assert.equal(ratio.format.percentScale, 'fraction');
  assert.ok(ratio.confidence < LOW_CONFIDENCE, 'a suggestion from name + range is flagged for checking');
  // Same values without a percent-like name stay decimal, with a hint.
  const plain = detect(repeat(['0,125', '0,4', '0,93', '0,5'], 30), 'Katsayı');
  assert.equal(plain.type, 'decimal');
  assert.ok(plain.warnings.some((w) => /oran\/yüzde olabilir/.test(w)));
  notType(repeat(['12', '7', '100'], 30), 'percent', 'Adet');
});

test('percent: Excel percent-formatted cells are fractions', () => {
  const r = detect(repeat([0.673, 1.288, 0.95], 30), 'Gerçekleşme', { excelPercent: true });
  assert.equal(r.type, 'percent');
  assert.equal(r.format.percentScale, 'fraction');
  assert.equal(coerceValue(0.673, 'percent', r.format).value.toFixed(1), '67.3');
});

test('date: TR formats, text months, mixed formats; negative', () => {
  const r = detect(repeat(['01.06.2025', '13.06.2025', '2025-06-20', '1 Haziran 2025', '15/07/2025'], 50), 'Tarih');
  assert.equal(r.type, 'date');
  assert.equal(r.format.dateOrder, 'dmy');
  assert.ok(r.warnings.some((w) => w.startsWith('Karışık tarih biçimi')));
  assert.equal(detect(repeat(['Oca 2026', 'Şub 2026', 'Mar 2026'], 12), 'Dönem').type, 'date');
  notType(repeat(['2025', '2026'], 20), 'date', 'Sayı');
  notType(repeat(['Ankara', 'İzmir'], 20), 'date', 'İl');
});

test('date: day/month order that cannot be decided is asked, not guessed', () => {
  const r = detect(repeat(['01.02.2025', '03.04.2025', '05.06.2025', '07.08.2025'], 20), 'Tarih');
  assert.equal(r.type, 'date');
  assert.equal(r.format.dateOrder, 'unknown');
  assert.equal(r.format.dateOrderSuggestion, 'dmy');
  assert.ok(r.confidence < LOW_CONFIDENCE + 20);
  assert.ok(r.warnings.some((w) => /Gün\/ay sırası belirsiz/.test(w)));
  assert.ok(r.format.dateExamples.length > 0);
});

test('date: US order detected from a value with a second part over 12', () => {
  const r = detect(repeat(['06/01/2025', '06/13/2025', '07/02/2025'], 20), 'Date');
  assert.equal(r.format.dateOrder, 'mdy');
  assert.equal(new Date(coerceValue('07/02/2025', 'date', r.format).value).toISOString().slice(0, 10), '2025-07-02');
});

test('date: Excel serial numbers', () => {
  const r = detect(repeat([45809, 45810, 45840, 46000], 20), 'Tarih', { excelDate: true });
  assert.equal(r.type, 'date');
  assert.equal(new Date(coerceValue(45809, 'date', r.format).value).toISOString().slice(0, 10), '2025-06-01');
  // Without the Excel date format, only a date-like name makes it a (low-confidence) date.
  const guess = detect(repeat([45809, 45810, 45840], 20), 'Sipariş tarihi');
  assert.equal(guess.type, 'date');
  assert.ok(guess.confidence < LOW_CONFIDENCE);
  notType(repeat([45809, 45810, 45840], 20), 'date', 'Ciro');
});

test('datetime: positive and negative', () => {
  assert.equal(detect(repeat(['06.12.2026 14:30', '13.12.2026 09:15'], 20), 'Zaman').type, 'datetime');
  notType(repeat(['06.12.2026', '13.12.2026'], 20), 'datetime', 'Tarih');
});

test('boolean: Evet/Hayır, Var/Yok, E/H, Doğru/Yanlış, True/False, 1/0; negative', () => {
  for (const pair of [['Evet', 'Hayır'], ['VAR', 'YOK'], ['E', 'H'], ['Doğru', 'Yanlış'], ['True', 'False'], ['EVET', 'hayır']]) {
    assert.equal(detect(repeat(pair, 20), 'Onay').type, 'boolean', pair.join('/'));
  }
  const ones = detect(repeat(['1', '0'], 20), 'Aktif mi');
  assert.equal(ones.type, 'boolean');
  assert.ok(ones.confidence >= 85);
  const plain = detect(repeat(['1', '0'], 20), 'Değer');
  assert.equal(plain.type, 'boolean');
  assert.ok(plain.warnings.some((w) => /sayı da olabilir/.test(w)));
  notType(repeat(['Evet', 'Hayır', 'Belki', 'Bilmiyorum', 'Sonra'], 20), 'boolean', 'Cevap');
});

test('category vs free text: distinct ratio and length', () => {
  const cat = detect(repeat(['Marmara', 'Ege', 'İç Anadolu', 'Akdeniz'], 200), 'Bölge');
  assert.equal(cat.type, 'category');
  assert.ok(cat.confidence >= 85);
  const text = detect(Array.from({ length: 200 }, (_, i) => `Müşteri ${i} ile görüşüldü, teklif ${i % 7 ? 'gönderildi' : 'bekleniyor'} ve takip edilecek.`), 'Not');
  assert.equal(text.type, 'text');
  notType(Array.from({ length: 200 }, (_, i) => `Uzun açıklama metni numara ${i}, her satırda farklı`), 'category', 'Açıklama');
  notType(repeat(['A', 'B', 'C'], 100), 'text', 'Sınıf');
});

test('identity: zero-padded numbers, fixed length, name hint, uniqueness', () => {
  const padded = detect(Array.from({ length: 300 }, (_, i) => String(10000 + i * 37).padStart(6, '0')), 'Müşteri No');
  assert.equal(padded.type, 'id');
  assert.ok(padded.reasons.some((r) => /sıfırla başlıyor/.test(r)));
  // Without any name hint: leading zeros alone are enough.
  assert.equal(detect(repeat(['067282', '120045', '004511', '133890'], 100), 'Kolon 9').type, 'id');
  // Unique fixed-length integers.
  assert.equal(detect(Array.from({ length: 200 }, (_, i) => String(1000000 + i * 13)), 'Kolon 3').type, 'id');
  // Name hint + unique integers.
  assert.equal(detect(Array.from({ length: 200 }, (_, i) => String(i + 1)), 'Sipariş ID').type, 'id');
  // Phone numbers.
  assert.equal(detect(repeat(['0532 123 45 67', '+90 216 555 12 12', '(0212) 444 00 11'], 30), 'Telefon').type, 'id');
  // Alphanumeric codes.
  assert.equal(detect(Array.from({ length: 100 }, (_, i) => `SIP-${2025000 + i}`), 'Sipariş').type, 'id');
});

test('identity: negatives — measures are not ids', () => {
  notType(repeat(['1', '2', '3', '15', '4'], 100), 'id', 'Adet');
  notType(Array.from({ length: 200 }, (_, i) => `${(i * 137.5).toFixed(2).replace('.', ',')}`), 'id', 'Ciro');
  notType(repeat(['12.313,00', '2.865,90'], 100), 'id', 'Birim Fiyat');
});

test('Turkish characters in values and names', () => {
  const r = detect(repeat(['İstanbul', 'İzmir', 'Iğdır', 'Şanlıurfa', 'Çanakkale', 'Ağrı'], 60), 'İl');
  assert.equal(r.type, 'category');
  assert.deepEqual(nameTokens('Müşteri Numarası'), ['müşteri', 'numarasi']);
  assert.deepEqual(nameTokens('MÜŞTERİ ID'), ['müşteri', 'id'], 'upper-case English ID still matches');
  assert.deepEqual(nameTokens('musteriId'), ['musteri', 'id']);
  assert.equal(nameHints('MÜŞTERİ NO').id, true, 'upper-case Turkish name');
  assert.equal(nameHints('İndirim %').percent, true);
  assert.equal(nameHints('Ciro (TL)').currency, 'TRY');
  assert.equal(nameHints('KÂR').money, true, 'circumflex spelling');
  assert.equal(nameHints('Kar').money, true);
});

test('empty column and placeholders', () => {
  const r = detect(['', '  ', null, undefined, '-'], 'Açıklama');
  assert.equal(r.type, 'empty');
  assert.equal(r.confidence, 100);
  notType(['', 'x', ''], 'empty');
});

test('low confidence on a small sample', () => {
  const r = detect(['12', '13'], 'Adet');
  assert.ok(r.confidence <= 85);
  assert.ok(r.warnings.some((w) => /güvenilirliği düşük/.test(w)));
});

test('roles follow types', () => {
  assert.equal(suggestRole('currency', 'Ciro').role, 'measure');
  assert.equal(suggestRole('percent', 'Oran').role, 'measure');
  assert.equal(suggestRole('category', 'Bölge').role, 'dimension');
  assert.equal(suggestRole('boolean', 'Onay').role, 'dimension');
  assert.equal(suggestRole('date', 'Tarih').role, 'time');
  assert.equal(suggestRole('integer', 'Yıl', { min: 2020, max: 2026 }).role, 'time');
  assert.equal(suggestRole('id', 'Müşteri No').role, 'id');
  assert.equal(suggestRole('text', 'Not').role, 'ignore');
  assert.equal(suggestRole('empty', 'Açıklama').role, 'ignore');
  assert.equal(suggestRole('category', 'Ülke', { distinct: 1, nonEmpty: 50 }).role, 'ignore', 'a single value is not a breakdown');
});

test('coerceValue: mismatches and mixed formats', () => {
  assert.equal(coerceValue('abc', 'decimal', { numberStyle: 'tr' }).status, 'mismatch');
  assert.equal(coerceValue('', 'decimal', {}).status, 'blank');
  assert.equal(coerceValue('1,5', 'integer', { numberStyle: 'tr' }).status, 'mismatch');
  const mixed = coerceValue('1,234.5', 'decimal', { numberStyle: 'tr' });
  assert.equal(mixed.status, 'ok');
  assert.equal(mixed.value, 1234.5);
  assert.equal(mixed.mixed, true);
  assert.equal(coerceValue('%12,5', 'currency', { numberStyle: 'tr' }).status, 'mismatch');
  assert.equal(coerceValue('Evet', 'boolean').value, true);
  assert.equal(coerceValue('Belki', 'boolean').status, 'mismatch');
  assert.equal(coerceValue(' Ankara ', 'category').value, 'Ankara');
  assert.equal(coerceValue('x', 'empty').status, 'mismatch');
  assert.equal(coerceValue('31.02.2026', 'date', { dateOrder: 'dmy' }).status, 'mismatch');
});
