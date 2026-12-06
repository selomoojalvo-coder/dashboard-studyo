import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBytes, detectDelimiter, detectLineEnding, normalizeLineEndings, splitDelimited } from '../js/io/encoding.js';

const sample = (name) => readFileSync(new URL(`../sample-data/${name}`, import.meta.url));
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const text = (buf) => decodeBytes(buf).text;

test('UTF-8 sample files decode without fallback; BOM is detected and removed', () => {
  const dirty = decodeBytes(sample('satis_ornek.csv'));
  assert.equal(dirty.encoding, 'utf-8');
  assert.equal(dirty.fallback, false);
  assert.ok(dirty.text.startsWith('Tarih;Bölge;İl;Satış Temsilcisi'));

  const clean = decodeBytes(sample('satis_ornek_temiz.csv'));
  assert.equal(clean.encoding, 'utf-8-bom');
  assert.equal(clean.label, 'UTF-8 (BOM)');
  assert.ok(clean.text.startsWith('Tarih,'));
});

test('Windows-1254 file: UTF-8 fails, falls back, Turkish letters survive', () => {
  const bytes = fixture('win1254.csv');
  // Plain UTF-8 decoding really produces replacement characters here.
  assert.ok(new TextDecoder('utf-8').decode(bytes).includes('�'));

  const out = decodeBytes(bytes);
  assert.equal(out.encoding, 'windows-1254');
  assert.equal(out.fallback, true);
  assert.ok(out.replacements > 0);
  assert.match(out.label, /Windows-1254/);
  assert.ok(!out.text.includes('�'));
  assert.ok(out.text.startsWith('Şehir;Ürün;Satış Tutarı;Müşteri Adı\r\n'));
  for (const word of ['İstanbul', 'Iğdır', 'Çanakkale', 'Şanlıurfa', 'Gümüşhane', 'Gözlük', 'Ütü', 'Işıklı Ayna', 'Öğle Menüsü', 'Ayşe Öztürk']) {
    assert.ok(out.text.includes(word), word);
  }
});

test('UTF-16 with BOM is decoded', () => {
  const str = 'Ad;Şehir\nAyşe;İzmir\n';
  const le = new Uint8Array(2 + str.length * 2);
  le.set([0xff, 0xfe]);
  for (let i = 0; i < str.length; i++) {
    le[2 + i * 2] = str.charCodeAt(i) & 0xff;
    le[3 + i * 2] = str.charCodeAt(i) >> 8;
  }
  const out = decodeBytes(le);
  assert.equal(out.encoding, 'utf-16le');
  assert.equal(out.text, str);
});

test('line endings: CRLF, LF, CR and mixed', () => {
  assert.equal(detectLineEnding(text(sample('satis_ornek.csv'))).kind, 'crlf');
  assert.equal(detectLineEnding(text(fixture('quoted.csv'))).kind, 'lf');
  assert.equal(detectLineEnding(text(fixture('dikey.txt'))).kind, 'cr');
  const mixed = detectLineEnding(text(fixture('karisik-satir-sonu.csv')));
  assert.equal(mixed.kind, 'mixed');
  assert.deepEqual(mixed.counts, { crlf: 2, lf: 1, cr: 1 });
  assert.equal(normalizeLineEndings('a\r\nb\rc\nd'), 'a\nb\nc\nd');
});

test('splitDelimited keeps delimiters, quotes and line breaks inside quoted fields', () => {
  const rows = splitDelimited(normalizeLineEndings(text(fixture('quoted.csv'))), ',');
  assert.equal(rows.length, 6);
  assert.ok(rows.every((r) => r.length === 3));
  assert.deepEqual(rows[1], ['Kalem', 'Mavi, siyah; kırmızı', '12.50']);
  assert.deepEqual(rows[2], ['Defter', '"Lüks" seri, 80 yaprak', '45.00']);
  assert.deepEqual(rows[3], ['Çanta', 'İki satırlık\naçıklama, virgüllü', '320.00']);
});

test('delimiter detection on sample data: ";" (TR) and "," (EN)', () => {
  const dirty = detectDelimiter(text(sample('satis_ornek.csv')));
  assert.equal(dirty.delimiter, ';');
  assert.equal(dirty.fields, 15);
  assert.equal(dirty.label, 'Noktalı virgül (;)');
  assert.ok(dirty.confidence > 0.95);

  const clean = detectDelimiter(text(sample('satis_ornek_temiz.csv')));
  assert.equal(clean.delimiter, ',');
  assert.equal(clean.fields, 14);
});

test('delimiter detection: tab, pipe, quoted commas, decimal commas, Windows-1254', () => {
  assert.equal(detectDelimiter(text(fixture('sekme.tsv'))).delimiter, '\t');
  assert.equal(detectDelimiter(text(fixture('dikey.txt'))).delimiter, '|');
  // Semicolons inside quotes must not win over the real ',' delimiter.
  assert.equal(detectDelimiter(text(fixture('quoted.csv'))).delimiter, ',');
  // Every data row has one decimal comma: ',' would also look consistent.
  assert.equal(detectDelimiter('Ad;Tutar;Oran\nAli;1,5;0,2\nVeli;2,5;0,3\nCan;3,5;0,4\n').delimiter, ';');
  assert.equal(detectDelimiter(text(fixture('karisik-satir-sonu.csv'))).delimiter, ';');
  assert.equal(detectDelimiter(text(fixture('win1254.csv'))).delimiter, ';');
  assert.equal(detectDelimiter(text(fixture('rapor-basligi.csv'))).delimiter, ';');
});

test('delimiter detection: single column has no delimiter', () => {
  const out = detectDelimiter('Ad\nAyşe\nMehmet\nZeynep\n');
  assert.equal(out.delimiter, null);
  assert.equal(out.fields, 1);
});
