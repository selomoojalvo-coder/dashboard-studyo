// Chart recommendations: the user picks fields first, then the chart types are
// ranked for those fields with a reason ("Önerilen: çizgi — zaman serisi").
// Also turns a selection into a widget's field mapping and adapts a widget to
// another chart type (incompatible fields are reported, the nearest valid
// mapping is proposed). Pure module: no DOM, no ECharts, no store.

import { CHART_LABELS } from './labels.js?v=11.0';
import { nameHas, KEYWORDS } from '../templates/mapper.js?v=11.0';

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);
const DATE = new Set(['date', 'datetime']);

// 'time' | 'measure' | 'dimension' | 'other' for a working-table column.
export function fieldKind(col) {
  if (!col) return 'other';
  if (col.aggregate) return 'measure';
  if (DATE.has(col.type) || col.role === 'time') return 'time';
  if (NUMERIC.has(col.type) && col.role === 'measure') return 'measure';
  if (col.role === 'dimension' || col.type === 'category' || col.type === 'boolean') return 'dimension';
  return 'other';
}

// Groups selected column names by kind, keeping the selection order.
export function classify(names, table) {
  const sel = { time: [], measure: [], dimension: [], other: [], all: [] };
  for (const n of names) {
    const col = table.columns.find((c) => c.name === n);
    if (!col) continue;
    sel[fieldKind(col)].push(n);
    sel.all.push(n);
  }
  return sel;
}

const colOf = (table, n) => table.columns.find((c) => c.name === n);
const needsTime = (table, n) => ['mom', 'yoy'].includes(colOf(table, n)?.aggregate?.op);
const isCalc = (table, n) => Boolean(colOf(table, n)?.aggregate);

function distinct(table, name, cap = 60) {
  const j = table.columns.findIndex((c) => c.name === name);
  if (j < 0) return 0;
  const seen = new Set();
  for (const r of table.rows) {
    const v = r[j];
    if (v === null || v === undefined || v === '') continue;
    seen.add(String(v));
    if (seen.size > cap) break;
  }
  return seen.size;
}

const isTarget = (n) => nameHas(n, KEYWORDS.target);
const isStage = (n) => nameHas(n, KEYWORDS.stage);
const nonAdditive = (table, n) => {
  const c = colOf(table, n);
  return !c?.aggregate && (c?.type === 'percent' || nameHas(n, KEYWORDS.nonAdditive));
};

// Default aggregation per measure: sum, or average for rates / prices.
export function defaultAggregation(table, measures) {
  if (!measures.length) return 'count';
  const aggs = measures.map((m) => (nonAdditive(table, m) ? 'avg' : 'sum'));
  return aggs.length === 1 ? aggs[0] : aggs;
}

// Field mapping of a chart type for a selection. Returns { fields } or { error }.
export function mappingFor(type, sel, table) {
  const [t0] = sel.time;
  const [d0, d1] = sel.dimension;
  const ms = sel.measure;
  const x = t0 ?? d0;
  const timeless = ms.filter((m) => needsTime(table, m));
  const growthNeedsTime = () => (timeless.length ? `“${timeless[0]}” bir büyüme ölçüsü; tarih ekseni ister.` : null);
  switch (type) {
    case 'line':
    case 'area':
    case 'bar': {
      if (!x) return { error: 'Bir tarih veya kategori alanı ister.' };
      if (!t0 && growthNeedsTime()) return { error: growthNeedsTime() };
      const series = ms.length <= 1 ? (t0 ? d0 : d1) : undefined;
      return { fields: { x, y: ms.length > 1 ? ms.slice(0, 4) : ms[0], ...(series ? { series } : {}) } };
    }
    case 'combo':
      if (!x) return { error: 'Bir tarih veya kategori alanı ister.' };
      if (ms.length < 2) return { error: 'İki ölçü ister (biri sütun, biri çizgi).' };
      if (!t0 && growthNeedsTime()) return { error: growthNeedsTime() };
      return { fields: { x, y: ms.slice(0, 2) } };
    case 'pie':
    case 'donut':
    case 'funnel':
    case 'waterfall': {
      const cat = type === 'funnel' ? sel.dimension.find(isStage) ?? d0 : type === 'waterfall' ? x : d0;
      if (!cat) return { error: type === 'waterfall' ? 'Bir tarih veya kategori alanı ister.' : 'Bir kategori alanı ister.' };
      if (type === 'waterfall' && !ms.length) return { error: 'Bir ölçü ister.' };
      if ((type !== 'waterfall' || !t0) && growthNeedsTime()) return { error: growthNeedsTime() };
      if (ms[0] && colOf(table, ms[0])?.aggregate?.op === 'share' && (type === 'pie' || type === 'donut')) return { fields: { x: cat, y: ms[0] } };
      return { fields: { x: cat, ...(ms[0] ? { y: ms[0] } : {}) } };
    }
    case 'treemap':
      if (!d0) return { error: 'Bir kategori alanı ister.' };
      if (growthNeedsTime()) return { error: growthNeedsTime() };
      return { fields: { x: d0, ...(ms[0] ? { y: ms[0] } : {}), ...(d1 ? { series: d1 } : {}) } };
    case 'heatmap': {
      const rowsAxis = t0 ? d0 : d1;
      if (!x || !rowsAxis) return { error: 'İki eksen ister: tarih + kategori ya da iki kategori.' };
      if (!t0 && growthNeedsTime()) return { error: growthNeedsTime() };
      return { fields: { x, series: rowsAxis, ...(ms[0] ? { y: ms[0] } : {}) } };
    }
    case 'scatter': {
      if (ms.length < 2) return { error: 'İki ölçü ister (yatay ve dikey eksen).' };
      if (growthNeedsTime()) return { error: growthNeedsTime() };
      if (!d0 && ms.slice(0, 3).some((m) => isCalc(table, m))) return { error: 'Toplam üzerinden hesaplanan ölçüler bir kategori (her nokta bir kategori) ister.' };
      return { fields: { x: ms[0], y: ms[1], ...(ms[2] ? { size: ms[2] } : {}), ...(d0 ? { detail: d0 } : {}), ...(d1 ? { series: d1 } : {}) } };
    }
    case 'kpi':
    case 'gauge':
    case 'insights': {
      const main = ms.find((m) => !isTarget(m)) ?? ms[0];
      if (!main) return { error: 'Bir ölçü ister.' };
      if (type !== 'kpi' && growthNeedsTime()) return { error: growthNeedsTime() };
      const target = ms.find((m) => m !== main && isTarget(m)) ?? (type === 'gauge' ? ms.find((m) => m !== main) : undefined);
      const fields = { y: main };
      if (target) fields.target = target;
      if (type !== 'gauge' && t0) fields.x = t0;
      if (type === 'kpi' && !t0 && needsTime(table, main)) return { error: growthNeedsTime() };
      if (type === 'insights' && d0) fields.series = d0;
      return { fields };
    }
    case 'table':
      if (!t0 && growthNeedsTime()) return { error: growthNeedsTime() };
      if (x && ms.length) return { fields: { x, y: ms } };
      if (x && !ms.length) return { fields: { x } };
      if (!sel.all.length) return { error: 'En az bir alan seç.' };
      if (sel.all.every((n) => isCalc(table, n))) return { error: 'Toplam üzerinden ölçüler bir gruplama alanı ister.' };
      return { fields: { columns: sel.all.filter((n) => !isCalc(table, n)) } };
    default:
      return { error: 'Bilinmeyen grafik türü.' };
  }
}

// Score (0–100) and reason of a type for a selection; mapping errors give valid:false.
function scoreFor(type, sel, table) {
  const T = sel.time.length;
  const M = sel.measure.length;
  const D = sel.dimension.length;
  const nd = sel.dimension[0] ? distinct(table, sel.dimension[0]) : 0;
  const hasTarget = sel.measure.some(isTarget);
  const stage = sel.dimension.some(isStage);
  const share = sel.measure.some((m) => colOf(table, m)?.aggregate?.op === 'share');
  const growth = sel.measure.some((m) => needsTime(table, m));
  const cumulative = sel.measure.some((m) => colOf(table, m)?.aggregate?.op === 'cumulative');
  const r = (score, reason) => ({ score, reason });
  switch (type) {
    case 'line':
      if (T) return r(cumulative || growth ? 97 : 95, cumulative ? 'birikimin zamanla seyri' : growth ? 'dönemden döneme büyüme' : D ? 'zaman serisi, kategori başına bir çizgi' : 'zaman serisi');
      return r(30, 'çizgi, kategoriler arasında süreklilik ima eder');
    case 'area':
      if (T) return r(M <= 1 && !growth ? 80 : 55, D ? 'zaman içinde kategorilerin payı (yığılmış alan)' : 'zaman içinde toplam hacim');
      return r(20, 'alan grafiği tarih ekseninde anlamlıdır');
    case 'bar':
      if (T && D) return r(80, 'dönemlerde kategori kırılımı (yığılmış sütun)');
      if (T) return r(growth ? 88 : 78, growth ? 'büyümenin artı / eksi yönü sütunlarla net görünür' : 'dönemleri yan yana karşılaştırma');
      if (D >= 2) return r(85, 'iki kategoriyle gruplu karşılaştırma');
      return r(M || D ? (nd > 12 ? 82 : 90) : 40, nd > 12 ? 'çok kategori, yatay bar ve ilk N önerilir' : 'kategorileri karşılaştırma');
    case 'combo':
      return r(T ? 88 : 72, 'iki ölçü farklı ölçekte: biri sütun, biri çizgi');
    case 'pie':
    case 'donut':
      if (T) return r(15, 'pasta dönemler için uygun değil');
      if (share) return r(type === 'donut' ? 86 : 84, 'payın bütüne oranı');
      if (nd <= 6) return r(type === 'donut' ? 78 : 76, `parçanın bütüne oranı (${nd} dilim)`);
      return r(35, `${nd} kategori var; 6’dan fazlası “Diğer”de toplanır, bar daha okunaklı`);
    case 'funnel':
      if (stage && D >= 2) return r(70, 'aşamalar arası kayıp; ikinci kategori huniye girmez');
      return r(stage ? 92 : 25, stage ? 'aşamalar arası kayıp (huni)' : 'huni yalnızca sıralı aşamalarda anlamlıdır');
    case 'waterfall':
      return r(T ? 62 : 55, T ? 'dönemden döneme değişimin kaynağı' : 'kategorilerin toplama katkısı');
    case 'treemap':
      return r(nd > 8 || D >= 2 ? 74 : 50, D >= 2 ? 'iki düzeyli büyüklük kırılımı' : nd > 8 ? 'çok kategoride büyüklük' : 'az kategoride bar daha okunaklı');
    case 'heatmap':
      return r(T && D ? 76 : 80, T ? 'dönem × kategori yoğunluğu' : 'iki kategorinin kesişimi');
    case 'scatter':
      if (hasTarget && M === 2) return r(60, 'gerçekleşen ile hedefin ilişkisi');
      return r(D ? 82 : 90, D ? 'kategori başına iki ölçünün ilişkisi' : 'iki ölçü arasındaki ilişki');
    case 'kpi':
      if (D) return r(45, 'KPI kategori kırılımı göstermez');
      return r(M === 1 || hasTarget ? (T ? 86 : 90) : 60, T ? 'son dönem değeri, değişim oku ve mini trend' : 'tek bakışta toplam değer');
    case 'gauge':
      if (D) return r(hasTarget ? 50 : 30, 'gösterge kategori kırılımı göstermez');
      return r(hasTarget ? 92 : 45, hasTarget ? 'hedefe göre gerçekleşme' : 'hedef olmadan gösterge sınırları elle verilir');
    case 'table':
      return r(M > 2 || sel.other.length ? 70 : 45, 'tüm değerler sayı olarak; sıralanabilir');
    case 'insights':
      return r(40, 'hesaplanmış kısa yorumlar');
    default:
      return r(0, '');
  }
}

const TYPES = ['line', 'area', 'bar', 'combo', 'pie', 'donut', 'funnel', 'waterfall', 'treemap', 'heatmap', 'scatter', 'kpi', 'gauge', 'table', 'insights'];

// names: selected columns in order. Returns every type, valid ones first by
// score: [{ type, label, score, reason, valid, error?, fields? }].
export function recommendCharts(names, table) {
  const sel = classify(names, table);
  if (!sel.all.length) return [];
  const out = TYPES.map((type) => {
    const m = mappingFor(type, sel, table);
    const s = scoreFor(type, sel, table);
    return m.error
      ? { type, label: CHART_LABELS[type], score: 0, reason: m.error, valid: false, error: m.error }
      : { type, label: CHART_LABELS[type], score: s.score, reason: s.reason, valid: true, fields: m.fields };
  });
  return out.sort((a, b) => Number(b.valid) - Number(a.valid) || b.score - a.score);
}

// "Önerilen: çizgi — zaman serisi"
export const recommendationText = (rec) => `Önerilen: ${lowerLabel(rec.label)} — ${rec.reason}`;

// "Çizgi" -> "çizgi", "KPI kartı" stays (acronyms keep their case).
export function lowerLabel(label) {
  return /^\p{Lu}{2}/u.test(label) ? label : label.charAt(0).toLocaleLowerCase('tr-TR') + label.slice(1);
}

const SIZE_FOR = { kpi: 'S', gauge: 'S', table: 'full', line: 'L', combo: 'L', heatmap: 'L' };

// A new widget for a selection and type (fields, aggregation, format, title).
export function widgetFromSelection(type, names, table, { id } = {}) {
  const sel = classify(names, table);
  const m = mappingFor(type, sel, table);
  if (m.error) return { error: m.error };
  const ys = [m.fields.y].flat().filter(Boolean);
  const w = {
    id,
    type,
    title: autoTitle(type, m.fields),
    fields: m.fields,
    aggregation: defaultAggregation(table, ys),
    size: SIZE_FOR[type] ?? 'M',
  };
  if (type === 'bar' && !sel.time.length && sel.dimension[0] && distinct(table, sel.dimension[0]) > 12) {
    w.topN = 10;
    w.options = { horizontal: true };
  }
  if ((type === 'line' || type === 'bar' || type === 'area') && m.fields.series && distinct(table, m.fields.series) > 6) w.seriesTopN = 5;
  return { widget: w };
}

export function autoTitle(type, f) {
  const ys = [f.y].flat().filter(Boolean);
  const what = ys.length ? ys.join(' ve ') : 'Kayıt sayısı';
  if (type === 'scatter') return `${f.x} ve ${f.y}`;
  if (type === 'table' && f.columns) return 'Detay tablosu';
  if (type === 'kpi' || type === 'gauge') return ys[0] ?? 'Değer';
  if (type === 'heatmap') return `${what}: ${f.x} × ${f.series}`;
  if (f.x && f.series) return `${f.x} ve ${f.series} kırılımında ${what}`;
  if (f.x) return `${f.x} bazında ${what}`;
  return what;
}

// Columns used by a widget, in a stable order.
export function widgetFieldNames(widget) {
  const f = widget.fields ?? {};
  return [...new Set([f.x, f.y, f.series, f.size, f.target, f.detail, f.columns].flat().filter(Boolean))];
}

// Best extra column of a kind from the table, for the nearest valid mapping.
function candidate(kind, table, exclude, type) {
  const pool = table.columns.filter((c) => fieldKind(c) === kind && !exclude.includes(c.name));
  if (kind === 'dimension') {
    const scored = pool.map((c) => ({ c, d: distinct(table, c.name), stage: isStage(c.name) }));
    const pick = (type === 'funnel' ? scored.filter((x) => x.stage) : []).concat(scored.filter((x) => x.d >= 2 && x.d <= 12).sort((a, b) => Math.abs(a.d - 6) - Math.abs(b.d - 6)));
    return pick[0]?.c.name ?? pool[0]?.name ?? null;
  }
  if (kind === 'measure') return pool.find((c) => !c.aggregate && c.type !== 'percent')?.name ?? pool[0]?.name ?? null;
  return pool[0]?.name ?? null;
}

// Changes a widget's chart type. Keeps what fits, drops what does not, and
// when the new type needs a field the widget does not have, proposes the
// nearest valid mapping by adding one column from the table.
// Returns { ok, widget, dropped: [names], added: [names], notes: [text], error? }.
export function adaptWidget(widget, type, table) {
  const names = widgetFieldNames(widget);
  let m = mappingFor(type, classify(names, table), table);
  const added = [];
  if (m.error) {
    // Try adding one column of each kind, in the order most types need them;
    // growth measures (they need a time axis) are dropped as a last resort.
    const kinds = type === 'scatter' ? ['measure'] : ['time', 'dimension', 'measure'];
    const kept = names.filter((n) => !needsTime(table, n));
    const bases = kept.length !== names.length ? [names, kept] : [names];
    search: for (const base of bases) {
      for (const kind of [null, ...kinds]) {
        const extra = kind ? candidate(kind, table, base, type) : null;
        if (kind && !extra) continue;
        const tryM = mappingFor(type, classify(extra ? [...base, extra] : base, table), table);
        if (!tryM.error) {
          m = tryM;
          if (extra) added.push(extra);
          break search;
        }
      }
    }
  }
  if (m.error) return { ok: false, error: `${CHART_LABELS[type]}: ${m.error}`, widget, dropped: [], added: [], notes: [] };
  const usedNow = widgetFieldNames({ fields: m.fields });
  const dropped = names.filter((n) => !usedNow.includes(n));
  const ys = [m.fields.y].flat().filter(Boolean);
  const prevYs = [widget.fields?.y].flat().filter(Boolean);
  const sameYs = ys.length === prevYs.length && ys.every((y, i) => y === prevYs[i]);
  const next = {
    ...widget,
    type,
    fields: m.fields,
    aggregation: sameYs ? widget.aggregation : defaultAggregation(table, ys),
    options: {},
  };
  delete next.compare;
  if (['pie', 'donut', 'funnel', 'kpi', 'gauge', 'scatter'].includes(type)) delete next.topN;
  if (!m.fields.series) delete next.seriesTopN;
  const notes = [
    ...dropped.map((n) => `“${n}” ${lowerLabel(CHART_LABELS[type])} türünde kullanılamıyor, çıkarıldı.`),
    ...added.map((n) => `${CHART_LABELS[type]} için “${n}” eklendi (en yakın geçerli eşleme).`),
  ];
  return { ok: true, widget: next, dropped, added, notes };
}

export { TYPES as RECOMMENDABLE_TYPES };
