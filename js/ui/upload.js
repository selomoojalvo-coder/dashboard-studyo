// Step 1: upload screen. Drag-and-drop area, file picker, sample data, Excel
// sheet choice, progress with cancel, load summary, header-row choice and a
// preview of the first 20 rows. Parsing runs in the worker; this module only
// reads the file, talks to the worker and renders.
import { el } from './dom.js?v=10.1';
import { ACCEPT, LARGE_FILE_BYTES, LoadError, PREVIEW_ROWS, HEADER_SCAN_ROWS, SUPPORTED_TEXT, createRaw, detectFormat, extensionOf, isBlank } from '../io/loader.js?v=10.1';
import { formatBytes, formatCount } from '../locale/numbers.js?v=10.1';
import { workerHost } from '../core/worker-host.js?v=10.1';
import { openSavedList } from './saved-sheets.js?v=10.1';
import { saved } from './autosave.js?v=10.1';

const SAMPLES = {
  csv: { url: './sample-data/satis_ornek.csv', name: 'satis_ornek.csv', type: 'text/csv' },
  xlsx: { url: './sample-data/satis_ornek.xlsx', name: 'satis_ornek.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
};

// Reading takes the first 30 % of the bar, parsing in the worker the rest.
const READ_SHARE = 0.3;

function readWithProgress(file, onProgress, register) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    register(reader);
    reader.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new LoadError('Dosya okunamadı. Dosya taşınmış, silinmiş veya erişim izni yok olabilir.', 'read'));
    reader.onabort = () => reject(new LoadError('İptal edildi.', 'cancelled'));
    reader.readAsArrayBuffer(file);
  });
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

function rowSnippet(row) {
  const parts = (row ?? []).filter((v) => !isBlank(v)).slice(0, 3).map(cellText);
  if (parts.length === 0) return '(boş satır)';
  const text = parts.join(', ');
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

export function createUploadView({ store, router, worker: given }) {
  const worker = given ?? workerHost;
  const state = {
    phase: 'idle', // idle | reading | parsing | sheet | ready
    file: null,
    parsed: null,
    sheets: null,
    error: null,
    info: null,
  };
  let seq = 0;
  let reader = null;

  // ---------- Static structure ----------

  const input = el('input', { type: 'file', id: 'file-input', class: 'visually-hidden', accept: ACCEPT, tabindex: '-1', 'aria-hidden': 'true' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = ''; // allow choosing the same file again
    if (file) loadFile(file);
  });

  const pickBtn = el('button', { type: 'button', id: 'pick-file', class: 'btn btn-primary', text: 'Dosya seç', onclick: () => input.click() });
  const sampleBtn = el('button', { type: 'button', id: 'try-sample', class: 'btn', text: 'Örnek veriyle dene', onclick: () => loadSample('csv') });
  const sampleXlsxBtn = el('button', {
    type: 'button',
    id: 'try-sample-xlsx',
    class: 'btn-link',
    text: 'Excel örneğini dene (2 sayfa, rapor başlıklı)',
    onclick: () => loadSample('xlsx'),
  });

  const zone = el('div', { class: 'dropzone', id: 'dropzone' }, [
    el('p', { class: 'dz-title', text: 'Dosyanı buraya sürükleyip bırak' }),
    el('p', { class: 'dz-or', text: 'veya' }),
    el('div', { class: 'dz-actions' }, [pickBtn, sampleBtn]),
    el('p', { class: 'dz-formats', text: `${SUPPORTED_TEXT.replace(' veya ', ', ')}. iPhone ve iPad’de Dosyalar uygulamasından da seçebilirsin.` }),
    sampleXlsxBtn,
    input,
  ]);

  let dragDepth = 0;
  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    zone.classList.add('is-drag');
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) zone.classList.remove('is-drag');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    zone.classList.remove('is-drag');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    loadFile(files[0], files.length > 1 ? `${files.length} dosya bırakıldı; yalnızca ilki (${files[0].name}) yükleniyor.` : null);
  });
  // A file dropped outside the zone must not make the browser navigate away.
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (e) => {
      if (!zone.contains(e.target)) e.preventDefault();
    });
  }

  const statusEl = el('div', { class: 'upload-status', id: 'upload-status', hidden: true });
  const errorEl = el('div', { class: 'upload-error', id: 'upload-error', role: 'alert' });
  const sheetEl = el('div', { id: 'sheet-picker' });
  const summaryEl = el('div', { id: 'upload-summary' });
  const liveEl = el('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });

  // Step 10: start from a saved dashboard (its rules are applied to a file).
  const savedEl = el('p', { class: 'upload-saved' });
  const renderSaved = () => {
    const n = saved.list().length;
    savedEl.replaceChildren(...(n ? [el('button', { type: 'button', class: 'btn', id: 'open-saved', text: `Kayıtlı dashboard’larım (${formatCount(n)})`, onclick: () => openSavedList({ store, router }) }), el('span', { class: 'hint', text: ' Kayıtlı bir dashboard’un kurallarını yeni bir dosyaya uygula.' })] : []));
  };
  renderSaved();
  store.subscribe('dashboard', renderSaved);

  const root = el('div', { class: 'upload' }, [zone, savedEl, statusEl, errorEl, sheetEl, summaryEl, liveEl]);

  // ---------- Loading ----------

  function announce(text) {
    liveEl.textContent = text;
  }

  function setError(message) {
    state.error = message;
    renderError();
  }

  async function loadSample(key) {
    const sample = SAMPLES[key];
    const my = ++seq;
    setError(null);
    showProgress('Örnek veri indiriliyor…', 0, false);
    try {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      if (my !== seq) return;
      await loadFile(new File([blob], sample.name, { type: sample.type }));
    } catch {
      if (my !== seq) return;
      hideProgress();
      setError('Örnek veri indirilemedi. İnternet bağlantını kontrol edip tekrar dene.');
    }
  }

  async function loadFile(file, info = null, sheet = null) {
    const my = ++seq;
    state.info = info;
    setError(null);

    // Fail fast on unsupported extensions, before reading the whole file.
    try {
      if (extensionOf(file.name)) detectFormat(file.name);
      if (file.size === 0) throw new LoadError('Dosya boş (0 bayt). Başka bir dosya seç.', 'empty');
    } catch (err) {
      hideProgress();
      setError(err.message);
      return;
    }

    state.file = file;
    state.phase = 'reading';
    sheetEl.replaceChildren();
    const big = file.size > LARGE_FILE_BYTES ? `Büyük dosya (${formatBytes(file.size)}): okuma biraz sürebilir.` : null;
    showProgress(`Okunuyor: ${file.name}`, 0, true, big);
    announce(`${file.name} okunuyor.`);

    try {
      const buffer = await readWithProgress(
        file,
        (p) => my === seq && updateProgress(p * READ_SHARE),
        (r) => (reader = r),
      );
      reader = null;
      if (my !== seq) return;

      state.phase = 'parsing';
      showProgress(`Ayrıştırılıyor: ${file.name}`, READ_SHARE, true, big);
      const result = await worker.request(
        'parse',
        { name: file.name, bytes: buffer, sheet },
        { transfer: [buffer], onProgress: (p) => my === seq && updateProgress(READ_SHARE + (1 - READ_SHARE) * p) },
      );
      if (my !== seq) return;
      hideProgress();

      if (result.kind === 'sheets') {
        state.phase = 'sheet';
        state.sheets = result.sheets;
        renderSheetPicker();
        announce(`Bu Excel dosyasında ${result.sheets.length} sayfa var. Yüklenecek sayfayı seç.`);
        return;
      }
      state.parsed = result;
      applyChoice(result.detection);
    } catch (err) {
      if (my !== seq) return; // cancelled or superseded
      hideProgress();
      state.phase = store.get('raw') ? 'ready' : 'idle';
      setError(err?.message || 'Dosya yüklenemedi.');
    }
  }

  function cancel() {
    seq++;
    if (reader) {
      reader.abort();
      reader = null;
    }
    if (state.phase === 'parsing') worker.restart();
    state.phase = store.get('raw') ? 'ready' : 'idle';
    hideProgress();
    announce('Yükleme iptal edildi.');
    setError(null);
    state.error = null;
    errorEl.replaceChildren(el('p', { class: 'note', text: store.get('raw') ? 'Yükleme iptal edildi. Önceki veri korunuyor.' : 'Yükleme iptal edildi.' }));
    pickBtn.focus();
  }

  // Builds the raw table for a header choice and writes it (frozen) to the store.
  function applyChoice(choice) {
    let raw;
    try {
      raw = createRaw(state.parsed, choice);
    } catch (err) {
      setError(err.message);
      return;
    }
    // New raw data invalidates everything derived from the previous data.
    store.set('profile', null);
    store.set('cleanPlan', null);
    store.set('clean', null);
    store.set('derived', []);
    store.set('dashboard', null);
    state.ownRaw = raw;
    store.set('raw', raw);
    router.setComplete(0, false);
    router.setComplete(0, true);

    state.phase = 'ready';
    renderSummary();
    announce(`${raw.source.name} yüklendi: ${formatCount(raw.rows.length)} satır, ${formatCount(raw.columns.length)} kolon.`);
  }

  // ---------- Rendering ----------

  let barEl = null;
  let pctEl = null;

  function showProgress(label, value, cancellable, extra = null) {
    statusEl.hidden = false;
    barEl = el('progress', { id: 'upload-progress', max: '100', value: String(Math.round(value * 100)), 'aria-labelledby': 'upload-progress-label' });
    pctEl = el('span', { class: 'pct', text: `%${Math.round(value * 100)}` });
    statusEl.replaceChildren(
      el('div', { class: 'progress-head' }, [el('span', { id: 'upload-progress-label', text: label }), pctEl]),
      el('div', { class: 'progress-row' }, [
        barEl,
        cancellable ? el('button', { type: 'button', id: 'cancel-upload', class: 'btn', text: 'İptal', onclick: cancel }) : null,
      ]),
      extra ? el('p', { class: 'warn-inline', text: extra }) : null,
    );
  }

  function updateProgress(value) {
    if (!barEl) return;
    const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
    barEl.value = pct;
    pctEl.textContent = `%${pct}`;
  }

  function hideProgress() {
    statusEl.hidden = true;
    statusEl.replaceChildren();
    barEl = null;
    pctEl = null;
  }

  function renderError() {
    if (!state.error) {
      errorEl.replaceChildren();
      return;
    }
    const keep = store.get('raw') ? ' Önceki veri korunuyor.' : '';
    errorEl.replaceChildren(el('div', { class: 'error-box' }, [el('strong', { text: 'Yüklenemedi. ' }), `${state.error}${keep}`]));
  }

  function renderSheetPicker() {
    const name = state.file?.name ?? '';
    const current = state.parsed?.source?.name === name ? state.parsed.source.sheetName : null;
    const radios = state.sheets.map((sheet, i) =>
      el('label', { class: 'check sheet-option' }, [
        el('input', { type: 'radio', name: 'sheet', value: sheet, checked: current ? sheet === current : i === 0 }),
        sheet,
      ]),
    );
    const form = el(
      'form',
      {
        class: 'card sheet-card',
        onsubmit: (e) => {
          e.preventDefault();
          const chosen = new FormData(e.target).get('sheet');
          if (chosen && state.file) loadFile(state.file, null, chosen);
        },
      },
      [
        el('fieldset', {}, [
          el('legend', { text: `“${name}” dosyasında ${state.sheets.length} sayfa var. Hangisini yükleyelim?` }),
          ...radios,
        ]),
        el('div', { class: 'row-actions' }, [
          el('button', { type: 'submit', class: 'btn btn-primary', text: 'Bu sayfayı yükle' }),
          el('button', {
            type: 'button',
            class: 'btn',
            text: 'Vazgeç',
            onclick: () => {
              state.phase = store.get('raw') ? 'ready' : 'idle';
              sheetEl.replaceChildren();
              pickBtn.focus();
            },
          }),
        ]),
      ],
    );
    sheetEl.replaceChildren(form);
    form.querySelector('input:checked')?.focus();
  }

  function fact(label, value) {
    return [el('div', {}, [el('dt', { text: label }), el('dd', { text: value })])];
  }

  function headerControl(raw) {
    const parsed = state.parsed;
    const select = el('select', { id: 'header-row', disabled: raw.header.locked });
    const scan = Math.min(parsed.matrix.length, HEADER_SCAN_ROWS);
    for (let i = 0; i < scan; i++) {
      const suggested = raw.header.suggestedRow === i ? ' (önerilen)' : '';
      select.append(el('option', { value: String(i), text: `${i + 1}. satır${suggested}: ${rowSnippet(parsed.matrix[i])}` }));
    }
    const noneSuggested = raw.header.suggestedRow === -1 ? ' (önerilen)' : '';
    select.append(el('option', { value: 'none', text: `Başlık yok: Kolon 1, Kolon 2…${noneSuggested}` }));
    select.value = raw.header.hasHeader ? String(raw.header.row) : 'none';
    select.addEventListener('change', () => {
      const v = select.value;
      applyChoice(v === 'none' ? { headerRow: -1, hasHeader: false } : { headerRow: Number(v), hasHeader: true });
      document.getElementById('header-row')?.focus();
    });
    return el('div', { class: 'field' }, [
      el('label', { for: 'header-row', text: 'Başlık satırı' }),
      select,
      el('p', { class: 'hint', id: 'header-hint', text: raw.header.locked ? raw.header.reason : `Öneri: ${raw.header.reason}` }),
    ]);
  }

  function previewTable(raw) {
    const head = el('tr', {}, [el('th', { scope: 'col', class: 'rownum', text: '#' }), ...raw.columns.map((c) => el('th', { scope: 'col', text: c }))]);
    const body = raw.rows.slice(0, PREVIEW_ROWS).map((row, i) =>
      el('tr', {}, [
        el('th', { scope: 'row', class: 'rownum', text: String(i + 1) }),
        ...row.map((v) => {
          const text = cellText(v);
          const numeric = typeof v === 'number';
          return el('td', { class: numeric ? 'num' : null, title: text.length > 24 ? text : null, text });
        }),
      ]),
    );
    const shown = Math.min(PREVIEW_ROWS, raw.rows.length);
    return [
      el('div', { class: 'tw', tabindex: '0', role: 'region', 'aria-labelledby': 'preview-caption' }, [
        el('table', { class: 'preview' }, [
          el('caption', { id: 'preview-caption', class: 'visually-hidden', text: `İlk ${shown} satırın önizlemesi` }),
          el('thead', {}, [head]),
          el('tbody', {}, body),
        ]),
      ]),
      el('p', { class: 'hint', text: `Önizleme: ilk ${formatCount(shown)} satır (toplam ${formatCount(raw.rows.length)}). Tablo yana kaydırılabilir.` }),
    ];
  }

  // Data loaded from the dashboard ("Yeni veri yükle", a saved dashboard).
  store.subscribe('raw', (raw) => {
    if (!raw || raw === state.ownRaw) return;
    state.parsed = null;
    state.phase = 'ready';
    sheetEl.replaceChildren();
    const facts = [...fact('Dosya', raw.source?.name ?? '–'), ...fact('Satır', formatCount(raw.rows.length)), ...fact('Kolon', formatCount(raw.columns.length))];
    summaryEl.replaceChildren(
      el('section', { class: 'card upload-summary', 'aria-labelledby': 'summary-title' }, [
        el('h3', { id: 'summary-title', text: 'Yükleme özeti' }),
        el('p', { class: 'hint', text: 'Bu veri dashboard üzerinden yüklendi; kayıtlı kurallar uygulandı.' }),
        el('dl', { class: 'facts' }, facts),
        raw.notes?.length ? el('div', { class: 'ins' }, [el('ul', {}, raw.notes.map((n) => el('li', { text: n })))]) : null,
        el('div', { class: 'row-actions' }, [el('button', { type: 'button', class: 'btn', text: 'Başka dosya yükle', onclick: () => input.click() })]),
      ]),
    );
  });

  function renderSummary() {
    const raw = store.get('raw');
    if (!raw || !state.parsed) {
      summaryEl.replaceChildren();
      return;
    }
    const s = raw.source;
    const facts = [
      ...fact('Dosya', s.name),
      ...fact('Boyut', formatBytes(s.size)),
      ...fact('Biçim', s.sheetName ? `${s.formatLabel} · Sayfa: ${s.sheetName}` : s.formatLabel),
      ...fact('Satır', formatCount(raw.rows.length)),
      ...fact('Kolon', formatCount(raw.columns.length)),
    ];
    if (s.format !== 'json' && s.delimiterLabel) facts.push(...fact('Ayraç', s.delimiterLabel));
    if (s.encodingLabel) facts.push(...fact('Kodlama', s.encodingFallback ? `${s.encodingLabel} (UTF-8 yerine)` : s.encodingLabel));
    if (s.lineEndingLabel) facts.push(...fact('Satır sonu', s.lineEndingLabel));
    facts.push(...fact('Başlık', raw.header.hasHeader ? `${raw.header.row + 1}. satır` : 'Yok (Kolon 1, Kolon 2…)'));

    const notes = [...(state.info ? [state.info] : []), ...raw.notes];
    if (raw.renamed.length) {
      const list = raw.renamed.map((r) => `${r.from ? `“${r.from}”` : '(boş)'} → “${r.to}”`).join(', ');
      notes.push(`${raw.renamed.length} kolon adı benzersiz yapıldı: ${list}.`);
    }

    const actions = [el('button', { type: 'button', class: 'btn', text: 'Başka dosya yükle', onclick: () => input.click() })];
    if (s.sheets?.length > 1) {
      actions.push(
        el('button', {
          type: 'button',
          class: 'btn',
          text: 'Başka sayfa seç',
          onclick: () => {
            state.sheets = s.sheets;
            renderSheetPicker();
          },
        }),
      );
    }

    summaryEl.replaceChildren(
      el('section', { class: 'card upload-summary', 'aria-labelledby': 'summary-title' }, [
        el('h3', { id: 'summary-title', text: 'Yükleme özeti' }),
        el('dl', { class: 'facts' }, facts),
        raw.warnings.length ? el('div', { class: 'warn-box' }, [el('strong', { text: 'Uyarı' }), el('ul', {}, raw.warnings.map((w) => el('li', { text: w })))]) : null,
        notes.length ? el('div', { class: 'ins' }, [el('ul', {}, notes.map((n) => el('li', { text: n })))]) : null,
        headerControl(raw),
        ...previewTable(raw),
        el('div', { class: 'row-actions' }, actions),
      ]),
    );
  }

  return { el: root };
}
