// Step 4: template choice. Every template is a card with a small live preview
// drawn from the user's own clean data; the best fit carries "Önerilen".
// Templates the data cannot support are greyed out with the reason.
// Choosing one writes the dashboard configuration (store.dashboard) and opens step 5.
import { el } from './dom.js?v=11.1';
import { createWidget } from '../charts/widget.js?v=11.1';
import { TEMPLATES, templateById } from '../templates/definitions.js?v=11.1';
import { describeFields, mapSlots, rankTemplates, instantiate, buildDashboard, customizationsLost, dataKeyOf, SLOTS } from '../templates/mapper.js?v=11.1';
import { formatCount } from '../locale/numbers.js?v=11.1';

const STEP = 3;

// Template analysis for a clean table, cached per table object.
const cache = new WeakMap();
export function analyzeTemplates(clean) {
  if (!cache.has(clean)) {
    const fields = describeFields(clean);
    const mapping = mapSlots(fields);
    cache.set(clean, { fields, mapping, ranked: rankTemplates(TEMPLATES, mapping), dataKey: dataKeyOf(clean) });
  }
  return cache.get(clean);
}

export function createTemplateView({ store, router }) {
  const root = el('div', { class: 'tpl-view' });
  let previews = []; // live preview widgets
  let observer = null;
  let renderedFor = null;
  let warnFor = null; // template id with an open "changes will be lost" warning

  function clearPreviews() {
    observer?.disconnect();
    observer = null;
    for (const w of previews) w.destroy();
    previews = [];
  }

  function currentFor(info) {
    const d = store.get('dashboard');
    return d?.template && d.dataKey === info.dataKey ? d.template : null;
  }

  function choose(template, info, { confirmed = false } = {}) {
    const d = store.get('dashboard');
    const sameData = d?.dataKey === info.dataKey;
    if (sameData && d?.template === template.id) {
      router.setComplete(STEP, true);
      router.go(STEP + 1);
      return;
    }
    const lost = sameData ? customizationsLost(d, template.id) : [];
    if (lost.length && !confirmed) {
      warnFor = template.id;
      render(true);
      root.querySelector(`#tpl-warn-${template.id} .btn`)?.focus();
      return;
    }
    warnFor = null;
    store.set('dashboard', buildDashboard(template, info.mapping, d, { dataKey: info.dataKey }));
    router.setComplete(STEP, true);
    router.go(STEP + 1);
  }

  function slotPanel(info) {
    const rows = Object.entries(SLOTS).map(([id, s]) => {
      const col = info.mapping.slots[id];
      return el('li', { class: col ? '' : 'muted' }, [
        el('span', { class: 'slot-name', text: s.label }),
        el('span', { class: 'slot-col', text: col ?? '—' }),
        col ? el('span', { class: 'slot-why', text: info.mapping.reasons[id] }) : el('span', { class: 'slot-why', text: s.missing }),
      ]);
    });
    return el('details', { class: 'card slot-panel' }, [
      el('summary', { text: 'Otomatik alan eşleşmeleri' }),
      el('p', { class: 'hint', text: 'Kolon rolleri ve istatistiklerinden atandı. Değiştirmek için Analiz adımında kolonun rolünü düzelt; eşleşmeler yeniden hesaplanır.' }),
      el('ul', { class: 'slot-list' }, rows),
    ]);
  }

  function card(entry, info, current) {
    const { template, fit, recommended } = entry;
    const isCurrent = current === template.id;
    const titleId = `tpl-${template.id}-title`;
    const badges = [
      recommended ? el('span', { class: 'badge badge-rec', text: 'Önerilen' }) : null,
      isCurrent ? el('span', { class: 'badge badge-cur', text: 'Seçili' }) : null,
      !fit.ok ? el('span', { class: 'badge badge-off', text: 'Kullanılamaz' }) : null,
    ];
    const preview = fit.ok ? el('div', { class: 'tpl-preview wgrid', 'aria-hidden': 'true', 'data-template': template.id }) : null;
    const notes = fit.ok && fit.dropped.length
      ? el('ul', { class: 'tpl-notes' }, fit.dropped.map((d) => el('li', { text: d.text })))
      : null;
    const lost = warnFor === template.id ? customizationsLost(store.get('dashboard'), template.id) : [];
    const warn = lost.length
      ? el('div', { class: 'warn-box', id: `tpl-warn-${template.id}`, role: 'alert' }, [
        el('p', { text: 'Şablonu değiştirirsen şunlar kaybolur:' }),
        el('ul', {}, lost.map((t) => el('li', { text: t }))),
        el('p', { class: 'hint', text: 'Tarih ve boyut filtrelerin korunur.' }),
        el('div', { class: 'row-actions' }, [
          el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { warnFor = null; render(true); } }),
          el('button', { type: 'button', class: 'btn btn-primary', text: 'Yine de değiştir', onclick: () => choose(template, info, { confirmed: true }) }),
        ]),
      ])
      : null;
    const action = fit.ok
      ? el('button', {
        type: 'button',
        class: `btn${recommended || isCurrent ? ' btn-primary' : ''}`,
        'aria-describedby': titleId,
        text: isCurrent ? 'Dashboard’u aç' : 'Bu şablonu kullan',
        onclick: () => choose(template, info),
      })
      : null;
    return el('article', { class: `card tpl-card${fit.ok ? '' : ' is-off'}${recommended ? ' is-rec' : ''}${isCurrent ? ' is-cur' : ''}`, 'aria-labelledby': titleId }, [
      el('div', { class: 'tpl-head' }, [el('h3', { id: titleId, text: template.name }), ...badges]),
      el('p', { class: 'hint', text: template.description }),
      preview,
      fit.ok ? el('p', { class: 'tpl-fit', text: `Uygunluk: %${fit.score} · ${formatCount(instantiate(template, info.mapping).length)} widget` }) : el('p', { class: 'tpl-reason', text: fit.reason }),
      notes,
      warn,
      action ? el('div', { class: 'tpl-actions' }, [action]) : null,
    ]);
  }

  function drawPreview(host, info) {
    const template = templateById(host.dataset.template);
    if (!template || host.dataset.drawn) return;
    host.dataset.drawn = '1';
    const clean = store.get('clean');
    for (const w of instantiate(template, info.mapping, { preview: true })) {
      previews.push(createWidget(host, { ...w, size: w.type === 'kpi' ? 'S' : 'M' }, clean, { mini: true }));
    }
  }

  function render(force = false) {
    const clean = store.get('clean');
    if (!clean) {
      clearPreviews();
      renderedFor = null;
      root.replaceChildren(el('p', { class: 'muted', text: 'Önce veriyi yükleyip temizlik adımını tamamla.' }));
      return;
    }
    if (!force && renderedFor === clean && root.isConnected && root.childElementCount) return;
    const scroll = typeof window !== 'undefined' ? window.scrollY : 0;
    clearPreviews();
    renderedFor = clean;
    const info = analyzeTemplates(clean);
    const current = currentFor(info);
    // Deferred: show() runs while the wizard is still building this panel.
    if (current && !router.isComplete(STEP)) queueMicrotask(() => router.setComplete(STEP, true));
    const usable = info.ranked.filter((x) => x.fit.ok).length;
    root.replaceChildren(
      el('p', { class: 'tpl-intro', text: `${formatCount(clean.rows.length)} satırlık temiz verinle ${formatCount(usable)} / ${formatCount(info.ranked.length)} şablon kullanılabilir. Önizlemeler senin verinden çizilir.` }),
      ...(info.mapping?.slots?.measure ? [] : [el('p', { class: 'warn-box', role: 'note', text: 'Verinde sayısal ölçü kolonu yok; dashboard yalnızca kayıt sayılarını gösterebilir. Sayı içeren bir kolon metin olarak algılandıysa Analiz adımında tipini “Tam sayı” veya “Ondalık sayı”, rolünü “Ölçü” yap.' })]),
      slotPanel(info),
      el('div', { class: 'tpl-grid' }, info.ranked.map((entry) => card(entry, info, current))),
    );
    // Previews are drawn when their card scrolls into view (lighter on iPad).
    const hosts = [...root.querySelectorAll('.tpl-preview')];
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          observer.unobserve(e.target);
          drawPreview(e.target, info);
        }
      }, { rootMargin: '200px' });
      hosts.forEach((h) => observer.observe(h));
    } else hosts.forEach((h) => drawPreview(h, info));
    if (force && typeof window !== 'undefined') window.scrollTo(0, scroll);
  }

  // A new clean table (re-cleaning, a new file) redraws the cards.
  store.subscribe('clean', () => {
    if (root.isConnected) render();
  });

  return {
    el: root,
    show: () => render(),
    hide: () => {
      clearPreviews();
      renderedFor = null;
    },
  };
}
