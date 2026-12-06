// "Çevrimdışı anlık görüntü" (step 10): one HTML file with the charts as
// images, the KPI / table / insight cards as they look now, each widget's
// data table and the (filtered) data with a CSV link. Holds data, so a
// warning comes first and the download needs a second tap.
import { el } from './dom.js?v=11.0';
import { openSheet } from './sheet.js?v=11.0';
import { downloadText } from './download.js?v=11.0';
import { snapshotHTML, SNAPSHOT_ROW_LIMIT } from '../io/snapshot.js?v=11.0';
import { exportableColumns, tableRows, tableToCSV, exportFileName } from '../io/exporter.js?v=11.0';
import { activeChips } from '../templates/filters.js?v=11.0';
import { chartType } from '../charts/registry.js?v=11.0';
import { formatCount, formatValue } from '../locale/numbers.js?v=11.0';
import { currentTheme } from './theme.js?v=11.0';
import { debugLog } from '../core/debug.js?v=11.0';

// The app's stylesheets as text (same origin, so cssRules are readable).
function appCSS() {
  const out = [];
  for (const sheet of document.styleSheets) {
    try {
      out.push([...sheet.cssRules].map((r) => r.cssText).join('\n'));
    } catch {
      /* a stylesheet from another origin: skipped */
    }
  }
  return out.join('\n');
}

function dataOf(entry) {
  const { w, ctrl } = entry;
  const mod = chartType(w.type)?.module;
  const model = ctrl.model;
  if (!mod?.data || !model || model.empty) return null;
  const d = mod.data(model, w);
  if (!d?.header) return null;
  const text = (v, f) => (v === null || v === undefined ? '–' : typeof v === 'number' && f ? formatValue(v, { ...f, short: false }) : String(v));
  return { header: d.header.map((h) => h ?? ''), rows: d.rows.map((r) => r.map((v, i) => text(v, d.formats?.[i]))), numeric: d.header.map((_, i) => Boolean(d.formats?.[i])) };
}

function cardOf(entry) {
  const { w, ctrl } = entry;
  const card = ctrl.el;
  const base = {
    type: w.type,
    title: w.title ?? '',
    hint: card.querySelector(':scope > .hint')?.textContent ?? '',
    size: w.size ?? 'M',
    alt: card.querySelector('.wsummary')?.textContent ?? '',
    data: dataOf(entry),
  };
  const chart = ctrl.chart;
  if (chart && !chart.isDisposed?.()) {
    try {
      const bg = getComputedStyle(card).backgroundColor;
      return { ...base, kind: 'image', src: chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: bg }) };
    } catch {
      /* fall through to the HTML copy */
    }
  }
  const body = card.querySelector('.wbody')?.cloneNode(true);
  if (!body) return { ...base, kind: 'none' };
  // Every insight tab is shown in the file (there is no script to switch them).
  body.querySelectorAll('[role="tabpanel"][hidden]').forEach((p) => p.removeAttribute('hidden'));
  body.querySelectorAll('canvas, script, button, input, select, [role="tablist"]').forEach((n) => n.remove());
  for (const n of body.querySelectorAll('*')) {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || (a.name === 'href' && !String(a.value).startsWith('#'))) n.removeAttribute(a.name);
  }
  return { ...base, kind: 'html', html: body.innerHTML };
}

// ctx: { name, dashboard, raw, filtered, working, entries: [{ w, ctrl }], extent, derivedNames }
export function openSnapshotSheet(ctx) {
  const rows = ctx.filtered.rows.length;
  const filtered = rows !== ctx.working.rows.length;
  const okEl = el('p', { class: 'flow-ok', role: 'status' });
  const errEl = el('p', { class: 'flow-error', role: 'alert' });
  const dl = el('button', { type: 'button', class: 'btn btn-primary', id: 'snap-download', text: 'Anlık görüntüyü indir' });
  const close = el('button', { type: 'button', class: 'btn', text: 'Kapat' });
  const body = el('div', { class: 'snap' }, [
    el('div', { class: 'warn-box', role: 'note' }, [
      el('p', {}, [el('strong', { text: 'Bu dosya veri içerir. ' }), `İndirilen HTML dosyasının içinde grafikler ve ${filtered ? 'filtrelenmiş ' : ''}${formatCount(rows)} satırlık veri bulunur. Dosyayı paylaşırsan veri de paylaşılır.`]),
    ]),
    el('ul', { class: 'flow-notes' }, [
      el('li', { text: 'İnternet olmadan açılır; hiçbir sunucuya bağlanmaz (iPhone/iPad’de Dosyalar uygulamasında da görüntülenir).' }),
      el('li', { text: 'Grafikler şu anki görünümleriyle resim olarak, KPI, tablo ve içgörü kartları metin olarak gömülür. Her kartın altında “Tablo olarak göster” vardır.' }),
      el('li', { text: `Satırların ilk ${formatCount(Math.min(rows, SNAPSHOT_ROW_LIMIT))} tanesi sayfada görünür; tamamı dosyanın içindeki CSV bağlantısıyla indirilebilir.` }),
      filtered ? el('li', { text: 'Etkin filtreler uygulanmış haliyle kaydedilir.' }) : null,
    ]),
    okEl,
    errEl,
  ]);
  const sheet = openSheet({ title: 'Çevrimdışı anlık görüntü', body, footer: [close, dl] });
  close.addEventListener('click', () => sheet.close());

  dl.addEventListener('click', () => {
    dl.disabled = true;
    errEl.textContent = '';
    try {
      const t0 = performance.now();
      const table = ctx.filtered;
      const columns = exportableColumns(table, { derived: true, derivedNames: ctx.derivedNames });
      const text = tableRows({ ...table, rows: table.rows.slice(0, SNAPSHOT_ROW_LIMIT) }, { columns });
      const numeric = columns.map((c) => ['integer', 'decimal', 'currency', 'percent'].includes(c.type));
      const csvName = exportFileName(ctx.name);
      const src = ctx.raw?.source ?? {};
      const html = snapshotHTML({
        title: ctx.name,
        theme: currentTheme(),
        css: appCSS(),
        meta: [
          ['Veri', src.name ?? '–'],
          ['Satır', filtered ? `${formatCount(rows)} / ${formatCount(ctx.working.rows.length)} (filtreli)` : formatCount(rows)],
          ['Widget', formatCount(ctx.entries.length)],
        ],
        filters: activeChips(ctx.dashboard.filters, { extent: ctx.extent }).map((c) => c.label),
        cards: ctx.entries.map(cardOf),
        data: { header: text[0], rows: text.slice(1), numeric, total: rows },
        csv: tableToCSV(table, { columns }),
        csvName,
      });
      const file = exportFileName(ctx.name, { part: 'anlik-goruntu', ext: 'html' });
      downloadText(file, html, 'text/html;charset=utf-8');
      okEl.textContent = `İndirildi: ${file} (${formatCount(Math.round(html.length / 1024))} KB)`;
      debugLog(`Anlık görüntü: ${Math.round(html.length / 1024)} KB · ${(performance.now() - t0).toFixed(0)} ms`);
    } catch (err) {
      errEl.textContent = `Anlık görüntü hazırlanamadı: ${err.message}`;
    } finally {
      dl.disabled = false;
    }
  });
  dl.focus();
  return sheet;
}
