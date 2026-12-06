// Safe expression language for user-defined (calculated) columns.
// Hand-written tokenizer + Pratt parser + tree-walking evaluator. No eval, no
// Function, no property access: names resolve through Maps only, so inputs
// such as "constructor" or "__proto__" are just unknown names.
// Pure module: no DOM, no window, no store. Runs in the browser and in Node.
//
// Syntax (Turkish Excel style):
//   [Kolon adı]            column reference ("]]" inside a name is a literal "]")
//   12  12,5  12.5  1.250.000  1.250,75   numbers (comma is the decimal mark;
//                          dots followed by exactly three digits group thousands)
//   "metin"                text ("" inside is a literal quote)
//   DOĞRU / YANLIŞ         booleans
//   + - * / ^ &            arithmetic, power (right associative), text join
//   = <> != < > <= >=      comparison
//   EĞER(koşul; a; b)      functions; arguments are separated by ';'
// Precedence (low -> high): comparison, &, + -, * /, unary -, ^.
// Division by zero gives an empty value (null) and is counted, never an error.

import { foldTR, lowerTR, upperTR, compareTR, parseBoolean } from '../locale/text.js?v=11.0';
import { MONTH_NAMES_TR } from '../locale/dates.js?v=11.0';

export const MAX_LENGTH = 500;
export const MAX_DEPTH = 40;

export class ExpressionError extends Error {
  // pos: 0-based index of the problem in the source; length: characters to mark.
  constructor(message, pos = 0, length = 1) {
    super(message);
    this.name = 'ExpressionError';
    this.pos = pos;
    this.length = Math.max(1, length);
  }

  // "14. karakterde: ')' bekleniyordu"
  get display() {
    return `${this.pos + 1}. karakterde: ${this.message}`;
  }
}

// Two lines: the source and a caret under the problem.
export function caretLine(source, err) {
  const pos = Math.min(Math.max(0, err.pos ?? 0), source.length);
  return `${source}\n${' '.repeat(pos)}${'^'.repeat(Math.max(1, Math.min(err.length ?? 1, source.length - pos || 1)))}`;
}

// ---------- Tokenizer ----------

const isDigit = (c) => c >= '0' && c <= '9';
const isNameStart = (c) => /[\p{L}_]/u.test(c);
const isNamePart = (c) => /[\p{L}\p{N}_.]/u.test(c);

// "1.250.000" -> 1250000, "12,5" -> 12.5, "1.250,75" -> 1250.75, "12.5" -> 12.5
export function readLiteralNumber(text) {
  if (text.includes(',')) return Number(text.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  return Number(text);
}

export function tokenize(source) {
  const src = String(source ?? '');
  if (src.length > MAX_LENGTH) throw new ExpressionError(`Formül en fazla ${MAX_LENGTH} karakter olabilir.`, MAX_LENGTH, 1);
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const start = i;
    if (isDigit(c)) {
      // digits, then any run of [.,] + digits; validated below
      let j = i;
      while (j < src.length && (isDigit(src[j]) || ((src[j] === '.' || src[j] === ',') && isDigit(src[j + 1] ?? '')))) j++;
      const text = src.slice(i, j);
      const commas = (text.match(/,/g) ?? []).length;
      const okTR = /^\d{1,3}(\.\d{3})*(,\d+)?$/.test(text) || /^\d+(,\d+)?$/.test(text);
      const okEN = /^\d+(\.\d+)?$/.test(text);
      if (commas > 1 || !(okTR || okEN)) throw new ExpressionError(`"${text}" geçerli bir sayı değil. Ondalık için virgül kullan (ör. 12,5).`, start, text.length);
      tokens.push({ t: 'num', v: readLiteralNumber(text), pos: start, len: text.length });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let out = '';
      for (;;) {
        if (j >= src.length) throw new ExpressionError('Metin kapanmamış: sonuna " eklemelisin.', start, src.length - start);
        if (src[j] === '"') {
          if (src[j + 1] === '"') { out += '"'; j += 2; continue; }
          break;
        }
        out += src[j++];
      }
      tokens.push({ t: 'str', v: out, pos: start, len: j + 1 - start });
      i = j + 1;
      continue;
    }
    if (c === '[') {
      let j = i + 1;
      let out = '';
      for (;;) {
        if (j >= src.length) throw new ExpressionError('Kolon adı kapanmamış: sonuna ] eklemelisin.', start, src.length - start);
        if (src[j] === ']') {
          if (src[j + 1] === ']') { out += ']'; j += 2; continue; }
          break;
        }
        out += src[j++];
      }
      if (!out.trim()) throw new ExpressionError('Köşeli parantezin içine bir kolon adı yazmalısın.', start, j + 1 - start);
      tokens.push({ t: 'col', v: out.trim(), pos: start, len: j + 1 - start });
      i = j + 1;
      continue;
    }
    if (isNameStart(c)) {
      let j = i;
      while (j < src.length && isNamePart(src[j])) j++;
      tokens.push({ t: 'name', v: src.slice(i, j), pos: start, len: j - i });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<>', '!=', '<=', '>='].includes(two)) {
      tokens.push({ t: 'op', v: two === '!=' ? '<>' : two, pos: start, len: 2 });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>'.includes(c)) { tokens.push({ t: 'op', v: c, pos: start, len: 1 }); i++; continue; }
    if (c === '(' || c === ')') { tokens.push({ t: c, v: c, pos: start, len: 1 }); i++; continue; }
    if (c === ';') { tokens.push({ t: ';', v: c, pos: start, len: 1 }); i++; continue; }
    if (c === ',') throw new ExpressionError("Argümanları ';' ile ayır (virgül ondalık ayracıdır).", start, 1);
    throw new ExpressionError(`"${c}" karakteri formülde kullanılamaz.`, start, 1);
  }
  tokens.push({ t: 'end', v: '', pos: src.length, len: 1 });
  return tokens;
}

// ---------- Parser ----------

const BINARY = new Map([
  ['=', 1], ['<>', 1], ['<', 1], ['>', 1], ['<=', 1], ['>=', 1],
  ['&', 2],
  ['+', 3], ['-', 3],
  ['*', 4], ['/', 4],
  ['^', 6],
]);
const UNARY_BP = 5;

export function parse(source) {
  const src = String(source ?? '');
  if (!src.trim()) throw new ExpressionError('Formül boş.', 0, 1);
  const tokens = tokenize(src);
  let k = 0;
  const peek = () => tokens[k];
  const next = () => tokens[k++];
  const describe = (tok) => (tok.t === 'end' ? 'formülün sonu' : `"${src.slice(tok.pos, tok.pos + tok.len)}"`);

  function expect(type, what) {
    const tok = peek();
    if (tok.t !== type) throw new ExpressionError(`${what} bekleniyordu, ${describe(tok)} geldi.`, tok.pos, tok.len);
    return next();
  }

  function primary(depth) {
    if (depth > MAX_DEPTH) throw new ExpressionError(`Formül çok iç içe (en fazla ${MAX_DEPTH} düzey).`, peek().pos, 1);
    const tok = next();
    switch (tok.t) {
      case 'num': return { type: 'num', value: tok.v, pos: tok.pos, len: tok.len };
      case 'str': return { type: 'str', value: tok.v, pos: tok.pos, len: tok.len };
      case 'col': return { type: 'col', name: tok.v, pos: tok.pos, len: tok.len };
      case '(': {
        const inner = expr(0, depth + 1);
        expect(')', "')'");
        return inner;
      }
      case 'op':
        if (tok.v === '-' || tok.v === '+') {
          const arg = expr(UNARY_BP, depth + 1);
          return tok.v === '-' ? { type: 'neg', arg, pos: tok.pos, len: 1 } : arg;
        }
        throw new ExpressionError(`${describe(tok)} burada kullanılamaz; önce bir değer yazmalısın.`, tok.pos, tok.len);
      case 'name': {
        const key = nameKey(tok.v);
        if (peek().t === '(') {
          next();
          const args = [];
          if (peek().t !== ')') {
            for (;;) {
              args.push(expr(0, depth + 1));
              if (peek().t === ';') { next(); continue; }
              break;
            }
          }
          const close = peek();
          if (close.t !== ')') throw new ExpressionError(`')' veya ';' bekleniyordu, ${describe(close)} geldi.`, close.pos, close.len);
          next();
          return { type: 'call', name: tok.v, key, args, pos: tok.pos, len: tok.len };
        }
        if (key === 'DOGRU' || key === 'TRUE') return { type: 'bool', value: true, pos: tok.pos, len: tok.len };
        if (key === 'YANLIS' || key === 'FALSE') return { type: 'bool', value: false, pos: tok.pos, len: tok.len };
        throw new ExpressionError(`"${tok.v}" tanınmıyor. Kolon adlarını köşeli parantez içinde yaz: [${tok.v}]`, tok.pos, tok.len);
      }
      case ')':
        throw new ExpressionError("Fazladan ')' var ya da öncesinde değer eksik.", tok.pos, 1);
      case ';':
        throw new ExpressionError("';' yalnızca fonksiyon argümanlarını ayırır.", tok.pos, 1);
      default:
        throw new ExpressionError('Formül yarım kalmış: bir değer bekleniyordu.', tok.pos, 1);
    }
  }

  function expr(minBp, depth) {
    let left = primary(depth);
    for (;;) {
      const tok = peek();
      if (tok.t !== 'op') break;
      const bp = BINARY.get(tok.v);
      if (bp === undefined || bp < minBp) break;
      next();
      // '^' is right associative; the rest are left associative.
      const right = expr(tok.v === '^' ? bp : bp + 1, depth + 1);
      left = { type: 'bin', op: tok.v, left, right, pos: tok.pos, len: tok.len };
    }
    return left;
  }

  const ast = expr(0, 0);
  const rest = peek();
  if (rest.t !== 'end') {
    const what = rest.t === ')' ? "Fazladan ')' var." : `${describe(rest)} beklenmiyordu; araya bir işlem (+, -, *, /) mı eksik?`;
    throw new ExpressionError(what, rest.pos, rest.len);
  }
  return ast;
}

// ---------- Functions ----------

// Upper case without Turkish letters: "Eğer" -> "EGER", "çeyrek" -> "CEYREK".
export function nameKey(name) {
  const map = { Ç: 'C', Ğ: 'G', İ: 'I', I: 'I', Ö: 'O', Ş: 'S', Ü: 'U', Â: 'A', Î: 'I', Û: 'U' };
  return upperTR(name).replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => map[c]);
}

const MONTHS = MONTH_NAMES_TR;
const WEEKDAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export { WEEKDAYS };

// ISO date text / ms -> Date (UTC) or null.
function toDate(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v);
  if (typeof v !== 'string') return null;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))) : null;
}

// ISO 8601 week number (weeks start on Monday; week 1 holds the first Thursday).
export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - firstThursday) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

// Date parts shared with the derived column suggestions.
export function datePart(v, part) {
  const d = toDate(v);
  if (!d) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (part) {
    case 'year': return y;
    case 'quarter': return `Ç${Math.floor(m / 3) + 1}`;
    case 'month': return m + 1;
    case 'monthName': return MONTHS[m];
    case 'week': return isoWeek(d);
    case 'weekday': return WEEKDAYS[(d.getUTCDay() + 6) % 7];
    case 'yearMonth': return `${y}-${String(m + 1).padStart(2, '0')}`;
    case 'day': return d.getUTCDate();
    default: return null;
  }
}

function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return null;
}

function truthy(v) {
  if (v === null || v === undefined || v === '') return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const b = parseBoolean(v);
  return b ?? true;
}

const toText = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number.parseFloat(v.toFixed(10))).replace('.', ',');
  return String(v);
};

// Function table: key -> { label, args: [min, max], ret: type | (argTypes) => type, fn }.
// Types: 'number' | 'text' | 'bool' | 'date' | 'any'.
const F = new Map();
function def(keys, spec) {
  for (const k of [keys].flat()) F.set(k, spec);
}
def('EGER', {
  label: 'EĞER', args: [2, 3], lazy: true,
  ret: (t) => (t[1] === (t[2] ?? t[1]) ? t[1] : 'any'),
  fn: (ev, a) => (truthy(ev(a[0])) ? ev(a[1]) : a[2] ? ev(a[2]) : null),
});
def('VE', { label: 'VE', args: [1, 30], ret: 'bool', fn: (v) => v.every(truthy) });
def('VEYA', { label: 'VEYA', args: [1, 30], ret: 'bool', fn: (v) => v.some(truthy) });
def('DEGIL', { label: 'DEĞİL', args: [1, 1], ret: 'bool', fn: ([x]) => !truthy(x) });
def('YUVARLA', {
  label: 'YUVARLA', args: [1, 2], ret: 'number', num: true,
  fn: ([x, n]) => {
    if (x === null) return null;
    // Half away from zero, like Excel (2,345 -> 2,35; -2,5 -> -3).
    const p = 10 ** Math.trunc(n ?? 0);
    const r = Math.round(Number((Math.abs(x) * p).toPrecision(15))) / p;
    return x < 0 ? -r : r;
  },
});
def('MUTLAK', { label: 'MUTLAK', args: [1, 1], ret: 'number', num: true, fn: ([x]) => (x === null ? null : Math.abs(x)) });
def('MIN', { label: 'MİN', args: [1, 30], ret: 'number', num: true, fn: (v) => (v.some((x) => x !== null) ? Math.min(...v.filter((x) => x !== null)) : null) });
def(['MAKS', 'MAX'], { label: 'MAKS', args: [1, 30], ret: 'number', num: true, fn: (v) => (v.some((x) => x !== null) ? Math.max(...v.filter((x) => x !== null)) : null) });
def('BOSSA', {
  label: 'BOŞSA', args: [2, 2], lazy: true, ret: (t) => (t[0] === t[1] ? t[0] : 'any'),
  fn: (ev, a) => {
    const v = ev(a[0]);
    return v === null || v === undefined || v === '' ? ev(a[1]) : v;
  },
});
def('YIL', { label: 'YIL', args: [1, 1], ret: 'number', date: true, fn: ([d]) => datePart(d, 'year') });
def('AY', { label: 'AY', args: [1, 1], ret: 'number', date: true, fn: ([d]) => datePart(d, 'month') });
def('GUN', { label: 'GÜN', args: [1, 1], ret: 'number', date: true, fn: ([d]) => datePart(d, 'day') });
def('HAFTA', { label: 'HAFTA', args: [1, 1], ret: 'number', date: true, fn: ([d]) => datePart(d, 'week') });
def('CEYREK', { label: 'ÇEYREK', args: [1, 1], ret: 'text', date: true, fn: ([d]) => datePart(d, 'quarter') });
def('AYADI', { label: 'AYADI', args: [1, 1], ret: 'text', date: true, fn: ([d]) => datePart(d, 'monthName') });
def('GUNADI', { label: 'GÜNADI', args: [1, 1], ret: 'text', date: true, fn: ([d]) => datePart(d, 'weekday') });
def('GUNFARKI', {
  label: 'GÜNFARKI', args: [2, 2], ret: 'number', date: true,
  fn: ([a, b]) => {
    const x = toDate(a);
    const y = toDate(b);
    return x && y ? Math.round((y - x) / 86_400_000) : null;
  },
});
def('ICERIR', { label: 'İÇERİR', args: [2, 2], ret: 'bool', fn: ([t, s]) => (t === null || s === null ? null : lowerTR(toText(t)).includes(lowerTR(toText(s)))) });
def('BUYUKHARF', { label: 'BÜYÜKHARF', args: [1, 1], ret: 'text', fn: ([t]) => (t === null ? null : upperTR(toText(t))) });
def('KUCUKHARF', { label: 'KÜÇÜKHARF', args: [1, 1], ret: 'text', fn: ([t]) => (t === null ? null : lowerTR(toText(t))) });
def('UZUNLUK', { label: 'UZUNLUK', args: [1, 1], ret: 'number', fn: ([t]) => (t === null ? null : [...toText(t)].length) });
def('BIRLESTIR', { label: 'BİRLEŞTİR', args: [1, 30], ret: 'text', fn: (v) => v.map(toText).join('') });

export const FUNCTIONS = Object.freeze([...new Set(F.values())].map((f) => ({ name: f.label, min: f.args[0], max: f.args[1] })));

// ---------- Compile (resolve names, check types) ----------

// Edit distance for "Bunu mu demek istedin?" suggestions.
function distance(a, b) {
  const m = a.length;
  const n = b.length;
  const row = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= n; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[n];
}

export function closestName(name, names) {
  const key = foldTR(name);
  let best = null;
  let bestD = Infinity;
  for (const n of names) {
    const k = foldTR(n);
    const d = k.includes(key) || key.includes(k) ? Math.abs(k.length - key.length) * 0.1 : distance(key, k);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best !== null && bestD <= Math.max(2, Math.floor(key.length / 3)) ? best : null;
}

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);
export function columnValueType(col) {
  if (!col) return 'any';
  if (NUMERIC.has(col.type)) return 'number';
  if (col.type === 'date' || col.type === 'datetime') return 'date';
  if (col.type === 'boolean') return 'bool';
  return 'text';
}

const TYPE_TR = { number: 'sayı', text: 'metin', bool: 'mantıksal', date: 'tarih', any: 'karışık' };

// columns: [{ name, type, aggregate? }]. Options:
//   level 'row' (default) or 'group' (every column reference is the group's sum)
// Returns { ast, refs: [names], type, run(row) -> value, stats }.
// run() takes a row array indexed like `columns`, or for level 'group' an
// object/Map giving each referenced column's summed value via a getter.
export function compile(source, columns, { level = 'row' } = {}) {
  const ast = parse(source);
  const byName = new Map(columns.map((c, i) => [c.name, { col: c, index: i }]));
  const byFold = new Map(columns.map((c, i) => [foldTR(c.name), { col: c, index: i }]));
  const refs = [];

  function check(node) {
    switch (node.type) {
      case 'num': return 'number';
      case 'str': return 'text';
      case 'bool': return 'bool';
      case 'col': {
        const hit = byName.get(node.name) ?? byFold.get(foldTR(node.name));
        if (!hit) {
          const near = closestName(node.name, columns.map((c) => c.name));
          throw new ExpressionError(`[${node.name}] adında kolon yok.${near ? ` Bunu mu demek istedin: [${near}]` : ''}`, node.pos, node.len);
        }
        if (hit.col.aggregate) throw new ExpressionError(`[${hit.col.name}] toplam üzerinden hesaplanan bir ölçü; formülde kullanılamaz.`, node.pos, node.len);
        node.index = hit.index;
        node.resolved = hit.col.name;
        if (!refs.includes(hit.col.name)) refs.push(hit.col.name);
        const t = columnValueType(hit.col);
        if (level === 'group' && t !== 'number') throw new ExpressionError(`"Toplamlar üzerinden" hesapta yalnızca sayı kolonları kullanılabilir; [${hit.col.name}] ${TYPE_TR[t]}.`, node.pos, node.len);
        return t;
      }
      case 'neg': {
        const t = check(node.arg);
        if (t === 'text' || t === 'date') throw new ExpressionError(`Eksi işareti ${TYPE_TR[t]} değere uygulanamaz.`, node.pos, node.len);
        return 'number';
      }
      case 'bin': {
        const a = check(node.left);
        const b = check(node.right);
        if (node.op === '&') return 'text';
        if (BINARY.get(node.op) === 1) return 'bool';
        for (const [t, side] of [[a, node.left], [b, node.right]]) {
          if (t === 'text' || t === 'date') {
            const what = side.type === 'col' ? `[${side.resolved}] bir ${TYPE_TR[t]} kolonu` : `Bu bir ${TYPE_TR[t]} değeri`;
            throw new ExpressionError(`${what}; "${node.op}" işleminde kullanılamaz.${t === 'text' ? ' Metinleri birleştirmek için & kullan.' : ''}`, side.pos, side.len);
          }
        }
        return 'number';
      }
      case 'call': {
        const fn = F.get(node.key);
        if (!fn) {
          const near = closestName(node.name, FUNCTIONS.map((f) => f.name));
          throw new ExpressionError(`"${node.name}" adında fonksiyon yok.${near ? ` Bunu mu demek istedin: ${near}` : ''}`, node.pos, node.len);
        }
        const [min, max] = fn.args;
        if (node.args.length < min || node.args.length > max) {
          const want = min === max ? `${min}` : max >= 30 ? `en az ${min}` : `${min}–${max}`;
          throw new ExpressionError(`${fn.label} ${want} argüman alır, ${node.args.length} verildi.`, node.pos, node.len);
        }
        if (level === 'group' && fn.date) throw new ExpressionError(`${fn.label} "toplamlar üzerinden" hesapta kullanılamaz.`, node.pos, node.len);
        const types = node.args.map(check);
        if (fn.date) {
          node.args.forEach((arg, i) => {
            // A literal "2026-01-01" is accepted as a date.
            const isoLiteral = arg.type === 'str' && /^\d{4}-\d{2}-\d{2}/.test(arg.value);
            if (types[i] !== 'date' && types[i] !== 'any' && !isoLiteral) throw new ExpressionError(`${fn.label} bir tarih bekler; bu ${TYPE_TR[types[i]]}.`, arg.pos, arg.len);
          });
        }
        if (fn.num) {
          node.args.forEach((arg, i) => {
            if (types[i] === 'text' || types[i] === 'date') throw new ExpressionError(`${fn.label} sayı bekler; bu ${TYPE_TR[types[i]]}.`, arg.pos, arg.len);
          });
        }
        node.fn = fn;
        return typeof fn.ret === 'function' ? fn.ret(types) : fn.ret;
      }
      default:
        throw new ExpressionError('Formül anlaşılamadı.', node.pos ?? 0, 1);
    }
  }

  const type = check(ast);
  const stats = { divZero: 0 };

  function compare(a, b, op) {
    if (a === null || b === null) return op === '=' ? a === b : op === '<>' ? a !== b : null;
    let c;
    if (typeof a === 'number' && typeof b === 'number') c = a - b;
    else if (typeof a === 'boolean' || typeof b === 'boolean') c = Number(truthy(a)) - Number(truthy(b));
    else c = op === '=' || op === '<>' ? (lowerTR(toText(a)) === lowerTR(toText(b)) ? 0 : 1) : compareTR(toText(a), toText(b));
    switch (op) {
      case '=': return c === 0;
      case '<>': return c !== 0;
      case '<': return c < 0;
      case '>': return c > 0;
      case '<=': return c <= 0;
      default: return c >= 0;
    }
  }

  function evaluate(node, get) {
    switch (node.type) {
      case 'num':
      case 'str':
      case 'bool':
        return node.value;
      case 'col': {
        const v = get(node);
        return v === undefined || v === '' ? null : v;
      }
      case 'neg': {
        const v = toNum(evaluate(node.arg, get));
        return v === null ? null : -v;
      }
      case 'bin': {
        const a = evaluate(node.left, get);
        const b = evaluate(node.right, get);
        if (node.op === '&') return toText(a) + toText(b);
        if (BINARY.get(node.op) === 1) return compare(a, b, node.op);
        const x = toNum(a);
        const y = toNum(b);
        if (x === null || y === null) return null;
        let r;
        switch (node.op) {
          case '+': r = x + y; break;
          case '-': r = x - y; break;
          case '*': r = x * y; break;
          case '/':
            if (y === 0) { stats.divZero++; return null; }
            r = x / y;
            break;
          default: r = x ** y;
        }
        return Number.isFinite(r) ? r : null;
      }
      case 'call': {
        const fn = node.fn;
        if (fn.lazy) return fn.fn((n) => evaluate(n, get), node.args);
        let args = node.args.map((n) => evaluate(n, get));
        if (fn.num) args = args.map(toNum);
        return fn.fn(args);
      }
      default:
        return null;
    }
  }

  const rowGet = (row) => (node) => row[node.index];
  return {
    ast,
    refs,
    type,
    level,
    stats,
    // level 'row': row array. level 'group': value(name) -> summed value.
    run(input) {
      if (level === 'group') return evaluate(ast, (node) => input(node.resolved));
      return evaluate(ast, rowGet(input));
    },
  };
}

// Checks a formula without data: null when valid, else the ExpressionError.
export function validate(source, columns, options) {
  try {
    compile(source, columns, options);
    return null;
  } catch (err) {
    if (err instanceof ExpressionError) return err;
    throw err;
  }
}
