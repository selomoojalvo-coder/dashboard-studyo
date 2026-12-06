// "Hesaplanan kolonlar" panel (step 8): suggestions with reasons (pick and
// add), the added columns (edit, delete with a warning about the widgets that
// use them) and the custom formula editor with error positions and a preview.
import { el } from './dom.js?v=11.1';
import { openSheet } from './sheet.js?v=11.1';
import { suggestDerived, GROUPS } from '../derive/suggest.js?v=11.1';
import { applyDerived, previewDerived, definitionError, usagesOf, dependents, nextDerivedId, parseEdges, KINDS, datePartSpec } from '../derive/apply.js?v=11.1';
import { validate, caretLine, FUNCTIONS } from '../derive/expression.js?v=11.1';
import { WINDOW_OPS, total } from '../charts/aggregate.js?v=11.1';
import { formatValue, formatCount, formatNumber } from '../locale/numbers.js?v=11.1';

let seq = 0;
const uid = (p) => `${p}-${++seq}`;

function describeDef(d) {
  switch (d.kind) {
    case 'datePart': return `${datePartSpec(d.part)?.label ?? d.part}: “${d.source}” kolonundan`;
    case 'bucket': return `“${d.source}” aralıkları: ${(parseEdges(d.edges) ?? []).map((v) => formatNumber(v)).join('; ')}`;
    case 'window': return `${WINDOW_OPS.find((o) => o.id === d.op)?.label ?? d.op}: “${d.base}”`;
    case 'formula': return `${d.level === 'group' ? 'Toplamlar üzerinden' : 'Satır bazında'}: ${d.expr}`;
    default: return '';
  }
}

const sampleText = (v, col) => {
  if (v === null || v === undefined || v === '') return '(boş)';
  if (typeof v === 'number') return formatValue(v, { format: col?.type === 'percent' ? 'percent' : col?.type === 'currency' ? 'currency' : 'number', currency: col?.currency ?? 'TRY' });
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  return String(v);
};

// opts: { clean, getDashboard(), commit(nextDerived, label, { drop: [names] }) }
export function openDerivedPanel({ clean, getDashboard, commit }) {
  const body = el('div', { class: 'dp' });
  const live = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  let editing = null; // id of the definition in the formula editor, or null
  let pendingDelete = null;

  const defs = () => getDashboard()?.derived ?? [];
  const working = () => applyDerived(clean, defs());

  function render() {
    const { table, results } = working();
    body.replaceChildren(live, suggestionsSection(table), addedSection(results), formulaSection(table));
  }

  // ---- Suggestions ----
  function suggestionsSection(table) {
    const list = suggestDerived(table, defs());
    const picked = new Set();
    const addBtn = el('button', { type: 'button', class: 'btn btn-primary', disabled: true, text: 'Seçilenleri ekle' });
    const groups = GROUPS.map((g) => {
      const items = list.filter((s) => s.group === g);
      if (!items.length) return null;
      return el('div', { class: 'dp-group' }, [
        el('p', { class: 'we-group-title', text: g }),
        ...items.map((s) => {
          const id = uid('ds');
          const c = el('input', { type: 'checkbox', id });
          c.addEventListener('change', () => {
            if (c.checked) picked.add(s);
            else picked.delete(s);
            addBtn.disabled = !picked.size;
            addBtn.textContent = picked.size ? `Seçilenleri ekle (${picked.size})` : 'Seçilenleri ekle';
          });
          return el('label', { class: 'dp-sug', for: id }, [
            c,
            el('span', { class: 'dp-sug-text' }, [
              el('strong', { text: s.def.name }),
              el('span', { class: 'dp-why', text: s.reason }),
              el('span', { class: 'dp-calc', text: `Hesap: ${s.calc}` }),
            ]),
          ]);
        }),
      ]);
    }).filter(Boolean);
    addBtn.addEventListener('click', () => {
      let next = [...defs()];
      const chosen = list.filter((s) => picked.has(s));
      for (const s of chosen) next.push({ ...s.def, id: nextDerivedId(next) });
      commit(next, chosen.length === 1 ? `“${chosen[0].def.name}” eklendi` : `${chosen.length} hesaplanan kolon eklendi`);
      live.textContent = `${formatCount(chosen.length)} kolon eklendi.`;
      render();
    });
    return el('section', { class: 'dp-section' }, [
      el('h3', { text: 'Önerilenler' }),
      el('p', { class: 'hint', text: 'Verindeki kolon tiplerine göre önerildi. Eklediğin kolonlar grafiklerde ve filtrelerde normal kolon gibi seçilebilir (ƒ işaretiyle).' }),
      ...(groups.length ? groups : [el('p', { class: 'hint', text: 'Şu an yeni öneri yok.' })]),
      groups.length ? el('div', { class: 'row-actions' }, [addBtn]) : null,
    ]);
  }

  // ---- Added columns ----
  function addedSection(results) {
    const list = defs();
    if (!list.length) return el('section', { class: 'dp-section' }, [el('h3', { text: 'Eklenenler' }), el('p', { class: 'hint', text: 'Henüz hesaplanan kolon yok.' })]);
    return el('section', { class: 'dp-section' }, [
      el('h3', { text: `Eklenenler (${formatCount(list.length)})` }),
      el('ul', { class: 'dp-list' }, list.map((d) => {
        const r = results.find((x) => x.id === d.id);
        const notes = [];
        if (r && !r.ok) notes.push(el('p', { class: 'warn-inline', text: `Hesaplanamadı: ${r.error}` }));
        if (r?.ok && r.stats.divZero) notes.push(el('p', { class: 'dp-note', text: `Sıfıra bölme nedeniyle ${formatCount(r.stats.divZero)} satır boş.` }));
        else if (r?.ok && r.stats.empty && d.kind !== 'window' && d.level !== 'group') notes.push(el('p', { class: 'dp-note', text: `${formatCount(r.stats.empty)} satır boş (kaynak değer eksik).` }));
        const actions = [];
        if (pendingDelete === d.id) {
          const use = usagesOf(getDashboard(), d.name);
          const deps = dependents(list, d.name);
          const parts = [];
          if (use.widgets.length) parts.push(`${formatCount(use.widgets.length)} widget silinecek: ${use.widgets.map((w) => `“${w.title ?? w.id}”`).join(', ')}`);
          if (use.filters) parts.push('filtresi kaldırılacak');
          if (deps.length) parts.push(`buna dayanan kolonlar da silinecek: ${deps.map((x) => `“${x.name}”`).join(', ')}`);
          actions.push(el('div', { class: 'warn-box', role: 'alert' }, [
            el('p', { text: parts.length ? `“${d.name}” silinirse ${parts.join('; ')}.` : `“${d.name}” silinsin mi?` }),
            el('div', { class: 'row-actions' }, [
              el('button', { type: 'button', class: 'btn btn-primary', text: 'Sil', onclick: () => remove(d) }),
              el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { pendingDelete = null; render(); } }),
            ]),
          ]));
        } else {
          if (d.kind === 'formula' || d.kind === 'bucket') actions.push(el('button', { type: 'button', class: 'btn', text: 'Düzenle', 'aria-label': `${d.name} düzenle`, onclick: () => { editing = d.id; render(); body.querySelector('.dp-formula input')?.focus(); } }));
          actions.push(el('button', { type: 'button', class: 'btn', text: 'Sil', 'aria-label': `${d.name} sil`, onclick: () => { pendingDelete = d.id; render(); } }));
        }
        return el('li', { class: 'dp-item' }, [
          el('div', { class: 'dp-item-head' }, [
            el('span', { class: 'fx', 'aria-hidden': 'true', text: 'ƒ' }),
            el('strong', { text: d.name }),
            el('span', { class: 'pill', text: KINDS[d.kind] ?? d.kind }),
          ]),
          el('p', { class: 'dp-calc', text: describeDef(d) }),
          ...notes,
          el('div', { class: 'row-actions' }, actions),
        ]);
      })),
    ]);
  }

  function remove(d) {
    const list = defs();
    // Cascade: definitions built on this one go too.
    const gone = new Set([d.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const x of list) {
        if (gone.has(x.id)) continue;
        if ([...gone].some((id) => dependents([x], list.find((y) => y.id === id).name).length)) {
          gone.add(x.id);
          grew = true;
        }
      }
    }
    const names = list.filter((x) => gone.has(x.id)).map((x) => x.name);
    pendingDelete = null;
    if (editing && gone.has(editing)) editing = null;
    commit(list.filter((x) => !gone.has(x.id)), `“${d.name}” silindi`, { drop: names });
    live.textContent = `${d.name} silindi.`;
    render();
  }

  // ---- Custom formula / editing ----
  function formulaSection(table) {
    const list = defs();
    const current = editing ? list.find((d) => d.id === editing) : null;
    // Columns before the edited definition (a column cannot use itself or later ones).
    const before = current ? applyDerived(clean, list.slice(0, list.indexOf(current))).table : table;
    const isBucket = current?.kind === 'bucket';
    const nameIn = el('input', { type: 'text', id: uid('dn'), value: current?.name ?? '', maxlength: 60, placeholder: 'ör. Gerçekleşme %' });
    const exprIn = el('textarea', { id: uid('de'), rows: 3, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', class: 'dp-expr', placeholder: isBucket ? '0; 1.000; 5.000' : '[Ciro] / [Hedef] * 100' });
    exprIn.value = isBucket ? (parseEdges(current.edges) ?? []).map((v) => formatNumber(v)).join('; ') : current?.expr ?? '';
    let level = current?.level === 'group' ? 'group' : 'row';
    let format = current?.format ?? '';
    const errBox = el('pre', { class: 'dp-error', role: 'alert', hidden: true });
    const prev = el('div', { class: 'dp-preview', 'aria-live': 'polite' });
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary', text: current ? 'Kaydet' : 'Kolonu ekle' });

    const levelBox = isBucket ? null : el('fieldset', { class: 'dp-level' }, [
      el('legend', { text: 'Nasıl hesaplansın?' }),
      ...[['row', 'Satır bazında', 'Her satır için ayrı hesaplanır; filtre ve kırılım olarak da kullanılabilir.'], ['group', 'Toplamlar üzerinden', 'Grafikte her grubun toplamları üzerinden hesaplanır (Σ Ciro / Σ Hedef). Oranlar için doğru yol.']].map(([v, label, hint]) => {
        const id = uid('dl');
        const r = el('input', { type: 'radio', name: `dl-${seq}`, id, value: v, checked: level === v });
        r.addEventListener('change', () => { level = v; check(); });
        return el('label', { class: 'check dp-radio', for: id }, [r, el('span', {}, [el('strong', { text: label }), el('span', { class: 'dp-why', text: hint })])]);
      }),
    ]);
    const fmtSel = isBucket ? null : el('select', { id: uid('df') }, [['', 'Otomatik'], ['number', 'Sayı'], ['percent', 'Yüzde'], ['currency', 'Para']].map(([v, l]) => el('option', { value: v, text: l, selected: v === format })));
    fmtSel?.addEventListener('change', () => { format = fmtSel.value; check(); });

    const draft = () => {
      const base = { id: current?.id ?? '__new__', name: nameIn.value.trim() };
      if (isBucket) return { ...current, ...base, edges: parseEdges(exprIn.value) ?? exprIn.value };
      return { ...base, kind: 'formula', expr: exprIn.value, level, ...(format ? { format } : {}) };
    };

    function check() {
      const d = draft();
      errBox.hidden = true;
      prev.replaceChildren();
      saveBtn.disabled = true;
      if (!exprIn.value.trim()) return;
      if (!isBucket) {
        const err = validate(exprIn.value, before.columns, { level });
        if (err) {
          errBox.textContent = `${err.display}\n${caretLine(exprIn.value, err)}`;
          errBox.hidden = false;
          return;
        }
      }
      const nameErr = d.name ? definitionError(d, before.columns) : null;
      const p = previewDerived(before, { ...d, name: d.name || 'Önizleme' });
      if (!p.ok) {
        errBox.textContent = p.error;
        errBox.hidden = false;
        return;
      }
      if (p.sample) {
        prev.append(el('p', { class: 'we-label', text: 'İlk 5 satır' }), el('ol', { class: 'dp-sample' }, p.sample.map((v) => el('li', { text: sampleText(v, p.column) }))));
        if (p.stats.divZero) prev.append(el('p', { class: 'dp-note', text: `Sıfıra bölme: ${formatCount(p.stats.divZero)} satır boş kalır (hata verilmez).` }));
      } else {
        const t = { ...before, columns: [...before.columns, p.column], rows: before.rows };
        const v = total(t, p.column.name);
        prev.append(el('p', { class: 'dp-note', text: `Tüm veride: ${sampleText(v, p.column)}. Grafikte her grup için ayrı hesaplanır.` }));
      }
      if (nameErr) {
        errBox.textContent = nameErr;
        errBox.hidden = false;
        return;
      }
      saveBtn.disabled = !d.name;
    }
    nameIn.addEventListener('input', check);
    exprIn.addEventListener('input', check);

    // Tap a column or function to insert it at the cursor.
    const insert = (text, caretBack = 0) => {
      const s = exprIn.selectionStart ?? exprIn.value.length;
      const e = exprIn.selectionEnd ?? s;
      exprIn.value = exprIn.value.slice(0, s) + text + exprIn.value.slice(e);
      const pos = s + text.length - caretBack;
      exprIn.focus();
      exprIn.setSelectionRange(pos, pos);
      check();
    };
    const cols = before.columns.filter((c) => c.role !== 'ignore' && !c.aggregate);
    const helpers = isBucket ? null : el('details', { class: 'dp-help' }, [
      el('summary', { text: 'Kolonlar ve fonksiyonlar' }),
      el('p', { class: 'hint', text: 'Dokununca formüle eklenir. Argümanları noktalı virgülle ayır; ondalık için virgül kullan (12,5).' }),
      el('div', { class: 'we-chips' }, cols.map((c) => el('button', { type: 'button', class: 'btn dp-token', text: `[${c.name}]`, onclick: () => insert(`[${c.name.replace(/]/g, ']]')}]`) }))),
      el('div', { class: 'we-chips' }, FUNCTIONS.map((f) => el('button', { type: 'button', class: 'btn dp-token', text: `${f.name}( )`, onclick: () => insert(`${f.name}()`, 1) }))),
      el('p', { class: 'dp-calc', text: 'İşlemler: + − * / ^ (üs), & (metin birleştir), = <> < > <= >=. Örnek: EĞER([Adet] > 10; "Toplu"; "Tekil")' }),
    ]);

    saveBtn.addEventListener('click', () => {
      check();
      if (saveBtn.disabled) return;
      const d = draft();
      let next = [...list];
      if (current) {
        const renamed = current.name !== d.name;
        if (renamed && (usagesOf(getDashboard(), current.name).widgets.length || dependents(list, current.name).length)) {
          errBox.textContent = `“${current.name}” widget’larda veya başka kolonlarda kullanılıyor; adı değiştirilemez. Formülü değiştirebilirsin.`;
          errBox.hidden = false;
          return;
        }
        next = next.map((x) => (x.id === current.id ? { ...d, id: current.id } : x));
        commit(next, `“${d.name}” değiştirildi`);
      } else {
        next.push({ ...d, id: nextDerivedId(next) });
        commit(next, `“${d.name}” eklendi`);
      }
      live.textContent = `${d.name} kaydedildi.`;
      editing = null;
      render();
    });
    const cancel = current ? el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { editing = null; render(); } }) : null;

    const box = el('section', { class: 'dp-section dp-formula' }, [
      el('h3', { text: current ? `Düzenle: ${current.name}` : 'Özel formül' }),
      el('div', { class: 'field' }, [el('label', { for: nameIn.id, text: 'Kolon adı' }), nameIn]),
      el('div', { class: 'field' }, [el('label', { for: exprIn.id, text: isBucket ? 'Aralık sınırları (noktalı virgülle)' : 'Formül' }), exprIn]),
      errBox,
      levelBox,
      fmtSel ? el('div', { class: 'field' }, [el('label', { for: fmtSel.id, text: 'Biçim' }), fmtSel]) : null,
      helpers,
      prev,
      el('div', { class: 'row-actions' }, [saveBtn, cancel]),
    ]);
    queueMicrotask(check);
    return box;
  }

  const done = el('button', { type: 'button', class: 'btn btn-primary', text: 'Bitti' });
  const sheet = openSheet({ title: 'Hesaplanan kolonlar', body, footer: [done], wide: true });
  done.addEventListener('click', () => sheet.close());
  render();
  return sheet;
}
