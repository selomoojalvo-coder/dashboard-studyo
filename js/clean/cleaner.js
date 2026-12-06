// Produces clean data from raw + the approved cleaning plan. Never mutates raw.
// Rules run in a fixed order, so the same raw data and plan always give the
// same clean data:
//   1 invisible characters, spacing   2 blank rows (blank columns are dropped)
//   3 spelling   4 type conversion, invalid values, mixed format (dates too)
//   5 duplicates   6 outliers   7 missing values
// Pure module: runs in the worker (createCleanHandlers) and in Node tests.

import { typeFamily } from '../profile/type-detect.js?v=10.0';
import { sampleIndices } from '../profile/profiler.js?v=10.0';
import { formatCount } from '../locale/numbers.js?v=10.0';
import { hasInvisible, stripInvisible, fixSpaces, tidy, spellingKey, isBlankCell, readCell, displayValue } from './normalize.js?v=10.0';
import { RULES, SEVERITIES, OPTION_LABELS, UNKNOWN_TEXT, detectIssues, findDuplicates, withDuplicates } from './issues.js?v=10.0';

const round2 = (x) => Math.round(x * 100) / 100;

// What an approved rule without options does (for the log).
const ACTION_LABELS = {
  duplicates: 'Tekrarları çıkar',
  spelling: 'Esas yazıma çevir',
  dateFormat: 'YYYY-AA-GG biçimine getir',
  whitespace: 'Boşlukları düzelt',
  invisible: 'Karakterleri temizle',
  blankRows: 'Satırları çıkar',
  blankColumns: 'Kolonları kaldır',
  convert: 'Tipe çevir',
};

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// variant key -> canonical text, with the user's picks applied.
function spellingMap(issue, params = {}) {
  const map = new Map();
  for (const g of issue.data?.groups ?? []) {
    const picked = params.canonical?.[g.key];
    const canonical = typeof picked === 'string' && tidy(picked) !== '' ? tidy(picked) : g.canonical;
    map.set(g.key, canonical);
  }
  return map;
}

function dupCellKey(v) {
  if (v === null || v === undefined) return '';
  return `${typeof v}:${v}`;
}

// table: { columns, rows } (raw, not changed). profile: step 4 profile.
// plan: { report, choices } from issues.js createPlan.
export function cleanTable(table, profile, plan, { progress = () => {} } = {}) {
  const { rows } = table;
  const cols = profile.columns;
  const n = cols.length;
  const report = plan.report;
  const issues = new Map(report.issues.map((i) => [i.id, i]));

  // Selected option of an approved issue (true for rules without options), else null.
  const on = (id) => {
    const issue = issues.get(id);
    const choice = plan.choices?.[id];
    if (!issue || issue.informational || !choice?.enabled) return null;
    return choice.option ?? true;
  };

  const log = new Map(); // issue id -> { rows: Set, cells, note }
  const entry = (id) => {
    let e = log.get(id);
    if (!e) log.set(id, (e = { rows: new Set(), cells: 0, note: null }));
    return e;
  };
  const touch = (id, raw, cells = 1) => {
    const e = entry(id);
    e.rows.add(raw);
    e.cells += cells;
  };

  // ---------- Columns ----------
  const dropCols = new Set(on('blankColumns') ? issues.get('blankColumns').data.columns : []);
  if (dropCols.size) entry('blankColumns').note = `Kaldırılan kolonlar: ${[...dropCols].map((j) => cols[j].name).join(', ')}`;
  const keep = cols.map((c) => c.index).filter((j) => !dropCols.has(j));
  const plans = keep.map((j) => {
    const c = cols[j];
    const family = typeFamily(c.type);
    const convertId = issues.has(`dateFormat:${j}`) ? `dateFormat:${j}` : `convert:${j}`;
    const spellingId = `spelling:${j}`;
    const outlierId = `outliers:${j}`;
    return {
      j,
      c,
      family,
      keepLines: c.type === 'text',
      spellingId,
      spelling: on(spellingId) ? spellingMap(issues.get(spellingId), plan.choices[spellingId].params) : null,
      convertId,
      convert: issues.has(convertId) ? Boolean(on(convertId)) : true,
      invalidId: `invalid:${j}`,
      invalid: issues.has(`invalid:${j}`) ? on(`invalid:${j}`) ?? 'keep' : 'blank',
      mixedId: `mixed:${j}`,
      mixed: issues.has(`mixed:${j}`) ? on(`mixed:${j}`) ?? 'keep' : 'own',
      missingId: `missing:${j}`,
      missing: on(`missing:${j}`),
      outlierId,
      outlier: on(outlierId),
      bounds: issues.get(outlierId)?.data ?? null,
    };
  });

  // ---------- 1–4: row by row ----------
  const invOn = Boolean(on('invisible'));
  const spOn = Boolean(on('whitespace'));
  const blankRowsOn = Boolean(on('blankRows'));
  let records = [];
  const step = Math.max(1, Math.floor(rows.length / 40));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (i % step === 0) progress((i / rows.length) * 0.7);
    if (blankRowsOn && row.every(isBlankCell)) {
      touch('blankRows', i, 0);
      continue;
    }
    const cells = new Array(plans.length);
    const touches = [];
    let dropBy = null;
    for (let k = 0; k < plans.length; k++) {
      const p = plans[k];
      let v = row[p.j];
      if (typeof v === 'string') {
        if (invOn && hasInvisible(v)) {
          v = stripInvisible(v);
          touches.push('invisible');
        }
        if (spOn) {
          const s = fixSpaces(v, { keepLines: p.keepLines });
          if (s !== v) touches.push('whitespace');
          v = s;
        }
        if (p.spelling && !isBlankCell(v)) {
          const canonical = p.spelling.get(spellingKey(v));
          if (canonical !== undefined && v !== canonical) {
            if (tidy(v) !== canonical) touches.push(p.spellingId);
            v = canonical;
          }
        }
      }
      const cell = readCell(v, p.c);
      if (cell.kind === 'empty') {
        cells[k] = null;
      } else if (cell.kind === 'token' || (cell.kind === 'mismatch' && p.convert)) {
        if (p.invalid === 'blank') {
          cells[k] = null;
          touches.push(p.invalidId);
        } else if (p.invalid === 'dropRow') {
          dropBy ??= p.invalidId;
        } else {
          cells[k] = v;
        }
      } else if (cell.kind === 'mismatch') {
        cells[k] = v; // conversion off: the text stays
      } else if (p.family === 'text') {
        // Text keeps its spacing unless the whitespace rule is approved.
        cells[k] = typeof v === 'string' ? v : String(v);
      } else if (!p.convert && cell.fromText) {
        cells[k] = v;
      } else if (cell.mixed) {
        if (p.mixed === 'own') {
          cells[k] = cell.value;
          touches.push(p.mixedId);
        } else if (p.mixed === 'blank') {
          cells[k] = null;
          touches.push(p.mixedId);
        } else {
          cells[k] = v;
        }
      } else {
        cells[k] = cell.value;
        if (cell.fromText) touches.push(p.convertId);
      }
    }
    if (dropBy) {
      touch(dropBy, i);
      continue;
    }
    for (const id of touches) touch(id, i);
    records.push({ raw: i, cells, flags: null });
  }

  // ---------- 5: duplicates ----------
  if (on('duplicates')) {
    const picked = plan.choices.duplicates?.params?.columns;
    const positions = Array.isArray(picked) && picked.length
      ? picked.map((j) => keep.indexOf(j)).filter((k) => k >= 0)
      : plans.map((_, k) => k);
    const seen = new Set();
    records = records.filter((r) => {
      const key = positions.map((k) => dupCellKey(r.cells[k])).join('\u001f');
      if (seen.has(key)) {
        touch('duplicates', r.raw);
        return false;
      }
      seen.add(key);
      return true;
    });
  }
  progress(0.8);

  // ---------- 6: outliers ----------
  for (let k = 0; k < plans.length; k++) {
    const p = plans[k];
    if (!p.outlier || !p.bounds) continue;
    const { low, high } = p.bounds;
    records = records.filter((r) => {
      const v = r.cells[k];
      if (typeof v !== 'number' || (v >= low && v <= high)) return true;
      touch(p.outlierId, r.raw);
      if (p.outlier === 'dropRow') return false;
      (r.flags ??= new Set()).add(k);
      return true;
    });
  }

  // ---------- 7: missing values ----------
  // Row removal first, then fills (means and medians use the remaining rows).
  for (let k = 0; k < plans.length; k++) {
    const p = plans[k];
    if (p.missing !== 'dropRow') continue;
    records = records.filter((r) => {
      if (r.cells[k] !== null) return true;
      touch(p.missingId, r.raw);
      return false;
    });
  }
  for (let k = 0; k < plans.length; k++) {
    const p = plans[k];
    const how = p.missing;
    if (!how || how === 'keep' || how === 'dropRow') continue;
    let fill = null;
    if (how === 'zero') fill = 0;
    else if (how === 'unknown') fill = UNKNOWN_TEXT;
    else if (how === 'mean' || how === 'median') {
      const nums = records.map((r) => r.cells[k]).filter((v) => typeof v === 'number' && Number.isFinite(v));
      if (!nums.length) {
        entry(p.missingId).note = 'Dolu sayısal değer olmadığı için hesaplanamadı; boşluklar bırakıldı.';
        continue;
      }
      const raw = how === 'mean' ? nums.reduce((s, v) => s + v, 0) / nums.length : median(nums);
      fill = p.c.type === 'integer' ? Math.round(raw) : round2(raw);
      const what = how === 'mean' ? 'ortalaması' : 'medyanı';
      entry(p.missingId).note = `Doldurulan değer ${displayValue(fill, p.c)} (${formatCount(nums.length)} dolu değerin ${what}${p.c.type === 'integer' ? ', tam sayıya yuvarlandı' : ', 2 basamağa yuvarlandı'}).`;
    }
    if (how === 'previous') {
      let last = null;
      let leading = 0;
      for (const r of records) {
        if (r.cells[k] === null) {
          if (last === null) leading++;
          else {
            r.cells[k] = last;
            touch(p.missingId, r.raw);
          }
        } else last = r.cells[k];
      }
      if (leading) entry(p.missingId).note = `İlk ${formatCount(leading)} boş hücrenin önünde değer olmadığı için boş kaldı.`;
      continue;
    }
    for (const r of records) {
      if (r.cells[k] === null) {
        r.cells[k] = fill;
        touch(p.missingId, r.raw);
      }
    }
  }
  progress(0.95);

  // ---------- Result ----------
  const columns = plans.map((p) => ({
    name: p.c.name,
    sourceIndex: p.j,
    type: p.c.type,
    role: p.c.role,
    currency: p.c.format?.currency ?? null,
    converted: p.convert,
  }));
  const outliers = [];
  plans.forEach((p, k) => {
    const list = [];
    records.forEach((r, ci) => r.flags?.has(k) && list.push(ci));
    if (list.length) outliers.push({ column: k, name: p.c.name, rows: list });
  });

  const entries = report.issues.filter((i) => !i.informational).map((issue) => {
    const choice = plan.choices?.[issue.id];
    const applied = Boolean(choice?.enabled);
    const e = log.get(issue.id);
    const option = issue.options?.find((o) => o.id === choice?.option);
    const kept = applied && (choice.option === 'keep' || choice.option === 'flag');
    return {
      id: issue.id,
      rule: issue.rule,
      severity: issue.severity,
      title: RULES[issue.rule].title,
      column: issue.columnName ?? '',
      applied,
      status: !applied ? 'Uygulanmadı' : choice.option === 'keep' ? 'Bırakıldı' : choice.option === 'flag' ? 'İşaretlendi' : 'Uygulandı',
      kept,
      action: applied ? option?.label ?? ACTION_LABELS[issue.rule] ?? 'Düzelt' : '',
      found: issue.count,
      unit: issue.unit,
      rows: e?.rows.size ?? 0,
      cells: e?.cells ?? 0,
      columnsRemoved: issue.rule === 'blankColumns' && applied ? dropCols.size : 0,
      note: e?.note ?? null,
    };
  });

  // Rows of the clean table with at least one corrected cell. Not counted:
  // rules that only keep or flag values, rules that drop rows or columns, and
  // format conversions (TR number text or a date written another way turned
  // into a number / ISO date; counted apart as convertedCells).
  const survivors = new Set(records.map((r) => r.raw));
  const changedRows = new Set();
  let changedCells = 0;
  let convertedCells = 0;
  const NOT_CONTENT = new Set(['duplicates', 'blankRows', 'blankColumns']);
  for (const e of entries) {
    if (!e.applied || e.kept || NOT_CONTENT.has(e.rule)) continue;
    const l = log.get(e.id);
    if (!l) continue;
    if (e.rule === 'convert' || e.rule === 'dateFormat') {
      convertedCells += l.cells;
      continue;
    }
    changedCells += l.cells;
    for (const raw of l.rows) if (survivors.has(raw)) changedRows.add(raw);
  }

  progress(1);
  return {
    schema: report.schema,
    columns,
    rows: records.map((r) => r.cells),
    rowMap: records.map((r) => r.raw),
    flags: { outliers },
    log: entries,
    summary: {
      rawRows: rows.length,
      rawColumns: n,
      cleanRows: records.length,
      cleanColumns: columns.length,
      removedRows: rows.length - records.length,
      flaggedCells: outliers.reduce((s, o) => s + o.rows.length, 0),
      changedRows: changedRows.size,
      changedCells,
      convertedCells,
    },
  };
}

// ---------- Report (CSV rows) ----------

const SEV_LABEL = Object.fromEntries(SEVERITIES.map((s) => [s.id, s.label]));

// Rows for "Temizlik raporunu indir (CSV)": header + one line per issue.
export function cleanReportRows(clean, { fileName = '' } = {}) {
  const s = clean.summary;
  const head = ['Önem', 'Kural', 'Kolon', 'Durum', 'Seçilen işlem', 'Bulunan', 'Değişen satır', 'Değişen hücre', 'Not'];
  const out = [head];
  out.push(['', 'Özet', '', '', '', '', '', '', `${fileName ? `${fileName}: ` : ''}ham veri ${s.rawRows} satır, ${s.rawColumns} kolon; temiz veri ${s.cleanRows} satır, ${s.cleanColumns} kolon. Ham veri değişmedi.`]);
  for (const e of clean.log) {
    const found = e.unit === 'kolon' ? `${e.found} kolon` : String(e.found);
    const note = e.columnsRemoved ? `${e.columnsRemoved} kolon kaldırıldı. ${e.note ?? ''}`.trim() : e.note ?? '';
    out.push([SEV_LABEL[e.severity] ?? e.severity, e.title, e.column, e.status, e.action, found, String(e.rows), String(e.cells), note]);
  }
  return out;
}

// ---------- Worker handlers ----------

// shared.cache = { key, table, sample } is the table the profile handlers keep
// (see profile/profiler.js); a request may also carry the table itself.
export function createCleanHandlers(shared = {}) {
  function tableFor(payload) {
    const { key, table } = payload ?? {};
    if (table && Array.isArray(table.columns) && Array.isArray(table.rows)) {
      shared.cache = { key, table, sample: sampleIndices(table.rows.length) };
    }
    if (!shared.cache || shared.cache.key !== key) throw new Error('NO_TABLE');
    return shared.cache.table;
  }
  return {
    // { key, profile, duplicateColumns?, table? } -> report
    issues(payload, { progress } = {}) {
      const table = tableFor(payload);
      return detectIssues(table, payload.profile, { progress, duplicateColumns: payload.duplicateColumns ?? null });
    },
    // { key, profile, report, columns } -> report with the duplicates issue recomputed
    duplicates(payload) {
      const table = tableFor(payload);
      return withDuplicates(payload.report, findDuplicates(table, payload.profile, payload.columns ?? null));
    },
    // { key, profile, plan, table? } -> clean data
    clean(payload, { progress } = {}) {
      const table = tableFor(payload);
      return cleanTable(table, payload.profile, payload.plan, { progress });
    },
  };
}

export { OPTION_LABELS };
