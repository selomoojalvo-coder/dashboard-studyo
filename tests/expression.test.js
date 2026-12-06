// js/derive/expression.js: the safe formula language (tokenizer, precedence,
// parentheses, Turkish decimals, division by zero, error positions, hostile input).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, parse, tokenize, validate, caretLine, readLiteralNumber, ExpressionError, nameKey, isoWeek, datePart, MAX_LENGTH, MAX_DEPTH } from '../js/derive/expression.js';

const COLS = [
  { name: 'Ciro', type: 'currency' },
  { name: 'Hedef', type: 'currency' },
  { name: 'Adet', type: 'integer' },
  { name: 'Bölge', type: 'category' },
  { name: 'Tarih', type: 'date' },
  { name: 'Aktif', type: 'boolean' },
  { name: 'Kolon ]x', type: 'integer' },
];
const ROW = [200, 100, 12, 'Ege', '2026-03-15', true, 7];
const run = (src, row = ROW, opts) => compile(src, COLS, opts).run(row);
const err = (src, opts) => {
  try {
    compile(src, COLS, opts);
  } catch (e) {
    assert.ok(e instanceof ExpressionError, `${src}: ${e}`);
    return e;
  }
  assert.fail(`no error for ${src}`);
};

test('operator precedence and associativity', () => {
  assert.equal(run('2 + 3 * 4'), 14);
  assert.equal(run('2 * 3 + 4'), 10);
  assert.equal(run('10 - 4 - 3'), 3); // left associative
  assert.equal(run('100 / 10 / 5'), 2);
  assert.equal(run('2 ^ 3 ^ 2'), 512); // right associative
  assert.equal(run('-2 ^ 2'), -4); // power binds tighter than unary minus
  assert.equal(run('2 ^ -1'), 0.5);
  assert.equal(run('--3'), 3);
  assert.equal(run('1 + 2 > 2'), true); // comparison is lowest
  assert.equal(run('"a" & 1 + 2'), 'a3'); // + before &
});

test('parentheses', () => {
  assert.equal(run('(2 + 3) * 4'), 20);
  assert.equal(run('((1 + 2) * (3 + 4)) / 7'), 3);
  assert.equal(run('[Ciro] / [Hedef] * 100'), 200);
  assert.equal(run('([Ciro] - [Hedef]) / [Hedef] * 100'), 100);
  const e = err('(1 + 2');
  assert.equal(e.pos, 6);
  assert.match(e.message, /'\)' bekleniyordu/);
  assert.match(err('1 + 2)').message, /Fazladan '\)'/);
});

test('Turkish and English decimal numbers', () => {
  assert.equal(readLiteralNumber('12,5'), 12.5);
  assert.equal(readLiteralNumber('12.5'), 12.5);
  assert.equal(readLiteralNumber('1.250.000'), 1250000);
  assert.equal(readLiteralNumber('1.250,75'), 1250.75);
  assert.equal(readLiteralNumber('100.000'), 100000); // dot + 3 digits groups thousands
  assert.equal(run('12,5 * 2'), 25);
  assert.equal(run('0,1 + 0,2 > 0,3'), true);
  assert.equal(run('[Ciro] > 100.000'), false);
  assert.match(err('1,2,3').message, /geçerli bir sayı değil/);
  assert.match(err('EĞER(1, 2, 3)').message, /geçerli bir sayı değil|';' ile ayır/);
});

test('division by zero gives an empty value and is counted', () => {
  const c = compile('[Ciro] / ([Adet] - 12)', COLS);
  assert.equal(c.run(ROW), null);
  assert.equal(c.run([10, 0, 13, '', '', false, 0]), 10);
  assert.equal(c.stats.divZero, 1);
  assert.equal(run('BOŞSA(1 / 0; -1)'), -1);
  assert.equal(run('EĞER(0 = 0; 1; 1 / 0)'), 1); // the untaken branch is not evaluated
});

test('functions, text, dates and booleans', () => {
  assert.equal(run('EĞER([Adet] > 10; "Toplu"; "Tekil")'), 'Toplu');
  assert.equal(run('EĞER([Adet] > 20; "Toplu"; "Tekil")'), 'Tekil');
  assert.equal(run('eger([Adet] > 20; 1)'), null); // missing else -> empty
  assert.equal(run('VE([Adet] > 1; [Ciro] > 100)'), true);
  assert.equal(run('VEYA([Adet] > 100; DEĞİL([Aktif]))'), false);
  assert.equal(run('YUVARLA(2,345; 2)'), 2.35);
  assert.equal(run('YUVARLA(-2,5)'), -3);
  assert.equal(run('MUTLAK(-3) + MİN(4; 2; 9) + MAKS(1; 5)'), 10);
  assert.equal(run('YIL([Tarih]) & "-" & AY([Tarih])'), '2026-3');
  assert.equal(run('ÇEYREK([Tarih])'), 'Ç1');
  assert.equal(run('AYADI([Tarih])'), 'Mart');
  assert.equal(run('GÜNADI([Tarih])'), 'Pazar');
  assert.equal(run('GÜNFARKI("2026-01-01"; [Tarih])'), 73);
  assert.equal(run('BÜYÜKHARF("istanbul")'), 'İSTANBUL');
  assert.equal(run('KÜÇÜKHARF("IŞIK")'), 'ışık');
  assert.equal(run('İÇERİR([Bölge]; "eg")'), true);
  assert.equal(run('[Bölge] = "EGE"'), true); // tr-TR case-insensitive equality
  assert.equal(run('UZUNLUK("Çağ")'), 3);
  assert.equal(run('[Kolon ]]x] * 2'), 14);
  assert.equal(run('[bölge]'), 'Ege'); // column names match case-insensitively
  assert.equal(run('DOĞRU'), true);
  // Missing values: arithmetic gives empty, comparison with empty is false
  assert.equal(run('[Ciro] + 1', [null, 1, 1, null, null, null, 1]), null);
  assert.equal(run('BOŞSA([Bölge]; "Bilinmiyor")', [1, 1, 1, null, null, null, 1]), 'Bilinmiyor');
});

test('ISO weeks and date parts', () => {
  assert.equal(isoWeek(new Date(Date.UTC(2026, 0, 1))), 1); // Thursday
  assert.equal(isoWeek(new Date(Date.UTC(2027, 0, 1))), 53); // Friday -> last week of 2026
  assert.equal(isoWeek(new Date(Date.UTC(2026, 11, 28))), 53);
  assert.equal(datePart('2026-12-06', 'yearMonth'), '2026-12');
  assert.equal(datePart('2026-12-06', 'weekday'), 'Pazar');
  assert.equal(datePart('yok', 'year'), null);
});

test('errors carry the position and a Turkish message', () => {
  let e = err('[Ciro] / ');
  assert.equal(e.pos, 9);
  assert.match(e.display, /^10\. karakterde: /);
  e = err('[Cro] * 2');
  assert.equal(e.pos, 0);
  assert.equal(e.length, 5);
  assert.match(e.message, /Bunu mu demek istedin: \[Ciro\]/);
  e = err('EĞER([Adet] > 10; "Toplu" "Tekil")');
  assert.equal(e.pos, 26);
  assert.match(e.message, /'\)' veya ';' bekleniyordu/);
  assert.match(err('EGERR(1; 2; 3)').message, /Bunu mu demek istedin: EĞER/);
  assert.match(err('EĞER(1)').message, /EĞER 2–3 argüman alır, 1 verildi/);
  assert.match(err('[Bölge] * 2').message, /metin kolonu.*& kullan/);
  assert.match(err('YIL([Ciro])').message, /tarih bekler/);
  assert.match(err('Ciro * 2').message, /köşeli parantez içinde yaz/);
  assert.match(err('"açık').message, /Metin kapanmamış/);
  assert.match(err('[Ciro').message, /Kolon adı kapanmamış/);
  assert.match(err('2 # 3').message, /kullanılamaz/);
  assert.match(err('').message, /boş/);
  assert.equal(caretLine('1 +', { pos: 3, length: 1 }), '1 +\n   ^');
  assert.equal(validate('[Ciro] * 2', COLS), null);
  assert.ok(validate('[Ciro] *', COLS) instanceof ExpressionError);
});

test('hostile input is rejected (no eval, no property access)', () => {
  for (const src of ['constructor', '__proto__', 'constructor.constructor("return 1")()', 'this', 'globalThis', 'process.exit(1)', 'toString()', 'hasOwnProperty("x")', '[__proto__]', '[constructor]', 'a=1', '`x`', "'x'", '{}', '[Ciro];[Hedef]']) {
    assert.ok(validate(src, COLS) instanceof ExpressionError, src);
  }
  assert.match(err('x'.repeat(MAX_LENGTH + 1)).message, /en fazla 500 karakter/);
  assert.match(err(`${'('.repeat(MAX_DEPTH + 5)}1${')'.repeat(MAX_DEPTH + 5)}`).message, /çok iç içe/);
  assert.match(err('-'.repeat(200) + '1').message, /çok iç içe/);
  // The source never reaches eval / Function.
  const code = readFileSync(new URL('../js/derive/expression.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\beval\s*\(|new\s+Function|Function\s*\(/.test(code));
});

test('group level: every column is the group sum; only numbers allowed', () => {
  const c = compile('[Ciro] / [Hedef] * 100', COLS, { level: 'group' });
  const sums = { Ciro: 300, Hedef: 250 };
  assert.equal(c.run((n) => sums[n]), 120);
  assert.deepEqual(c.refs, ['Ciro', 'Hedef']);
  assert.match(err('[Bölge] & "x"', { level: 'group' }).message, /yalnızca sayı kolonları/);
  assert.match(err('YIL([Tarih])', { level: 'group' }).message, /yalnızca sayı kolonları|kullanılamaz/);
});

test('names and tokens', () => {
  assert.equal(nameKey('Eğer'), 'EGER');
  assert.equal(nameKey('çeyrek'), 'CEYREK');
  assert.equal(nameKey('İÇERİR'), 'ICERIR');
  assert.deepEqual(tokenize('[A] <> 1').map((t) => t.t), ['col', 'op', 'num', 'end']);
  assert.equal(tokenize('1 != 2')[1].v, '<>');
  assert.equal(parse('1+2').type, 'bin');
});
