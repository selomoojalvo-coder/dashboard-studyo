// Step 3: cleaning screen. Asks the worker for issues and suggestions, shows
// them grouped by severity with a checkbox, options and a before/after
// preview, then produces clean data in the worker from raw + the approved plan.
// Raw data never changes. After the first run, every change to the choices
// produces the clean data again. The log can be downloaded as CSV.
import { el } from './dom.js?v=10.0';
import { workerHost } from '../core/worker-host.js?v=10.0';
import { SEVERITIES, RULES, RULE_ORDER, createPlan, updateChoice, setAllEnabled, hasProblems, problemCounts } from '../clean/issues.js?v=10.0';
import { cleanReportRows } from '../clean/cleaner.js?v=10.0';
import { displayValue } from '../clean/normalize.js?v=10.0';
import { toCSV } from '../io/exporter.js?v=10.0';
import { formatCount } from '../locale/numbers.js?v=10.0';
import { typeFamily } from '../profile/type-detect.js?v=10.0';

const STEP = 2; // wizard index of this step
const APPLY_DELAY = 350;
const MAX_GROUPS_SHOWN = 60;
const EXAMPLE_ROWS_MIN = 3; // show the row-number line when more rows than examples are affected
const safe = (id) => id.replace(/[^a-zA-Z0-9_-]/g, '-');
const rowNo = (i) => formatCount(i + 1);

export function createCleanView({ store, router, worker: given }) {
  const worker = given ?? workerHost;
  const state = { phase: 'idle', error: null, profileUsed: null, detectingFor: null, reapply: false, detectSeq: 0, applySeq: 0, timer: null, openDetails: new Set(), focusId: null, stale: false, applying: false };

  const statusEl = el('div', { class: 'upload-status', id: 'clean-status', hidden: true });
  const errorEl = el('div', { class: 'upload-error', id: 'clean-error', role: 'alert' });
  const headEl = el('div', { id: 'clean-head' });
  const listEl = el('div', { class: 'clean-groups', id: 'clean-groups' });
  const logEl = el('div', { id: 'clean-log' });
  const liveEl = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const root = el('div', { class: 'clean' }, [statusEl, errorEl, headEl, listEl, logEl, liveEl]);
  const announce = (text) => (liveEl.textContent = text);

  // ---------- Worker ----------

  // The worker keeps the table from the analysis step; if it lost it (restart),
  // the request is sent again with the table.
  async function call(type, payload, options) {
    try {
      return await worker.request(type, payload, options);
    } catch (err) {
      if (!/NO_TABLE/.test(err?.message)) throw err;
      const raw = store.get('raw');
      return worker.request(type, { ...payload, table: { columns: raw.columns, rows: raw.rows, source: raw.source } }, options);
    }
  }

  async function detect() {
    const profile = store.get('profile');
    if (!profile) return;
    const my = ++state.detectSeq;
    state.phase = 'detecting';
    state.detectingFor = profile;
    state.error = null;
    renderError();
    showProgress(0, 'Sorunlar aranıyor…');
    announce('Veri sorunları aranıyor.');
    try {
      const previous = store.get('cleanPlan');
      const report = await call('issues', { key: profile.key, profile, duplicateColumns: previous?.choices?.duplicates?.params?.columns ?? null }, { onProgress: (p) => my === state.detectSeq && showProgress(p, 'Sorunlar aranıyor…') });
      if (my !== state.detectSeq || store.get('profile') !== profile) return;
      hideProgress();
      state.phase = 'ready';
      state.detectingFor = null;
      state.profileUsed = profile;
      store.set('cleanPlan', createPlan(report, previous));
      render();
      const counts = problemCounts(report);
      announce(hasProblems(report) ? `${counts.critical} kritik, ${counts.medium} orta, ${counts.low} düşük önemde öneri bulundu.` : 'Veri temiz görünüyor.');
      if (state.reapply) {
        state.reapply = false;
        apply();
      }
    } catch (err) {
      if (my !== state.detectSeq) return;
      state.detectingFor = null;
      fail(`Sorunlar aranamadı: ${err?.message ?? err}`);
    }
  }

  async function apply() {
    const profile = store.get('profile');
    const plan = store.get('cleanPlan');
    if (!profile || !plan) return false;
    clearTimeout(state.timer);
    const my = ++state.applySeq;
    state.applying = true;
    state.error = null;
    renderError();
    renderHead();
    showProgress(0, 'Temiz veri üretiliyor…');
    try {
      const clean = await call('clean', { key: profile.key, profile, plan }, { onProgress: (p) => my === state.applySeq && showProgress(p, 'Temiz veri üretiliyor…') });
      if (my !== state.applySeq || store.get('cleanPlan') !== plan) return false;
      state.applying = false;
      state.stale = false;
      hideProgress();
      store.set('clean', clean);
      router.setComplete(STEP, true);
      const s = clean.summary;
      announce(`Temiz veri hazır: ${formatCount(s.cleanRows)} satır, ${formatCount(s.cleanColumns)} kolon.`);
      render();
      return true;
    } catch (err) {
      if (my !== state.applySeq) return false;
      state.applying = false;
      fail(`Temizlik uygulanamadı: ${err?.message ?? err}`);
      return false;
    }
  }

  function fail(message) {
    state.phase = 'error';
    hideProgress();
    state.error = message;
    renderError();
    render();
  }

  // A choice changed: store the plan; once clean data exists, produce it again.
  function changePlan(plan, focusId) {
    state.focusId = focusId ?? null;
    store.set('cleanPlan', plan);
    if (store.get('clean')) {
      state.stale = true;
      clearTimeout(state.timer);
      state.timer = setTimeout(apply, APPLY_DELAY);
    }
    render();
  }

  async function changeDuplicateColumns(columns) {
    const profile = store.get('profile');
    const plan = store.get('cleanPlan');
    try {
      const report = await call('duplicates', { key: profile.key, profile, report: plan.report, columns: columns.length ? columns : null });
      const current = store.get('cleanPlan');
      if (current !== plan) return;
      const next = updateChoice({ ...current, report }, 'duplicates', { params: { columns: columns.length ? columns : null } });
      changePlan(next, state.focusId);
      const dup = report.issues.find((i) => i.id === 'duplicates');
      announce(`Seçili kolonlara göre ${formatCount(dup.count)} mükerrer satır.`);
    } catch (err) {
      fail(`Mükerrer satırlar hesaplanamadı: ${err?.message ?? err}`);
    }
  }

  async function skip() {
    if (await apply()) router.next();
  }

  // ---------- Progress and errors ----------

  function showProgress(p, label) {
    statusEl.hidden = false;
    const value = Math.round(p * 100);
    statusEl.replaceChildren(
      el('div', { class: 'progress-head' }, [el('span', { id: 'clean-progress-label', text: label }), el('span', { class: 'pct', text: `%${value}` })]),
      el('div', { class: 'progress-row' }, [el('progress', { max: '100', value: String(value), 'aria-labelledby': 'clean-progress-label' })]),
    );
  }
  function hideProgress() {
    statusEl.hidden = true;
    statusEl.replaceChildren();
  }
  function renderError() {
    errorEl.replaceChildren(
      ...(state.error
        ? [el('div', { class: 'error-box' }, [el('p', { text: state.error }), el('button', { type: 'button', class: 'btn', text: 'Tekrar dene', onclick: () => (store.get('cleanPlan') && state.profileUsed === store.get('profile') ? apply() : detect()) })])]
        : []),
    );
  }

  // ---------- Head: summary and bulk actions ----------

  function renderHead() {
    const plan = store.get('cleanPlan');
    if (!plan) {
      headEl.replaceChildren();
      return;
    }
    const report = plan.report;
    const actionable = report.issues.filter((i) => !i.informational);
    const approved = actionable.filter((i) => plan.choices[i.id]?.enabled).length;
    const clean = store.get('clean');
    const applyBtn = el('button', {
      type: 'button',
      class: 'btn btn-primary',
      id: 'clean-apply',
      disabled: state.applying,
      onclick: () => apply(),
      text: state.applying ? 'Uygulanıyor…' : clean ? 'Temizliği yeniden uygula' : 'Temizliği uygula',
    });
    const bulk = el('div', { class: 'row-actions clean-actions' }, [
      el('button', { type: 'button', class: 'btn', id: 'clean-all', onclick: () => changePlan(setAllEnabled(store.get('cleanPlan'), true), 'clean-all'), text: 'Tümünü onayla' }),
      el('button', { type: 'button', class: 'btn', id: 'clean-none', onclick: () => changePlan(setAllEnabled(store.get('cleanPlan'), false), 'clean-none'), text: 'Hiçbirini uygulama' }),
      applyBtn,
    ]);
    const status = clean
      ? el('p', { class: `clean-state${state.stale ? ' is-stale' : ''}`, text: state.stale || state.applying ? 'Seçimler değişti; temiz veri yeniden üretiliyor…' : `✓ Temiz veri güncel: ${formatCount(clean.summary.cleanRows)} satır, ${formatCount(clean.summary.cleanColumns)} kolon.` })
      : el('p', { class: 'hint', text: 'Seçimlerini yaptıktan sonra “Temizliği uygula”ya bas. Temizlik arka planda çalışır; ham veri korunur.' });

    if (!hasProblems(report)) {
      headEl.replaceChildren(
        el('section', { class: 'card clean-summary clean-ok', 'aria-labelledby': 'clean-summary-title' }, [
          el('h3', { id: 'clean-summary-title', text: '✓ Veri temiz görünüyor' }),
          el('p', { text: 'Kritik, orta veya düşük önemde bir sorun bulunmadı.' + (actionable.some((i) => i.rule === 'convert') ? ' Metin olarak saklanmış değerler yine de doğru tipe çevrilir (aşağıda).' : '') }),
          el('div', { class: 'row-actions clean-actions' }, [
            el('button', { type: 'button', class: 'btn btn-primary', id: 'clean-skip', disabled: state.applying, onclick: skip, text: 'Adımı atla →' }),
          ]),
          clean ? status : null,
        ]),
      );
      return;
    }
    const counts = problemCounts(report);
    const parts = [['critical', 'kritik'], ['medium', 'orta'], ['low', 'düşük']].filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label}`);
    headEl.replaceChildren(
      el('section', { class: 'card clean-summary', 'aria-labelledby': 'clean-summary-title' }, [
        el('h3', { id: 'clean-summary-title', text: 'Temizlik önerileri' }),
        el('p', { class: 'summary-text', text: `${formatCount(report.rowCount)} satırda ${parts.join(', ')} önemde öneri bulundu.` }),
        el('p', { class: 'hint', text: `Onaylamak için önerinin kutusunu işaretle; onaylanmayan öneri uygulanmaz. ${approved} / ${actionable.length} öneri onaylı.` }),
        bulk,
        status,
      ]),
    );
  }

  // ---------- Issue list ----------

  function afterText(issue, choice, ex) {
    if (!choice?.enabled) return { text: 'Değişmez', muted: true };
    const opt = choice.option;
    switch (issue.rule) {
      case 'missing':
        return {
          keep: { text: '(boş kalır)', muted: true },
          dropRow: { text: 'Satır çıkarılır' },
          zero: { text: '0' },
          mean: { text: 'Ortalama yazılır' },
          median: { text: 'Medyan yazılır' },
          previous: { text: 'Önceki satırın değeri' },
          unknown: { text: '“Bilinmiyor”' },
        }[opt] ?? { text: '' };
      case 'outliers':
        return opt === 'dropRow' ? { text: 'Satır çıkarılır' } : { text: '⚑ İşaretlenir, değer değişmez' };
      case 'invalid':
        return opt === 'dropRow' ? { text: 'Satır çıkarılır' } : opt === 'keep' ? { text: ex.before, muted: true } : { text: '(boş)' };
      case 'mixed':
        return opt === 'blank' ? { text: '(boş)' } : opt === 'keep' ? { text: ex.before, muted: true } : { text: ex.after };
      case 'spelling': {
        const g = issue.data.groups.find((x) => x.variants.some((v) => v.firstRow === ex.row));
        const picked = g ? choice.params?.canonical?.[g.key] : null;
        return { text: picked ? `“${picked}”` : ex.after };
      }
      default:
        return { text: ex.after ?? '' };
    }
  }

  function examplesTable(issue, choice) {
    if (!issue.examples?.length) return null;
    const showRow = issue.examples.some((e) => e.row !== null && e.row !== undefined);
    const showCol = issue.examples.some((e) => e.column) && issue.column === null;
    return el('div', { class: 'tw clean-ex-wrap' }, [
      el('table', { class: 'preview clean-ex' }, [
        el('caption', { class: 'visually-hidden', text: `${RULES[issue.rule].title}${issue.columnName ? `, ${issue.columnName}` : ''}: önce ve sonra örnekleri` }),
        el('thead', {}, [el('tr', {}, [
          showRow ? el('th', { scope: 'col', class: 'num', text: 'Satır' }) : null,
          showCol ? el('th', { scope: 'col', text: 'Kolon' }) : null,
          el('th', { scope: 'col', text: 'Önce' }),
          el('th', { scope: 'col', text: 'Sonra' }),
        ])]),
        el('tbody', {}, issue.examples.map((ex) => {
          const after = afterText(issue, choice, ex);
          return el('tr', {}, [
            showRow ? el('td', { class: 'num', text: ex.row === null || ex.row === undefined ? '' : rowNo(ex.row) }) : null,
            showCol ? el('td', { text: ex.column ?? '' }) : null,
            el('td', { class: 'before', text: ex.before }),
            el('td', { class: `after${after.muted ? ' muted' : ''}`, text: after.text }),
          ]);
        })),
      ]),
    ]);
  }

  function detailsBlock(id, summary, children) {
    return el('details', { class: 'why clean-more', id, open: state.openDetails.has(id) }, [el('summary', { text: summary }), ...children]);
  }

  function spellingEditor(issue, choice) {
    const id = `sp-${safe(issue.id)}`;
    const groups = issue.data.groups.slice(0, MAX_GROUPS_SHOWN);
    const rows = groups.map((g, gi) => {
      const picked = choice.params?.canonical?.[g.key];
      const isCustom = typeof picked === 'string' && !g.variants.some((v) => v.value === picked);
      const value = picked ?? g.canonical;
      const selId = `${id}-g${gi}`;
      const setCanonical = (v, focusId) => {
        const canonical = { ...(store.get('cleanPlan').choices[issue.id].params?.canonical ?? {}) };
        if (v === null || v === g.canonical) delete canonical[g.key];
        else canonical[g.key] = v;
        changePlan(updateChoice(store.get('cleanPlan'), issue.id, { params: { canonical } }), focusId);
      };
      const select = el('select', {
        id: selId,
        onchange: (e) => {
          const v = e.target.value;
          if (v === '__custom__') setCanonical(value, `${selId}-custom`);
          else setCanonical(v, selId);
        },
      }, [
        ...g.variants.map((v) => el('option', { value: v.value, selected: !isCustom && v.value === value, text: `${v.value} (${formatCount(v.count)})` })),
        el('option', { value: '__custom__', selected: isCustom, text: 'Kendim yazayım…' }),
      ]);
      const custom = isCustom || state.focusId === `${selId}-custom`
        ? el('input', {
          type: 'text',
          id: `${selId}-custom`,
          value,
          'aria-label': `${g.canonical} grubu için esas yazım`,
          onchange: (e) => setCanonical(e.target.value.trim() || null, `${selId}-custom`),
        })
        : null;
      return el('li', { class: 'sp-group' }, [
        el('div', { class: 'sp-variants', text: g.variants.map((v) => `${v.value} (${formatCount(v.count)})`).join(' · ') }),
        el('div', { class: 'field sp-pick' }, [el('label', { for: selId, text: 'Esas yazım' }), select, custom]),
      ]);
    });
    const more = issue.data.groupCount > groups.length ? el('p', { class: 'hint', text: `İlk ${groups.length} grup gösteriliyor; diğer ${formatCount(issue.data.groupCount - groups.length)} grupta en sık yazım kullanılır.` }) : null;
    return detailsBlock(id, `Grupları ve esas yazımları gör (${formatCount(issue.data.groupCount)} grup)`, [el('ul', { class: 'sp-list' }, rows), more]);
  }

  function duplicateEditor(issue) {
    const profile = store.get('profile');
    const picked = new Set(issue.data?.columns ?? []);
    const id = 'dup-cols';
    const boxes = profile.columns.map((c) => {
      const boxId = `${id}-${c.index}`;
      return el('label', { class: 'check', for: boxId }, [
        el('input', {
          type: 'checkbox',
          id: boxId,
          checked: picked.has(c.index),
          onchange: (e) => {
            state.focusId = boxId;
            const next = new Set(picked);
            if (e.target.checked) next.add(c.index);
            else next.delete(c.index);
            changeDuplicateColumns([...next].sort((a, b) => a - b));
          },
        }),
        c.name,
      ]);
    });
    return detailsBlock(id, picked.size ? `Seçili kolonlara göre karşılaştırılıyor (${picked.size})` : 'Yalnızca seçtiğim kolonlara göre karşılaştır', [
      el('p', { class: 'hint', text: 'Hiç kolon seçilmezse tüm kolonlar karşılaştırılır (tam eşleşme). Kolon seçince yalnızca o kolonları aynı olan satırlar mükerrer sayılır.' }),
      el('div', { class: 'dup-cols' }, boxes),
      picked.size ? el('button', { type: 'button', class: 'btn', onclick: () => changeDuplicateColumns([]), text: 'Tam eşleşmeye dön' }) : null,
    ]);
  }

  function item(issue, plan) {
    const choice = plan.choices[issue.id];
    const sid = safe(issue.id);
    const label = issue.columnName ?? RULES[issue.rule].title;
    const countText = issue.count ? `${formatCount(issue.count)} ${issue.unit}` : 'yok';
    const head = issue.informational
      ? el('div', { class: 'clean-item-head' }, [el('span', { class: 'info-mark', 'aria-hidden': 'true', text: 'ⓘ' }), el('strong', { text: label }), el('span', { class: 'count', text: countText })])
      : el('div', { class: 'clean-item-head' }, [
        el('label', { class: 'check', for: `ci-${sid}` }, [
          el('input', {
            type: 'checkbox',
            id: `ci-${sid}`,
            checked: Boolean(choice?.enabled),
            disabled: issue.count === 0 && issue.rule !== 'duplicates',
            onchange: (e) => changePlan(updateChoice(store.get('cleanPlan'), issue.id, { enabled: e.target.checked }), `ci-${sid}`),
          }),
          el('strong', { text: label }),
        ]),
        el('span', { class: 'count', text: countText }),
      ]);
    const select = issue.options
      ? el('div', { class: 'field clean-option' }, [
        el('label', { for: `co-${sid}`, text: issue.rule === 'missing' ? 'Strateji' : 'İşlem' }),
        el('select', {
          id: `co-${sid}`,
          onchange: (e) => changePlan(updateChoice(store.get('cleanPlan'), issue.id, { option: e.target.value, enabled: true }), `co-${sid}`),
        }, issue.options.map((o) => el('option', { value: o.id, selected: o.id === choice?.option, text: o.label }))),
      ])
      : null;
    const rowsLine = issue.rows?.length > EXAMPLE_ROWS_MIN
      ? el('p', { class: 'hint rows-line', text: `Etkilenen satırlardan bazıları: ${issue.rows.slice(0, 10).map(rowNo).join(', ')}${issue.count > 10 ? '…' : ''}` })
      : null;
    return el('li', { class: `clean-item${choice?.enabled ? ' is-on' : ''}${issue.informational ? ' is-info' : ''}`, 'data-issue': issue.id }, [
      head,
      el('p', { class: 'clean-detail', text: issue.detail }),
      select,
      examplesTable(issue, choice),
      rowsLine,
      issue.rule === 'spelling' ? spellingEditor(issue, choice) : null,
      issue.rule === 'duplicates' ? duplicateEditor(issue) : null,
      issue.method ? detailsBlock(`m-${sid}`, 'Nasıl hesaplandı?', [el('p', { class: 'hint', text: issue.method })]) : null,
    ]);
  }

  function renderList() {
    const plan = store.get('cleanPlan');
    if (!plan) {
      listEl.replaceChildren();
      return;
    }
    const issues = plan.report.issues;
    const sections = [];
    for (const sev of SEVERITIES) {
      const inSev = issues.filter((i) => i.severity === sev.id && (i.count > 0 || i.rule === 'duplicates'));
      if (!inSev.length) continue;
      const rules = RULE_ORDER.filter((r) => inSev.some((i) => i.rule === r));
      sections.push(el('section', { class: `clean-sev sev-${sev.id}`, 'aria-labelledby': `sev-${sev.id}` }, [
        el('h3', { id: `sev-${sev.id}`, class: 'sev-title' }, [el('span', { class: `sev-badge sev-${sev.id}`, text: sev.label }), (() => { const k = inSev.filter((i) => i.count > 0).length; return k ? ` ${k} öneri` : ' sorun yok'; })()]),
        ...rules.map((rule) => {
          const list = inSev.filter((i) => i.rule === rule);
          return el('article', { class: 'card clean-rule', 'aria-labelledby': `rule-${rule}` }, [
            el('h4', { id: `rule-${rule}`, text: RULES[rule].title }),
            el('p', { class: 'hint', text: RULES[rule].text }),
            el('ul', { class: 'clean-items' }, list.map((i) => item(i, plan))),
          ]);
        }),
      ]));
    }
    listEl.replaceChildren(...sections);
  }

  // ---------- Log, report, preview ----------

  function downloadReport() {
    const clean = store.get('clean');
    const raw = store.get('raw');
    if (!clean) return;
    const name = raw?.source?.name ?? 'veri';
    const csv = toCSV(cleanReportRows(clean, { fileName: name }), { delimiter: ';' });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `temizlik-raporu-${name.replace(/\.[^.]+$/, '')}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Temizlik raporu indirildi.');
  }

  function cellText(v, col) {
    if (v === null || v === undefined) return '';
    if (!col.converted && typeof v === 'string') return v;
    return displayValue(v, { type: col.type, format: { currency: col.currency } });
  }

  function renderLog() {
    const clean = store.get('clean');
    if (!clean) {
      logEl.replaceChildren();
      return;
    }
    const s = clean.summary;
    const done = clean.log.filter((e) => e.applied && (e.rows > 0 || e.columnsRemoved > 0 || e.note));
    const skipped = clean.log.filter((e) => !e.applied && e.found > 0);
    const kept = clean.log.filter((e) => e.applied && e.kept && e.rows === 0 && !e.note);
    const logRows = done.map((e) => el('tr', {}, [
      el('td', { text: e.title }),
      el('td', { text: e.column || '—' }),
      el('td', { text: e.action }),
      el('td', { class: 'num', text: e.columnsRemoved ? `${formatCount(e.columnsRemoved)} kolon` : formatCount(e.rows) }),
      el('td', { class: 'num', text: e.columnsRemoved ? '—' : formatCount(e.cells) }),
    ]));
    const flagged = clean.flags.outliers;
    const flagSet = new Map(flagged.map((f) => [f.column, new Set(f.rows)]));
    const previewRows = clean.rows.slice(0, 10);
    const preview = el('div', { class: 'tw' }, [
      el('table', { class: 'preview' }, [
        el('caption', { class: 'visually-hidden', text: 'Temiz verinin ilk 10 satırı' }),
        el('thead', {}, [el('tr', {}, [el('th', { scope: 'col', class: 'rownum', text: '#' }), ...clean.columns.map((c) => el('th', { scope: 'col', class: typeFamily(c.type) === 'number' ? 'num' : false, text: c.name }))])]),
        el('tbody', {}, previewRows.map((row, ri) => el('tr', {}, [
          el('th', { scope: 'row', class: 'rownum', text: formatCount(ri + 1), title: `Ham satır ${rowNo(clean.rowMap[ri])}` }),
          ...row.map((v, ci) => {
            const flag = flagSet.get(ci)?.has(ri);
            return el('td', { class: `${typeFamily(clean.columns[ci].type) === 'number' ? 'num' : ''}${flag ? ' flagged' : ''}`, title: flag ? 'Aykırı değer (işaretli)' : false }, [flag ? el('span', { class: 'flag', 'aria-label': 'aykırı değer', text: '⚑ ' }) : null, cellText(v, clean.columns[ci])]);
          }),
        ]))),
      ]),
    ]);
    logEl.replaceChildren(
      el('section', { class: 'card clean-log', 'aria-labelledby': 'clean-log-title' }, [
        el('h3', { id: 'clean-log-title', text: 'Temizlik günlüğü' }),
        el('p', { class: 'summary-text', text: `Ham veri ${formatCount(s.rawRows)} satır, ${formatCount(s.rawColumns)} kolon → temiz veri ${formatCount(s.cleanRows)} satır, ${formatCount(s.cleanColumns)} kolon.` }),
        el('p', { class: 'hint', text: `${formatCount(s.removedRows)} satır çıkarıldı${s.flaggedCells ? `, ${formatCount(s.flaggedCells)} değer aykırı olarak işaretlendi (değerleri değişmedi)` : ''}. Ham veri değişmedi; seçimlerini değiştirirsen temiz veri yeniden üretilir.` }),
        done.length
          ? el('div', { class: 'tw' }, [
            el('table', { class: 'preview clean-log-table' }, [
              el('caption', { class: 'visually-hidden', text: 'Uygulanan kurallar ve değiştirdikleri satır sayıları' }),
              el('thead', {}, [el('tr', {}, [el('th', { scope: 'col', text: 'Kural' }), el('th', { scope: 'col', text: 'Kolon' }), el('th', { scope: 'col', text: 'İşlem' }), el('th', { scope: 'col', class: 'num', text: 'Satır' }), el('th', { scope: 'col', class: 'num', text: 'Hücre' })])]),
              el('tbody', {}, logRows),
            ]),
          ])
          : el('p', { class: 'hint', text: 'Hiçbir kural veriyi değiştirmedi.' }),
        done.some((e) => e.note) ? el('ul', { class: 'clean-notes' }, done.filter((e) => e.note).map((e) => el('li', { text: `${e.title}${e.column ? ` (${e.column})` : ''}: ${e.note}` }))) : null,
        kept.length ? el('p', { class: 'hint', text: `Değiştirilmeden bırakılanlar: ${kept.map((e) => `${e.title.toLocaleLowerCase('tr-TR')}${e.column ? ` (${e.column})` : ''}`).join(', ')}.` }) : null,
        skipped.length ? el('p', { class: 'hint', text: `Uygulanmayan öneriler (${skipped.length}): ${skipped.map((e) => `${e.title}${e.column ? ` (${e.column})` : ''}`).join(', ')}.` }) : null,
        el('div', { class: 'row-actions' }, [el('button', { type: 'button', class: 'btn', id: 'clean-download', onclick: downloadReport, text: '⬇ Temizlik raporunu indir (CSV)' })]),
        el('h4', { text: 'Temiz veri önizlemesi (ilk 10 satır)' }),
        preview,
        flagged.length ? el('p', { class: 'hint', text: '⚑ işaretli hücreler aykırı değerdir; değerleri değiştirilmedi.' }) : null,
      ]),
    );
  }

  // ---------- Render ----------

  function render() {
    const active = document.activeElement;
    const focusedId = active && active !== document.body && root.contains(active) ? active.id : null;
    const want = state.focusId ?? focusedId;
    renderHead();
    renderList();
    renderLog();
    if (want) document.getElementById(want)?.focus({ preventScroll: true });
    state.focusId = null;
  }

  root.addEventListener('toggle', (e) => {
    const id = e.target?.id;
    if (!id) return;
    if (e.target.open) state.openDetails.add(id);
    else state.openDetails.delete(id);
  }, true);

  // A new profile (type or role changed in step 2) makes the issues and the
  // clean data out of date: they are found and produced again on return.
  store.subscribe('profile', (profile) => {
    if (!profile || profile === state.profileUsed) return;
    if (store.get('clean')) {
      state.reapply = true;
      store.set('clean', null);
      router.setComplete(STEP, false);
    }
  });
  store.subscribe('raw', () => {
    state.detectSeq++;
    state.applySeq++;
    clearTimeout(state.timer);
    state.profileUsed = null;
    state.detectingFor = null;
    state.reapply = false;
    state.stale = false;
    state.applying = false;
    state.openDetails.clear();
    hideProgress();
  });

  function show() {
    const profile = store.get('profile');
    if (!profile) {
      headEl.replaceChildren(el('p', { class: 'hint', text: 'Önce Analiz adımını tamamla.' }));
      return;
    }
    if ((!store.get('cleanPlan') || state.profileUsed !== profile) && state.detectingFor !== profile) detect();
    render();
  }

  return { el: root, show };
}
