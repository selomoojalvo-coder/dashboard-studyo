// Table widget: sorting (header buttons), search (tr-TR), paging and
// conditional formatting (data bars, threshold colours with ▲/▼ marks).
//   widget.fields: { x (group by, optional), y: [measures], columns (raw mode) }
//   widget.options.pageSize: 10 | 25 | 50
//   widget.options.conditional: [
//     { column: 'Ciro (TL)', type: 'bar' },
//     { column: 'Gerçekleşme %', type: 'threshold', below: 80, atLeast: 100 } ]
import { tableRows, searchRows, sortRows, paginate } from './aggregate.js?v=11.0';
import { fmtFull, formatFor } from './common.js?v=11.0';
import { formatCount, formatValue } from '../locale/numbers.js?v=11.0';
import { el } from '../ui/dom.js?v=11.0';

export const kind = 'html';

export function prepare(tbl, widget) {
  const t = tableRows(tbl, widget);
  const f = widget.fields ?? {};
  const measures = f.x ? [f.y].flat().filter(Boolean) : [];
  const formats = t.header.map((name, i) => {
    if (f.x) return i === 0 ? null : formatFor(tbl, widget, measures[i - 1] ?? null, { index: i - 1 });
    const col = tbl.columns.find((c) => c.name === name);
    if (!col || !['integer', 'decimal', 'currency', 'percent'].includes(col.type)) return null;
    return { format: col.type === 'currency' ? 'currency' : col.type === 'percent' ? 'percent' : 'number', currency: col.currency ?? 'TRY' };
  });
  const rules = new Map((widget.options?.conditional ?? []).map((r) => [t.header.indexOf(r.column), r]).filter(([i]) => i >= 0));
  // Data bars scale to the largest absolute value in the column.
  // (A loop, not Math.max(...): a spread of 250 000 values overflows the stack.)
  const maxAbs = new Map([...rules].filter(([, r]) => r.type === 'bar').map(([i]) => {
    let m = 0;
    for (const r of t.rows) { const v = Math.abs(r.cells[i]); if (Number.isFinite(v) && v > m) m = v; }
    return [i, m];
  }));
  return { ...t, formats, rules, maxAbs, pageSize: widget.options?.pageSize ?? 10, empty: !t.rows.length };
}

export function data(model) {
  return { header: model.header, rows: [...model.rows.map((r) => r.cells), ...(model.totals ? [model.totals] : [])], formats: model.formats };
}

export function summary(model) {
  const sortable = model.header.length;
  return `${formatCount(model.rows.length)} satır, ${formatCount(sortable)} kolon. Kolon başlıklarına basarak sıralanabilir, arama kutusuyla süzülebilir.`;
}

const state = new WeakMap(); // host -> { query, sort, dir, page, size }

function cellText(v, f) {
  if (v === null || v === undefined || v === '') return '–';
  if (f && typeof v === 'number') return fmtFull(v, f);
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  return String(v);
}

function cell(v, i, model, ctx) {
  const f = model.formats[i];
  const rule = model.rules.get(i);
  const text = cellText(v, f);
  const td = el('td', { class: f ? 'num' : '' });
  if (rule?.type === 'bar' && Number.isFinite(v)) {
    const pct = model.maxAbs.get(i) ? (Math.abs(v) / model.maxAbs.get(i)) * 100 : 0;
    td.classList.add('has-bar');
    td.append(el('span', { class: 'dbar', 'aria-hidden': 'true', style: `width:${pct.toFixed(1)}%;background:${v < 0 ? ctx.theme.dn : ctx.palette.cat[0]}` }), el('span', { class: 'dval', text }));
    return td;
  }
  if (rule?.type === 'threshold' && Number.isFinite(v)) {
    const low = Number.isFinite(rule.below) && v < rule.below;
    const high = Number.isFinite(rule.atLeast) && v >= rule.atLeast;
    if (low || high) {
      td.classList.add(low ? 'th-dn' : 'th-up');
      const why = low ? `${formatValue(rule.below, f ?? {})} altında` : `${formatValue(rule.atLeast, f ?? {})} ve üstü`;
      td.append(el('span', { class: 'th-mark', 'aria-hidden': 'true', text: low ? '▼ ' : '▲ ' }), el('span', { text }), el('span', { class: 'visually-hidden', text: ` (${why})` }));
      td.title = why;
      return td;
    }
  }
  td.textContent = text;
  return td;
}

export function render(host, model, ctx, widget) {
  const s = state.get(host) ?? { query: '', sort: null, dir: 'desc', page: 1, size: model.pageSize };
  state.set(host, s);
  const id = `t-${widget.id}`;

  const search = el('input', { type: 'search', placeholder: 'Tabloda ara…', value: s.query, 'aria-label': 'Tabloda ara', 'aria-controls': id });
  const size = el('select', { 'aria-label': 'Sayfa başına satır' }, [10, 25, 50].map((n) => el('option', { value: String(n), text: `${n} satır`, selected: n === s.size })));
  const info = el('p', { class: 'tinfo', role: 'status', 'aria-live': 'polite' });
  const prev = el('button', { class: 'btn', type: 'button', 'aria-label': 'Önceki sayfa', text: '‹' });
  const next = el('button', { class: 'btn', type: 'button', 'aria-label': 'Sonraki sayfa', text: '›' });
  const thead = el('thead');
  const tbody = el('tbody');
  const tfoot = el('tfoot');
  const tableEl = el('table', { id, class: 'wt' }, [el('caption', { class: 'visually-hidden', text: widget.title ?? 'Tablo' }), thead, tbody, tfoot]);

  function draw() {
    let rows = searchRows(model.rows, s.query);
    if (s.sort !== null) rows = sortRows(rows, s.sort, s.dir);
    const pg = paginate(rows, s.page, s.size);
    s.page = pg.page;
    thead.replaceChildren(el('tr', {}, model.header.map((h, i) => {
      const active = s.sort === i;
      const btn = el('button', { type: 'button', class: 'sort-btn', onclick: () => {
        if (s.sort === i) s.dir = s.dir === 'asc' ? 'desc' : 'asc';
        else {
          s.sort = i;
          s.dir = model.formats[i] ? 'desc' : 'asc';
        }
        s.page = 1;
        draw();
        thead.querySelectorAll('.sort-btn')[i]?.focus();
      } }, [el('span', { text: h }), el('span', { class: 'sort-ind', 'aria-hidden': 'true', text: active ? (s.dir === 'asc' ? '▲' : '▼') : '↕' })]);
      return el('th', { scope: 'col', class: model.formats[i] ? 'num' : '', 'aria-sort': active ? (s.dir === 'asc' ? 'ascending' : 'descending') : 'none' }, [btn]);
    })));
    tbody.replaceChildren(...(pg.rows.length
      ? pg.rows.map((r) => {
        const selected = ctx.selection !== null && ctx.selection !== undefined && r.label === ctx.selection;
        const cells = r.cells.map((v, i) => cell(v, i, model, ctx));
        // Grouped table on a dashboard: the row label filters the other widgets.
        if (ctx.select && widget.fields?.x && r.label !== 'Diğer') {
          const btn = el('button', { type: 'button', class: 'rowsel', 'aria-pressed': String(selected), title: selected ? 'Süzmeyi kaldır' : 'Diğer widget’ları bu satıra göre süz', text: cells[0].textContent, onclick: () => ctx.select(r.label) });
          cells[0].replaceChildren(btn);
        }
        return el('tr', { class: selected ? 'sel' : ctx.selection != null ? 'dim' : '' }, cells);
      })
      : [el('tr', {}, [el('td', { colspan: String(model.header.length), class: 'tempty', text: 'Aramaya uyan satır yok.' })])]));
    tfoot.replaceChildren(...(model.totals && !s.query ? [el('tr', { class: 'tot' }, model.totals.map((v, i) => el(i ? 'td' : 'th', { scope: i ? null : 'row', class: model.formats[i] ? 'num' : '', text: cellText(v, model.formats[i]) })))] : []));
    info.textContent = pg.total ? `${formatCount(pg.from)}–${formatCount(pg.to)} / ${formatCount(pg.total)} satır` : '0 satır';
    prev.disabled = pg.page <= 1;
    next.disabled = pg.page >= pg.pages;
  }

  search.addEventListener('input', () => {
    s.query = search.value;
    s.page = 1;
    draw();
  });
  size.addEventListener('change', () => {
    s.size = Number(size.value);
    s.page = 1;
    draw();
  });
  prev.addEventListener('click', () => {
    s.page--;
    draw();
  });
  next.addEventListener('click', () => {
    s.page++;
    draw();
  });

  draw();
  host.replaceChildren(el('div', { class: 'wtable-widget' }, [
    el('div', { class: 'ttools' }, [search, size]),
    el('div', { class: 'tw' }, [tableEl]),
    el('div', { class: 'tpager' }, [info, el('div', { class: 'tpager-btns' }, [prev, next])]),
  ]));
}
