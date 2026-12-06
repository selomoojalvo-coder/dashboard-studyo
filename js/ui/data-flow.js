// "Yeni veri yükle" and "Kayıtlı dashboard'u aç" (step 10). Both apply a
// configuration (rules, no data) to a data table:
//   refresh: the open dashboard's configuration on a new file; the rows are
//            appended to the current data or replace it.
//   open:    a saved configuration on the current data or on a new file.
// Steps in one panel: file -> (Excel sheet) -> column matching (old column ->
// new column) and mode -> apply in the worker -> summary.
import { el } from './dom.js?v=10.1';
import { openSheet } from './sheet.js?v=10.1';
import { ACCEPT, createRaw, detectFormat, extensionOf, LoadError } from '../io/loader.js?v=10.1';
import { suggestMapping, isExactMatch, mappingErrors, missingParts, columnUsage, mergeTables } from '../io/remap.js?v=10.1';
import { expectedColumns } from '../io/config.js?v=10.1';
import { applyConfigToTable } from '../io/pipeline.js?v=10.1';
import { workerHost } from '../core/worker-host.js?v=10.1';
import { formatCount } from '../locale/numbers.js?v=10.1';
import { setTheme } from './theme.js?v=10.1';

const HOW = { exact: 'aynı ad', name: 'yazımı farklı', similar: 'benzer ad' };
let seq = 0;

// The worker profiles, cleans and keeps the table under this key.
const newKey = () => `r${Date.now().toString(36)}${++seq}`;

// Writes the result to the store in an order the other screens understand:
// raw first (screens reset), clean emptied before the profile (otherwise the
// cleaning screen would drop it as out of date), then everything else.
export function commitResult(store, router, { raw, result }) {
  store.set('raw', raw);
  store.set('clean', null);
  store.set('profile', result.profile);
  store.set('cleanPlan', result.plan);
  store.set('clean', result.clean);
  store.set('derived', result.dashboard.derived ?? []);
  store.set('dashboard', result.dashboard);
  store.patch('ui', { completed: router.steps.map(() => true) });
  router.go(router.steps.findIndex((s) => s.id === 'dashboard'));
}

function rawFromTable(table, notes = []) {
  return {
    source: table.source,
    header: { row: 0, hasHeader: true, suggestedRow: 0, reason: '', locked: false },
    columns: table.columns,
    rows: table.rows,
    renamed: [],
    skippedAbove: 0,
    notes,
    warnings: [],
    loadedAt: new Date().toISOString(),
  };
}

// opts: { store, router, kind: 'refresh' | 'open', config, id, name, useCurrent }
export function openDataFlow({ store, router, kind, config, id = null, name = null, useCurrent = false }) {
  const body = el('div', { class: 'flow' });
  const live = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const cancelBtn = el('button', { type: 'button', class: 'btn', text: 'Vazgeç' });
  const applyBtn = el('button', { type: 'button', class: 'btn btn-primary', id: 'flow-apply', text: 'Uygula', hidden: true });
  const title = kind === 'refresh' ? 'Yeni veri yükle' : `Dashboard’u aç: ${name ?? config.name ?? ''}`;
  let closed = false;
  const sheet = openSheet({ title, body: el('div', {}, [body, live]), footer: [cancelBtn, applyBtn], wide: true, onClose: () => { closed = true; } });
  cancelBtn.addEventListener('click', () => sheet.close());
  const announce = (t) => { live.textContent = t; };

  const base = kind === 'refresh' ? store.get('raw') : null;
  // Opening: the file's columns plus any column the dashboard reads that the
  // configuration's last data did not have (so it can be matched too).
  const derivedSet = new Set((config.dashboard.derived ?? []).map((d) => d.name));
  const oldNames = kind === 'refresh'
    ? base.columns
    : [...new Set([...expectedColumns(config), ...[...columnUsage(config.dashboard).keys()].filter((c) => !derivedSet.has(c))])];
  const state = { incoming: null, map: null, how: null, mode: kind === 'refresh' ? 'append' : 'replace' };

  // ---------- File ----------

  function showStart(message = null) {
    applyBtn.hidden = true;
    const pick = el('button', { type: 'button', class: 'btn btn-primary', id: 'flow-pick', text: 'Dosya seç' });
    pick.addEventListener('click', () => chooseFile());
    const intro = kind === 'refresh'
      ? 'Aynı yapıdaki yeni dosyayı seç (ör. sonraki ayın verisi). Kolon tipleri, onayladığın temizlik kuralları, hesaplanan kolonlar ve dashboard düzeni yeni veriye uygulanır.'
      : 'Bu dashboard’un kurallarını uygulamak için bir veri dosyası seç. Kolonlar farklıysa eşleştirme ekranı açılır.';
    const parts = [el('p', { text: intro })];
    if (message) parts.push(el('div', { class: 'error-box', role: 'alert' }, [el('p', { text: message })]));
    parts.push(el('div', { class: 'row-actions' }, [pick]));
    parts.push(el('p', { class: 'hint', text: `Desteklenen biçimler: CSV, TSV, TXT, XLSX, XLS, JSON. Veri cihazından çıkmaz.` }));
    body.replaceChildren(...parts);
    pick.focus();
  }

  function chooseFile() {
    const input = el('input', { type: 'file', accept: ACCEPT, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (file) loadFile(file);
    });
    sheet.dialog.append(input);
    input.click();
  }

  function progress(label, p) {
    const value = Math.round(Math.max(0, Math.min(1, p)) * 100);
    let box = body.querySelector('.flow-progress');
    if (!box) {
      box = el('div', { class: 'upload-status flow-progress' }, [
        el('div', { class: 'progress-head' }, [el('span', { id: 'flow-progress-label' }), el('span', { class: 'pct' })]),
        el('div', { class: 'progress-row' }, [el('progress', { max: '100', 'aria-labelledby': 'flow-progress-label' })]),
      ]);
      body.replaceChildren(box);
    }
    box.querySelector('#flow-progress-label').textContent = label;
    box.querySelector('.pct').textContent = `%${value}`;
    box.querySelector('progress').value = value;
  }

  async function loadFile(file, sheetName = null) {
    try {
      if (extensionOf(file.name)) detectFormat(file.name);
      if (file.size === 0) throw new LoadError('Dosya boş (0 bayt). Başka bir dosya seç.', 'empty');
    } catch (err) {
      showStart(err.message);
      return;
    }
    applyBtn.hidden = true;
    progress(`Okunuyor: ${file.name}`, 0);
    try {
      const bytes = await file.arrayBuffer();
      if (closed) return;
      progress(`Ayrıştırılıyor: ${file.name}`, 0.1);
      const parsed = await workerHost.request('parse', { name: file.name, bytes, sheet: sheetName }, { transfer: [bytes], onProgress: (p) => !closed && progress(`Ayrıştırılıyor: ${file.name}`, 0.1 + 0.9 * p) });
      if (closed) return;
      if (parsed.kind === 'sheets') {
        // The sheet the current data came from, when the new file has it.
        const same = base?.source?.sheetName && parsed.sheets.includes(base.source.sheetName) ? base.source.sheetName : null;
        if (same) return loadFile(file, same);
        return showSheets(file, parsed.sheets);
      }
      const raw = createRaw(parsed);
      state.incoming = raw;
      showMapping();
    } catch (err) {
      if (closed) return;
      showStart(err?.message || 'Dosya yüklenemedi.');
    }
  }

  function showSheets(file, sheets) {
    body.replaceChildren(
      el('p', { text: `${file.name} dosyasında ${sheets.length} sayfa var. Yüklenecek sayfayı seç.` }),
      el('div', { class: 'row-actions' }, sheets.map((s) => el('button', { type: 'button', class: 'btn', text: s, onclick: () => loadFile(file, s) }))),
    );
    body.querySelector('button')?.focus();
  }

  // ---------- Column matching ----------

  function availableAfter(map) {
    const newNames = state.incoming.columns;
    const used = new Set(Object.values(map).filter(Boolean));
    const extra = newNames.filter((c) => !used.has(c));
    const kept = state.mode === 'append' ? oldNames : oldNames.filter((o) => map[o]);
    return [...kept, ...extra, ...(config.dashboard.derived ?? []).map((d) => d.name)];
  }

  function showMapping() {
    const newNames = state.incoming.columns;
    if (!state.map) {
      const s = suggestMapping(oldNames, newNames);
      state.map = s.map;
      state.how = s.how;
    }
    const exact = isExactMatch(oldNames, newNames);
    const usage = columnUsage(config.dashboard);
    const src = state.incoming.source;

    const summary = el('p', { class: 'flow-file' }, [
      el('strong', { text: src.name }),
      ` · ${formatCount(state.incoming.rows.length)} satır · ${formatCount(newNames.length)} kolon`,
      src.sheetName ? ` · Sayfa: ${src.sheetName}` : '',
    ]);
    const parts = [summary];
    if (state.incoming.warnings?.length) parts.push(el('ul', { class: 'flow-notes' }, state.incoming.warnings.map((w) => el('li', { text: w }))));

    const effectEl = el('div', { class: 'flow-effect', 'aria-live': 'polite' });
    const errorEl = el('p', { class: 'flow-error', role: 'alert' });

    const refresh = () => {
      const errors = mappingErrors(state.map, newNames);
      errorEl.textContent = errors.join(' ');
      applyBtn.disabled = errors.length > 0;
      const miss = missingParts(config.dashboard, availableAfter(state.map));
      const used = new Set(Object.values(state.map).filter(Boolean));
      const extra = newNames.filter((c) => !used.has(c));
      const unmatched = oldNames.filter((o) => !state.map[o]);
      const items = [];
      if (unmatched.length && state.mode === 'append') items.push(el('li', { text: `Eşleşmeyen ${formatCount(unmatched.length)} kolon (${unmatched.join(', ')}) yeni satırlarda boş kalır.` }));
      if (miss.widgets.length) {
        items.push(el('li', { class: 'flow-warn' }, [
          el('strong', { text: `${formatCount(miss.widgets.length)} widget eksik kolon yüzünden çizilemeyecek ve işaretlenecek: ` }),
          miss.widgets.map((w) => `${w.title} (${w.columns.join(', ')})`).join('; '),
        ]));
      }
      if (miss.derived.length) items.push(el('li', { class: 'flow-warn', text: `Hesaplanamayacak kolon: ${miss.derived.join(', ')}.` }));
      if (miss.filters.length) items.push(el('li', { text: `Kaldırılacak filtre: ${miss.filters.join(', ')}.` }));
      if (miss.time) items.push(el('li', { class: 'flow-warn', text: `Tarih kolonu (${miss.time}) yok: tarih filtresi ve trendler çalışmaz.` }));
      if (extra.length) items.push(el('li', { text: `Yeni dosyada fazladan ${formatCount(extra.length)} kolon var (${extra.join(', ')}). Veriye eklenir; dashboard’da kullanılmaz.` }));
      if (!items.length) items.push(el('li', { class: 'flow-ok', text: 'Dashboard’daki tüm widget’lar yeni veriyle çizilebilir.' }));
      effectEl.replaceChildren(el('ul', { class: 'flow-notes' }, items));
    };

    const row = (o) => {
      const sel = el('select', { id: `map-${slug(o)}`, 'aria-label': `“${o}” kolonunun yeni dosyadaki karşılığı` }, [
        el('option', { value: '', text: '— Yok (eksik kolon) —' }),
        ...newNames.map((n) => el('option', { value: n, text: n })),
      ]);
      sel.value = state.map[o] ?? '';
      const howEl = el('span', { class: 'map-how' });
      const setHow = () => {
        const v = state.map[o];
        howEl.textContent = !v ? 'eşleşmedi' : v === o ? 'aynı ad' : state.how[o] && state.how[o] !== 'user' ? HOW[state.how[o]] : 'senin seçimin';
        howEl.dataset.state = !v ? 'none' : v === o ? 'exact' : 'other';
      };
      setHow();
      sel.addEventListener('change', () => {
        state.map[o] = sel.value || null;
        state.how[o] = 'user';
        setHow();
        refresh();
      });
      const uses = usage.get(o) ?? [];
      return el('li', { class: 'map-row' }, [
        el('div', { class: 'map-old' }, [
          el('span', { class: 'map-name', text: o }),
          el('span', { class: 'map-use', text: uses.length ? `${formatCount(uses.length)} yerde kullanılıyor` : 'dashboard’da kullanılmıyor' }),
        ]),
        el('span', { class: 'map-arrow', 'aria-hidden': 'true', text: '→' }),
        el('div', { class: 'map-new' }, [sel, howEl]),
      ]);
    };

    if (exact) {
      parts.push(el('p', { class: 'flow-ok', text: `✓ ${formatCount(oldNames.length)} kolonun tamamı yeni dosyada aynı adla bulundu.` }));
    } else {
      const same = oldNames.filter((o) => state.map[o] === o);
      const others = oldNames.filter((o) => state.map[o] !== o);
      parts.push(
        el('h3', { class: 'flow-h', text: 'Kolon eşleştirme' }),
        el('p', { class: 'hint', text: 'Kolonlar farklı. Soldaki her kolon için yeni dosyadaki karşılığını seç; öneriler otomatik dolduruldu, kontrol et. Yeni kolonlar eski adla kullanılır, böylece widget’lar, filtreler ve kurallar çalışmaya devam eder.' }),
        el('ul', { class: 'map-list' }, others.map(row)),
      );
      if (same.length) {
        parts.push(el('details', { class: 'map-same' }, [
          el('summary', { text: `${formatCount(same.length)} kolon aynı adla eşleşti` }),
          el('ul', { class: 'map-list' }, same.map(row)),
        ]));
      }
    }

    if (kind === 'refresh') {
      const name = `flow-mode-${seq}`;
      const opt = (value, label, text) => el('label', { class: 'check flow-mode' }, [
        el('input', { type: 'radio', name, value, checked: state.mode === value, onchange: () => { state.mode = value; refresh(); } }),
        el('span', {}, [el('strong', { text: label }), el('span', { class: 'hint', text })]),
      ]);
      parts.push(el('fieldset', { class: 'flow-modes' }, [
        el('legend', { text: 'Yeni satırlar ne olsun?' }),
        opt('append', 'Mevcut verinin sonuna ekle', `${formatCount(base.rows.length)} + ${formatCount(state.incoming.rows.length)} = ${formatCount(base.rows.length + state.incoming.rows.length)} ham satır. Aynı satır iki kez gelirse mükerrer kuralı (onaylıysa) birini çıkarır.`),
        opt('replace', 'Tamamen değiştir', `Yalnızca yeni dosyanın ${formatCount(state.incoming.rows.length)} satırı kalır.`),
      ]));
    }
    parts.push(effectEl, errorEl);
    body.replaceChildren(...parts);
    applyBtn.hidden = false;
    applyBtn.textContent = kind === 'refresh' ? 'Veriyi uygula' : 'Dashboard’u aç';
    refresh();
    announce(exact ? 'Tüm kolonlar eşleşti.' : `${formatCount(oldNames.filter((o) => !state.map[o]).length)} kolon eşleşmedi. Eşleştirmeyi kontrol et.`);
    (body.querySelector('.map-list select') ?? body.querySelector('input[type="radio"]:checked') ?? applyBtn).focus();
  }

  // ---------- Apply ----------

  async function apply() {
    const errors = mappingErrors(state.map, state.incoming.columns);
    if (errors.length) return;
    applyBtn.hidden = true;
    progress('Kurallar uygulanıyor…', 0);
    try {
      const merged = kind === 'refresh'
        ? mergeTables(base, state.incoming, state.map, state.mode)
        : mergeTables({ columns: oldNames, rows: [], source: {} }, state.incoming, state.map, 'replace');
      const key = newKey();
      const result = await applyConfigToTable({
        call: (type, payload, options) => workerHost.request(type, payload, options),
        table: { columns: merged.columns, rows: merged.rows, source: merged.source },
        config,
        key,
        id,
        name,
        progress: (p) => !closed && progress(p < 0.45 ? 'Kolon profili uygulanıyor…' : p < 0.75 ? 'Temizlik kuralları uygulanıyor…' : 'Temiz veri üretiliyor…', p),
      });
      if (closed) return;
      const notes = merged.stats.renamed.length ? [`${merged.stats.renamed.length} kolon eski adıyla kullanılıyor: ${merged.stats.renamed.map((r) => `“${r.from}” → “${r.to}”`).join(', ')}.`] : [];
      const raw = rawFromTable(merged, notes);
      commitResult(store, router, { raw, result });
      if (kind === 'open' && config.dashboard.theme) setTheme(config.dashboard.theme);
      showDone(merged.stats, result);
    } catch (err) {
      if (closed) return;
      showStart(`Uygulanamadı: ${err?.message ?? err}`);
    }
  }
  applyBtn.addEventListener('click', apply);

  function showDone(stats, result) {
    const c = result.clean.summary;
    const items = [];
    items.push(stats.mode === 'append'
      ? `Veri: ${formatCount(stats.baseRows)} mevcut + ${formatCount(stats.newRows)} yeni = ${formatCount(stats.totalRows)} ham satır; temizlikten sonra ${formatCount(c.cleanRows)} satır.`
      : `Veri: ${formatCount(stats.newRows)} ham satır; temizlikten sonra ${formatCount(c.cleanRows)} satır.`);
    items.push(result.pinned.length
      ? `Kolon profili uygulandı. Yeni veride farklı görünen ${formatCount(result.pinned.length)} kolon kayıtlı tipine sabitlendi: ${result.pinned.join(', ')}.`
      : 'Kolon profili uygulandı; tüm kolonlar kayıtlı tipleriyle okundu.');
    items.push(`Temizlik: ${formatCount(result.coverage.kept)} sorunda kayıtlı seçimin uygulandı.`);
    if (result.coverage.fresh.length) {
      items.push(`Yeni veride ${formatCount(result.coverage.fresh.length)} yeni sorun bulundu ve varsayılan seçimle uygulandı: ${result.coverage.fresh.map((f) => `${f.title}${f.column ? ` (${f.column})` : ''}`).join(', ')}. Temizlik adımında değiştirebilirsin.`);
    }
    if (result.missing.widgets.length) items.push(`Eksik kolon (${result.missing.columns.join(', ')}) yüzünden ${formatCount(result.missing.widgets.length)} widget işaretlendi: ${result.missing.widgets.map((w) => w.title).join(', ')}. Ayarlar’dan başka kolon seçebilir veya silebilirsin.`);
    if (result.missing.filters.length) items.push(`Kaldırılan filtre: ${result.missing.filters.join(', ')}.`);
    if (stats.extra.length) items.push(`Fazladan gelen kolonlar veriye eklendi: ${stats.extra.join(', ')}.`);
    const toClean = el('button', { type: 'button', class: 'btn', text: 'Temizlik adımında incele', onclick: () => { sheet.close(); router.go(2); } });
    const done = el('button', { type: 'button', class: 'btn btn-primary', id: 'flow-done', text: 'Dashboard’a dön', onclick: () => sheet.close() });
    body.replaceChildren(
      el('p', { class: 'flow-ok', role: 'status', text: kind === 'refresh' ? '✓ Yeni veri uygulandı. Dashboard düzeni korundu.' : '✓ Dashboard açıldı.' }),
      el('ul', { class: 'flow-notes' }, items.map((t) => el('li', { text: t }))),
      el('div', { class: 'row-actions' }, [done, result.coverage.fresh.length ? toClean : null]),
    );
    cancelBtn.textContent = 'Kapat';
    applyBtn.hidden = true;
    announce(kind === 'refresh' ? 'Yeni veri uygulandı.' : 'Dashboard açıldı.');
    done.focus();
  }

  // ---------- Start ----------

  if (useCurrent) {
    const raw = store.get('raw');
    state.incoming = raw;
    if (isExactMatch(oldNames, raw.columns)) {
      state.map = Object.fromEntries(oldNames.map((o) => [o, o]));
      state.how = Object.fromEntries(oldNames.map((o) => [o, 'exact']));
      apply();
    } else showMapping();
  } else showStart();
  return sheet;
}

function slug(s) {
  return String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => c.charCodeAt(0).toString(36));
}
