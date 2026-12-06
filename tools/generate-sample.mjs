// Synthetic sample data generator for Dashboard Stüdyosu.
// Everything here is fictional: people, customers and amounts are random.
// A fixed seed makes every run produce exactly the same files.
//
// Usage: node tools/generate-sample.mjs        (writes into sample-data/)
//
// Outputs:
//   satis_ornek.csv             dirty data, ';' delimiter, TR number format (Turkish Excel style)
//   satis_ornek.xlsx            same dirty data, two sheets; 2 report title rows above the header
//   satis_ornek_temiz.csv       clean version of the same records (for comparison)
//   satis_ornek_kirlilik.json   manifest of every injected problem (for tests)
//
// No dependencies: the XLSX file is written with a tiny ZIP writer (node:zlib).

import { deflateRawSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

export const SEED = 20261206;
export const BASE_ROWS = 5000;
export const START = { year: 2025, month: 5 }; // June 2025 (0-based month)
export const MONTHS = 18; // June 2025 .. November 2026

export const COLUMNS = [
  'Tarih', 'Bölge', 'İl', 'Satış Temsilcisi', 'Ürün Grubu', 'Kanal', 'Açıklama',
  'Adet', 'Birim Fiyat', 'Ciro (TL)', 'Hedef (TL)', 'Gerçekleşme %', 'İndirim %',
  'Müşteri No', 'Fırsat Aşaması',
];
export const EMPTY_COLUMN = 'Açıklama';
const CLEAN_COLUMNS = COLUMNS.filter((c) => c !== EMPTY_COLUMN);
const TEXT_COLUMNS = ['Bölge', 'İl', 'Satış Temsilcisi', 'Ürün Grubu', 'Kanal', 'Fırsat Aşaması'];

const MONTH_NAMES = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const REGIONS = [
  { name: 'Marmara', w: 34, cities: [['İstanbul', 60], ['Bursa', 20], ['Kocaeli', 20]], reps: ['Ayşe Yılmaz', 'Mert Çelik', 'Gülşen Arıkan'] },
  { name: 'İç Anadolu', w: 18, cities: [['Ankara', 60], ['Konya', 25], ['Kayseri', 15]], reps: ['İpek Demir', 'Ömer Şahin'] },
  { name: 'Ege', w: 17, cities: [['İzmir', 60], ['Manisa', 20], ['Aydın', 20]], reps: ['Çağla Öztürk', 'Barış Koç'] },
  { name: 'Akdeniz', w: 14, cities: [['Antalya', 45], ['Adana', 35], ['Mersin', 20]], reps: ['Şükrü Aydın', 'Elif Kaya'] },
  { name: 'Karadeniz', w: 8, cities: [['Samsun', 55], ['Trabzon', 45]], reps: ['Ilgın Yıldız'] },
  { name: 'Güneydoğu', w: 9, cities: [['Gaziantep', 60], ['Diyarbakır', 40]], reps: ['Murat Doğan'] },
];

const GROUPS = [
  { name: 'Beyaz Eşya', w: 22, price: [9000, 42000], qty: 18 },
  { name: 'Elektronik', w: 24, price: [3500, 60000], qty: 20 },
  { name: 'Küçük Ev Aletleri', w: 20, price: [600, 6500], qty: 60 },
  { name: 'Mobilya', w: 12, price: [4000, 35000], qty: 12 },
  { name: 'Aydınlatma', w: 12, price: [250, 4500], qty: 80 },
  { name: 'Bahçe', w: 10, price: [400, 12000], qty: 40 },
];

const CHANNELS = [['Bayi', 35], ['Mağaza', 25], ['E-Ticaret', 25], ['Doğrudan Satış', 15]];
const STAGES = [['Potansiyel', 15], ['Teklif', 20], ['Müzakere', 15], ['Kazanıldı', 35], ['Kaybedildi', 15]];
const DISCOUNTS = [0, 0, 0, 2.5, 5, 5, 7.5, 10, 12.5, 15, 20];

// Seeded PRNG (mulberry32)
function createRandom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const weighted = (pairs) => {
    const total = pairs.reduce((s, p) => s + p[1], 0);
    let r = next() * total;
    for (const [value, w] of pairs) {
      if ((r -= w) < 0) return value;
    }
    return pairs[pairs.length - 1][0];
  };
  const normal = (mean, sd) => {
    const u = Math.max(next(), 1e-12);
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  const sample = (n, k) => {
    // k distinct integers from [0, n)
    const chosen = new Set();
    while (chosen.size < k) chosen.add(Math.floor(next() * n));
    return [...chosen];
  };
  return { next, int, pick, weighted, normal, sample };
}

const round2 = (v) => Math.round(v * 100) / 100;
const round1 = (v) => Math.round(v * 10) / 10;
const pad2 = (n) => String(n).padStart(2, '0');

// ---------- 1. Clean base records ----------

function monthRowCounts() {
  const weights = [];
  for (let k = 0; k < MONTHS; k++) {
    const month = (START.month + k) % 12;
    let w = 1 + 0.02 * k; // mild growth
    if (month === 10 || month === 11) w *= 1.25; // Nov/Dec peak
    if (month === 0 || month === 1) w *= 0.85; // Jan/Feb dip
    if (month === 6 || month === 7) w *= 0.95; // summer
    weights.push(w);
  }
  const total = weights.reduce((s, w) => s + w, 0);
  const counts = weights.map((w) => Math.floor((w / total) * BASE_ROWS));
  counts[counts.length - 1] += BASE_ROWS - counts.reduce((s, c) => s + c, 0);
  return counts;
}

function buildBaseRecords(rnd) {
  const customers = Array.from({ length: 900 }, () => String(rnd.int(1, 140000)).padStart(6, '0'));
  const records = [];
  monthRowCounts().forEach((count, k) => {
    const year = START.year + Math.floor((START.month + k) / 12);
    const month = (START.month + k) % 12;
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let i = 0; i < count; i++) {
      const region = rnd.weighted(REGIONS.map((r) => [r, r.w]));
      const group = rnd.weighted(GROUPS.map((g) => [g, g.w]));
      const qty = 1 + Math.floor(rnd.next() ** 2 * group.qty);
      const price = Math.round(group.price[0] + rnd.next() * (group.price[1] - group.price[0])) + rnd.pick([0, 0.5, 0.9]);
      const discount = rnd.pick(DISCOUNTS);
      const revenue = round2(qty * price * (1 - discount / 100));
      const realization = Math.min(160, Math.max(35, rnd.normal(95, 18)));
      const target = Math.max(100, Math.round(revenue / (realization / 100) / 100) * 100);
      records.push({
        year, month, day: rnd.int(1, days),
        'Bölge': region.name,
        'İl': rnd.weighted(region.cities),
        'Satış Temsilcisi': rnd.pick(region.reps),
        'Ürün Grubu': group.name,
        'Kanal': rnd.weighted(CHANNELS),
        'Adet': qty,
        'Birim Fiyat': price,
        'Ciro (TL)': revenue,
        'Hedef (TL)': target,
        'Gerçekleşme %': round1((revenue / target) * 100),
        'İndirim %': discount,
        'Müşteri No': rnd.pick(customers),
        'Fırsat Aşaması': rnd.weighted(STAGES),
      });
    }
  });
  records.sort((a, b) => a.year - b.year || a.month - b.month || a.day - b.day);
  return records;
}

// 10 outliers: quantity x40 (at least 900) or unit price x80; revenue and realization follow.
function injectOutliers(rnd, records) {
  const outliers = [];
  rnd.sample(records.length, 10).sort((a, b) => a - b).forEach((index, n) => {
    const r = records[index];
    const column = n % 5 < 3 ? 'Adet' : 'Birim Fiyat';
    const from = r[column];
    r[column] = column === 'Adet' ? Math.max(from * 40, 900) : round2(from * 80);
    r['Ciro (TL)'] = round2(r.Adet * r['Birim Fiyat'] * (1 - r['İndirim %'] / 100));
    r['Gerçekleşme %'] = round1((r['Ciro (TL)'] / r['Hedef (TL)']) * 100);
    outliers.push({ baseIndex: index, column, from, to: r[column] });
  });
  return outliers;
}

// About 3% empty cells (same cells are empty in the clean file: they cannot be invented).
function chooseMissingCells(rnd, records) {
  const missing = records.map(() => new Set());
  const byColumn = Object.fromEntries(CLEAN_COLUMNS.map((c) => [c, 0]));
  records.forEach((_, i) => {
    for (const column of CLEAN_COLUMNS) {
      if (rnd.next() < 0.03) {
        missing[i].add(column);
        byColumn[column]++;
      }
    }
  });
  return { missing, byColumn };
}

// ---------- 2. Formatting ----------

// Own TR formatting (not Intl) so the output never depends on the ICU version.
function trNumber(v, decimals) {
  const [int, frac] = Math.abs(v).toFixed(decimals).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (v < 0 ? '-' : '') + grouped + (frac ? `,${frac}` : '');
}
const trDecimal = (v) => String(round1(v)).replace('.', ',');

function formatDate(r, style) {
  const dd = pad2(r.day);
  const mm = pad2(r.month + 1);
  switch (style) {
    case 'dd/mm/yyyy': return `${dd}/${mm}/${r.year}`;
    case 'yyyy-mm-dd': return `${r.year}-${mm}-${dd}`;
    case 'd Ay yyyy': return `${r.day} ${MONTH_NAMES[r.month]} ${r.year}`;
    default: return `${dd}.${mm}.${r.year}`;
  }
}

const CITY_VARIANTS = {
  'İstanbul': [['İstanbul', 55], ['istanbul', 15], ['ISTANBUL', 15], ['Istanbul', 15]],
  'İzmir': [['İzmir', 80], ['izmir', 10], ['IZMIR', 10]],
};

function addWhitespace(rnd, value) {
  return rnd.pick([` ${value}`, `${value} `, `  ${value}  `]);
}

// Builds the dirty presentation of each record (strings for CSV, typed cells for XLSX).
function buildDirtyRows(rnd, records, missing) {
  const stats = {
    dateFormats: { 'dd.mm.yyyy': 0, 'dd/mm/yyyy': 0, 'yyyy-mm-dd': 0, 'd Ay yyyy': 0 },
    cityVariants: {},
    whitespaceCells: 0,
  };
  const rows = records.map((r, i) => {
    const gone = missing[i];
    const csv = {};
    const xlsx = {};
    const set = (column, csvValue, xlsxCell) => {
      if (gone.has(column)) return;
      csv[column] = csvValue;
      xlsx[column] = xlsxCell;
    };

    const style = rnd.weighted([['dd.mm.yyyy', 55], ['dd/mm/yyyy', 15], ['yyyy-mm-dd', 15], ['d Ay yyyy', 15]]);
    if (!gone.has('Tarih')) stats.dateFormats[style]++;
    const dateText = formatDate(r, style);
    set('Tarih', dateText, style === 'dd.mm.yyyy' ? { n: excelSerial(r), s: 'date' } : { t: dateText });

    for (const column of TEXT_COLUMNS) {
      let value = r[column];
      if (column === 'İl' && CITY_VARIANTS[value]) {
        value = rnd.weighted(CITY_VARIANTS[value]);
        if (!gone.has(column)) stats.cityVariants[value] = (stats.cityVariants[value] ?? 0) + 1;
      }
      if (rnd.next() < 0.02) {
        value = addWhitespace(rnd, value);
        if (!gone.has(column)) stats.whitespaceCells++;
      }
      set(column, value, { t: value });
    }

    set('Adet', trNumber(r.Adet, 0), { n: r.Adet, s: 'int' });
    set('Birim Fiyat', trNumber(r['Birim Fiyat'], 2), { n: r['Birim Fiyat'], s: 'money' });
    set('Ciro (TL)', trNumber(r['Ciro (TL)'], 2), { n: r['Ciro (TL)'], s: 'money' });
    set('Hedef (TL)', trNumber(r['Hedef (TL)'], 0), { n: r['Hedef (TL)'], s: 'int' });
    const real = trDecimal(r['Gerçekleşme %']);
    set('Gerçekleşme %', rnd.weighted([[`%${real}`, 70], [`% ${real}`, 15], [`${real}%`, 15]]), { n: Number((r['Gerçekleşme %'] / 100).toFixed(4)), s: 'pct' });
    const disc = trDecimal(r['İndirim %']);
    set('İndirim %', rnd.next() < 0.8 ? `%${disc}` : `${disc}%`, { n: Number((r['İndirim %'] / 100).toFixed(4)), s: 'pct' });
    set('Müşteri No', r['Müşteri No'], { t: r['Müşteri No'] });
    return { baseIndex: i, csv, xlsx };
  });
  return { rows, stats };
}

// 40 exact duplicate rows and one blank row are inserted into the dirty order.
function assembleDirtyOrder(rnd, rows) {
  const order = rows.map((row) => ({ ...row, kind: 'data' }));
  const sources = rnd.sample(rows.length, 40).sort((a, b) => b - a);
  for (const src of sources) {
    const at = Math.min(order.length, src + 1 + rnd.int(0, 300));
    order.splice(at, 0, { ...rows[src], kind: 'duplicate' });
  }
  order.splice(rnd.int(100, order.length - 100), 0, { kind: 'blank' });
  return order;
}

// ---------- 3. Writers ----------

function csvField(value, delimiter) {
  const s = value == null ? '' : String(value);
  return /["\r\n]/.test(s) || s.includes(delimiter) ? `"${s.replaceAll('"', '""')}"` : s;
}

function toCsv(header, rows, delimiter, { bom = false } = {}) {
  const lines = [header, ...rows].map((cells) => cells.map((c) => csvField(c, delimiter)).join(delimiter));
  return (bom ? '﻿' : '') + lines.join('\r\n') + '\r\n';
}

function dirtyCsv(order) {
  const rows = order.map((row) => (row.kind === 'blank' ? COLUMNS.map(() => '') : COLUMNS.map((c) => row.csv[c] ?? '')));
  return toCsv(COLUMNS, rows, ';');
}

function cleanCsv(records, missing) {
  const rows = records.map((r, i) => CLEAN_COLUMNS.map((column) => {
    if (missing[i].has(column)) return '';
    if (column === 'Tarih') return `${r.year}-${pad2(r.month + 1)}-${pad2(r.day)}`;
    return r[column];
  }));
  return toCsv(CLEAN_COLUMNS, rows, ',', { bom: true });
}

function excelSerial(r) {
  // 1900 date system; valid for dates after 1900-03-01.
  return (Date.UTC(r.year, r.month, r.day) - Date.UTC(1899, 11, 30)) / 86400000;
}

// --- Minimal XLSX (Office Open XML) writer ---

const xmlEscape = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const STYLE = { date: 1, money: 2, pct: 3, bold: 4, int: 5 };

function colName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function cellXml(ref, cell) {
  if (!cell) return '';
  const s = cell.s ? ` s="${STYLE[cell.s]}"` : '';
  if ('n' in cell) return `<c r="${ref}"${s}><v>${cell.n}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(cell.t)}</t></is></c>`;
}

function sheetXml(rows, colWidths, merges = []) {
  const cols = colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const body = rows
    .map((cells, r) => {
      const inner = cells.map((cell, c) => cellXml(`${colName(c)}${r + 1}`, cell)).join('');
      return `<row r="${r + 1}">${inner}</row>`;
    })
    .join('');
  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData>${mergeXml}</worksheet>`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function workbookFiles(sheets) {
  const ns = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return [
    ['[Content_Types].xml', `${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><workbookPr/><sheets>${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES_XML],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s.widths, s.merges)]),
  ];
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Deterministic ZIP (fixed timestamp 1980-01-01, deflate).
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(33, 12); // date: 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(33, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function buildXlsx(order, records) {
  const sales = [
    [{ t: 'Satış Raporu (sentetik örnek veri)', s: 'bold' }],
    [{ t: 'Dönem: Haziran 2025 – Kasım 2026 · Bu dosyadaki tüm kişi, müşteri ve tutarlar kurgusaldır.' }],
    COLUMNS.map((c) => ({ t: c })),
    ...order.map((row) => (row.kind === 'blank' ? [] : COLUMNS.map((c) => row.xlsx[c]))),
  ];

  // Second sheet: monthly totals by region (from the clean records).
  const totals = new Map();
  for (const r of records) {
    const key = `${r.year}-${r.month}|${r['Bölge']}`;
    const t = totals.get(key) ?? { r, target: 0, revenue: 0 };
    t.target += r['Hedef (TL)'];
    t.revenue += r['Ciro (TL)'];
    totals.set(key, t);
  }
  // Sorted by month, then region. Each month cell is merged down over its
  // regions (as in a typical hand-made report), so only the first row has it.
  const ordered = [...totals.values()].sort(
    (a, b) => a.r.year - b.r.year || a.r.month - b.r.month || a.r['Bölge'].localeCompare(b.r['Bölge'], 'tr'),
  );
  const targets = [['Ay', 'Bölge', 'Hedef (TL)', 'Gerçekleşen Ciro (TL)'].map((t) => ({ t }))];
  const targetMerges = [];
  let groupStart = null;
  ordered.forEach(({ r, target, revenue }, i) => {
    const first = i === 0 || ordered[i - 1].r.year !== r.year || ordered[i - 1].r.month !== r.month;
    if (first) groupStart = targets.length + 1; // 1-based Excel row
    targets.push([
      first ? { n: excelSerial({ year: r.year, month: r.month, day: 1 }), s: 'date' } : null,
      { t: r['Bölge'] },
      { n: round2(target), s: 'money' },
      { n: round2(revenue), s: 'money' },
    ]);
    const last = i === ordered.length - 1 || ordered[i + 1].r.year !== r.year || ordered[i + 1].r.month !== r.month;
    if (last && targets.length > groupStart) targetMerges.push(`A${groupStart}:A${targets.length}`);
  });

  return zip(workbookFiles([
    { name: 'Satışlar', rows: sales, widths: [12, 12, 12, 18, 18, 15, 10, 8, 12, 14, 14, 13, 10, 11, 15], merges: ['A1:O1', 'A2:O2'] },
    { name: 'Hedefler', rows: targets, widths: [12, 14, 16, 20], merges: targetMerges },
  ]));
}

// ---------- 4. Main ----------

export function generate(seed = SEED) {
  const rnd = createRandom(seed);
  const records = buildBaseRecords(rnd);
  const outliers = injectOutliers(rnd, records);
  const { missing, byColumn } = chooseMissingCells(rnd, records);
  const { rows, stats } = buildDirtyRows(rnd, records, missing);
  const order = assembleDirtyOrder(rnd, rows);

  // Data row numbers (1 = first row after the header) in the dirty CSV.
  const dirtyRowOf = new Map();
  const duplicateRows = [];
  let blankRow = null;
  order.forEach((row, i) => {
    if (row.kind === 'data') dirtyRowOf.set(row.baseIndex, i + 1);
    else if (row.kind === 'duplicate') duplicateRows.push(i + 1);
    else blankRow = i + 1;
  });

  const totalMissing = Object.values(byColumn).reduce((s, n) => s + n, 0);
  const manifest = {
    note: 'Sentetik veri. tools/generate-sample.mjs ile üretildi; elle düzenlemeyin.',
    seed,
    period: { from: '2025-06-01', to: '2026-11-30', months: MONTHS },
    rows: {
      base: records.length,
      dirtyData: order.length,
      clean: records.length,
      dirtyRowNumbering: 'Başlıktan sonraki ilk satır = 1. XLSX ilk sayfada bu numaraya 3 eklenir (2 rapor başlığı + başlık satırı).',
    },
    columns: { dirty: COLUMNS, clean: CLEAN_COLUMNS },
    issues: {
      numberFormat: 'TR (1.234,50); ayraç ";"',
      dateFormats: stats.dateFormats,
      missingCells: { total: totalMissing, ratio: round2((totalMissing / (records.length * CLEAN_COLUMNS.length)) * 100) / 100, byColumn },
      duplicateRows,
      blankRow,
      cityVariants: stats.cityVariants,
      whitespaceCells: stats.whitespaceCells,
      outliers: outliers.map((o) => ({ dirtyRow: dirtyRowOf.get(o.baseIndex), cleanRow: o.baseIndex + 1, column: o.column, from: o.from, to: o.to })),
      emptyColumn: EMPTY_COLUMN,
      customerIdsWithLeadingZero: records.filter((r) => r['Müşteri No'].startsWith('0')).length,
    },
    cleanFile: 'ISO tarih, nokta ondalık, ayraç ",", UTF-8 BOM. Mükerrer ve boş satır, boş kolon kaldırıldı; yazım ve boşluklar düzeltildi. Aykırı değerler bilerek bırakıldı (silinmez, işaretlenir). Boş hücreler boş kaldı (uydurulmaz).',
  };

  return {
    dirtyCsv: dirtyCsv(order),
    cleanCsv: cleanCsv(records, missing),
    xlsx: buildXlsx(order, records),
    manifest,
  };
}

export const OUTPUT_FILES = {
  dirtyCsv: 'satis_ornek.csv',
  cleanCsv: 'satis_ornek_temiz.csv',
  xlsx: 'satis_ornek.xlsx',
  manifest: 'satis_ornek_kirlilik.json',
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outDir = fileURLToPath(new URL('../sample-data/', import.meta.url));
  mkdirSync(outDir, { recursive: true });
  const out = generate();
  writeFileSync(join(outDir, OUTPUT_FILES.dirtyCsv), out.dirtyCsv);
  writeFileSync(join(outDir, OUTPUT_FILES.cleanCsv), out.cleanCsv);
  writeFileSync(join(outDir, OUTPUT_FILES.xlsx), out.xlsx);
  writeFileSync(join(outDir, OUTPUT_FILES.manifest), JSON.stringify(out.manifest, null, 2) + '\n');
  console.log(`sample-data/ yazıldı: ${out.manifest.rows.dirtyData} kirli satır, ${out.manifest.rows.clean} temiz satır.`);
}
