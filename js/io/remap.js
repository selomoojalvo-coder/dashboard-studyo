// New data for an existing dashboard (step 10): matches the columns of a new
// file to the columns the configuration was built on (old column -> new
// column), finds the widgets that depend on a column that is gone, and builds
// the table that replaces or extends the current raw data.
// Pure module: no DOM, no store. Runs in the worker and in Node tests.
import { nameKey } from '../templates/mapper.js?v=10.1';
import { foldTR } from '../locale/text.js?v=10.1';

// ---------- Column matching ----------

const squash = (name) => nameKey(name).replace(/[^a-z0-9%]+/g, '');

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// 0 (unrelated) .. 1 (same after case, Turkish letters, spaces and punctuation).
export function nameSimilarity(a, b) {
  const x = squash(a);
  const y = squash(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const longer = Math.max(x.length, y.length);
  let score = 1 - levenshtein(x, y) / longer;
  // "Ciro" / "Ciro TL", "Bölge" / "Satış Bölgesi": one name inside the other.
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) score = Math.max(score, 0.8);
  return score;
}

export const SIMILAR_MIN = 0.67;

// oldNames: columns the configuration knows; newNames: columns of the new file.
// Returns { map: { old: new | null }, how: { old: 'exact' | 'name' | 'similar' | null } }.
// Every new column is used at most once: exact names first, then names that
// differ only in case / Turkish letters / punctuation, then the most similar.
export function suggestMapping(oldNames, newNames) {
  const map = {};
  const how = {};
  const used = new Set();
  for (const o of oldNames) {
    map[o] = null;
    how[o] = null;
  }
  for (const o of oldNames) {
    if (newNames.includes(o) && !used.has(o)) {
      map[o] = o;
      how[o] = 'exact';
      used.add(o);
    }
  }
  for (const o of oldNames) {
    if (map[o]) continue;
    const hit = newNames.find((n) => !used.has(n) && squash(n) === squash(o));
    if (hit) {
      map[o] = hit;
      how[o] = 'name';
      used.add(hit);
    }
  }
  // Best pairs first, so one weak match cannot take a column from a strong one.
  const pairs = [];
  for (const o of oldNames) {
    if (map[o]) continue;
    for (const n of newNames) {
      if (used.has(n)) continue;
      const s = nameSimilarity(o, n);
      if (s >= SIMILAR_MIN) pairs.push({ o, n, s });
    }
  }
  pairs.sort((a, b) => b.s - a.s);
  for (const { o, n } of pairs) {
    if (map[o] || used.has(n)) continue;
    map[o] = n;
    how[o] = 'similar';
    used.add(n);
  }
  return { map, how };
}

// Same columns under the same names (order may differ): no matching screen.
export function isExactMatch(oldNames, newNames) {
  const set = new Set(newNames);
  return oldNames.every((o) => set.has(o));
}

// Problems in a user's mapping: a new column chosen for two old columns, or a
// name that is not in the new file.
export function mappingErrors(map, newNames) {
  const errors = [];
  const seen = new Map();
  for (const [o, n] of Object.entries(map)) {
    if (!n) continue;
    if (!newNames.includes(n)) errors.push(`“${n}” yeni dosyada yok.`);
    if (seen.has(n)) errors.push(`“${n}” hem “${seen.get(n)}” hem “${o}” için seçildi. Her yeni kolon yalnızca bir kez seçilebilir.`);
    else seen.set(n, o);
  }
  return errors;
}

// ---------- What the dashboard depends on ----------

const refsIn = (expr) => [...String(expr ?? '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim());

// Columns one calculated column definition reads.
export function derivedDeps(def) {
  const out = [];
  for (const k of ['source', 'base', 'target', 'by']) if (typeof def?.[k] === 'string' && def[k]) out.push(def[k]);
  if (def?.kind === 'formula') out.push(...refsIn(def.expr));
  return out;
}

// Columns a widget needs: fields (x, y, series, size, target, detail, columns…)
// and conditional formatting rules. The insight panel needs only its measure:
// it leaves out a time, breakdown or target column the data does not have.
export function widgetColumns(w) {
  const fields = w?.type === 'insights' ? { y: w.fields?.y } : w?.fields ?? {};
  const f = Object.values(fields).flat().filter((x) => typeof x === 'string' && x);
  const cond = (w?.options?.conditional ?? []).map((c) => c.column).filter(Boolean);
  return [...new Set([...f, ...cond])];
}

// Which parts of a dashboard cannot be shown when only `available` columns
// exist (names of the clean columns). Calculated columns whose inputs are
// missing are missing too, and so are the widgets and filters that use them.
// Returns { columns, derived, widgets: [{ id, title, columns }], filters, time }.
export function missingParts(dashboard, available) {
  const have = new Set([...available].map(foldTR));
  const defs = dashboard?.derived ?? [];
  const derivedNames = new Set(defs.map((d) => foldTR(d.name)));
  const missingDerived = new Set();
  // Definitions in order: one may use the ones before it.
  for (const def of defs) {
    const bad = derivedDeps(def).some((c) => {
      const k = foldTR(c);
      return derivedNames.has(k) ? missingDerived.has(k) : !have.has(k);
    });
    if (bad) missingDerived.add(foldTR(def.name));
    else have.add(foldTR(def.name));
  }
  const isMissing = (c) => !have.has(foldTR(c));
  const columns = new Set();
  const note = (c) => {
    if (!derivedNames.has(foldTR(c))) columns.add(c);
  };
  for (const def of defs) if (missingDerived.has(foldTR(def.name))) derivedDeps(def).filter(isMissing).forEach(note);
  const widgets = [];
  for (const w of dashboard?.widgets ?? []) {
    const miss = widgetColumns(w).filter(isMissing);
    if (miss.length) {
      widgets.push({ id: w.id, title: w.title || 'Başlıksız widget', columns: miss });
      miss.forEach(note);
    }
  }
  const filters = (dashboard?.filters?.dims ?? []).map((d) => d.column).filter(isMissing);
  filters.forEach(note);
  const time = dashboard?.slots?.time && isMissing(dashboard.slots.time) ? dashboard.slots.time : null;
  if (time) note(time);
  return {
    columns: [...columns],
    derived: defs.filter((d) => missingDerived.has(foldTR(d.name))).map((d) => d.name),
    widgets,
    filters,
    time,
  };
}

// Old columns the dashboard uses, with the widgets that use each (for the
// matching screen: "3 widget kullanıyor").
export function columnUsage(dashboard) {
  const usage = new Map();
  const add = (c, what) => {
    const list = usage.get(c) ?? [];
    if (!list.includes(what)) list.push(what);
    usage.set(c, list);
  };
  const defs = dashboard?.derived ?? [];
  const derivedNames = new Set(defs.map((d) => d.name));
  // A calculated column counts for every column it reads (transitively).
  const baseOf = (name, seen = new Set()) => {
    if (!derivedNames.has(name)) return [name];
    if (seen.has(name)) return [];
    seen.add(name);
    const def = defs.find((d) => d.name === name);
    return derivedDeps(def).flatMap((c) => baseOf(c, seen));
  };
  for (const w of dashboard?.widgets ?? []) {
    for (const c of widgetColumns(w)) for (const b of baseOf(c)) add(b, w.title || 'Başlıksız widget');
  }
  for (const d of dashboard?.filters?.dims ?? []) for (const b of baseOf(d.column)) add(b, 'Filtre');
  for (const def of defs) for (const b of baseOf(def.name)) add(b, `Hesaplanan kolon: ${def.name}`);
  return usage;
}

// ---------- The new raw table ----------

function remapFormats(formats, positions) {
  if (!formats) return null;
  const pick = (list) => (list ?? []).map((j) => positions.get(j)).filter((j) => j !== undefined);
  return { ...formats, dateColumns: pick(formats.dateColumns), percentColumns: pick(formats.percentColumns) };
}

// base: the current raw table { columns, rows, source }. incoming: the new
// file's raw table. map: { oldColumn: newColumn | null } (from the matching
// screen). mode: 'append' keeps the current rows and adds the new ones under
// them; 'replace' keeps only the new rows.
// New columns are renamed to the old names, so the profile, the cleaning rules
// and the dashboard keep working by name. Columns that exist only in the new
// file are kept at the end (old rows are blank there when appending).
// Returns { columns, rows, source, stats }.
export function mergeTables(base, incoming, map, mode = 'replace') {
  const inIndex = new Map(incoming.columns.map((c, j) => [c, j]));
  const usedNew = new Set(Object.values(map).filter(Boolean));
  const extra = incoming.columns.filter((c) => !usedNew.has(c));
  const oldCols = base.columns;
  const missing = oldCols.filter((o) => !map[o] || !inIndex.has(map[o]));
  const keptOld = mode === 'append' ? oldCols : oldCols.filter((o) => !missing.includes(o));
  // Extra columns may clash with an old name that was mapped elsewhere.
  const taken = new Set(keptOld.map(foldTR));
  const extraNames = extra.map((c) => {
    let name = c;
    let n = 2;
    while (taken.has(foldTR(name))) name = `${c} (${n++})`;
    taken.add(foldTR(name));
    return name;
  });
  const columns = [...keptOld, ...extraNames];
  // Column j of the result <- column of the new file (or -1 = blank).
  const fromNew = [...keptOld.map((o) => (map[o] && inIndex.has(map[o]) ? inIndex.get(map[o]) : -1)), ...extra.map((c) => inIndex.get(c))];
  const mapRow = (row) => fromNew.map((k) => (k >= 0 ? row[k] ?? '' : ''));
  const newRows = incoming.rows.map(mapRow);
  let rows;
  if (mode === 'append') {
    const pad = extra.length ? new Array(extra.length).fill('') : null;
    const oldRows = pad ? base.rows.map((r) => [...r, ...pad]) : base.rows;
    rows = [...oldRows, ...newRows];
  } else rows = newRows;

  // Excel format hints follow the columns to their new positions.
  const inPos = new Map();
  fromNew.forEach((k, j) => k >= 0 && inPos.set(k, j));
  const baseFormats = mode === 'append' ? remapFormats(base.source?.excelFormats, new Map(oldCols.map((_, j) => [j, j]))) : null;
  const inFormats = remapFormats(incoming.source?.excelFormats, inPos);
  const excelFormats = baseFormats || inFormats
    ? {
      dateColumns: [...new Set([...(baseFormats?.dateColumns ?? []), ...(inFormats?.dateColumns ?? [])])],
      percentColumns: [...new Set([...(baseFormats?.percentColumns ?? []), ...(inFormats?.percentColumns ?? [])])],
    }
    : undefined;
  const source = {
    ...incoming.source,
    name: mode === 'append' ? `${base.source?.name ?? 'veri'} + ${incoming.source?.name ?? 'yeni dosya'}` : incoming.source?.name,
    date1904: mode === 'append' ? Boolean(base.source?.date1904) && Boolean(incoming.source?.date1904) : Boolean(incoming.source?.date1904),
    excelFormats,
    refresh: { mode, files: mode === 'append' ? [...(base.source?.refresh?.files ?? [base.source?.name]), incoming.source?.name] : [incoming.source?.name] },
  };
  if (!excelFormats) delete source.excelFormats;
  return {
    columns,
    rows,
    source,
    stats: {
      mode,
      baseRows: mode === 'append' ? base.rows.length : 0,
      newRows: incoming.rows.length,
      totalRows: rows.length,
      missing,
      extra: extraNames,
      renamed: keptOld.filter((o) => map[o] && map[o] !== o).map((o) => ({ from: map[o], to: o })),
    },
  };
}
