// Derived column suggestions from the data's column types and roles. Every
// suggestion carries a reason ("Tarih kolonu var → …"). The user picks which
// ones to add. Pure module: no DOM, no window, no store.

import { describeFields, mapSlots, nameHas, KEYWORDS } from '../templates/mapper.js?v=10.0';
import { foldTR } from '../locale/text.js?v=10.0';
import { formatNumber } from '../locale/numbers.js?v=10.0';
import { datePartSpec, definitionError } from './apply.js?v=10.0';

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);
const DATE = new Set(['date', 'datetime']);
const DAY = 86_400_000;

// 1, 2, 2.5, 5 × 10^k at or below x (x > 0); 0 stays 0.
export function niceNumber(x) {
  if (!Number.isFinite(x) || x <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(x));
  const m = x / p;
  const step = m >= 5 ? 5 : m >= 2.5 ? 2.5 : m >= 2 ? 2 : 1;
  return step * p;
}

// Range edges from a numeric column's quartiles, rounded to readable numbers:
// e.g. 0, 1.000, 5.000, 10.000. At least two edges, ascending, unique.
// field: { min, q1, median, q3, max, p90? } (describeFields facts).
export function suggestEdges(field) {
  const { min, q1, median, q3, max } = field;
  if (![min, q1, median, q3, max].every(Number.isFinite) || max <= min) return null;
  const start = min >= 0 ? 0 : -niceNumber(-min);
  const edges = [start, niceNumber(q1), niceNumber(median), niceNumber(q3)];
  if (Number.isFinite(field.p90) && field.p90 > q3) edges.push(niceNumber(field.p90));
  const out = [...new Set(edges.filter((e) => e >= start))].sort((a, b) => a - b);
  return out.length >= 2 ? out : null;
}

// Name not used yet: "Ay", then "Ay (Tarih)", then "Ay 2" …
function uniqueName(base, taken, source) {
  const has = (n) => taken.some((t) => foldTR(t) === foldTR(n));
  if (!has(base)) return base;
  if (source && !has(`${base} (${source})`)) return `${base} (${source})`;
  let i = 2;
  while (has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

// Two definitions compute the same thing (names aside).
export function sameDefinition(a, b) {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'datePart': return a.source === b.source && a.part === b.part;
    case 'bucket': return a.source === b.source;
    case 'window': return a.base === b.base && a.op === b.op;
    case 'formula': return (a.level ?? 'row') === (b.level ?? 'row') && String(a.expr).replace(/\s+/g, '') === String(b.expr).replace(/\s+/g, '');
    default: return false;
  }
}

const ref = (name) => `[${name.replace(/]/g, ']]')}]`;
const fmt = (v) => formatNumber(v, { maxDigits: 0 });

// table: the working table (clean + derived so far); defs: existing definitions.
// Returns [{ key, group, def, reason, calc, priority }] best first. Suggestions
// already added (same computation) are left out; every def is valid on `table`.
export function suggestDerived(table, defs = []) {
  if (!table?.columns?.length) return [];
  const fields = describeFields(table).filter((f) => !table.columns.find((c) => c.name === f.name)?.aggregate);
  const { slots } = mapSlots(fields);
  const byName = new Map(fields.map((f) => [f.name, f]));
  const taken = table.columns.map((c) => c.name);
  const out = [];
  const add = (group, def, reason, calc, priority) => {
    if (defs.some((d) => sameDefinition(d, def))) return;
    if (out.some((s) => sameDefinition(s.def, def))) return;
    const named = { ...def, name: uniqueName(def.name, [...taken, ...out.map((s) => s.def.name)], def.source ?? def.base) };
    if (definitionError(named, table.columns)) return;
    out.push({ key: `${group}:${out.length}`, group, def: named, reason, calc, priority });
  };

  // ---- Date parts ----
  const time = slots.time ? byName.get(slots.time) : null;
  const dateFields = fields.filter((f) => DATE.has(f.type) && f.filled > 0);
  const mainDate = time && DATE.has(time.type) ? time : dateFields[0];
  if (mainDate) {
    const t = mainDate.name;
    const span = spanDays(table, t);
    const lead = `“${t}” tarih kolonu var →`;
    add('Tarihten', { kind: 'datePart', source: t, part: 'yearMonth', name: 'Yıl-Ay' }, `${lead} Yıl-Ay ile her ayı ayrı bir kategori olarak kırabilir, filtreleyebilirsin.`, 'YYYY-AA', 90);
    add('Tarihten', { kind: 'datePart', source: t, part: 'quarter', name: 'Çeyrek' }, `${lead} Çeyrek ekleyerek dönemsel kırılım yapabilirsin (Ç1–Ç4).`, 'ay → çeyrek', 88);
    add('Tarihten', { kind: 'datePart', source: t, part: 'monthName', name: 'Ay Adı' }, `${lead} Ay adı ile mevsimselliği görebilirsin; aylar takvim sırasıyla dizilir.`, 'Ocak … Aralık', 86);
    if (span >= 330) add('Tarihten', { kind: 'datePart', source: t, part: 'year', name: 'Yıl' }, `${lead} Veri ${fmt(span / 365)} yıldan fazlasını kapsıyor; Yıl ile yılları karşılaştırabilirsin.`, 'yıl', 84);
    add('Tarihten', { kind: 'datePart', source: t, part: 'month', name: 'Ay' }, `${lead} Ay numarası (1–12) sıralama ve filtre için.`, '1–12', 60);
    if (mainDate.distinct >= 20) add('Tarihten', { kind: 'datePart', source: t, part: 'weekday', name: 'Haftanın Günü' }, `${lead} ${fmt(mainDate.distinct)} farklı gün var; haftanın günü ile gün içi düzeni (ör. hafta sonu etkisi) görebilirsin.`, 'Pazartesi … Pazar', 70);
    if (span <= 800 && mainDate.distinct >= 20) add('Tarihten', { kind: 'datePart', source: t, part: 'week', name: 'Hafta' }, `${lead} ISO hafta numarası ile haftalık takip yapabilirsin.`, 'ISO 8601 hafta', 55);
  }

  // ---- Two measures ----
  const measures = fields.filter((f) => f.role === 'measure' && NUMERIC.has(f.type) && Number.isFinite(f.sum));
  const additive = measures.filter((f) => f.type !== 'percent' && !nameHas(f.name, KEYWORDS.nonAdditive) && !nameHas(f.name, KEYWORDS.target));
  const target = slots.target ? byName.get(slots.target) : null;
  const main = slots.measure ? byName.get(slots.measure) : additive[0];
  if (target && main && target.name !== main.name) {
    const a = ref(main.name);
    const h = ref(target.name);
    add('İki ölçüden', { kind: 'formula', level: 'group', expr: `${a} / ${h} * 100`, format: 'percent', name: 'Gerçekleşme Oranı' },
      `Hedef kolonu var (“${target.name}”) → gerçekleşme %, her kırılımda toplamlar üzerinden doğru hesaplanır.`, `Σ ${main.name} / Σ ${target.name} × 100`, 95);
    add('İki ölçüden', { kind: 'formula', level: 'row', expr: `${a} - ${h}`, name: 'Hedeften Sapma' },
      `Hedef kolonu var → hedefin ne kadar üstünde / altında kalındığını tutar olarak görürsün; toplanabilir.`, `${main.name} − ${target.name}`, 92);
    add('Metinden', { kind: 'formula', level: 'row', expr: `EĞER(${a} >= ${h}; "Hedefe ulaştı"; "Hedefin altında")`, name: 'Hedef Durumu' },
      `Hedef kolonu var → her satırı hedefe göre etiketleyip filtre veya renk olarak kullanabilirsin.`, `${main.name} ≥ ${target.name} ise “Hedefe ulaştı”`, 75);
  }
  const top = [...additive].sort((x, y) => Math.abs(y.sum) - Math.abs(x.sum)).slice(0, 3);
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const [x, y] = [top[i], top[j]];
      const a = ref(x.name);
      const b = ref(y.name);
      const pri = 70 - (i + j) * 4;
      add('İki ölçüden', { kind: 'formula', level: 'group', expr: `${a} / ${b}`, name: `${x.name} / ${y.name}` },
        `“${x.name}” ve “${y.name}” toplanabilir iki ölçü → oranları (ör. ${y.name} başına ${x.name}) her kırılımda toplamlardan hesaplanır.`, `Σ ${x.name} / Σ ${y.name}`, pri);
      // Difference and % change only between measures of the same kind (TL with TL).
      if (!(x.type === y.type && (x.currency ?? null) === (y.currency ?? null) && sameMagnitude(x, y))) continue;
      add('İki ölçüden', { kind: 'formula', level: 'row', expr: `${a} - ${b}`, name: `${x.name} − ${y.name}` },
        `İki ölçünün farkı satır bazında hesaplanır ve toplanabilir.`, `${x.name} − ${y.name}`, pri - 8);
      add('İki ölçüden', { kind: 'formula', level: 'group', expr: `(${a} - ${b}) / ${b} * 100`, format: 'percent', name: `${x.name} / ${y.name} Değişim %` },
        `“${x.name}”, “${y.name}” değerinden yüzde kaç farklı? Toplamlar üzerinden hesaplanır.`, `(Σ ${x.name} − Σ ${y.name}) / Σ ${y.name} × 100`, pri - 12);
    }
  }

  // ---- One measure ----
  if (main) {
    const m = main.name;
    if (mainDate) {
      const span = spanDays(table, mainDate.name);
      add('Tek ölçüden', { kind: 'window', base: m, op: 'mom', name: `${m} Önceki Döneme Göre %` },
        `Tarih ve “${m}” var → her dönemin bir önceki döneme göre büyümesini görürsün (aylık grafikte önceki ay).`, '(bu dönem − önceki dönem) / |önceki dönem| × 100', 85);
      if (span >= 395) add('Tek ölçüden', { kind: 'window', base: m, op: 'yoy', name: `${m} Geçen Yıla Göre %` },
        `Veri bir yıldan uzun → her dönemi geçen yılın aynı dönemiyle karşılaştırabilirsin.`, '(bu dönem − geçen yıl aynı dönem) / |geçen yıl| × 100', 83);
      add('Tek ölçüden', { kind: 'window', base: m, op: 'cumulative', name: `Kümülatif ${m}` },
        `Tarih var → yıl başından beri ne kadar birikti, kümülatif toplamla görürsün.`, 'dönem değerlerinin yürüyen toplamı', 78);
    }
    add('Tek ölçüden', { kind: 'window', base: m, op: 'share', name: `${m} Payı %` },
      `“${m}” toplanabilir → her kategorinin toplam içindeki payını yüzde olarak görürsün.`, `kategori Σ ${m} / genel Σ ${m} × 100`, 76);
    const f = byName.get(m);
    const edges = suggestEdges({ ...f, p90: quantile(table, m, 0.9) });
    if (edges) {
      add('Tek ölçüden', { kind: 'bucket', source: m, edges, name: `${m} Aralığı` },
        `“${m}” sürekli bir sayı → aralıklara bölerek (${edges.slice(0, 3).map(fmt).join(', ')}…) dağılımı kategori gibi kırabilirsin. Sınırlar çeyreklerden yuvarlandı.`, `sınırlar: ${edges.map(fmt).join('; ')}`, 72);
    }
    if (Number.isFinite(f.q3) && f.q3 > 0) {
      const t = niceNumber(f.q3);
      add('Metinden', { kind: 'formula', level: 'row', expr: `EĞER(${ref(m)} > ${t}; "Büyük"; "Küçük")`, name: `${m} Büyüklüğü` },
        `Koşula göre etiket: ${m} ${fmt(t)} üstündeyse “Büyük”. Eşik, satırların %75’inin altında kaldığı değerden yuvarlandı; formülde değiştirebilirsin.`, `${m} > ${fmt(t)} ise “Büyük”, değilse “Küçük”`, 68);
    }
  }

  return out.sort((a, b) => b.priority - a.priority);
}

// Sums within a factor of 20 of each other (same unit, comparable scale).
const sameMagnitude = (x, y) => {
  const a = Math.abs(x.sum);
  const b = Math.abs(y.sum);
  return a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) <= 20;
};

function quantile(table, name, p) {
  const j = table.columns.findIndex((c) => c.name === name);
  const nums = table.rows.map((r) => r[j]).filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return nums.length ? nums[Math.min(nums.length - 1, Math.floor(p * (nums.length - 1)))] : null;
}

function spanDays(table, name) {
  const j = table.columns.findIndex((c) => c.name === name);
  let min = Infinity;
  let max = -Infinity;
  for (const r of table.rows) {
    const v = r[j];
    if (typeof v !== 'string') continue;
    const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
    if (!Number.isFinite(t)) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return max >= min ? (max - min) / DAY : 0;
}

export const GROUPS = Object.freeze(['Tarihten', 'İki ölçüden', 'Tek ölçüden', 'Metinden']);
export { datePartSpec };
