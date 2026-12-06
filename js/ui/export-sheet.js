// "CSV indir" (step 10): what to download (all clean data, only the filtered
// rows, one widget's aggregated data, the insights, the cleaning report),
// with or without calculated columns, and the file settings: delimiter,
// decimal separator (never the same as the delimiter: choosing one switches
// the other), date format, UTF-8 BOM.
// A preview shows the first lines exactly as they will be written.
import { el } from './dom.js?v=10.1';
import { openSheet } from './sheet.js?v=10.1';
import { downloadText } from './download.js?v=10.1';
import { DELIMITERS, DECIMALS, DATE_FORMATS, exportOptions, normalizeOptions, optionsError, exportableColumns, tableToCSV, valuesToCSV, exportFileName, BOM } from '../io/exporter.js?v=10.1';
import { cleanReportRows } from '../clean/cleaner.js?v=10.1';
import { resultRows } from '../analysis/narrative.js?v=10.1';
import { chartType } from '../charts/registry.js?v=10.1';
import { formatCount } from '../locale/numbers.js?v=10.1';

// v2: the default changed to ',' + '.' (older saved choices are not reused).
const PREFS = 'dashboard-studyo.export.v2';
const PREVIEW_ROWS = 4;

function readPrefs() {
  try {
    return exportOptions(JSON.parse(localStorage.getItem(PREFS) ?? '{}'));
  } catch {
    return exportOptions();
  }
}
function savePrefs(o) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(o));
  } catch {
    /* storage can be blocked */
  }
}

// A widget's aggregated data (the same table as its "Tablo olarak göster").
export function widgetData(widget, table) {
  const mod = chartType(widget.type)?.module;
  if (!mod?.prepare || !mod?.data) return null;
  const model = mod.prepare(table, widget);
  if (model.empty) return null;
  const d = mod.data(model, widget);
  return [d.header, ...d.rows];
}

// ctx: { name, dashboard, raw, clean, working, filtered, derivedNames, insights() }
export function openExportSheet(ctx) {
  let opts = readPrefs();
  let what = 'filtered';
  let includeDerived = true;
  const exportable = ctx.dashboard.widgets.filter((w) => w.type !== 'insights' && chartType(w.type)?.module?.data);
  let widgetId = exportable[0]?.id ?? null;
  const filteredCount = ctx.filtered.rows.length;
  const allCount = ctx.working.rows.length;
  const hasDerived = ctx.derivedNames.size > 0;
  const uid = Math.random().toString(36).slice(2, 7);

  const radio = (group, value, label, hint, checked, onchange, disabled = false) => el('label', { class: `check exp-opt${disabled ? ' is-off' : ''}` }, [
    el('input', { type: 'radio', name: `${group}-${uid}`, value, checked, disabled, onchange }),
    el('span', {}, [el('span', { class: 'exp-label', text: label }), hint ? el('span', { class: 'hint', text: hint }) : null]),
  ]);

  // ----- What -----
  const widgetSel = el('select', { id: `exp-widget-${uid}`, 'aria-label': 'Widget', disabled: !exportable.length }, exportable.map((w) => el('option', { value: w.id, text: w.title || w.id })));
  widgetSel.addEventListener('change', () => { widgetId = widgetSel.value; update(); });
  const derivedChk = el('input', { type: 'checkbox', id: `exp-derived-${uid}`, checked: includeDerived, disabled: !hasDerived });
  derivedChk.addEventListener('change', () => { includeDerived = derivedChk.checked; update(); });
  const setWhat = (v) => () => { what = v; update(); };
  const whatBox = el('fieldset', { class: 'exp-group' }, [
    el('legend', { text: 'Ne indirilsin?' }),
    radio('what', 'all', 'Temiz verinin tamamı', `${formatCount(allCount)} satır`, what === 'all', setWhat('all')),
    radio('what', 'filtered', 'Yalnızca filtrelenmiş satırlar', filteredCount === allCount ? 'Şu an filtre yok: tüm satırlar' : `${formatCount(filteredCount)} / ${formatCount(allCount)} satır (etkin filtrelerle)`, what === 'filtered', setWhat('filtered')),
    el('label', { class: `check exp-sub${hasDerived ? '' : ' is-off'}`, for: derivedChk.id }, [derivedChk, el('span', {}, [
      el('span', { text: 'Hesaplanan kolonları dahil et' }),
      el('span', { class: 'hint', text: hasDerived ? `${formatCount(ctx.derivedNames.size)} hesaplanan kolon. “Toplamlar üzerinden” hesaplananlar satır değeri taşımadığı için yazılmaz.` : 'Bu dashboard’da hesaplanan kolon yok.' }),
    ])]),
    radio('what', 'widget', 'Tek bir widget’ın toplanmış verisi', exportable.length ? 'Filtrelenmiş veriden, grafikte görünen tablo' : 'Dışa aktarılabilir widget yok', what === 'widget', setWhat('widget'), !exportable.length),
    el('div', { class: 'field exp-sub' }, [widgetSel]),
    radio('what', 'insights', 'İçgörüler', 'Yönetici özeti, trend ve anomali yorumları, hesaplarıyla', what === 'insights', setWhat('insights')),
    radio('what', 'report', 'Temizlik raporu', 'Uygulanan ve bırakılan her kural', what === 'report', setWhat('report')),
  ]);

  // ----- Settings -----
  const select = (id, list, value, label) => {
    const s = el('select', { id: `${id}-${uid}` }, list.map((x) => el('option', { value: x.id, text: x.label })));
    s.value = value;
    return { s, box: el('div', { class: 'field' }, [el('label', { for: s.id, text: label }), s]) };
  };
  const delim = select('exp-delim', DELIMITERS, opts.delimiter, 'Alan ayracı');
  const dec = select('exp-dec', DECIMALS, opts.decimal, 'Ondalık ayracı');
  const datef = select('exp-date', DATE_FORMATS, opts.dateFormat, 'Tarih biçimi');
  const bomChk = el('input', { type: 'checkbox', id: `exp-bom-${uid}`, checked: opts.bom });
  const sepNote = el('p', { class: 'hint exp-note', 'aria-live': 'polite' });
  const change = (which) => () => {
    const before = { ...opts };
    opts = normalizeOptions({ delimiter: delim.s.value, decimal: dec.s.value, dateFormat: datef.s.value, bom: bomChk.checked }, which);
    delim.s.value = opts.delimiter;
    dec.s.value = opts.decimal;
    sepNote.textContent = (which === 'delimiter' && before.decimal !== opts.decimal) || (which === 'decimal' && before.delimiter !== opts.delimiter)
      ? `Ondalık ve alan ayracı aynı olamaz; ${which === 'delimiter' ? `ondalık ayracı “${opts.decimal}”` : `alan ayracı “${opts.delimiter}”`} yapıldı.`
      : '';
    savePrefs(opts);
    update();
  };
  delim.s.addEventListener('change', change('delimiter'));
  dec.s.addEventListener('change', change('decimal'));
  datef.s.addEventListener('change', change('date'));
  bomChk.addEventListener('change', change('bom'));
  const settings = el('fieldset', { class: 'exp-group exp-settings' }, [
    el('legend', { text: 'Dosya ayarları' }),
    el('div', { class: 'exp-grid' }, [delim.box, dec.box, datef.box]),
    sepNote,
    el('label', { class: 'check', for: bomChk.id }, [bomChk, el('span', {}, [
      el('span', { text: 'UTF-8 BOM ekle' }),
      el('span', { class: 'hint', text: 'Excel’de Türkçe karakterlerin (ç, ğ, ı, İ, ö, ş, ü) doğru görünmesi için açık bırak.' }),
    ])]),
    el('p', { class: 'hint', text: 'Varsayılan virgül + ondalık nokta: denendiği Excel’de kolonlar ve sayılar doğru açıldı. Bölge ayarı Türkçe olan bir Excel sayıları bölerse noktalı virgül + ondalık virgül seç.' }),
  ]);

  const fileEl = el('p', { class: 'exp-file' });
  const previewEl = el('pre', { class: 'exp-preview', tabindex: '0', 'aria-label': 'Dosyanın ilk satırları' });
  const errorEl = el('p', { class: 'flow-error', role: 'alert' });
  const dlBtn = el('button', { type: 'button', class: 'btn btn-primary', id: 'exp-download', text: 'CSV indir' });
  const cancel = el('button', { type: 'button', class: 'btn', text: 'Kapat' });

  const body = el('div', { class: 'exp' }, [
    whatBox,
    settings,
    el('div', { class: 'exp-out' }, [el('h3', { class: 'flow-h', text: 'Önizleme' }), fileEl, previewEl, errorEl]),
  ]);
  const sheet = openSheet({ title: 'CSV indir', body, footer: [cancel, dlBtn], wide: true });
  cancel.addEventListener('click', () => sheet.close());

  // ----- Building -----
  const part = () => ({ all: null, filtered: null, widget: 'widget', insights: 'icgoruler', report: 'temizlik-raporu' })[what];
  const fileName = () => {
    const w = what === 'widget' ? ctx.dashboard.widgets.find((x) => x.id === widgetId) : null;
    return exportFileName(ctx.name, { part: w ? w.title || 'widget' : part() });
  };

  async function build({ preview = false } = {}) {
    const limit = (rows) => (preview ? rows.slice(0, PREVIEW_ROWS + 1) : rows);
    if (what === 'all' || what === 'filtered') {
      const table = what === 'all' ? ctx.working : ctx.filtered;
      const columns = exportableColumns(table, { derived: includeDerived, derivedNames: ctx.derivedNames });
      return { csv: tableToCSV({ ...table, rows: limit(table.rows) }, { ...opts, columns }), rows: table.rows.length };
    }
    if (what === 'widget') {
      const w = ctx.dashboard.widgets.find((x) => x.id === widgetId);
      if (!w) throw new Error('Widget seçilmedi.');
      const rows = widgetData(w, ctx.filtered);
      if (!rows) throw new Error('Bu widget’ta gösterilecek veri yok.');
      return { csv: valuesToCSV(limit(rows), opts), rows: rows.length - 1 };
    }
    if (what === 'report') {
      const rows = cleanReportRows(ctx.clean, { fileName: ctx.raw?.source?.name ?? '' });
      return { csv: valuesToCSV(limit(rows), opts), rows: rows.length - 1 };
    }
    const result = await ctx.insights();
    if (!result) throw new Error('İçgörüler hesaplanamadı.');
    const rows = resultRows(result);
    return { csv: valuesToCSV(limit(rows), opts), rows: rows.length - 1 };
  }

  let token = 0;
  async function update() {
    widgetSel.disabled = what !== 'widget' || !exportable.length;
    derivedChk.disabled = !hasDerived || !(what === 'all' || what === 'filtered');
    const err = optionsError(opts);
    errorEl.textContent = err ?? '';
    dlBtn.disabled = Boolean(err);
    const my = ++token;
    fileEl.textContent = `Dosya adı: ${fileName()}`;
    previewEl.textContent = what === 'insights' ? 'İçgörüler hazırlanıyor…' : '';
    try {
      const { csv, rows } = await build({ preview: true });
      if (my !== token) return;
      const text = csv.replace(BOM, '').split('\r\n').slice(0, PREVIEW_ROWS + 1).join('\n');
      previewEl.textContent = `${opts.bom ? '[BOM] ' : ''}${text}${rows > PREVIEW_ROWS ? `\n… (toplam ${formatCount(rows)} satır)` : ''}`;
    } catch (e) {
      if (my !== token) return;
      previewEl.textContent = '';
      errorEl.textContent = e.message;
      dlBtn.disabled = true;
    }
  }

  dlBtn.addEventListener('click', async () => {
    dlBtn.disabled = true;
    try {
      const { csv, rows } = await build();
      downloadText(fileName(), csv, 'text/csv;charset=utf-8');
      errorEl.textContent = '';
      fileEl.textContent = `İndirildi: ${fileName()} (${formatCount(rows)} satır)`;
    } catch (e) {
      errorEl.textContent = e.message;
    } finally {
      dlBtn.disabled = Boolean(optionsError(opts));
    }
  });

  update();
  body.querySelector('input[type="radio"]:checked')?.focus();
  return sheet;
}
