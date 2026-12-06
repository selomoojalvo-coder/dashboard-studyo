// Template engine: column facts, automatic slot mapping, template fit and
// turning a template into concrete widgets. Pure module: no DOM, no store.
//
// A slot is a field a template needs, such as the time column or the main
// measure. mapSlots() fills every slot from the clean table's column roles and
// statistics and keeps the reason of each choice so the UI can show it.

import { lowerTR, compareTR } from '../locale/text.js?v=10.1';

export const DASHBOARD_SCHEMA = 1;

const NUMERIC_TYPES = new Set(['integer', 'decimal', 'currency', 'percent']);
const DATE_TYPES = new Set(['date', 'datetime']);
const isMissing = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

// "Fırsat Aşaması" -> "firsat asamasi": tr-TR lower case without Turkish marks,
// so keywords can be written in plain ASCII.
export function nameKey(name) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  return lowerTR(String(name ?? '')).replace(/[çğıöşüâîû]/g, (c) => map[c]);
}

const tokens = (name) => nameKey(name).split(/[^a-z0-9%]+/).filter(Boolean);

// True when a keyword appears in the name: a short keyword (≤ 3 letters, such as
// "il") must be a whole word; a longer one may start a word ("hedefi", "bölgesi").
export function nameHas(name, keywords) {
  const words = tokens(name);
  const key = nameKey(name);
  return keywords.some((k) => {
    if (k.includes(' ') || k.includes('%')) return key.includes(k);
    return k.length <= 3 ? words.includes(k) : words.some((w) => w.startsWith(k));
  });
}

export const KEYWORDS = Object.freeze({
  target: ['hedef', 'target', 'butce', 'budget', 'kota', 'quota', 'plan', 'tahmin', 'forecast'],
  stage: ['asama', 'stage', 'durum', 'statu', 'status', 'pipeline', 'faz', 'phase', 'evre'],
  region: ['bolge', 'region', 'il', 'sehir', 'city', 'ulke', 'country', 'territory', 'ilce', 'mintika'],
  rep: ['temsilci', 'rep', 'satici', 'salesperson', 'personel', 'calisan', 'sorumlu', 'danisman', 'owner', 'agent', 'plasiyer'],
  // Measures whose sum means nothing (a price, a rate, an age).
  nonAdditive: ['fiyat', 'price', 'birim', 'unit', 'oran', 'rate', 'ortalama', 'avg', 'average', 'yas', 'age', 'skor', 'score', 'puan'],
  achievement: ['gerceklesme', 'achievement', 'attainment', 'basari'],
});

// ---------- Column facts ----------

// Facts per usable column (role "ignore" left out): type, role, filled and
// distinct counts, numeric sum / min / max / quartiles, and the value counts
// of text columns. `table` is store.clean ({ columns, rows }).
export function describeFields(table) {
  return table.columns.map((col, j) => {
    const f = { name: col.name, index: j, type: col.type, role: col.role, currency: col.currency ?? null, filled: 0, distinct: 0 };
    if (col.role === 'ignore') return { ...f, ignored: true };
    const seen = new Map();
    const nums = [];
    for (const r of table.rows) {
      const v = r[j];
      if (isMissing(v)) continue;
      f.filled++;
      const key = typeof v === 'boolean' ? (v ? 'Evet' : 'Hayır') : String(v);
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
    }
    f.distinct = seen.size;
    if (NUMERIC_TYPES.has(col.type) && nums.length) {
      nums.sort((a, b) => a - b);
      const q = (p) => nums[Math.min(nums.length - 1, Math.floor(p * (nums.length - 1)))];
      f.sum = nums.reduce((a, b) => a + b, 0);
      f.min = nums[0];
      f.max = nums[nums.length - 1];
      f.q1 = q(0.25);
      f.median = q(0.5);
      f.q3 = q(0.75);
    }
    if (col.role === 'dimension' || col.type === 'category' || col.type === 'boolean' || col.type === 'text') {
      f.values = [...seen].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || compareTR(a.value, b.value)).slice(0, 200);
    }
    return f;
  }).filter((f) => !f.ignored);
}

const isMeasure = (f) => f.role === 'measure' && NUMERIC_TYPES.has(f.type) && Number.isFinite(f.sum);
const isDimension = (f) => f.role === 'dimension';
const isTime = (f) => f.role === 'time' || (DATE_TYPES.has(f.type) && f.role !== 'ignore' && f.role !== 'id');

// ---------- Stage order ----------

// Known pipeline stages in process order. Lost / cancelled stages are not part
// of the funnel (they are where deals leave it).
const STAGE_RANKS = [
  [['aday', 'lead', 'potansiyel', 'prospect', 'yeni', 'new'], 0],
  [['ilk gorusme', 'gorusme', 'iletisim', 'contact', 'qualified', 'nitelikli', 'ihtiyac', 'discovery'], 1],
  [['demo', 'sunum', 'analiz'], 2],
  [['teklif', 'proposal', 'quote', 'offer'], 3],
  [['muzakere', 'pazarlik', 'negotiation'], 4],
  [['sozlesme', 'contract', 'onay', 'commit'], 5],
  [['kazanildi', 'won', 'closed won', 'kapandi', 'satis', 'tamamlandi'], 6],
];
const LOST = ['kaybedildi', 'lost', 'closed lost', 'iptal', 'cancel', 'reddedildi', 'rejected'];

function stageRank(value) {
  const key = nameKey(value).trim();
  if (LOST.some((w) => key === w || key.startsWith(`${w} `))) return -1;
  for (const [words, rank] of STAGE_RANKS) if (words.some((w) => key === w || key.startsWith(`${w} `))) return rank;
  return null;
}

// Funnel order for the values of a stage column (most frequent first in `values`).
// With at least two known stages: known stages in process order, lost ones left
// out. Otherwise the values by frequency.
export function stageOrder(values) {
  const known = values.map((v, i) => ({ v: v.value, rank: stageRank(v.value), i })).filter((x) => x.v !== '(Boş)');
  const ranked = known.filter((x) => x.rank !== null && x.rank >= 0);
  if (ranked.length >= 2) return ranked.sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.v);
  return known.filter((x) => x.rank !== -1).map((x) => x.v);
}

// ---------- Slots ----------

export const SLOTS = Object.freeze({
  time: { label: 'Zaman alanı', missing: 'Tarih kolonu yok' },
  measure: { label: 'Ana ölçü', missing: 'Sayısal ölçü kolonu yok' },
  measure2: { label: 'İkinci ölçü', missing: 'İkinci bir toplanabilir ölçü yok' },
  target: { label: 'Hedef ölçüsü', missing: 'Hedef ölçüsü yok (adında hedef, target veya bütçe geçen sayı kolonu)' },
  ratio: { label: 'Oran ölçüsü', missing: 'Yüzde tipli ölçü yok' },
  primary: { label: 'Birincil kırılım', missing: '3–12 farklı değerli bir boyut kolonu yok' },
  secondary: { label: 'İkincil kırılım', missing: 'İkinci bir kırılım boyutu yok' },
  region: { label: 'Bölge', missing: 'Bölge kolonu yok (adında bölge, il veya şehir geçen boyut)' },
  rep: { label: 'Temsilci', missing: 'Temsilci kolonu yok (adında temsilci veya satıcı geçen boyut)' },
  stage: { label: 'Huni aşaması', missing: 'Aşama kolonu yok (adında aşama, stage veya durum geçen boyut)' },
  id: { label: 'Kimlik', missing: 'Kimlik kolonu yok' },
});
export const SLOT_IDS = Object.freeze(Object.keys(SLOTS));

const fmtInt = (n) => new Intl.NumberFormat('tr-TR').format(n);
const fmtSum = (n) => new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

// Picks one field per slot. overrides: { slot: columnName | null } (a user
// choice; null empties the slot). Returns {
//   slots: { slot: columnName | null }, reasons: { slot: text },
//   values: { stageOrder, ratioBelow, ratioAtLeast }
// }.
export function mapSlots(fields, overrides = {}) {
  const slots = Object.fromEntries(SLOT_IDS.map((s) => [s, null]));
  const reasons = {};
  const used = new Set();
  const byName = new Map(fields.map((f) => [f.name, f]));
  const set = (slot, f, reason) => {
    slots[slot] = f ? f.name : null;
    if (f) {
      reasons[slot] = reason;
      used.add(f.name);
    }
  };
  const take = (slot) => {
    if (!(slot in overrides)) return false;
    const name = overrides[slot];
    const f = name === null ? null : byName.get(name);
    if (name === null || f) {
      set(slot, f, 'Kullanıcı seçimi');
      return true;
    }
    return false; // unknown column: fall back to the automatic rule
  };

  // Time: the date column with the most filled values.
  if (!take('time')) {
    const t = fields.filter(isTime).sort((a, b) => b.filled - a.filled || b.distinct - a.distinct)[0];
    set('time', t, t && `Tarih kolonu (${fmtInt(t.distinct)} farklı tarih)`);
  }

  const measures = fields.filter(isMeasure);
  const additive = (f) => f.type !== 'percent' && !nameHas(f.name, KEYWORDS.target) && !nameHas(f.name, KEYWORDS.nonAdditive);

  if (!take('target')) {
    const t = measures.filter((f) => f.type !== 'percent' && nameHas(f.name, KEYWORDS.target)).sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum))[0];
    set('target', t, t && 'Adında hedef / target / bütçe geçiyor');
  }
  if (!take('measure')) {
    const pool = measures.filter((f) => f.name !== slots.target && f.type !== 'percent');
    const preferred = pool.filter(additive);
    const m = (preferred.length ? preferred : pool).sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum))[0];
    set('measure', m, m && `En büyük toplamlı ölçü (toplam ${fmtSum(m.sum)})`);
  }
  if (!take('measure2')) {
    const m = measures.filter((f) => !used.has(f.name) && additive(f)).sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum))[0];
    set('measure2', m, m && `Sonraki en büyük toplamlı ölçü (toplam ${fmtSum(m.sum)})`);
  }
  if (!take('ratio')) {
    const pct = measures.filter((f) => f.type === 'percent');
    const r = pct.find((f) => nameHas(f.name, KEYWORDS.achievement)) ?? pct[0];
    set('ratio', r, r && (nameHas(r.name, KEYWORDS.achievement) ? 'Yüzde tipli gerçekleşme kolonu' : 'Yüzde tipli ölçü'));
  }

  const dims = fields.filter(isDimension);
  if (!take('stage')) {
    const s = dims.filter((f) => nameHas(f.name, KEYWORDS.stage) && f.distinct >= 2 && f.distinct <= 15).sort((a, b) => a.distinct - b.distinct)[0];
    set('stage', s, s && 'Adında aşama / stage / durum geçiyor');
  }
  if (!take('region')) {
    const r = dims.filter((f) => !used.has(f.name) && nameHas(f.name, KEYWORDS.region) && f.distinct >= 2).sort((a, b) => a.distinct - b.distinct)[0];
    set('region', r, r && `Adında bölge / il / şehir geçiyor (${fmtInt(r.distinct)} değer)`);
  }
  if (!take('rep')) {
    const r = dims.filter((f) => !used.has(f.name) && nameHas(f.name, KEYWORDS.rep) && f.distinct >= 2).sort((a, b) => b.filled - a.filled)[0];
    set('rep', r, r && `Adında temsilci / satıcı geçiyor (${fmtInt(r.distinct)} kişi)`);
  }

  // Breakdowns: dimensions with 3–12 values; the count closest to 7 first (easy
  // to read in a donut or bar), then the most filled, then column order.
  // The stage and rep columns are left out (they have their own widgets);
  // the region column may be the primary breakdown.
  const breakdowns = dims
    .filter((f) => f.distinct >= 3 && f.distinct <= 12 && f.name !== slots.stage && f.name !== slots.rep)
    .sort((a, b) => Math.abs(a.distinct - 7) - Math.abs(b.distinct - 7) || b.filled - a.filled || a.index - b.index);
  if (!take('primary')) {
    const p = breakdowns[0];
    set('primary', p, p && `3–12 farklı değerli boyut (${fmtInt(p.distinct)} değer)`);
  }
  if (!take('secondary')) {
    const s = breakdowns.find((f) => f.name !== slots.primary) ?? dims.find((f) => f.name !== slots.primary && f.name !== slots.stage && f.distinct >= 2 && f.distinct <= 50);
    set('secondary', s, s && `Başka bir kırılım boyutu (${fmtInt(s.distinct)} değer)`);
  }
  if (!take('id')) {
    const i = fields.find((f) => f.role === 'id');
    set('id', i, i && 'Kimlik rolündeki kolon');
  }

  // Values that templates read: funnel order and the table thresholds.
  const values = {};
  const stageField = byName.get(slots.stage);
  if (stageField?.values) values.stageOrder = stageOrder(stageField.values);
  const ratioField = byName.get(slots.ratio);
  if (ratioField) {
    if (nameHas(ratioField.name, KEYWORDS.achievement)) {
      values.ratioBelow = 90;
      values.ratioAtLeast = 100;
      values.ratioRule = '90’ın altı ▼, 100 ve üstü ▲';
    } else {
      values.ratioBelow = ratioField.q1;
      values.ratioAtLeast = ratioField.q3;
      values.ratioRule = 'alt çeyrek ▼, üst çeyrek ▲';
    }
  }
  values.columns = fields.map((f) => f.name);
  const measureField = byName.get(slots.measure);
  if (measureField) values.measureFormat = measureField.type === 'currency' ? 'currency' : 'number';
  return { slots, reasons, values };
}

// ---------- Template fit ----------

// Slots a widget spec refers to. "$a|$b" means "a, else b"; a trailing "?"
// marks a reference the widget can do without.
const REF = /^\$([a-zA-Z0-9]+)(\?)?$/;
function refsOf(value, out = []) {
  if (typeof value === 'string' && value.startsWith('$')) {
    const alts = value.split('|').map((p) => p.trim());
    const optional = alts.at(-1).endsWith('?');
    out.push({ alts: alts.map((a) => a.replace(/\?$/, '').slice(1)), optional });
  } else if (Array.isArray(value)) value.forEach((v) => refsOf(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => refsOf(v, out));
  return out;
}

// Resolves "$slot" references with a mapping. Returns undefined for a missing
// required reference; optional ones are dropped from their object or list.
const DROP = Symbol('drop');
function resolveValue(value, mapping) {
  if (typeof value === 'string' && value.startsWith('$')) {
    const alts = value.split('|').map((p) => p.trim());
    const optional = alts.at(-1).endsWith('?');
    for (const a of alts) {
      const m = a.replace(/\?$/, '').match(REF) ?? [null, a.replace(/\?$/, '').slice(1)];
      const key = m[1];
      const v = key in mapping.slots ? mapping.slots[key] : mapping.values?.[key];
      if (v !== null && v !== undefined) return v;
    }
    return optional ? DROP : undefined;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) {
      const r = resolveValue(v, mapping);
      // An object in a list (a table rule) whose reference is missing is left
      // out on its own; a missing column name fails the whole list.
      if (r === undefined) {
        if (v && typeof v === 'object') continue;
        return undefined;
      }
      if (r !== DROP) out.push(r);
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const r = resolveValue(v, mapping);
      if (r === undefined) return undefined;
      if (r !== DROP) out[k] = r;
    }
    return out;
  }
  return value;
}

// "{measure} trendi" -> "Ciro (TL) trendi". {x} and {series} name the widget's
// resolved fields (pass them as `fields`); unknown tokens stay as written.
function fillText(text, mapping, fields = null) {
  if (typeof text !== 'string') return text;
  return text.replace(/\{([a-zA-Z0-9]+)\}/g, (all, k) => {
    if (fields && (k === 'x' || k === 'series')) return fields[k] ?? all;
    const v = mapping.slots[k] ?? mapping.values?.[k];
    return typeof v === 'string' ? v : all;
  });
}

const skipped = (spec, mapping) => Boolean(spec.unless) && mapping.slots[spec.unless] !== null && mapping.slots[spec.unless] !== undefined;

function missingSlotsOf(spec, mapping) {
  const missing = [];
  for (const ref of refsOf({ fields: spec.fields, options: spec.options })) {
    if (ref.optional) continue;
    const ok = ref.alts.some((a) => {
      const v = a in mapping.slots ? mapping.slots[a] : mapping.values?.[a];
      return v !== null && v !== undefined;
    });
    if (!ok) missing.push(ref.alts[0]);
  }
  return [...new Set(missing)];
}

const lowerFirst = (s) => (s ? s.charAt(0).toLocaleLowerCase('tr-TR') + s.slice(1) : s);

// Whether a template can be used with a mapping, and how well it fits.
// Returns { id, ok, score, missing: [{ slot, text }], reason, dropped: [{ id, title, text }] }.
// score: share of the template's slots (required and optional) that are
// filled, 0–100. Templates that need more slots win a tie (they are more
// specific to the data).
export function evaluateTemplate(template, mapping) {
  const req = template.slots?.required ?? [];
  const opt = template.slots?.optional ?? [];
  const filled = (s) => mapping.slots[s] !== null && mapping.slots[s] !== undefined;
  const missing = req.filter((s) => !filled(s)).map((s) => ({ slot: s, text: SLOTS[s]?.missing ?? `${s} yok` }));
  const all = [...req, ...opt];
  const score = all.length ? Math.round((all.filter(filled).length / all.length) * 100) : 100;
  const dropped = [];
  for (const w of template.widgets) {
    if (skipped(w, mapping)) continue;
    const miss = missingSlotsOf(w, mapping);
    if (!miss.length) continue;
    // A widget with a fallback for the missing slot (`unless`) is replaced, not lost.
    if (template.widgets.some((o) => o.unless && miss.includes(o.unless))) continue;
    const label = w.dropLabel ?? w.title.replace(/\{[^}]+\}/g, '').trim();
    dropped.push({ id: w.id, title: label, text: `${SLOTS[miss[0]]?.missing ?? miss[0]}; ${lowerFirst(label)} gösterilmiyor.` });
  }
  const ok = missing.length === 0;
  return {
    id: template.id,
    ok,
    score: ok ? score : 0,
    specificity: req.length,
    missing,
    reason: ok ? null : `${missing.map((m) => m.text).join('; ')}. ${template.name} şablonu kullanılamaz.`,
    dropped,
  };
}

// Every template with its fit, best first; the best usable one is recommended.
export function rankTemplates(templates, mapping) {
  const list = templates.map((t, order) => ({ template: t, fit: evaluateTemplate(t, mapping), order }));
  const sorted = [...list].sort((a, b) => Number(b.fit.ok) - Number(a.fit.ok) || b.fit.score - a.fit.score || b.fit.specificity - a.fit.specificity || a.order - b.order);
  const best = sorted.find((x) => x.fit.ok);
  return list.map((x) => ({ ...x, recommended: x === best }));
}

// Concrete widgets for a template and mapping: slot references replaced by
// column names, titles filled, widgets whose slots are missing left out.
export function instantiate(template, mapping, { preview = false } = {}) {
  const out = [];
  for (const spec of template.widgets) {
    if (preview && !spec.preview) continue;
    if (skipped(spec, mapping) || missingSlotsOf(spec, mapping).length) continue;
    const { preview: _p, dropLabel: _d, unless: _u, ...rest } = spec;
    const fields = resolveValue(spec.fields ?? {}, mapping);
    const options = spec.options ? resolveValue(spec.options, mapping) : undefined;
    if (fields === undefined || (spec.options && options === undefined)) continue;
    const w = { ...rest, title: fillText(spec.title, mapping, fields), fields };
    if (options) w.options = options;
    if (spec.hint) w.hint = fillText(spec.hint, mapping, fields).replace(/\{[^}]+\}/g, '–');
    out.push(w);
  }
  return out;
}

// The dashboard configuration (store.dashboard) for a chosen template.
// No data rows: column names and settings only. Keeps palette, theme and the
// date / dimension filters of the previous configuration; a cross filter
// belongs to the old widgets and is dropped.
export function buildDashboard(template, mapping, previous = null, { dataKey = null } = {}) {
  const widgets = instantiate(template, mapping);
  // Filters carry over only on the same data (dataKey: see dataKeyOf).
  const prevFilters = previous?.dataKey && previous.dataKey === dataKey ? previous.filters ?? null : null;
  return {
    schemaVersion: DASHBOARD_SCHEMA,
    template: template.id,
    slots: { ...mapping.slots },
    slotValues: { ...mapping.values },
    widgets,
    filters: {
      date: prevFilters?.date ?? { preset: 'all' },
      dims: prevFilters?.dims?.filter((d) => mapping.values.columns?.includes(d.column)) ?? defaultFilterDims(template, mapping).map((column) => ({ column, values: null })),
      cross: null,
    },
    palette: previous?.palette ?? { id: 'theme' },
    theme: previous?.theme ?? 'light',
    customized: false,
    // Derived column definitions (step 8) carry over on the same data.
    derived: previous?.dataKey && previous.dataKey === dataKey ? previous.derived ?? [] : [],
    // Step 10: on the same data a template switch stays the same saved
    // dashboard (same id and name).
    ...(previous?.dataKey && previous.dataKey === dataKey && previous.id ? { id: previous.id, name: previous.name ?? null } : {}),
    dataKey,
  };
}

// Identifies the data a dashboard was built for: column names, types and roles
// plus the row count. A new file or a role change gives a new key.
export function dataKeyOf(table) {
  if (!table) return null;
  return `${table.rows.length}|${table.columns.map((c) => `${c.name}:${c.type}:${c.role}`).join('|')}`;
}

// Up to 3 dimension filters: the template's filter slots first, then the
// other breakdown slots.
export function defaultFilterDims(template, mapping, max = 3) {
  const order = [...(template.filters ?? []), 'primary', 'region', 'rep', 'stage', 'secondary'];
  const out = [];
  for (const s of order) {
    const col = mapping.slots[s];
    if (col && !out.includes(col)) out.push(col);
    if (out.length >= max) break;
  }
  return out;
}

// What switching to another template would lose. Date and dimension filters
// carry over; a cross filter and widget edits (step 8) do not.
export function customizationsLost(dashboard, nextTemplateId) {
  if (!dashboard?.template || dashboard.template === nextTemplateId) return [];
  const lost = [];
  if (dashboard.customized) lost.push('Widget’larda yaptığın değişiklikler');
  if (dashboard.filters?.cross) lost.push(`Grafikten seçtiğin “${dashboard.filters.cross.value}” süzmesi`);
  return lost;
}
