// Global filter bar: date presets (anchored to the data's last date), up to 3
// dimension filters with search, "Tümü / Hiçbiri" and check boxes, and the
// active filter chips (one tap removes a chip). State lives in
// store.dashboard.filters; this module only draws it and reports changes.
import { el } from './dom.js?v=11.1';
import {
  DATE_PRESETS, MAX_DIM_FILTERS, presetRange, setDatePreset, setDimValues, addDim, removeDim,
  activeChips, removeChip, clearAll, dimOptions,
} from '../templates/filters.js?v=11.1';
import { formatCount } from '../locale/numbers.js?v=11.1';
import { foldTR } from '../locale/text.js?v=11.1';

let seq = 0;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const fold = (s) => foldTR(s).replace(/ı/g, 'i');

// onChange(nextFilters) is called for every change.
export function createFilterBar({ onChange }) {
  const id = `fb${++seq}`;
  const root = el('div', { class: 'fbar', role: 'region', 'aria-label': 'Filtreler' });
  let state = null; // { table, filters, timeColumn, extent, columns }
  const open = new Set(); // dimension columns with an open list
  const queries = new Map(); // column -> search text
  const options = new Map(); // column -> [{ value, count }] (from the unfiltered table)

  function outside(e) {
    if (!root.contains(e.target)) {
      for (const d of root.querySelectorAll('details[open]')) d.open = false;
    }
  }
  document.addEventListener('pointerdown', outside, true);

  const change = (next) => onChange(next);

  function dateGroup() {
    const { filters, extent, timeColumn } = state;
    if (!timeColumn || !extent) return null;
    const preset = filters.date?.preset ?? 'all';
    const select = el('select', { id: `${id}-date`, onchange: (e) => change(setDatePreset(filters, e.target.value, { from: iso(extent.min), to: iso(extent.max) })) },
      DATE_PRESETS.map((p) => {
        const r = presetRange(p.id, extent, { from: iso(extent.min), to: iso(extent.max) });
        const text = p.id === 'all' || p.id === 'custom' || !r ? p.label : r.label;
        return el('option', { value: p.id, selected: p.id === preset, text });
      }));
    const parts = [el('label', { for: `${id}-date`, text: foldTR(timeColumn) === 'tarih' ? 'Tarih' : `Tarih (${timeColumn})` }), select];
    if (preset === 'custom') {
      const from = filters.date.from ?? iso(extent.min);
      const to = filters.date.to ?? iso(extent.max);
      const set = (key) => (e) => {
        const v = e.target.value;
        if (!v) return;
        change(setDatePreset(filters, 'custom', { from: key === 'from' ? v : from, to: key === 'to' ? v : to }));
      };
      parts.push(el('div', { class: 'fdates' }, [
        el('input', { type: 'date', id: `${id}-from`, value: from, min: iso(extent.min), max: iso(extent.max), 'aria-label': 'Başlangıç tarihi', onchange: set('from') }),
        el('span', { 'aria-hidden': 'true', text: '–' }),
        el('input', { type: 'date', id: `${id}-to`, value: to, min: iso(extent.min), max: iso(extent.max), 'aria-label': 'Bitiş tarihi', onchange: set('to') }),
      ]));
    }
    return el('div', { class: 'fgroup fgroup-date' }, parts);
  }

  function dimGroup(dim, index) {
    const { filters, table } = state;
    const col = dim.column;
    if (!options.has(col)) options.set(col, dimOptions(table, col));
    const all = options.get(col);
    const selected = dim.values === null ? null : new Set(dim.values);
    const isOn = (v) => selected === null || selected.has(v);
    const count = selected === null ? all.length : selected.size;
    const summaryText = selected === null ? 'Tümü' : count === 0 ? 'Hiçbiri' : count === 1 ? [...selected][0] : `${formatCount(count)} seçili`;
    const gid = `${id}-d${index}`;

    const setValues = (values) => {
      // Every value checked means "all": stored as null so new values are included.
      const next = values.size === all.length && all.every((o) => values.has(o.value)) ? null : [...values];
      change(setDimValues(filters, col, next));
    };
    const toggle = (value, on) => {
      const cur = new Set(selected === null ? all.map((o) => o.value) : selected);
      if (on) cur.add(value);
      else cur.delete(value);
      setValues(cur);
    };

    const q = queries.get(col) ?? '';
    const list = el('ul', { class: 'fopts', id: `${gid}-list` });
    const fillList = () => {
      const fq = fold(q);
      const shown = all.filter((o) => !fq || fold(o.value).includes(fq));
      list.replaceChildren(...(shown.length ? shown.map((o, i) => {
        const cid = `${gid}-o${i}`;
        return el('li', {}, [el('label', { class: 'check', for: cid }, [
          el('input', { type: 'checkbox', id: cid, checked: isOn(o.value), 'data-value': o.value, onchange: (e) => toggle(o.value, e.target.checked) }),
          el('span', { class: 'fopt-label', text: o.value }),
          el('span', { class: 'fopt-count', text: formatCount(o.count) }),
        ])]);
      }) : [el('li', { class: 'muted', text: 'Eşleşen değer yok.' })]));
    };
    fillList();

    const search = el('input', { type: 'search', id: `${gid}-q`, value: q, placeholder: 'Ara…', 'aria-label': `${col} değerlerinde ara`, 'aria-controls': `${gid}-list` });
    search.addEventListener('input', () => {
      queries.set(col, search.value);
      // Redraw only the list so the search box keeps focus.
      const fq = fold(search.value);
      for (const li of list.children) {
        const v = li.querySelector('input')?.dataset.value;
        if (v !== undefined) li.hidden = Boolean(fq) && !fold(v).includes(fq);
      }
    });

    const details = el('details', { class: 'fdrop', id: `${gid}-drop`, open: open.has(col) }, [
      el('summary', { 'aria-label': `${col} filtresi: ${summaryText}` }, [el('span', { class: 'fsum-text', text: summaryText }), el('span', { class: 'fcaret', 'aria-hidden': 'true', text: '▾' })]),
      el('div', { class: 'fpanel' }, [
        search,
        el('div', { class: 'fpanel-btns' }, [
          el('button', { type: 'button', class: 'btn', id: `${gid}-all`, text: 'Tümü', onclick: () => change(setDimValues(filters, col, null)) }),
          el('button', { type: 'button', class: 'btn', id: `${gid}-none`, text: 'Hiçbiri', onclick: () => change(setDimValues(filters, col, [])) }),
        ]),
        list,
        el('button', { type: 'button', class: 'btn btn-link fremove', id: `${gid}-rm`, text: 'Bu filtreyi çubuktan kaldır', onclick: () => {
          open.delete(col);
          change(removeDim(filters, col));
        } }),
      ]),
    ]);
    details.addEventListener('toggle', () => {
      if (details.open) {
        open.add(col);
        // Keep the panel on screen: on a phone a filter at the right edge
        // would push its 300 px panel past the viewport.
        const panel = details.querySelector('.fpanel');
        panel.style.left = '';
        const room = document.documentElement.clientWidth - 8 - panel.getBoundingClientRect().right;
        if (room < 0) panel.style.left = `${Math.round(room)}px`;
        // One list open at a time.
        for (const d of root.querySelectorAll('details.fdrop[open]')) if (d !== details) d.open = false;
      } else open.delete(col);
    });
    details.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && details.open) {
        details.open = false;
        details.querySelector('summary').focus();
      }
    });
    return el('div', { class: `fgroup${selected !== null ? ' is-active' : ''}` }, [el('span', { class: 'flabel', id: `${gid}-label`, text: col }), details]);
  }

  function addGroup() {
    const { filters, columns } = state;
    const used = new Set((filters.dims ?? []).map((d) => d.column));
    const free = columns.filter((c) => !used.has(c));
    if ((filters.dims ?? []).length >= MAX_DIM_FILTERS || !free.length) return null;
    return el('div', { class: 'fgroup fgroup-add' }, [
      el('label', { for: `${id}-add`, text: 'Filtre ekle' }),
      el('select', { id: `${id}-add`, onchange: (e) => e.target.value && change(addDim(filters, e.target.value)) }, [
        el('option', { value: '', text: '+ Boyut seç' }),
        ...free.map((c) => el('option', { value: c, text: c })),
      ]),
    ]);
  }

  function chipsRow() {
    const { filters, extent } = state;
    const chips = activeChips(filters, { extent });
    if (!chips.length) return el('div', { class: 'chips is-empty' }, [el('span', { class: 'muted', text: 'Etkin filtre yok. Bir grafikte kategoriye dokunarak da süzebilirsin.' })]);
    return el('div', { class: 'chips', role: 'list', 'aria-label': 'Etkin filtreler' }, [
      ...chips.map((c) => el('span', { role: 'listitem', class: `chip chip-${c.kind}` }, [
        el('button', { type: 'button', class: 'chip-btn', id: `${id}-chip-${c.id.replace(/[^a-z0-9]/gi, '_')}`, title: c.title, 'aria-label': `${c.label} filtresini kaldır`, onclick: () => change(removeChip(filters, c.id)) }, [
          c.kind === 'cross' ? el('span', { class: 'chip-kind', text: 'Seçim' }) : null,
          el('span', { class: 'chip-text', text: c.label }),
          el('span', { class: 'chip-x', 'aria-hidden': 'true', text: '✕' }),
        ]),
      ])),
      chips.length > 1 ? el('button', { type: 'button', class: 'btn btn-link', id: `${id}-clear`, text: 'Tümünü temizle', onclick: () => change(clearAll(filters)) }) : null,
    ]);
  }

  function render(next) {
    if (next.table !== state?.table) {
      options.clear();
      queries.clear();
      open.clear();
    }
    state = next;
    const focusId = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : null;
    root.replaceChildren(
      el('div', { class: 'fbar-row' }, [dateGroup(), ...(state.filters.dims ?? []).map(dimGroup), addGroup()]),
      chipsRow(),
    );
    if (focusId) {
      const target = document.getElementById(focusId) ?? root.querySelector('.chips .chip-btn, .chips .btn') ?? root.querySelector('select, summary');
      target?.focus({ preventScroll: true });
    }
  }

  return {
    el: root,
    render,
    destroy: () => document.removeEventListener('pointerdown', outside, true),
  };
}
