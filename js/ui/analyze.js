// Step 2: column analysis screen. Starts profiling in the worker, shows the
// overall summary and quality score, and one card per column with type/role
// badges, confidence, statistics and a mini chart. Type, role and an unclear
// day/month order can be changed; the column is then recomputed in the worker.
// User choices live in store.profile (column.override); raw data never changes.
import { el } from './dom.js?v=10.0';
import { workerHost } from '../core/worker-host.js?v=10.0';
import { TYPES, ROLES, typeLabel, roleLabel, typeFamily, LOW_CONFIDENCE } from '../profile/type-detect.js?v=10.0';
import { summarizeRoles, qualityScore } from '../profile/quality.js?v=10.0';
import { formatCount, formatNumber, formatPercent, formatCurrency } from '../locale/numbers.js?v=10.0';
import { formatDate, FREQUENCY_LABELS } from '../locale/dates.js?v=10.0';

const SVG_NS = 'http://www.w3.org/2000/svg';
const keys = new WeakMap(); // raw object -> table key sent to the worker
let keySeq = 0;
function tableKey(raw) {
  if (!keys.has(raw)) keys.set(raw, `t${++keySeq}-${raw.rows.length}x${raw.columns.length}`);
  return keys.get(raw);
}

const pctText = (x) => formatPercent(x * 100, { maxDigits: x < 0.1 ? 1 : 0 });
const rowList = (rows) => rows.slice(0, 5).map((i) => formatCount(i + 1)).join(', ');

// Value display for a column's type and format.
function valueText(column, v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  switch (column.type) {
    case 'currency':
      return formatCurrency(v, column.format.currency);
    case 'percent':
      return formatPercent(v, { maxDigits: 1 });
    case 'integer':
      return formatNumber(v, { maxDigits: 0 });
    default:
      return formatNumber(v, { maxDigits: 2 });
  }
}

export function createAnalyzeView({ store, router, worker: given }) {
  const worker = given ?? workerHost;
  const state = { phase: 'idle', error: null, progress: 0, busy: new Set(), onlyCheck: false, openDetails: new Set(), runSeq: 0, focusId: null, colSeq: new Map() };

  const statusEl = el('div', { class: 'upload-status', id: 'analyze-status', hidden: true });
  const errorEl = el('div', { class: 'upload-error', id: 'analyze-error', role: 'alert' });
  const summaryEl = el('div', { id: 'analyze-summary' });
  const toolsEl = el('div', { class: 'analyze-tools' });
  const gridEl = el('div', { class: 'col-grid', id: 'col-grid' });
  const liveEl = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const root = el('div', { class: 'analyze' }, [statusEl, errorEl, summaryEl, toolsEl, gridEl, liveEl]);

  const announce = (text) => (liveEl.textContent = text);

  // ---------- Worker ----------

  async function run(overrides = {}) {
    const raw = store.get('raw');
    if (!raw) return;
    const my = ++state.runSeq;
    state.phase = 'running';
    state.error = null;
    renderError();
    showProgress(0);
    announce('Kolonlar analiz ediliyor.');
    try {
      const key = tableKey(raw);
      const profile = await worker.request(
        'profile',
        { key, columns: raw.columns, rows: raw.rows, source: raw.source, overrides },
        { onProgress: (p) => my === state.runSeq && showProgress(p) },
      );
      if (my !== state.runSeq || store.get('raw') !== raw) return;
      state.phase = 'ready';
      hideProgress();
      store.set('profile', { ...profile, key });
      router.setComplete(1, true);
      const s = summarizeRoles(profile.columns);
      announce(`Analiz tamamlandı. ${s.text}.`);
    } catch (err) {
      if (my !== state.runSeq) return;
      state.phase = 'error';
      hideProgress();
      state.error = `Analiz yapılamadı: ${err?.message ?? err}`;
      renderError();
    }
  }

  async function recompute(index, change) {
    const profile = store.get('profile');
    if (!profile) return;
    const column = profile.columns[index];
    const override = { ...(column.override ?? {}), ...change };
    if (change.type && !column.override?.role) delete override.role; // role follows the new type
    if (change.type && change.type === column.detected.type) delete override.type; // back to the detected type
    const my = (state.colSeq.get(index) ?? 0) + 1;
    state.colSeq.set(index, my);
    state.busy.add(index);
    render();
    try {
      let updated;
      try {
        updated = await worker.request('profileColumn', { key: profile.key, index, override });
      } catch (err) {
        if (!/NO_TABLE/.test(err?.message)) throw err;
        // The worker was restarted (e.g. an upload was cancelled): send the table again.
        const overrides = Object.fromEntries(profile.columns.filter((c) => c.override).map((c) => [c.index, c.override]));
        overrides[index] = override;
        state.busy.delete(index);
        await run(overrides);
        return;
      }
      const current = store.get('profile');
      if (current?.key !== profile.key || state.colSeq.get(index) !== my) return; // stale reply
      const columns = current.columns.map((c) => (c.index === index ? updated : c));
      state.busy.delete(index);
      store.set('profile', { ...current, columns });
      announce(`${updated.name}: ${typeLabel(updated.type)}, ${roleLabel(updated.role)}. İstatistikler yeniden hesaplandı.`);
    } catch (err) {
      state.busy.delete(index);
      state.error = `Kolon yeniden hesaplanamadı: ${err?.message ?? err}`;
      renderError();
      render();
    }
  }

  // ---------- Progress and errors ----------

  function showProgress(p) {
    statusEl.hidden = false;
    const value = Math.round(p * 100);
    statusEl.replaceChildren(
      el('div', { class: 'progress-head' }, [el('span', { id: 'analyze-progress-label', text: 'Kolonlar analiz ediliyor…' }), el('span', { class: 'pct', text: `%${value}` })]),
      el('div', { class: 'progress-row' }, [el('progress', { max: '100', value: String(value), 'aria-labelledby': 'analyze-progress-label' })]),
    );
  }
  function hideProgress() {
    statusEl.hidden = true;
    statusEl.replaceChildren();
  }
  function renderError() {
    errorEl.replaceChildren(
      ...(state.error
        ? [el('div', { class: 'error-box' }, [el('p', { text: state.error }), el('button', { type: 'button', class: 'btn', text: 'Tekrar dene', onclick: () => run() })])]
        : []),
    );
  }

  // ---------- Summary ----------

  function renderSummary(profile) {
    const roles = summarizeRoles(profile.columns);
    const quality = qualityScore(profile);
    const sample = profile.sample;
    const sampleText = sample.all
      ? `Tip tespiti ${formatCount(profile.rowCount)} satırın tamamıyla yapıldı.`
      : `Tip tespiti ${formatCount(sample.size)} satırlık örneklemle yapıldı (ilk ${formatCount(sample.head)} + rastgele ${formatCount(sample.random)} satır). Seçilen tipler ${formatCount(profile.rowCount)} satırın tamamında doğrulandı.`;
    const open = profile.columns.filter((c) => c.question).length;

    const deductions = quality.deductions.length
      ? el('ul', { class: 'quality-list' }, quality.deductions.map((d) => el('li', {}, [el('span', { class: 'dn', text: `−${d.points}` }), ' ', el('strong', { text: d.label }), `: ${d.detail}`])))
      : el('p', { class: 'hint', text: 'Belirgin bir veri kalitesi sorunu bulunmadı.' });

    summaryEl.replaceChildren(
      el('section', { class: 'card analyze-summary', 'aria-labelledby': 'analyze-summary-title' }, [
        el('h3', { id: 'analyze-summary-title', text: 'Genel özet' }),
        el('div', { class: 'summary-row' }, [
          el('div', { class: 'summary-main' }, [
            el('p', { class: 'summary-text', text: roles.text }),
            el('p', { class: 'hint', text: sampleText }),
            open ? el('p', { class: 'warn-inline', text: `⚠ ${open} kolonda gün/ay sırası belirsiz; ilgili kartta seç.` }) : null,
          ]),
          el('div', { class: 'quality', 'aria-label': `Veri kalitesi skoru ${quality.score} / 100, ${quality.grade}` }, [
            el('div', { class: 'quality-label', text: 'Veri kalitesi' }),
            el('div', { class: 'quality-score' }, [el('span', { class: 'num', text: String(quality.score) }), el('span', { class: 'of', text: ' / 100' })]),
            el('meter', { min: '0', max: '100', low: '50', high: '75', optimum: '100', value: String(quality.score), 'aria-hidden': 'true' }),
            el('div', { class: 'quality-grade', text: quality.grade }),
          ]),
        ]),
        el('details', { class: 'quality-why', id: 'quality-why', open: state.openDetails.has('quality-why') }, [
          el('summary', { text: 'Skor nasıl hesaplandı?' }),
          el('p', { class: 'hint', text: '100 puandan aşağıdaki kalemler düşüldü. “Yok sayılacak” kolonlar boş hücre ve tip uyumu hesabına girmez.' }),
          deductions,
        ]),
      ]),
    );
  }

  function renderTools(profile) {
    const flagged = profile.columns.filter(needsCheck).length;
    const box = el('input', {
      type: 'checkbox',
      id: 'only-check',
      checked: state.onlyCheck,
      onchange: (e) => {
        state.onlyCheck = e.target.checked;
        render();
      },
    });
    toolsEl.replaceChildren(
      el('label', { class: 'check', for: 'only-check' }, [box, `Yalnızca kontrol gerekenleri göster (${formatCount(flagged)})`]),
    );
  }

  // ---------- Column cards ----------

  function needsCheck(c) {
    return c.lowConfidence || Boolean(c.question) || c.validation.mismatches > 0 || c.warnings.length > 0;
  }

  function select(id, label, options, value, onchange, disabled) {
    return el('div', { class: 'field' }, [
      el('label', { for: id, text: label }),
      el('select', { id, 'aria-describedby': disabled ? `${id.replace(/-(type|role)$/, '')}-busy` : false, onchange: (e) => { state.focusId = id; onchange(e.target.value); } }, options.map((o) => el('option', { value: o.id, selected: o.id === value, text: o.label }))),
    ]);
  }

  function fact(label, value) {
    return el('div', {}, [el('dt', { text: label }), el('dd', { text: value })]);
  }

  function statFacts(c) {
    const s = c.stats;
    const facts = [fact('Dolu', formatCount(s.filled)), fact('Boş', `${formatCount(s.blank)} (${pctText(s.blankRatio)})`), fact('Benzersiz', formatCount(s.distinct ?? 0))];
    const family = typeFamily(c.type);
    if (family === 'number' && s.numeric?.count) {
      const n = s.numeric;
      facts.push(fact('Min', valueText(c, n.min)), fact('Maks', valueText(c, n.max)), fact('Ortalama', valueText(c, n.mean)), fact('Medyan', valueText(c, n.median)), fact('Std. sapma', valueText(c, n.std)));
      if (c.type !== 'percent') facts.push(fact('Toplam', valueText(c, n.sum)));
      if (c.format.numberStyle && c.format.numberStyleFromText) facts.push(fact('Sayı biçimi', c.format.numberStyle === 'tr' ? 'TR (1.234,56)' : 'EN (1,234.56)'));
      if (c.type === 'currency') facts.push(fact('Para birimi', c.format.currency ?? 'Belirtilmemiş'));
    } else if (family === 'date' && s.date?.min !== null && s.date) {
      const time = c.type === 'datetime';
      facts.push(fact('Başlangıç', formatDate(s.date.min, { time })), fact('Bitiş', formatDate(s.date.max, { time })), fact('Sıklık', FREQUENCY_LABELS[s.date.frequency] ?? '–'), fact('Farklı gün', formatCount(s.date.distinctDays)));
      if (c.format.dateOrder && c.format.dateOrder !== 'unknown') facts.push(fact('Gün/ay sırası', c.format.dateOrder === 'dmy' ? 'Gün önce' : 'Ay önce'));
    } else if (family === 'boolean' && s.boolean) {
      facts.push(fact('Evet', formatCount(s.boolean.true)), fact('Hayır', formatCount(s.boolean.false)));
    } else if (family === 'text' && s.length) {
      facts.push(fact('Ort. uzunluk', `${formatNumber(s.length.avg, { maxDigits: 1 })} karakter`));
      if (c.type === 'id') facts.push(fact('Tekrarlanan', formatCount(s.duplicates ?? 0)));
    }
    return el('dl', { class: 'facts col-facts' }, facts);
  }

  function topList(c) {
    const top = c.stats.top;
    if (!top?.length || typeFamily(c.type) !== 'text') return null;
    const max = top[0].count;
    return el('div', { class: 'top-values' }, [
      el('div', { class: 'mini-title', text: c.type === 'id' ? 'En sık tekrarlanan değerler' : 'En sık 5 değer' }),
      el('ol', { class: 'hbars' }, top.map((t) => el('li', {}, [
        el('span', { class: 'hb-label', text: t.value, title: t.value }),
        el('span', { class: 'hb-track', 'aria-hidden': 'true' }, [el('span', { class: 'hb-fill', style: `width:${Math.max(2, (t.count / max) * 100)}%` })]),
        el('span', { class: 'hb-value' }, [el('strong', { text: formatCount(t.count) }), el('span', { class: 'sub', text: ` ${pctText(t.share)}` })]),
      ]))),
    ]);
  }

  function svg(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  // Mini distribution chart (histogram or timeline) with a text summary and a table view.
  function miniChart(c) {
    const chart = c.stats.chart;
    if (!chart?.bins?.length || chart.kind === 'bars') return null;
    const bins = chart.bins;
    const max = Math.max(...bins.map((b) => b.count), 1);
    const peak = bins.reduce((a, b) => (b.count > a.count ? b : a), bins[0]);
    const title = chart.note ?? (chart.kind === 'timeline' ? 'Zamana göre kayıt sayısı' : 'Değer dağılımı');
    const summary = `${title}: ${bins.length} dilim; en yoğun dilim ${peak.label} (${formatCount(peak.count)} kayıt).`;
    const W = 240;
    const H = 56;
    const gap = bins.length > 40 ? 0.5 : 1.5;
    const bw = W / bins.length;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'mini-svg', role: 'img', 'aria-label': summary });
    bins.forEach((b, i) => {
      const h = b.count ? Math.max(1.5, (b.count / max) * (H - 2)) : 0;
      s.append(svg('rect', { x: i * bw + gap / 2, y: H - h, width: Math.max(0.5, bw - gap), height: h, class: 'mini-bar' }));
    });
    s.append(svg('line', { x1: 0, y1: H - 0.5, x2: W, y2: H - 0.5, class: 'mini-axis' }));
    const detailsId = `chart-table-${c.index}`;
    return el('figure', { class: 'mini' }, [
      el('div', { class: 'mini-title', text: title }),
      s,
      el('div', { class: 'mini-range' }, [el('span', { text: bins[0].label.split(' – ')[0] }), el('span', { text: bins[bins.length - 1].label.split(' – ').pop() })]),
      el('figcaption', { class: 'visually-hidden', text: summary }),
      el('details', { class: 'as-table', id: detailsId, open: state.openDetails.has(detailsId) }, [
        el('summary', { text: 'Tablo olarak göster' }),
        el('div', { class: 'tw' }, [
          el('table', { class: 'preview' }, [
            el('thead', {}, [el('tr', {}, [el('th', { text: chart.kind === 'timeline' ? 'Dönem' : 'Aralık' }), el('th', { class: 'num', text: 'Kayıt' })])]),
            el('tbody', {}, bins.map((b) => el('tr', {}, [el('td', { text: b.label }), el('td', { class: 'num', text: formatCount(b.count) })]))),
          ]),
        ]),
      ]),
    ]);
  }

  function dateQuestion(c) {
    if (!c.question && !c.format.dateOrderAnswered) return null;
    const name = `order-${c.index}`;
    const examples = (c.question?.examples ?? c.format.dateExamples ?? []).slice(0, 2);
    const ex = examples[0] ?? '06.12.2026';
    const [a, b] = ex.split(/[./-]/).map(Number);
    const option = (value, text) => el('label', { class: 'check' }, [
      el('input', { type: 'radio', name, id: `${name}-${value}`, value, checked: c.format.dateOrderAnswered && c.format.dateOrder === value, onchange: () => { state.focusId = `${name}-${value}`; recompute(c.index, { dateOrder: value }); } }),
      text,
    ]);
    const month = (m) => ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][m - 1] ?? '';
    return el('fieldset', { class: `question${c.question ? ' is-open' : ''}` }, [
      el('legend', { text: c.question ? '⚠ Gün/ay sırası belirsiz. Hangisi doğru?' : 'Gün/ay sırası (senin seçimin)' }),
      c.question ? el('p', { class: 'hint', text: `Tüm değerlerde iki sayı da 12 veya küçük (ör. ${examples.join(', ')}). Seçene kadar gün önce kabul edilir.` }) : null,
      option('dmy', `Gün önce: ${ex} = ${a} ${month(b)}`),
      option('mdy', `Ay önce: ${ex} = ${b} ${month(a)}`),
    ]);
  }

  function validationLine(c) {
    const v = c.validation;
    const parts = [];
    const checked = `Tüm ${formatCount(v.checked)} satırda doğrulandı`;
    if (!v.mismatches && !v.mixed) {
      parts.push(el('p', { class: 'valid ok', text: `✓ ${checked}: tüm dolu değerler tipe uyuyor.` }));
    }
    if (v.mismatches) {
      const ex = v.mismatchExamples.slice(0, 3).map((e) => `“${e.value}”`).join(', ');
      parts.push(el('p', { class: 'valid bad', text: `✗ ${checked}: ${formatCount(v.mismatches)} satır tipe uymuyor (veri satırı ${rowList(v.mismatchRows)}${v.mismatches > 5 ? '…' : ''}; ör. ${ex}).` }));
    }
    if (v.mixed) {
      const ex = v.mixedExamples.slice(0, 3).map((e) => `“${e.value}”`).join(', ');
      parts.push(el('p', { class: 'valid warn', text: `⚠ ${formatCount(v.mixed)} satır diğer biçimde yazılmış (veri satırı ${rowList(v.mixedRows)}${v.mixed > 5 ? '…' : ''}; ör. ${ex}).` }));
    }
    return parts;
  }

  function card(c) {
    const busy = state.busy.has(c.index);
    const idBase = `col-${c.index}`;
    const conf = c.confidence === null
      ? el('span', { class: 'conf user', text: 'Senin seçimin' })
      : el('span', { class: `conf${c.lowConfidence ? ' low' : ''}`, title: `Güven skoru: %${c.confidence}` }, [`Güven %${c.confidence}`, c.lowConfidence ? el('strong', { text: ' · ⚠ Kontrol et' }) : null]);
    const detailsId = `why-${c.index}`;
    return el('article', { class: `card col-card${needsCheck(c) ? ' needs-check' : ''}${c.lowConfidence ? ' is-low' : ''}${busy ? ' is-busy' : ''}`, 'aria-labelledby': `${idBase}-name`, 'aria-busy': busy ? 'true' : false, 'data-col': String(c.index) }, [
      el('h3', { id: `${idBase}-name`, text: c.name }),
      el('div', { class: 'col-badges' }, [
        el('span', { class: `pill pill-type fam-${typeFamily(c.type)}`, text: typeLabel(c.type) }),
        el('span', { class: `pill pill-role role-${c.role}`, text: roleLabel(c.role) }),
        conf,
      ]),
      el('div', { class: 'col-controls' }, [
        select(`${idBase}-type`, 'Tip', TYPES, c.type, (v) => recompute(c.index, { type: v }), busy),
        select(`${idBase}-role`, 'Rol', ROLES, c.role, (v) => recompute(c.index, { role: v }), busy),
      ]),
      busy ? el('p', { class: 'hint', id: `${idBase}-busy`, text: 'Yeniden hesaplanıyor…' }) : null,
      dateQuestion(c),
      statFacts(c),
      topList(c),
      miniChart(c),
      ...validationLine(c),
      c.warnings.length ? el('ul', { class: 'col-warn' }, c.warnings.map((w) => el('li', { text: w }))) : null,
      el('details', { class: 'why', id: detailsId, open: state.openDetails.has(detailsId) }, [
        el('summary', { text: 'Neden bu tip ve rol?' }),
        el('ul', {}, [
          ...(c.type === c.detected.type ? c.detected.reasons : [`Tespit edilen tip: ${typeLabel(c.detected.type)} (güven %${c.detected.confidence}). Sen ${typeLabel(c.type)} seçtin.`]).map((r) => el('li', { text: r })),
          el('li', { text: `Rol: ${roleLabel(c.role)}. ${c.roleReason}` }),
        ]),
      ]),
    ]);
  }

  // ---------- Render ----------

  function render() {
    const profile = store.get('profile');
    if (!profile) {
      summaryEl.replaceChildren();
      toolsEl.replaceChildren();
      gridEl.replaceChildren();
      return;
    }
    const active = document.activeElement;
    const focusedId = active && active !== document.body && root.contains(active) ? active.id : state.focusId;
    renderSummary(profile);
    renderTools(profile);
    const columns = state.onlyCheck ? profile.columns.filter(needsCheck) : profile.columns;
    gridEl.replaceChildren(...(columns.length ? columns.map(card) : [el('p', { class: 'hint', text: 'Kontrol gerektiren kolon yok.' })]));
    if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
    state.focusId = null;
  }

  // Remember which <details> are open across re-renders.
  root.addEventListener('toggle', (e) => {
    const id = e.target?.id;
    if (!id) return;
    if (e.target.open) state.openDetails.add(id);
    else state.openDetails.delete(id);
  }, true);

  store.subscribe('profile', render);
  store.subscribe('raw', () => {
    state.runSeq++; // a running profile belongs to the previous data
    state.phase = 'idle';
    state.busy.clear();
    state.openDetails.clear();
    hideProgress();
  });

  // Called by the wizard whenever this step is shown.
  function show() {
    if (store.get('raw') && !store.get('profile') && state.phase !== 'running') run();
    else render();
  }

  return { el: root, show };
}
