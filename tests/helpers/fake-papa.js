// Minimal stand-in for PapaParse's parse(string, { delimiter, chunk, complete })
// built on the app's own quote-aware splitter, so parseFile can be tested in
// Node without the CDN. Delivers rows in two chunks to exercise progress.
import { splitDelimited } from '../../js/io/encoding.js';

export const fakePapa = {
  parse(text, config) {
    const rows = splitDelimited(text, config.delimiter);
    // PapaParse yields a final [''] row when the text ends with a newline.
    if (text.endsWith('\n')) rows.push(['']);
    const half = Math.ceil(rows.length / 2);
    config.chunk({ data: rows.slice(0, half), errors: [], meta: { cursor: Math.floor(text.length / 2) } });
    config.chunk({ data: rows.slice(half), errors: [], meta: { cursor: text.length } });
    config.complete();
  },
};
