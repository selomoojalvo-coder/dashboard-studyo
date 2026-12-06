// Data issue detection and cleaning suggestions. Reads the raw table and the
// column profile (step 4) and returns a report: one issue per rule (and per
// column where it applies) with the affected row count, three before/after
// examples, the options and the default choice. Also builds and updates the
// cleaning plan (user approvals). Pure module: worker and Node tests.

import { typeFamily, DATE_FORM_LABELS } from '../profile/type-detect.js?v=10.1';
import { quantileSorted } from '../profile/stats.js?v=10.1';
import { formatCount, formatNumber, formatPercent } from '../locale/numbers.js?v=10.1';
import { compareTR } from '../locale/text.js?v=10.1';
import { readDateParts } from '../locale/dates.js?v=10.1';
import { hasInvisible, stripInvisible, fixSpaces, tidy, spellingKey, isBlankCell, readCell, displayValue, showRaw } from './normalize.js?v=10.1';

export const CLEAN_SCHEMA = 1;
const EXAMPLES = 3;
const MAX_ROWS = 20;
const MAX_GROUPS = 500;
const MAX_VARIANTS = 20;
export const IQR_FACTOR = 1.5;
export const OUTLIER_MIN_VALUES = 8;
export const UNKNOWN_TEXT = 'Bilinmiyor';

export const SEVERITIES = Object.freeze([
  { id: 'critical', label: 'Kritik' },
  { id: 'medium', label: 'Orta' },
  { id: 'low', label: 'Düşük' },
  { id: 'info', label: 'Bilgi' },
]);

// Display order within a severity follows this list.
export const RULES = Object.freeze({
  invalid: { severity: 'critical', title: 'Tipine uymayan değerler', text: 'Kolonun tipine uymayan değerler ve yer tutucular (sayı kolonunda “yok”, “-”, “n/a” gibi).' },
  mixed: { severity: 'critical', title: 'Karışık biçim', text: 'Kolonun geri kalanından farklı biçimde yazılmış değerler (TR kolonda EN biçimli sayı, ters gün/ay sırası). Yalnızca tek okuması olan değerler kendi biçimine göre okunabilir.' },
  duplicates: { severity: 'critical', title: 'Mükerrer satırlar', text: 'Aynı değerleri taşıyan satırlar. İlk kayıt kalır, tekrarları çıkarılır. İstersen yalnızca seçtiğin kolonlara göre karşılaştırabilirsin.' },
  spelling: { severity: 'medium', title: 'Tutarsız kategori yazımları', text: 'Aynı kategorinin farklı yazımları (büyük/küçük harf, İ/ı farkı, boşluk). Gruplar tr-TR küçük harfe çevrilip İ/ı farkı yok sayılarak bulunur. Esas yazım olarak en sık görüleni öneriyoruz; değiştirebilirsin.' },
  dateFormat: { severity: 'medium', title: 'Tutarsız tarih biçimleri', text: 'Aynı kolonda farklı biçimlerde yazılmış tarihler. Hepsi tek biçime (YYYY-AA-GG) getirilir; ekranda 06.12.2026 olarak gösterilir.' },
  missing: { severity: 'medium', title: 'Eksik değerler', text: 'Boş hücreler. Kolon başına strateji seç; varsayılan “Bırak” (değer uydurulmaz).' },
  outliers: { severity: 'medium', title: 'Aykırı değerler (IQR)', text: 'Çeyrekler açıklığının (IQR) 1,5 katından uzak değerler. Varsayılan yalnızca işaretlemek; değerler silinmez.' },
  whitespace: { severity: 'low', title: 'Fazla boşluklar', text: 'Baştaki/sondaki boşluklar ve art arda boşluklar tek boşluğa indirilir.' },
  invisible: { severity: 'low', title: 'Görünmez karakterler', text: 'Sıfır genişlikli boşluk, BOM, kontrol karakterleri silinir; bölünmez boşluk (NBSP) gibi farklı boşluklar normal boşluğa çevrilir.' },
  blankRows: { severity: 'low', title: 'Tamamen boş satırlar', text: 'Hiçbir hücresi dolu olmayan satırlar çıkarılır.' },
  blankColumns: { severity: 'low', title: 'Tamamen boş kolonlar', text: 'Hiçbir değeri olmayan kolonlar temiz veriden çıkarılır.' },
  convert: { severity: 'low', title: 'Metin olarak saklanmış değerler', text: 'Metin olarak yazılmış sayı, yüzde, para, tarih ve evet/hayır değerleri doğru tipe çevrilir. Kimlik kolonları (baştaki sıfırlar) metin kalır.' },
  currencies: { severity: 'info', title: 'Birden fazla para birimi', text: 'Aynı kolonda farklı para birimleri var. Otomatik çevrim yapılmaz; para birimi kolon profilinde kalır.' },
});
export const RULE_ORDER = Object.freeze(Object.keys(RULES));

export const OPTION_LABELS = Object.freeze({
  blank: 'Boş yap',
  dropRow: 'Satırı çıkar',
  keep: 'Bırak',
  keepText: 'Olduğu gibi bırak',
  own: 'Kendi biçimine göre oku',
  flag: 'Yalnızca işaretle',
  zero: '0 yaz',
  mean: 'Ortalama',
  median: 'Medyan',
  previous: 'Önceki değer',
  unknown: `“${UNKNOWN_TEXT}” yaz`,
});
const options = (...ids) => ids.map((id) => ({ id, label: OPTION_LABELS[id] }));

export function missingOptions(type) {
  const family = typeFamily(type);
  if (family === 'number') return options('keep', 'dropRow', 'zero', 'mean', 'median', 'previous');
  if (family === 'text') return options('keep', 'dropRow', 'previous', 'unknown');
  return options('keep', 'dropRow', 'previous');
}

// ---------- Helpers ----------

const rowNo = (i) => formatCount(i + 1); // "veri satırı": first row after the header = 1
const pct = (part, whole) => formatPercent(whole ? (part / whole) * 100 : 0, { maxDigits: part / whole < 0.1 ? 1 : 0 });
const pushEx = (list, ex) => {
  if (list.length < EXAMPLES) list.push(ex);
};

function dateForm(text) {
  const parts = readDateParts(tidy(text));
  if (!parts) return null;
  return parts.form === 'numeric' ? `numeric${parts.sep}` : parts.form;
}

// Key of one cell for duplicate detection: the typed value (so "01.06.2025"
// and "2025-06-01" are equal), or the tidied text when it cannot be read.
function dupKey(v, column) {
  const cell = readCell(v, column);
  if (cell.kind === 'empty') return '';
  if (cell.kind === 'ok') return `${typeof cell.value}:${cell.value}`;
  return `raw:${tidy(String(v))}`;
}

// Duplicate rows (all columns, or only `columns`). All-blank rows are skipped.
// Returns { count, rows, examples:[{row, firstRow}] }.
export function findDuplicates(table, profile, columns = null) {
  const { rows } = table;
  const idx = Array.isArray(columns) && columns.length ? columns : profile.columns.map((c) => c.index);
  const seen = new Map();
  const out = { count: 0, rows: [], examples: [], columns: Array.isArray(columns) && columns.length ? [...columns] : null };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.every(isBlankCell)) continue;
    const key = idx.map((j) => dupKey(row[j], profile.columns[j])).join('\u001f');
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, i);
      continue;
    }
    out.count++;
    if (out.rows.length < MAX_ROWS) out.rows.push(i);
    pushEx(out.examples, { row: i, firstRow: first, before: `Satır ${rowNo(first)} ile aynı`, after: 'Çıkarılır' });
  }
  return out;
}

function duplicateIssue(dup, rowCount) {
  const by = dup.columns ? 'seçili kolonlara göre' : 'tam eşleşme';
  return makeIssue('duplicates', {
    count: dup.count,
    detail: dup.count
      ? `${formatCount(dup.count)} satır daha önceki bir satırın aynısı (${by}, ${pct(dup.count, rowCount)}).`
      : `Mükerrer satır bulunmadı (${by}).`,
    examples: dup.examples,
    rows: dup.rows,
    data: { columns: dup.columns },
    method: 'Satırlar okunmuş değerleriyle karşılaştırılır (boşluk farkları ve tarih/sayı yazım biçimi yok sayılır). İlk görülen kalır.',
  });
}

function makeIssue(rule, { column = null, columnName = null, count, unit = 'satır', detail, examples = [], rows = [], data = null, method = null, opts = null, defaultOption = null, defaultEnabled = true, informational = false, cells = null }) {
  return {
    id: column === null ? rule : `${rule}:${column}`,
    rule,
    severity: RULES[rule].severity,
    column,
    columnName,
    count,
    unit,
    cells,
    detail,
    examples,
    rows,
    data,
    method,
    options: opts,
    defaultOption,
    defaultEnabled: informational ? false : defaultEnabled,
    informational,
  };
}

// IQR bounds and the values outside them, or null when the rule does not apply.
export function outlierBounds(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length < OUTLIER_MIN_VALUES) return null;
  const q1 = quantileSorted(nums, 0.25);
  const q3 = quantileSorted(nums, 0.75);
  const iqr = q3 - q1;
  if (!(iqr > 0)) return null;
  return { q1, q3, iqr, low: q1 - IQR_FACTOR * iqr, high: q3 + IQR_FACTOR * iqr, n: nums.length };
}

// ---------- Detection ----------

// table: { columns, rows } (raw). profile: step 4 profile (columns by index).
// Returns { schema, rowCount, columnCount, issues }.
export function detectIssues(table, profile, { progress = () => {}, duplicateColumns = null } = {}) {
  const { rows } = table;
  const cols = profile.columns;
  const n = cols.length;
  const per = cols.map((c) => {
    const family = typeFamily(c.type);
    return {
      c,
      family,
      keepLines: c.type === 'text',
      filled: false,
      empty: 0,
      emptyRows: [],
      token: 0,
      mismatch: 0,
      badRows: [],
      badEx: [],
      mixed: 0,
      mixedRows: [],
      mixedEx: [],
      fromText: 0,
      convRows: [],
      convEx: [],
      forms: new Map(),
      groups: c.type === 'category' ? new Map() : null,
      nums: family === 'number' && c.role !== 'id' && c.role !== 'ignore' ? [] : null,
      spaceCells: 0,
      invisibleCells: 0,
    };
  });

  const blankRows = [];
  const inv = { rows: 0, cells: 0, ex: [], rowList: [] };
  const sp = { rows: 0, cells: 0, ex: [], rowList: [] };
  const step = Math.max(1, Math.floor(rows.length / 50));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.every(isBlankCell)) {
      blankRows.push(i);
      continue;
    }
    let rowInv = false;
    let rowSp = false;
    for (let j = 0; j < n; j++) {
      const v = row[j];
      const p = per[j];
      if (typeof v === 'string') {
        if (hasInvisible(v)) {
          inv.cells++;
          p.invisibleCells++;
          rowInv = true;
          pushEx(inv.ex, { row: i, column: p.c.name, before: showRaw(v), after: showRaw(stripInvisible(v)) });
        }
        const s1 = stripInvisible(v);
        const s2 = fixSpaces(s1, { keepLines: p.keepLines });
        if (s2 !== s1) {
          sp.cells++;
          p.spaceCells++;
          rowSp = true;
          pushEx(sp.ex, { row: i, column: p.c.name, before: showRaw(s1), after: showRaw(s2) });
        }
      }
      const cell = readCell(v, p.c);
      if (cell.kind === 'empty') {
        p.empty++;
        if (p.emptyRows.length < MAX_ROWS) p.emptyRows.push(i);
        continue;
      }
      p.filled = true;
      if (cell.kind === 'token' || cell.kind === 'mismatch') {
        p[cell.kind]++;
        if (p.badRows.length < MAX_ROWS) p.badRows.push(i);
        pushEx(p.badEx, { row: i, before: showRaw(v), after: '(boş)' });
        continue;
      }
      if (cell.mixed) {
        p.mixed++;
        if (p.mixedRows.length < MAX_ROWS) p.mixedRows.push(i);
        pushEx(p.mixedEx, { row: i, before: showRaw(v), after: displayValue(cell.value, p.c) });
      }
      if (cell.fromText && p.family !== 'text') {
        p.fromText++;
        if (p.convRows.length < MAX_ROWS) p.convRows.push(i);
        if (p.family === 'date') {
          const form = dateForm(v) ?? 'other';
          const f = p.forms.get(form);
          if (f) f.count++;
          else {
            p.forms.set(form, { count: 1, example: { row: i, before: showRaw(v), after: cell.value } });
          }
        } else {
          pushEx(p.convEx, { row: i, before: showRaw(v), after: displayValue(cell.value, p.c) });
        }
      }
      if (p.groups) {
        const key = spellingKey(v);
        let g = p.groups.get(key);
        if (!g) p.groups.set(key, (g = new Map()));
        const variant = tidy(String(v));
        const entry = g.get(variant);
        if (entry) entry.count++;
        else g.set(variant, { count: 1, firstRow: i });
      }
      if (p.nums && typeof cell.value === 'number') p.nums.push([cell.value, i]);
    }
    if (rowInv) {
      inv.rows++;
      if (inv.rowList.length < MAX_ROWS) inv.rowList.push(i);
    }
    if (rowSp) {
      sp.rows++;
      if (sp.rowList.length < MAX_ROWS) sp.rowList.push(i);
    }
    if (i % step === 0) progress((i / rows.length) * 0.85);
  }

  const dataRows = rows.length - blankRows.length;
  const issues = [];

  // Table-wide rules
  issues.push(duplicateIssue(findDuplicates(table, profile, duplicateColumns), dataRows));
  if (inv.cells) {
    issues.push(makeIssue('invisible', {
      count: inv.rows,
      cells: inv.cells,
      detail: `${formatCount(inv.cells)} hücrede görünmez karakter var (${formatCount(inv.rows)} satır; kolonlar: ${columnList(per, 'invisibleCells')}).`,
      examples: inv.ex,
      rows: inv.rowList,
    }));
  }
  if (sp.cells) {
    issues.push(makeIssue('whitespace', {
      count: sp.rows,
      cells: sp.cells,
      detail: `${formatCount(sp.cells)} hücrede fazla boşluk var (${formatCount(sp.rows)} satır; kolonlar: ${columnList(per, 'spaceCells')}).`,
      examples: sp.ex,
      rows: sp.rowList,
    }));
  }
  if (blankRows.length) {
    issues.push(makeIssue('blankRows', {
      count: blankRows.length,
      detail: `${formatCount(blankRows.length)} satır tamamen boş.`,
      examples: blankRows.slice(0, EXAMPLES).map((i) => ({ row: i, before: '(tamamen boş)', after: 'Çıkarılır' })),
      rows: blankRows.slice(0, MAX_ROWS),
    }));
  }
  const blankCols = per.filter((p) => !p.filled).map((p) => p.c.index);
  if (blankCols.length) {
    const names = blankCols.map((j) => cols[j].name);
    issues.push(makeIssue('blankColumns', {
      count: blankCols.length,
      unit: 'kolon',
      detail: `${formatCount(blankCols.length)} kolonda hiç değer yok: ${names.join(', ')}.`,
      examples: names.slice(0, EXAMPLES).map((name) => ({ row: null, column: name, before: `“${name}” kolonu`, after: 'Kaldırılır' })),
      data: { columns: blankCols },
    }));
  }

  // Column rules
  for (const p of per) {
    const { c } = p;
    const j = c.index;
    const base = { column: j, columnName: c.name };
    if (!p.filled) continue; // covered by blankColumns

    if (p.token || p.mismatch) {
      const parts = [];
      if (p.mismatch) parts.push(`${formatCount(p.mismatch)} değer “${typeLabelTR(c.type)}” tipine uymuyor`);
      if (p.token) parts.push(`${formatCount(p.token)} yer tutucu (“-”, “n/a” gibi)`);
      issues.push(makeIssue('invalid', {
        ...base,
        count: p.token + p.mismatch,
        detail: `${parts.join(', ')}.`,
        examples: p.badEx,
        rows: p.badRows,
        opts: [
          { id: 'blank', label: OPTION_LABELS.blank },
          { id: 'dropRow', label: OPTION_LABELS.dropRow },
          { id: 'keep', label: OPTION_LABELS.keepText },
        ],
        defaultOption: 'blank',
      }));
    }

    if (p.mixed) {
      issues.push(makeIssue('mixed', {
        ...base,
        count: p.mixed,
        detail: p.family === 'date'
          ? `${formatCount(p.mixed)} tarih kolonun geri kalanından farklı gün/ay sırasıyla yazılmış.`
          : `${formatCount(p.mixed)} sayı kolonun geri kalanından farklı biçimde (${c.format?.numberStyle === 'en' ? 'TR' : 'EN'}) yazılmış.`,
        examples: p.mixedEx,
        rows: p.mixedRows,
        opts: [
          { id: 'own', label: OPTION_LABELS.own },
          { id: 'blank', label: OPTION_LABELS.blank },
          { id: 'keep', label: 'Metin olarak bırak' },
        ],
        defaultOption: 'own',
      }));
    }

    if (p.groups) {
      const groups = [];
      let changed = 0;
      const ex = [];
      for (const [key, variants] of p.groups) {
        if (variants.size < 2) continue;
        const list = [...variants].map(([value, v]) => ({ value, count: v.count, firstRow: v.firstRow }));
        list.sort((a, b) => b.count - a.count || compareTR(a.value, b.value));
        const canonical = list[0].value;
        const total = list.reduce((s, v) => s + v.count, 0);
        groups.push({ key, canonical, total, changed: total - list[0].count, variants: list.slice(0, MAX_VARIANTS).map(({ value, count, firstRow }) => ({ value, count, firstRow })) });
        changed += total - list[0].count;
      }
      if (groups.length) {
        groups.sort((a, b) => b.changed - a.changed || compareTR(a.key, b.key));
        for (const g of groups) {
          for (const v of g.variants.slice(1)) pushEx(ex, { row: v.firstRow, before: showRaw(v.value), after: showRaw(g.canonical) });
        }
        ex.sort((a, b) => a.row - b.row);
        issues.push(makeIssue('spelling', {
          ...base,
          count: changed,
          detail: `${formatCount(groups.length)} grupta farklı yazım var; ${formatCount(changed)} satır esas yazıma çevrilir.`,
          examples: ex,
          data: { groups: groups.slice(0, MAX_GROUPS), groupCount: groups.length },
          method: 'Anahtar: değer kırpılır, tr-TR küçük harfe çevrilir (toLocaleLowerCase("tr-TR")) ve ı harfi i sayılır. Aynı anahtarlı yazımlar bir gruptur; esas yazım en sık görülen yazımdır (eşitlikte alfabetik ilk).',
        }));
      }
    }

    if (p.fromText) {
      const isDate = p.family === 'date';
      const forms = [...p.forms].map(([form, f]) => ({ form, label: DATE_FORM_LABELS[form] ?? 'diğer', count: f.count, example: f.example })).sort((a, b) => b.count - a.count);
      if (isDate && forms.length > 1) {
        issues.push(makeIssue('dateFormat', {
          ...base,
          count: p.fromText,
          detail: `${formatCount(forms.length)} farklı biçim: ${forms.map((f) => `${f.label} (${formatCount(f.count)})`).join(', ')}. ${formatCount(p.fromText)} tarih YYYY-AA-GG biçimine getirilir.`,
          examples: forms.slice(0, EXAMPLES).map((f) => f.example),
          rows: p.convRows,
          data: { forms: forms.map(({ form, label, count }) => ({ form, label, count })) },
          method: c.format?.dateOrder && c.format.dateOrder !== 'unknown'
            ? `Gün/ay sırası: ${c.format.dateOrder === 'dmy' ? 'gün önce' : 'ay önce'} (Analiz adımındaki karar).`
            : null,
        }));
      } else {
        const what = { number: 'sayıya', date: 'tarihe', boolean: 'evet/hayır değerine' }[p.family] ?? 'doğru tipe';
        const style = p.family === 'number' && c.format?.numberStyle ? ` Sayı biçimi: ${c.format.numberStyle === 'tr' ? 'TR (1.234,56)' : 'EN (1,234.56)'}.` : '';
        issues.push(makeIssue('convert', {
          ...base,
          count: p.fromText,
          detail: `${formatCount(p.fromText)} değer metin olarak saklanmış; ${typeLabelTR(c.type).toLocaleLowerCase('tr-TR')} olarak ${what} çevrilir.${style}`,
          examples: isDate ? forms.slice(0, 1).map((f) => f.example) : p.convEx,
          rows: p.convRows,
        }));
      }
    }

    if (p.empty) {
      const opts = missingOptions(c.type);
      issues.push(makeIssue('missing', {
        ...base,
        count: p.empty,
        detail: `${formatCount(p.empty)} boş hücre (${pct(p.empty, dataRows)}).`,
        examples: p.emptyRows.slice(0, EXAMPLES).map((i) => ({ row: i, before: '(boş)', after: null })),
        rows: p.emptyRows,
        opts,
        defaultOption: 'keep',
      }));
    }

    if (p.nums) {
      const b = outlierBounds(p.nums.map(([v]) => v));
      if (b) {
        const out = p.nums.filter(([v]) => v < b.low || v > b.high);
        if (out.length) {
          const dist = ([v]) => (v < b.low ? b.low - v : v - b.high);
          const ex = [...out].sort((a, z) => dist(z) - dist(a) || a[1] - z[1]).slice(0, EXAMPLES).sort((a, z) => a[1] - z[1]);
          const show = (v) => displayValue(v, c);
          issues.push(makeIssue('outliers', {
            ...base,
            count: out.length,
            detail: `${formatCount(out.length)} değer ${show(b.low)} – ${show(b.high)} aralığının dışında (${pct(out.length, b.n)}).`,
            examples: ex.map(([v, i]) => ({ row: i, before: show(v), after: '⚑ İşaretlenir' })),
            rows: out.slice(0, MAX_ROWS).map(([, i]) => i),
            data: { q1: b.q1, q3: b.q3, iqr: b.iqr, low: b.low, high: b.high, n: b.n },
            method: `IQR yöntemi: Q1 = ${formatNumber(b.q1)}, Q3 = ${formatNumber(b.q3)}, IQR = Q3 − Q1 = ${formatNumber(b.iqr)}. Alt sınır Q1 − 1,5 × IQR = ${formatNumber(b.low)}, üst sınır Q3 + 1,5 × IQR = ${formatNumber(b.high)} (${formatCount(b.n)} dolu değer).`,
            opts: options('flag', 'dropRow'),
            defaultOption: 'flag',
          }));
        }
      }
    }

    if (c.type === 'currency') {
      const codes = Object.entries(c.validation?.currencies ?? {}).sort((a, b) => b[1] - a[1]);
      if (codes.length > 1) {
        issues.push(makeIssue('currencies', {
          ...base,
          count: codes.reduce((s, [, k]) => s + k, 0),
          detail: `Para birimleri: ${codes.map(([code, k]) => `${code} (${formatCount(k)})`).join(', ')}. Otomatik çevrim yapılmaz.`,
          informational: true,
        }));
      }
    }
  }

  progress(1);
  issues.sort(issueOrder);
  return { schema: CLEAN_SCHEMA, rowCount: rows.length, columnCount: n, dataRows, issues };
}

function columnList(per, field) {
  const list = per.filter((p) => p[field] > 0).sort((a, b) => b[field] - a[field]);
  const shown = list.slice(0, 5).map((p) => `${p.c.name} ${formatCount(p[field])}`);
  return list.length > 5 ? `${shown.join(', ')} ve ${list.length - 5} kolon daha` : shown.join(', ');
}

const TYPE_NAMES = { integer: 'Tam sayı', decimal: 'Ondalık sayı', currency: 'Para', percent: 'Yüzde', date: 'Tarih', datetime: 'Tarih-saat', boolean: 'Evet/hayır', category: 'Kategori', text: 'Metin', id: 'Kimlik', empty: 'Boş' };
function typeLabelTR(type) {
  return TYPE_NAMES[type] ?? type;
}

const SEV_RANK = Object.fromEntries(SEVERITIES.map((s, i) => [s.id, i]));
const RULE_RANK = Object.fromEntries(RULE_ORDER.map((r, i) => [r, i]));
function issueOrder(a, b) {
  return SEV_RANK[a.severity] - SEV_RANK[b.severity] || RULE_RANK[a.rule] - RULE_RANK[b.rule] || (a.column ?? -1) - (b.column ?? -1);
}

// Replaces the duplicates issue after the user picks key columns.
export function withDuplicates(report, dup) {
  const issue = duplicateIssue(dup, report.dataRows);
  return { ...report, issues: report.issues.map((i) => (i.id === 'duplicates' ? issue : i)) };
}

// ---------- Plan (user approvals) ----------

function defaultParams(issue) {
  if (issue.rule === 'spelling') return { canonical: {} };
  if (issue.rule === 'duplicates') return { columns: issue.data?.columns ?? null };
  return {};
}

export function defaultChoice(issue) {
  return { enabled: issue.defaultEnabled, option: issue.defaultOption, params: defaultParams(issue) };
}

// New plan for a report. Choices from a previous plan are kept for issues
// with the same id (e.g. after a type change in step 2) when still valid.
export function createPlan(report, previous = null) {
  const choices = {};
  for (const issue of report.issues) {
    const def = defaultChoice(issue);
    const prev = previous?.choices?.[issue.id];
    if (prev && !issue.informational && (!issue.options || issue.options.some((o) => o.id === prev.option))) {
      const params = { ...def.params, ...(prev.params ?? {}) };
      if (issue.rule === 'spelling') {
        const keys = new Set(issue.data.groups.map((g) => g.key));
        params.canonical = Object.fromEntries(Object.entries(params.canonical ?? {}).filter(([k]) => keys.has(k)));
      }
      choices[issue.id] = { enabled: Boolean(prev.enabled), option: prev.option ?? def.option, params };
    } else {
      choices[issue.id] = def;
    }
  }
  return { schema: CLEAN_SCHEMA, report, choices };
}

export function updateChoice(plan, id, patch) {
  const current = plan.choices[id];
  if (!current) return plan;
  const next = { ...current, ...patch, params: { ...current.params, ...(patch.params ?? {}) } };
  return { ...plan, choices: { ...plan.choices, [id]: next } };
}

// "Tümünü onayla" / "Hiçbirini uygulama". Options are not changed: approving
// all keeps "Bırak" for missing values and "Yalnızca işaretle" for outliers.
export function setAllEnabled(plan, enabled) {
  const choices = {};
  for (const issue of plan.report.issues) {
    const c = plan.choices[issue.id];
    choices[issue.id] = issue.informational ? c : { ...c, enabled };
  }
  return { ...plan, choices };
}

// Does the data need the user's attention? Type conversion of a text file and
// information-only notes do not count.
export function hasProblems(report) {
  return report.issues.some((i) => !i.informational && i.rule !== 'convert' && i.count > 0);
}

export function problemCounts(report) {
  const counts = { critical: 0, medium: 0, low: 0, info: 0 };
  for (const i of report.issues) if (i.count > 0) counts[i.severity]++;
  return counts;
}
