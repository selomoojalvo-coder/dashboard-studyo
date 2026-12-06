// CSV export: UTF-8 BOM, ';' or ',' delimiter, ',' or '.' decimal separator,
// selectable date format. Step 5 added the writer used by the cleaning report;
// step 10 adds the data export (clean / filtered data, a widget's aggregated
// data, insights) and the file name rule. Pure module: no DOM.
import { slugTR } from '../locale/text.js?v=10.1';

export const BOM = '\uFEFF';

export const DELIMITERS = Object.freeze([
  { id: ',', label: 'Virgül (,)', hint: 'Varsayılan' },
  { id: ';', label: 'Noktalı virgül (;)', hint: 'Bölge ayarı Türkçe olan Excel' },
]);
export const DECIMALS = Object.freeze([
  { id: '.', label: 'Nokta (12.5)' },
  { id: ',', label: 'Virgül (12,5)' },
]);
export const DATE_FORMATS = Object.freeze([
  { id: 'dmy', label: 'GG.AA.YYYY (06.12.2026)' },
  { id: 'iso', label: 'YYYY-AA-GG (2026-12-06)' },
  { id: 'dmy-slash', label: 'GG/AA/YYYY (06/12/2026)' },
]);

// ',' between fields, '.' before decimals: tried in Selomo's Excel on
// 2026-12-06, where ';' + decimal comma lost every cell after the first
// decimal number. The Turkish pair (';' + ',') stays one choice away.
export const EXPORT_DEFAULTS = Object.freeze({ delimiter: ',', decimal: '.', dateFormat: 'dmy', bom: true });

// Fills gaps with the defaults and keeps the decimal separator different from
// the delimiter (the UI switches the other one; see normalizeOptions).
export function exportOptions(opts = {}) {
  const o = { ...EXPORT_DEFAULTS, ...opts };
  if (!DELIMITERS.some((d) => d.id === o.delimiter)) o.delimiter = EXPORT_DEFAULTS.delimiter;
  if (!DECIMALS.some((d) => d.id === o.decimal)) o.decimal = EXPORT_DEFAULTS.decimal;
  if (!DATE_FORMATS.some((d) => d.id === o.dateFormat)) o.dateFormat = EXPORT_DEFAULTS.dateFormat;
  o.bom = o.bom !== false;
  return o;
}

// null when the options can be used, otherwise a Turkish message.
export function optionsError(opts) {
  if (opts.delimiter === opts.decimal) return 'Ondalık ayracı alan ayracıyla aynı olamaz: Excel sayıyı iki kolona böler.';
  return null;
}

// After the user changes one separator: if both are now equal, the other one
// switches (';' + ',' and ',' + '.' are the two valid pairs).
export function normalizeOptions(opts, changed = 'delimiter') {
  const o = exportOptions(opts);
  if (o.delimiter !== o.decimal) return o;
  if (changed === 'decimal') o.delimiter = o.decimal === ',' ? ';' : ',';
  else o.decimal = o.delimiter === ',' ? '.' : ',';
  return o;
}

// One field: quoted when it holds the delimiter, a quote, a line break or
// leading/trailing spaces; quotes are doubled.
export function csvField(value, delimiter = EXPORT_DEFAULTS.delimiter) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (s.includes(delimiter) || /["\r\n]/.test(s) || /^\s|\s$/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// rows: array of arrays of ready-made text. Delimiter ',' (default) or ';'. Line endings are CRLF, as Excel writes them. The BOM keeps
// Turkish characters intact when the file is opened in Excel.
export function toCSV(rows, { delimiter = EXPORT_DEFAULTS.delimiter, bom = true } = {}) {
  if (delimiter !== ';' && delimiter !== ',') throw new Error(`Unsupported delimiter: ${delimiter}`);
  const lines = rows.map((row) => row.map((v) => csvField(v, delimiter)).join(delimiter));
  // Without a BOM, Excel takes a file starting with "ID" for a SYLK file and
  // refuses it; a quoted first field avoids that.
  if (!bom && /^ID/.test(lines[0] ?? '')) {
    const first = lines[0].split(delimiter)[0];
    lines[0] = `"${first}"${lines[0].slice(first.length)}`;
  }
  return `${bom ? BOM : ''}${lines.join('\r\n')}\r\n`;
}

// ---------- Values ----------

// Full precision without float noise (53037755.91000005 -> 53037755.91), no
// thousands separator (Excel reads "1234567,89" as a number in Turkish).
export function numberText(n, decimal = EXPORT_DEFAULTS.decimal) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  const rounded = Math.abs(n) < 1e15 ? Number.parseFloat(n.toFixed(6)) : n;
  const s = Object.is(rounded, -0) ? '0' : String(rounded);
  return decimal === ',' ? s.replace('.', ',') : s;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

// Clean data keeps dates as ISO text ('2026-12-06', '2026-12-06T09:30:00').
export function dateText(value, format = 'dmy') {
  const m = ISO_DATE.exec(String(value ?? ''));
  if (!m) return value === null || value === undefined ? '' : String(value);
  const [, y, mo, d, hh, mi, ss] = m;
  const day = format === 'iso' ? `${y}-${mo}-${d}` : format === 'dmy-slash' ? `${d}/${mo}/${y}` : `${d}.${mo}.${y}`;
  if (hh === undefined) return day;
  return `${day} ${hh}:${mi}${ss && ss !== '00' ? `:${ss}` : ''}`;
}

const DATE_TYPES = new Set(['date', 'datetime']);

// One cell of a data table for the CSV. column: { type } (optional).
export function cellText(value, column = null, opts = EXPORT_DEFAULTS) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return numberText(value, opts.decimal);
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : dateText(value.toISOString().slice(0, 19), opts.dateFormat);
  if (column && DATE_TYPES.has(column.type)) return dateText(value, opts.dateFormat);
  return String(value);
}

// ---------- Tables ----------

// Columns that can be written row by row. Calculated measures computed on the
// group sums (step 8, `aggregate`) have no row values and are left out.
export function exportableColumns(table, { derived = true, derivedNames = null } = {}) {
  const isDerived = (c) => Boolean(c.derived) || Boolean(c.aggregate) || (derivedNames ? derivedNames.has(c.name) : false);
  return table.columns.filter((c) => !c.aggregate && (derived || !isDerived(c)));
}

// table: { columns: [{ name, type }], rows: [[...]] }. Returns text rows
// (header first) for toCSV.
export function tableRows(table, { columns = null, ...rest } = {}) {
  const opts = exportOptions(rest);
  const cols = columns ?? exportableColumns(table);
  const idx = cols.map((c) => table.columns.indexOf(c) >= 0 ? table.columns.indexOf(c) : table.columns.findIndex((x) => x.name === c.name));
  const out = [cols.map((c) => c.name)];
  for (const row of table.rows) out.push(idx.map((j, k) => cellText(row[j], cols[k], opts)));
  return out;
}

export function tableToCSV(table, options = {}) {
  const opts = exportOptions(options);
  const err = optionsError(opts);
  if (err) throw new Error(err);
  return toCSV(tableRows(table, { ...opts, columns: options.columns ?? null }), opts);
}

// Rows of mixed values (a widget's aggregated data, insights, the cleaning
// report): numbers get the chosen decimal separator, the rest is text.
export function valuesToCSV(rows, options = {}) {
  const opts = exportOptions(options);
  const err = optionsError(opts);
  if (err) throw new Error(err);
  return toCSV(rows.map((r) => r.map((v) => cellText(v, null, opts))), opts);
}

// ---------- File names ----------

// "Satış Performansı" + 2026-12-06 -> "satis-performansi_2026-12-06.csv".
// part ("icgoruler") is added to the name: "satis-performansi-icgoruler_2026-12-06.csv".
export function exportFileName(name, { date = new Date(), part = null, ext = 'csv' } = {}) {
  const base = slugTR([name, part].filter(Boolean).join(' '), 'dashboard');
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${base}_${day}.${ext}`;
}
