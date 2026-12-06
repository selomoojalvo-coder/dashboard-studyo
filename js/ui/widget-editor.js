// Widget editor (step 8): the "Widget ekle" wizard (pick fields -> ranked
// chart types with reasons -> live preview -> add) and the settings panel of
// an existing widget (type, fields, aggregation, sorting, top N, format,
// title, size, type options) with a live preview.
import { el } from './dom.js?v=11.1';
import { openSheet } from './sheet.js?v=11.1';
import { createWidget } from '../charts/widget.js?v=11.1';
import { chartType, CHART_TYPES, SIZES } from '../charts/registry.js?v=11.1';
import { AGGREGATIONS, GRAINS } from '../charts/aggregate.js?v=11.1';
import { recommendCharts, recommendationText, widgetFromSelection, adaptWidget, widgetFieldNames, fieldKind, autoTitle, lowerLabel } from '../charts/recommend.js?v=11.1';
import { CHART_LABELS } from '../charts/labels.js?v=11.1';

const KIND_ORDER = ['time', 'measure', 'dimension', 'other'];
const GROUP_TITLE = { time: 'Tarih', measure: 'Ölçüler', dimension: 'Boyutlar', other: 'Diğer (yalnızca tabloda)' };

let seq = 0;
const uid = (p) => `${p}-${++seq}`;

// Columns usable in widgets, grouped by kind.
function columnGroups(table) {
  const groups = { time: [], measure: [], dimension: [], other: [] };
  for (const c of table.columns) {
    if (c.role === 'ignore') continue;
    groups[fieldKind(c)].push(c);
  }
  return groups;
}

function fieldLabel(col) {
  return el('span', { class: 'fld-name' }, [
    col.derived ? el('span', { class: 'fx', title: 'Hesaplanan kolon', 'aria-label': 'Hesaplanan kolon', text: 'ƒ' }) : null,
    col.name,
  ]);
}

// Live preview card under the form; redrawn on every change.
function previewBox(previewTable) {
  const host = el('div', { class: 'wgrid we-preview' });
  let ctrl = null;
  return {
    el: el('div', { class: 'we-preview-box' }, [el('p', { class: 'we-label', text: 'Önizleme' }), host]),
    show(widget) {
      const w = { ...widget, size: 'full', id: widget.id ?? 'preview' };
      if (!ctrl) ctrl = createWidget(host, w, previewTable, {});
      else ctrl.update(w, previewTable, {});
    },
    clear() {
      ctrl?.destroy();
      ctrl = null;
      host.replaceChildren();
    },
  };
}

// ---------- Add wizard ----------

// opts: { table (working table), previewTable (filtered), onSave(widget) }
export function openWidgetWizard({ table, previewTable, onSave }) {
  const selected = [];
  let chosen = null; // recommendation
  const groups = columnGroups(table);
  const recHost = el('div', { class: 'we-recs', role: 'radiogroup', 'aria-label': 'Grafik türü' });
  const status = el('p', { class: 'we-status', role: 'status', 'aria-live': 'polite' });
  const preview = previewBox(previewTable);
  const addBtn = el('button', { type: 'button', class: 'btn btn-primary', disabled: true, text: 'Ekle' });

  const fieldsBox = el('fieldset', { class: 'we-fields' }, [
    el('legend', { text: '1. Alanları seç' }),
    el('p', { class: 'hint', text: 'Göstermek istediğin alanları işaretle. Araç bu alanlara en uygun grafik türlerini sıralar.' }),
    ...KIND_ORDER.filter((k) => groups[k].length).map((k) => el('div', { class: 'we-group' }, [
      el('p', { class: 'we-group-title', text: GROUP_TITLE[k] }),
      el('div', { class: 'we-chips' }, groups[k].map((c) => {
        const id = uid('wf');
        const input = el('input', { type: 'checkbox', id, value: c.name });
        input.addEventListener('change', () => {
          if (input.checked) selected.push(c.name);
          else selected.splice(selected.indexOf(c.name), 1);
          refresh();
        });
        return el('label', { class: `we-chip kind-${k}`, for: id }, [input, fieldLabel(c)]);
      })),
    ])),
  ]);

  function pick(rec) {
    chosen = rec;
    for (const b of recHost.querySelectorAll('[role="radio"]')) b.setAttribute('aria-checked', String(b.dataset.type === rec.type));
    const built = widgetFromSelection(rec.type, selected, table, { id: 'preview' });
    if (built.error) {
      status.textContent = built.error;
      addBtn.disabled = true;
      preview.clear();
      return;
    }
    preview.show(built.widget);
    addBtn.disabled = false;
    status.textContent = `${rec.label} seçildi: ${rec.reason}.`;
  }

  function refresh() {
    const recs = recommendCharts(selected, table);
    recHost.replaceChildren();
    if (!selected.length) {
      recHost.append(el('p', { class: 'hint', text: 'Önce en az bir alan seç.' }));
      chosen = null;
      addBtn.disabled = true;
      preview.clear();
      status.textContent = '';
      return;
    }
    const valid = recs.filter((r) => r.valid);
    if (!valid.length) {
      recHost.append(el('p', { class: 'warn-inline', text: recs[0]?.reason ?? 'Bu alanlarla grafik çizilemiyor.' }));
      chosen = null;
      addBtn.disabled = true;
      preview.clear();
      return;
    }
    recHost.append(el('p', { class: 'we-best', text: recommendationText(valid[0]) }));
    const keep = chosen && valid.find((r) => r.type === chosen.type);
    for (const [i, r] of recs.entries()) {
      const b = el('button', {
        type: 'button', role: 'radio', class: `we-rec${r.valid ? '' : ' invalid'}`, 'data-type': r.type,
        'aria-checked': 'false', 'aria-disabled': r.valid ? null : 'true',
      }, [
        el('span', { class: 'we-rec-name' }, [r.label, i === 0 && r.valid ? el('span', { class: 'badge', text: 'Önerilen' }) : null]),
        el('span', { class: 'we-rec-why', text: r.valid ? r.reason : `Uygun değil: ${r.reason}` }),
      ]);
      if (r.valid) b.addEventListener('click', () => pick(r));
      recHost.append(b);
    }
    // Arrow keys move between the valid choices (radio group pattern).
    pick(keep ?? valid[0]);
  }

  recHost.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const list = [...recHost.querySelectorAll('[role="radio"]:not([aria-disabled])')];
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = list[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
    next.focus();
    next.click();
  });

  const body = el('div', { class: 'we' }, [
    fieldsBox,
    el('div', { class: 'we-step' }, [el('p', { class: 'we-label', text: '2. Grafik türünü seç' }), recHost]),
    preview.el,
    status,
  ]);
  const cancel = el('button', { type: 'button', class: 'btn', text: 'Vazgeç' });
  const sheet = openSheet({ title: 'Widget ekle', body, footer: [cancel, addBtn], onClose: () => preview.clear(), wide: true });
  cancel.addEventListener('click', () => sheet.close());
  addBtn.addEventListener('click', () => {
    if (!chosen) return;
    const built = widgetFromSelection(chosen.type, selected, table);
    if (built.error) return;
    sheet.close();
    onSave(built.widget);
  });
  refresh();
  fieldsBox.querySelector('input')?.focus();
  return sheet;
}

// ---------- Settings panel ----------

// Field slots per chart type. kind: which columns fit; multi: several
// measures; required: the widget cannot be drawn without it.
const SLOTS = {
  bar: [['x', 'axis', true], ['y', 'measures', false], ['series', 'dimension', false]],
  line: [['x', 'axis', true], ['y', 'measures', false], ['series', 'dimension', false]],
  area: [['x', 'axis', true], ['y', 'measures', false], ['series', 'dimension', false]],
  combo: [['x', 'axis', true], ['y', 'two', true]],
  pie: [['x', 'dimension', true], ['y', 'measure', false]],
  donut: [['x', 'dimension', true], ['y', 'measure', false]],
  funnel: [['x', 'dimension', true], ['y', 'measure', false]],
  waterfall: [['x', 'axis', true], ['y', 'measure', true]],
  treemap: [['x', 'dimension', true], ['series', 'dimension', false], ['y', 'measure', false]],
  heatmap: [['x', 'axis', true], ['series', 'dimension', true], ['y', 'measure', false]],
  scatter: [['x', 'measure', true], ['y', 'measure', true], ['size', 'measure', false], ['detail', 'dimension', false], ['series', 'dimension', false]],
  kpi: [['y', 'measure', true], ['x', 'time', false], ['target', 'measure', false]],
  gauge: [['y', 'measure', true], ['target', 'measure', false]],
  insights: [['y', 'measure', true], ['x', 'time', false], ['series', 'dimension', false], ['target', 'measure', false]],
  table: [['x', 'axis', false], ['y', 'measures', false]],
};

const SLOT_LABEL = {
  x: { axis: 'Eksen (tarih veya kategori)', dimension: 'Kategori', time: 'Dönem (değişim ve mini trend için)', measure: 'Yatay eksen ölçüsü' },
  y: { measures: 'Ölçüler', two: 'Ölçüler (sütun + çizgi)', measure: 'Ölçü', 'measure-req': 'Ölçü' },
  series: 'Seri / renk kırılımı',
  size: 'Nokta boyutu',
  detail: 'Her nokta bir …',
  target: 'Hedef',
};
const slotLabel = (key, kind) => (typeof SLOT_LABEL[key] === 'string' ? SLOT_LABEL[key] : SLOT_LABEL[key][kind]);

const SORTS = [
  ['', 'Otomatik'],
  ['value-desc', 'Değere göre (büyükten küçüğe)'],
  ['value-asc', 'Değere göre (küçükten büyüğe)'],
  ['label-asc', 'Ada göre / doğal sıra (A→Z)'],
  ['label-desc', 'Ada göre (Z→A)'],
  ['none', 'Verideki sıra'],
];
const FORMATS = [['', 'Otomatik (kolon tipine göre)'], ['number', 'Sayı'], ['currency', 'Para'], ['percent', 'Yüzde']];
const SORTABLE = new Set(['bar', 'line', 'area', 'pie', 'donut', 'treemap', 'table', 'waterfall', 'heatmap']);
const TOPN = new Set(['bar', 'treemap', 'waterfall', 'line', 'area']);

function select(id, options, value, onChange) {
  const s = el('select', { id }, options.map(([v, label]) => el('option', { value: v, text: label, selected: String(value ?? '') === v })));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

function field(label, control, hint) {
  return el('div', { class: 'field' }, [el('label', { for: control.id, text: label }), control, hint ? el('p', { class: 'hint', text: hint }) : null]);
}

// opts: { table (working table), previewTable, widget, onSave(widget) }
export function openWidgetSettings({ table, previewTable, widget, onSave }) {
  let draft = structuredClone(widget);
  let previous = null; // the draft before a type change (for "Geri al")
  const groups = columnGroups(table);
  const colByName = new Map(table.columns.map((c) => [c.name, c]));
  const preview = previewBox(previewTable);
  const form = el('div', { class: 'we-form' });
  const notes = el('div', { class: 'we-notes', role: 'status', 'aria-live': 'polite' });
  const errorEl = el('p', { class: 'warn-inline', role: 'alert' });
  const saveBtn = el('button', { type: 'button', class: 'btn btn-primary', text: 'Kaydet' });

  const optionsFor = (kind) => {
    const cols = kind === 'axis' ? [...groups.time, ...groups.dimension] : kind === 'measures' || kind === 'two' ? groups.measure : groups[kind] ?? [];
    return cols.map((c) => [c.name, `${c.derived ? 'ƒ ' : ''}${c.name}`]);
  };

  function missingRequired() {
    for (const [key, kind, required] of SLOTS[draft.type] ?? []) {
      const v = draft.fields?.[key];
      const n = [v].flat().filter(Boolean).length;
      if (required && (kind === 'two' ? n < 2 : n < 1)) return `${slotLabel(key, kind)} seçilmeli.`;
    }
    return null;
  }

  function aggList() {
    const ys = [draft.fields?.y].flat().filter(Boolean);
    const aggs = [draft.aggregation ?? 'sum'].flat();
    return ys.map((_, i) => aggs[i] ?? aggs[0] ?? 'sum');
  }
  function setYs(ys, aggs) {
    const f = { ...draft.fields };
    if (!ys.length) delete f.y;
    else f.y = ys.length === 1 ? ys[0] : ys;
    if (ys.length > 1) delete f.series;
    draft = { ...draft, fields: f, aggregation: ys.length ? (aggs.length === 1 ? aggs[0] : aggs) : 'count' };
  }

  function measureRows(kind) {
    const ys = [draft.fields?.y].flat().filter(Boolean);
    const aggs = aggList();
    const max = kind === 'two' ? 2 : kind === 'measures' ? 4 : 1;
    const allowEmpty = kind === 'measures' || kind === 'measure';
    const rows = [];
    const count = Math.max(kind === 'two' ? 2 : 1, ys.length);
    for (let i = 0; i < Math.min(count, max); i++) {
      const id = uid('wy');
      const opts = [...(allowEmpty ? [['', i === 0 ? '(Kayıt sayısı)' : '(Yok)']] : ys[i] ? [] : [['', '— seç —']]), ...optionsFor('measures')];
      const sel = select(id, opts, ys[i] ?? '', (v) => {
        const next = [...ys];
        const nextAggs = [...aggs];
        if (v) {
          next[i] = v;
          nextAggs[i] = nextAggs[i] ?? 'sum';
        } else {
          next.splice(i, 1);
          nextAggs.splice(i, 1);
        }
        setYs(next.filter(Boolean), nextAggs);
        render();
      });
      const calc = ys[i] && colByName.get(ys[i])?.aggregate;
      const aggCtl = !ys[i]
        ? null
        : calc
          ? el('span', { class: 'we-calc', text: 'Toplamlar üzerinden hesaplanır' })
          : select(uid('wa'), AGGREGATIONS.map((a) => [a.id, a.label]), aggs[i], (v) => {
            const nextAggs = [...aggs];
            nextAggs[i] = v;
            setYs(ys, nextAggs);
            render({ keepFocus: true });
          });
      if (aggCtl?.tagName === 'SELECT') aggCtl.setAttribute('aria-label', `${ys[i]} toplama yöntemi`);
      const remove = kind === 'measures' && ys.length > 1 && ys[i]
        ? el('button', { type: 'button', class: 'btn btn-icon', 'aria-label': `${ys[i]} ölçüsünü çıkar`, text: '✕', onclick: () => { const n = [...ys]; const a = [...aggs]; n.splice(i, 1); a.splice(i, 1); setYs(n, a); render(); } })
        : null;
      rows.push(el('div', { class: 'we-measure' }, [el('label', { class: 'visually-hidden', for: id, text: `${i + 1}. ölçü` }), sel, aggCtl, remove]));
    }
    const addBtn = kind === 'measures' && ys.length && ys.length < max
      ? el('button', { type: 'button', class: 'btn btn-link', text: '+ Ölçü ekle', onclick: () => {
        const next = optionsFor('measures').map(([v]) => v).find((v) => !ys.includes(v));
        if (next) { setYs([...ys, next], [...aggs, 'sum']); render(); }
      } })
      : null;
    return el('div', { class: 'field' }, [el('span', { class: 'we-label', text: slotLabel('y', kind) }), ...rows, addBtn]);
  }

  function slotControl([key, kind, required]) {
    if (key === 'y' && kind !== 'measure') return measureRows(kind);
    if (key === 'y' && kind === 'measure') return measureRows(required ? 'measure-req' : 'measure');
    const id = uid('ws');
    const multiY = [draft.fields?.y].flat().filter(Boolean).length > 1;
    const disabled = key === 'series' && multiY;
    const opts = [...(required ? [] : [['', '(Yok)']]), ...optionsFor(kind)];
    const value = draft.fields?.[key] ?? '';
    if (required && !value && opts.length) {
      // keep the empty state visible: user must choose
      opts.unshift(['', '— seç —']);
    }
    const s = select(id, opts, value, (v) => {
      const f = { ...draft.fields };
      if (v) f[key] = v;
      else delete f[key];
      draft = { ...draft, fields: f };
      render();
    });
    if (disabled) s.disabled = true;
    return field(slotLabel(key, kind), s, disabled ? 'Birden fazla ölçü seçiliyken seri kullanılamaz.' : null);
  }

  function render({ keepFocus = false } = {}) {
    const focusedId = keepFocus ? document.activeElement?.id : null;
    const t = draft.type;
    const xCol = colByName.get(draft.fields?.x);
    const timeX = xCol && fieldKind(xCol) === 'time';
    const recs = recommendCharts(widgetFieldNames(draft), table).filter((r) => r.valid);
    const typeSel = select(uid('wt'), CHART_TYPES.map((c) => [c.id, c.label]), t, (v) => changeType(v));
    const titleIn = el('input', { type: 'text', id: uid('wti'), value: draft.title ?? '', maxlength: 120 });
    titleIn.addEventListener('input', () => { draft = { ...draft, title: titleIn.value }; schedulePreview(); });
    const autoBtn = el('button', { type: 'button', class: 'btn btn-link', text: 'Otomatik başlık', onclick: () => { draft = { ...draft, title: autoTitle(t, draft.fields ?? {}) }; render(); } });

    const parts = [
      field('Grafik türü', typeSel, recs[0] && recs[0].type !== t ? `Bu alanlar için ${recommendationText(recs[0]).toLocaleLowerCase('tr-TR')}` : recs[0] ? `${lowerLabel(recs[0].label)} bu alanlar için en uygun tür: ${recs[0].reason}.` : null),
      el('div', { class: 'field' }, [el('label', { for: titleIn.id, text: 'Başlık' }), titleIn, autoBtn]),
      el('fieldset', { class: 'we-slots' }, [el('legend', { text: 'Alanlar' }), ...(SLOTS[t] ?? []).map(slotControl)]),
    ];

    const more = [];
    if (SORTABLE.has(t) && draft.fields?.x && !timeX) {
      more.push(field('Sıralama', select(uid('wso'), SORTS, draft.sort ?? '', (v) => { draft = { ...draft }; if (v) draft.sort = v; else delete draft.sort; render({ keepFocus: true }); })));
    }
    if (TOPN.has(t) && draft.fields?.x && !timeX) {
      const n = el('input', { type: 'number', id: uid('wn'), min: 0, max: 50, step: 1, inputmode: 'numeric', value: draft.topN ?? '' , placeholder: 'Hepsi' });
      n.addEventListener('change', () => {
        const v = Math.trunc(Number(n.value));
        draft = { ...draft };
        if (Number.isFinite(v) && v > 0) draft.topN = Math.min(50, v);
        else delete draft.topN;
        schedulePreview();
      });
      more.push(field('İlk N (kalanı “Diğer”)', n, 'Boş bırakırsan tüm kategoriler gösterilir.'));
    }
    if (timeX && ['bar', 'line', 'area', 'combo', 'heatmap', 'waterfall', 'kpi', 'table'].includes(t)) {
      more.push(field('Zaman dilimi', select(uid('wg'), [['auto', 'Otomatik'], ...GRAINS.map((g) => [g.id, g.label])], draft.grain ?? 'auto', (v) => { draft = { ...draft, grain: v }; render({ keepFocus: true }); })));
    }
    if (!['table', 'insights'].includes(t)) {
      more.push(field('Biçim', select(uid('wfm'), FORMATS, [draft.format].flat()[0] ?? '', (v) => { draft = { ...draft }; if (v) draft.format = v; else delete draft.format; render({ keepFocus: true }); })));
    }
    more.push(field('Boyut', select(uid('wsz'), SIZES.map((s) => [s.id, s.label]), draft.size ?? 'M', (v) => { draft = { ...draft, size: v }; render({ keepFocus: true }); })));
    const o = draft.options ?? {};
    const setOpt = (k, v) => {
      const options = { ...(draft.options ?? {}) };
      if (v === null || v === false || v === '') delete options[k];
      else options[k] = v;
      draft = { ...draft, options };
      render({ keepFocus: true });
    };
    const check = (label, k) => {
      const id = uid('wc');
      const c = el('input', { type: 'checkbox', id, checked: Boolean(o[k]) });
      c.addEventListener('change', () => setOpt(k, c.checked));
      return el('label', { class: 'check', for: id }, [c, label]);
    };
    if (t === 'bar') {
      more.push(check('Yatay bar', 'horizontal'));
      if (draft.fields?.series || [draft.fields?.y].flat().filter(Boolean).length > 1) more.push(field('Yığma', select(uid('wst'), [['', 'Yan yana'], ['stack', 'Yığılmış'], ['percent', '%100 yığılmış']], o.stack ?? '', (v) => setOpt('stack', v))));
    }
    if (t === 'line' || t === 'area') {
      more.push(check('Yumuşak çizgi', 'smooth'));
      if (timeX) more.push(field('Hareketli ortalama', select(uid('wma'), [['', 'Yok'], ['3', '3 dönem'], ['6', '6 dönem'], ['12', '12 dönem']], o.movingAverage ?? '', (v) => setOpt('movingAverage', v ? Number(v) : null))));
      if (t === 'area' && draft.fields?.series) more.push(check('Yığılmış alan', 'stack'));
    }
    if (t === 'table') more.push(field('Sayfa başına satır', select(uid('wps'), [['10', '10'], ['25', '25'], ['50', '50']], o.pageSize ?? 10, (v) => setOpt('pageSize', Number(v)))));

    form.replaceChildren(...parts, el('details', { class: 'we-more', open: true }, [el('summary', { text: 'Görünüm ve sıralama' }), el('div', { class: 'we-more-body' }, more)]));
    if (focusedId) document.getElementById(focusedId)?.focus();
    schedulePreview();
  }

  function changeType(type) {
    if (type === draft.type) return;
    const res = adaptWidget(draft, type, table);
    if (!res.ok) {
      notes.replaceChildren(el('p', { class: 'warn-inline', text: `${res.error} Tür değiştirilmedi.` }));
      render();
      return;
    }
    previous = draft;
    draft = res.widget;
    if (!widget.title || widget.title === autoTitle(widget.type, widget.fields ?? {})) draft.title = autoTitle(type, draft.fields);
    notes.replaceChildren(...(res.notes.length
      ? [el('div', { class: 'warn-box' }, [
        el('p', { text: `${CHART_LABELS[type]} türüne uyumsuz alanlar vardı; en yakın geçerli eşleme uygulandı:` }),
        el('ul', {}, res.notes.map((n) => el('li', { text: n }))),
        el('button', { type: 'button', class: 'btn', text: 'Türü geri al', onclick: () => { draft = previous; previous = null; notes.replaceChildren(); render(); } }),
      ])]
      : []));
    render();
  }

  let timer = null;
  function schedulePreview() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const miss = missingRequired();
      errorEl.textContent = miss ?? '';
      saveBtn.disabled = Boolean(miss);
      if (miss) { preview.clear(); return; }
      preview.show(draft);
    }, 120);
  }

  const body = el('div', { class: 'we' }, [notes, form, errorEl, preview.el]);
  const cancel = el('button', { type: 'button', class: 'btn', text: 'Vazgeç' });
  const sheet = openSheet({ title: `Widget ayarları: ${widget.title ?? ''}`, body, footer: [cancel, saveBtn], onClose: () => { clearTimeout(timer); preview.clear(); }, wide: true });
  cancel.addEventListener('click', () => sheet.close());
  saveBtn.addEventListener('click', () => {
    const miss = missingRequired();
    if (miss) { errorEl.textContent = miss; return; }
    try {
      chartType(draft.type).module.prepare(table, draft);
    } catch (err) {
      errorEl.textContent = `Bu ayarlarla çizilemiyor: ${err.message}`;
      return;
    }
    sheet.close();
    onSave(draft);
  });
  render();
  form.querySelector('select')?.focus();
  return sheet;
}

