// CSV export: UTF-8 BOM, ';' or ',' delimiter, selectable decimal separator.
// Step 5 adds the CSV writer used by the cleaning report; step 10 builds the
// data export (decimal separator choice, raw / clean / filtered data) on it.
// Pure module: no DOM.

export const BOM = '﻿';

// One field: quoted when it holds the delimiter, a quote, a line break or
// leading/trailing spaces; quotes are doubled.
export function csvField(value, delimiter = ';') {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (s.includes(delimiter) || /["\r\n]/.test(s) || /^\s|\s$/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// rows: array of arrays. Delimiter ';' (Turkish Excel default) or ','.
// Line endings are CRLF, as Excel writes them. The BOM keeps Turkish
// characters intact when the file is opened in Excel.
export function toCSV(rows, { delimiter = ';', bom = true } = {}) {
  if (delimiter !== ';' && delimiter !== ',') throw new Error(`Unsupported delimiter: ${delimiter}`);
  const body = rows.map((row) => row.map((v) => csvField(v, delimiter)).join(delimiter)).join('\r\n');
  return `${bom ? BOM : ''}${body}\r\n`;
}
