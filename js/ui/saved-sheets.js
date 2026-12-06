// "Dashboard'u kaydet" and "Kayıtlı dashboard'lar" (step 10).
// The open dashboard is saved automatically in this browser (ui/autosave.js);
// here it can be renamed, downloaded as JSON or a JSON file loaded. The list
// opens, renames and deletes saved dashboards. Files and entries hold rules
// only, never data.
import { el } from './dom.js?v=11.0';
import { openSheet } from './sheet.js?v=11.0';
import { downloadText, pickFile } from './download.js?v=11.0';
import { saved, saveNow, currentConfig, dashboardName, isLive, autosaveStatus, onAutosave } from './autosave.js?v=11.0';
import { configToJSON, parseConfig, expectedColumns } from '../io/config.js?v=11.0';
import { newId } from '../io/saved.js?v=11.0';
import { exportFileName } from '../io/exporter.js?v=11.0';
import { templateById } from '../templates/definitions.js?v=11.0';
import { openDataFlow } from './data-flow.js?v=11.0';
import { formatCount } from '../locale/numbers.js?v=11.0';

const timeFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? timeFmt.format(d) : '–';
};

function statusText(s) {
  if (!saved.persistent) return 'Bu tarayıcı kalıcı kayda izin vermiyor (ör. gizli mod). Kayıtlar sekme kapanınca silinir; JSON olarak indirip saklayabilirsin.';
  if (s.state === 'error') return s.error;
  if (s.state === 'pending') return 'Kaydediliyor…';
  if (s.state === 'saved' && s.at) return `Otomatik kaydedildi · ${new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(s.at)}`;
  return 'Değişiklikler bu tarayıcıda otomatik kaydedilir.';
}

function contents(config) {
  const d = config.dashboard;
  const parts = [
    `Şablon: ${templateById(d.template)?.name ?? d.template}`,
    `${formatCount(d.widgets.length)} widget`,
  ];
  if (d.derived?.length) parts.push(`${formatCount(d.derived.length)} hesaplanan kolon`);
  const rules = config.cleaning.filter((r) => r.enabled).length;
  parts.push(`${formatCount(rules)} onaylı temizlik kuralı`);
  const typed = config.profile.filter((c) => c.override).length;
  if (typed) parts.push(`${formatCount(typed)} tip/rol düzeltmesi`);
  parts.push(`${formatCount(expectedColumns(config).length)} kolon`);
  return parts.join(' · ');
}

// A JSON file -> a saved entry (a new id if this browser already has that id).
function importFile(file, { onDone, onError }) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const config = parseConfig(String(reader.result));
      const id = !config.id || saved.get(config.id) ? newId() : config.id;
      const entry = saved.put({ ...config, id, name: config.name || file.name.replace(/\.json$/i, '') });
      if (!entry) throw new Error(saved.lastError ?? 'Kaydedilemedi.');
      onDone(entry);
    } catch (err) {
      onError(err.message);
    }
  };
  reader.onerror = () => onError('Dosya okunamadı.');
  reader.readAsText(file);
}

// ---------- Save ----------

export function openSaveSheet({ store, router }) {
  saveNow();
  const d = store.get('dashboard');
  const nameIn = el('input', { type: 'text', id: 'save-name', value: dashboardName(d), maxlength: '80', autocomplete: 'off', spellcheck: 'false' });
  const statusEl = el('p', { class: 'hint save-status', role: 'status' });
  const msgEl = el('p', { class: 'flow-error', role: 'alert' });
  const okEl = el('p', { class: 'flow-ok', role: 'status' });
  const contentsEl = el('p', { class: 'hint' });
  const paint = () => {
    statusEl.textContent = statusText(autosaveStatus());
    if (isLive(store)) contentsEl.textContent = `Kaydedilenler: ${contents(currentConfig(store))}, palet, tema ve filtreler. Veri satırı kaydedilmez.`;
  };
  const off = onAutosave(paint);

  const rename = () => {
    const v = nameIn.value.trim();
    if (!v) {
      msgEl.textContent = 'Ad boş olamaz.';
      return;
    }
    msgEl.textContent = '';
    const cur = store.get('dashboard');
    if (v !== dashboardName(cur)) store.set('dashboard', { ...cur, name: v });
    saveNow();
  };
  nameIn.addEventListener('change', rename);
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rename(); } });

  const jsonBtn = el('button', { type: 'button', class: 'btn btn-primary', id: 'save-json', text: 'JSON indir' });
  jsonBtn.addEventListener('click', () => {
    rename();
    const config = currentConfig(store);
    const file = exportFileName(config.name, { ext: 'json' });
    downloadText(file, configToJSON(config), 'application/json');
    okEl.textContent = `İndirildi: ${file}`;
  });
  const loadBtn = el('button', { type: 'button', class: 'btn', id: 'save-load', text: 'JSON yükle' });
  loadBtn.addEventListener('click', () => pickFile({
    accept: '.json,application/json',
    onFile: (file) => importFile(file, {
      onDone: (entry) => {
        sheet.close();
        openSavedList({ store, router, highlight: entry.id, message: `“${entry.name}” yüklendi ve listeye eklendi.` });
      },
      onError: (m) => { msgEl.textContent = m; okEl.textContent = ''; },
    }),
  }));
  const listBtn = el('button', { type: 'button', class: 'btn', text: 'Kayıtlı dashboard’lar', onclick: () => { sheet.close(); openSavedList({ store, router }); } });
  const close = el('button', { type: 'button', class: 'btn', text: 'Kapat' });

  const body = el('div', { class: 'save' }, [
    el('div', { class: 'field' }, [el('label', { for: nameIn.id, text: 'Dashboard adı' }), nameIn, el('p', { class: 'hint', text: 'Dosya adlarında da kullanılır.' })]),
    statusEl,
    contentsEl,
    el('h3', { class: 'flow-h', text: 'Dosya olarak' }),
    el('p', { class: 'hint', text: 'Yapılandırmayı JSON dosyası olarak indirip başka bir cihazda veya tarayıcıda yükleyebilirsin. Dosyada yalnızca kurallar vardır; veri yoktur.' }),
    el('div', { class: 'row-actions' }, [jsonBtn, loadBtn, listBtn]),
    okEl,
    msgEl,
  ]);
  const sheet = openSheet({ title: 'Dashboard’u kaydet', body, footer: [close], onClose: off });
  close.addEventListener('click', () => sheet.close());
  paint();
  nameIn.focus();
  return sheet;
}

// ---------- Saved list ----------

export function openSavedList({ store, router, highlight = null, message = null }) {
  saveNow();
  const listEl = el('ul', { class: 'saved-list' });
  const msgEl = el('p', { class: 'flow-error', role: 'alert' });
  const okEl = el('p', { class: 'flow-ok', role: 'status', text: message ?? '' });
  let editing = null; // id being renamed
  let confirming = null; // id asking "delete?"
  let choosing = null; // id asking "current data or new file?"
  let focusAfter = highlight ? `saved-open-${highlight}` : null;

  const hasData = () => Boolean(store.get('raw') && store.get('clean'));
  const currentId = () => store.get('dashboard')?.id ?? null;

  function open(entry, useCurrent) {
    sheet.close();
    openDataFlow({ store, router, kind: 'open', config: entry.config, id: entry.id, name: entry.name, useCurrent });
  }

  function item(entry) {
    const id = entry.id;
    const isCurrent = id === currentId() && isLive(store);
    const head = el('div', { class: 'saved-head' }, [
      el('span', { class: 'saved-name', text: entry.name }),
      isCurrent ? el('span', { class: 'badge badge-cur', text: 'Şu an açık' }) : null,
    ]);
    const meta = el('p', { class: 'hint', text: `${contents(entry.config)} · Son değişiklik: ${when(entry.updatedAt)}` });
    let actions;
    if (editing === id) {
      const input = el('input', { type: 'text', id: `saved-name-${id}`, value: entry.name, maxlength: '80', 'aria-label': 'Yeni ad', autocomplete: 'off' });
      const ok = () => {
        if (!saved.rename(id, input.value)) {
          msgEl.textContent = input.value.trim() ? saved.lastError ?? 'Yeniden adlandırılamadı.' : 'Ad boş olamaz.';
          return;
        }
        if (isCurrent) store.set('dashboard', { ...store.get('dashboard'), name: input.value.trim() });
        editing = null;
        focusAfter = `saved-rename-${id}`;
        okEl.textContent = `Yeni ad: ${input.value.trim()}`;
        render();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); ok(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing = null; focusAfter = `saved-rename-${id}`; render(); }
      });
      actions = el('div', { class: 'saved-actions' }, [
        input,
        el('button', { type: 'button', class: 'btn btn-primary', text: 'Kaydet', onclick: ok }),
        el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { editing = null; focusAfter = `saved-rename-${id}`; render(); } }),
      ]);
      focusAfter = input.id;
    } else if (confirming === id) {
      actions = el('div', { class: 'saved-actions saved-confirm', role: 'group', 'aria-label': 'Silme onayı' }, [
        el('span', { text: `“${entry.name}” silinsin mi? Geri alınamaz.` }),
        el('button', { type: 'button', class: 'btn btn-danger', id: `saved-del-yes-${id}`, text: 'Evet, sil', onclick: () => {
          if (!saved.remove(id)) { msgEl.textContent = saved.lastError ?? 'Silinemedi.'; return; }
          confirming = null;
          okEl.textContent = `“${entry.name}” silindi.`;
          focusAfter = null;
          render();
        } }),
        el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { confirming = null; focusAfter = `saved-del-${id}`; render(); } }),
      ]);
      focusAfter = `saved-del-yes-${id}`;
    } else if (choosing === id) {
      const name = store.get('raw')?.source?.name ?? 'yüklü veri';
      actions = el('div', { class: 'saved-actions', role: 'group', 'aria-label': 'Hangi veriyle açılsın?' }, [
        el('button', { type: 'button', class: 'btn btn-primary', id: `saved-cur-${id}`, text: `Mevcut veriyle aç (${name})`, onclick: () => open(entry, true) }),
        el('button', { type: 'button', class: 'btn', text: 'Yeni dosya seç', onclick: () => open(entry, false) }),
        el('button', { type: 'button', class: 'btn', text: 'Vazgeç', onclick: () => { choosing = null; focusAfter = `saved-open-${id}`; render(); } }),
      ]);
      focusAfter = `saved-cur-${id}`;
    } else {
      actions = el('div', { class: 'saved-actions' }, [
        el('button', { type: 'button', class: 'btn btn-primary', id: `saved-open-${id}`, text: isCurrent ? 'Açık' : 'Aç', disabled: isCurrent, onclick: () => {
          if (hasData()) { choosing = id; render(); } else open(entry, false);
        } }),
        el('button', { type: 'button', class: 'btn', id: `saved-rename-${id}`, text: 'Yeniden adlandır', onclick: () => { editing = id; render(); } }),
        el('button', { type: 'button', class: 'btn', id: `saved-json-${id}`, text: 'JSON indir', onclick: () => downloadText(exportFileName(entry.name, { ext: 'json' }), configToJSON(entry.config), 'application/json') }),
        el('button', { type: 'button', class: 'btn', id: `saved-del-${id}`, text: 'Sil', disabled: isCurrent, title: isCurrent ? 'Açık dashboard silinemez; önce başka bir dashboard aç.' : null, onclick: () => { confirming = id; render(); } }),
      ]);
    }
    return el('li', { class: `saved-item${highlight === id ? ' is-new' : ''}` }, [head, meta, actions]);
  }

  function render() {
    const items = saved.list();
    listEl.replaceChildren(...(items.length ? items.map(item) : [el('li', { class: 'saved-empty' }, [el('p', { text: 'Henüz kayıtlı dashboard yok. Bir şablon seçtiğinde dashboard otomatik kaydedilir.' })])]));
    if (focusAfter) document.getElementById(focusAfter)?.focus();
    focusAfter = null;
  }

  const loadBtn = el('button', { type: 'button', class: 'btn', id: 'saved-load', text: 'JSON yükle' });
  loadBtn.addEventListener('click', () => pickFile({
    accept: '.json,application/json',
    onFile: (file) => importFile(file, {
      onDone: (entry) => { highlight = entry.id; focusAfter = `saved-open-${entry.id}`; msgEl.textContent = ''; okEl.textContent = `“${entry.name}” yüklendi ve listeye eklendi.`; render(); },
      onError: (m) => { msgEl.textContent = m; okEl.textContent = ''; },
    }),
  }));
  const close = el('button', { type: 'button', class: 'btn', text: 'Kapat' });
  const body = el('div', { class: 'saved' }, [
    el('p', { class: 'hint', text: saved.persistent
      ? 'Kayıtlar yalnızca bu tarayıcıda durur ve veri içermez. Açtığında kolon tipleri, temizlik kuralları ve dashboard düzeni seçtiğin veriye uygulanır.'
      : 'Bu tarayıcı kalıcı kayda izin vermiyor (ör. gizli mod): liste sekme kapanınca silinir. Saklamak için JSON indir.' }),
    okEl,
    msgEl,
    listEl,
  ]);
  const sheet = openSheet({ title: 'Kayıtlı dashboard’lar', body, footer: [loadBtn, close], wide: true });
  close.addEventListener('click', () => sheet.close());
  render();
  if (!highlight) (listEl.querySelector('button:not([disabled])') ?? loadBtn).focus();
  return sheet;
}
