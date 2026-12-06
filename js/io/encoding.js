// Text decoding and delimited-text sniffing. Pure module (browser, worker, Node).
//   decodeBytes      UTF-8 first; Windows-1254 when U+FFFD appears (CLAUDE.md §4)
//   detectLineEnding CRLF / LF / CR / mixed
//   detectDelimiter  ; , tab | — quote-aware, judged by field-count consistency
//   splitDelimited   small quote-aware splitter used for sniffing and tests

const REPLACEMENT = '�';

export const ENCODING_LABELS = Object.freeze({
  'utf-8': 'UTF-8',
  'utf-8-bom': 'UTF-8 (BOM)',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  'windows-1254': 'Windows-1254 (Türkçe)',
});

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  throw new TypeError('decodeBytes expects bytes');
}

function countChar(text, ch) {
  let n = 0;
  for (let i = text.indexOf(ch); i !== -1; i = text.indexOf(ch, i + 1)) n++;
  return n;
}

// Returns { text, encoding, label, fallback, replacements }.
// fallback is true when UTF-8 produced U+FFFD and the file was re-read as Windows-1254.
export function decodeBytes(input) {
  const bytes = toBytes(input);
  const result = (text, encoding, extra = {}) => ({
    text,
    encoding,
    label: ENCODING_LABELS[encoding],
    fallback: false,
    replacements: 0,
    ...extra,
  });

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return result(new TextDecoder('utf-8').decode(bytes.subarray(3)), 'utf-8-bom');
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return result(new TextDecoder('utf-16le').decode(bytes.subarray(2)), 'utf-16le');
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return result(new TextDecoder('utf-16be').decode(bytes.subarray(2)), 'utf-16be');
  }

  const utf8 = new TextDecoder('utf-8').decode(bytes);
  const bad = countChar(utf8, REPLACEMENT);
  if (bad === 0) return result(utf8, 'utf-8');

  // Invalid UTF-8: Turkish Excel on Windows saves CSV as Windows-1254.
  const legacy = new TextDecoder('windows-1254').decode(bytes);
  return result(legacy, 'windows-1254', { fallback: true, replacements: bad });
}

export function detectLineEnding(text) {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) {
        crlf++;
        i++;
      } else cr++;
    } else if (c === 10) lf++;
  }
  const kinds = [crlf && 'crlf', lf && 'lf', cr && 'cr'].filter(Boolean);
  const kind = kinds.length === 0 ? 'none' : kinds.length > 1 ? 'mixed' : kinds[0];
  return { kind, label: LINE_ENDING_LABELS[kind], counts: { crlf, lf, cr } };
}

export const LINE_ENDING_LABELS = Object.freeze({
  crlf: 'CRLF (Windows)',
  lf: 'LF (macOS/Linux)',
  cr: 'CR (eski Mac)',
  mixed: 'Karışık',
  none: 'Tek satır',
});

// Normalise every line break to \n (also inside quoted cells), so the parser
// sees one kind of line ending.
export function normalizeLineEndings(text) {
  return text.replace(/\r\n?/g, '\n');
}

// Quote-aware split of delimited text into rows of strings (RFC 4180 style:
// "" inside a quoted field is a literal quote). Expects \n line endings.
export function splitDelimited(text, delimiter, { maxRows = Infinity } = {}) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;

  while (i < n && rows.length < maxRows) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else {
      field += ch;
      i++;
    }
  }
  if (rows.length < maxRows && (field !== '' || row.length > 0)) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export const DELIMITERS = Object.freeze([
  { char: ';', label: 'Noktalı virgül (;)' },
  { char: ',', label: 'Virgül (,)' },
  { char: '\t', label: 'Sekme (Tab)' },
  { char: '|', label: 'Dikey çizgi (|)' },
]);

export function delimiterLabel(char) {
  return DELIMITERS.find((d) => d.char === char)?.label ?? 'Yok (tek kolon)';
}

function mode(values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = null;
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount || (c === bestCount && v > best)) {
      best = v;
      bestCount = c;
    }
  }
  return { value: best, count: bestCount };
}

// Picks the delimiter whose rows have the most consistent field count (> 1).
// Delimiters inside quotes do not count. Returns
// { delimiter, label, confidence (0..1), fields, scores }.
// delimiter is null when no candidate splits the text into columns.
export function detectDelimiter(text, { sampleSize = 64 * 1024, maxRows = 200, prefer = null } = {}) {
  let sample = normalizeLineEndings(text.slice(0, sampleSize));
  // Drop the last (probably cut) line unless the whole text fits in the sample.
  if (text.length > sampleSize && sample.includes('\n')) sample = sample.slice(0, sample.lastIndexOf('\n'));

  const scores = DELIMITERS.map(({ char }) => {
    const rows = splitDelimited(sample, char, { maxRows }).filter((r) => !(r.length === 1 && r[0].trim() === ''));
    if (rows.length === 0) return { char, fields: 1, consistency: 0, score: 0 };
    const counts = rows.map((r) => r.length);
    const { value: fields, count } = mode(counts);
    const consistency = count / rows.length;
    // The first row (usually the header) rarely contains decimal commas, so a
    // delimiter that splits it differently from the body is likely wrong.
    const firstMatches = counts[0] === fields;
    // More columns is a weak tie-breaker; consistency dominates.
    const score = fields > 1 ? consistency * 100 + (firstMatches ? 10 : 0) + Math.min(fields, 50) / 10 : 0;
    return { char, fields, consistency, score };
  });

  if (prefer) {
    const p = scores.find((s) => s.char === prefer);
    if (p && p.fields > 1 && p.consistency >= 0.9) p.score += 5;
  }

  const best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.score === 0) {
    return { delimiter: null, label: delimiterLabel(null), confidence: 0, fields: 1, scores };
  }
  return { delimiter: best.char, label: delimiterLabel(best.char), confidence: best.consistency, fields: best.fields, scores };
}
