// Offline snapshot (step 10): one self-contained HTML file with the
// dashboard's charts (as images), KPI cards, tables, insights and the data.
// It opens without internet and without JavaScript (also in the iPhone /
// iPad Files preview): charts are PNG images, data tables sit in <details>,
// the full data is a CSV download link inside the file. A Content Security
// Policy forbids every network request.
// Pure module: builds the HTML text from plain values; ui/snapshot.js collects them.

export const SNAPSHOT_ROW_LIMIT = 500;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHTML = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

const EXTRA_CSS = `
body{margin:0;padding-bottom:env(safe-area-inset-bottom)}
.snap-head{background:var(--hdr);color:#fff;padding:14px max(16px,env(safe-area-inset-left)) 12px}
.snap-head h1{margin:0;font-size:19px;font-weight:600}
.snap-head p{margin:4px 0 0;color:var(--hdrM,#cfd8e3);font-size:12px}
.snap-main{max-width:1360px;margin:0 auto;padding:14px max(16px,env(safe-area-inset-right)) 24px max(16px,env(safe-area-inset-left))}
.snap-warn{border:1px solid var(--insBd);background:var(--insBg);color:var(--t1);border-radius:8px;padding:10px 12px;margin:0 0 12px;font-size:13px}
.snap-meta{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 0 12px;padding:0;list-style:none;color:var(--t2);font-size:12px}
.snap-meta b{color:var(--t1);font-weight:600}
.snap-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px;padding:0;list-style:none}
.snap-chips li{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:3px 10px;font-size:12px;color:var(--t1)}
.snap-img{display:block;width:100%;height:auto}
.snap-body .wtools,.snap-body button,.snap-body .wmenu-btn,.snap-body .ins-actions,.snap-body input,.snap-body select,.snap-body .tbl-tools,.snap-body .pager{display:none!important}
.snap-data{margin-top:16px}
.snap-data .tw{max-height:none}
.snap-dl{display:inline-block;margin:8px 0;padding:10px 14px;border-radius:8px;background:var(--accentInk,var(--accent));color:#fff;text-decoration:none;font-weight:600;min-height:24px}
.snap-foot{color:var(--t3);font-size:11.5px;margin-top:18px}
table{border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:4px 8px;border-bottom:1px solid var(--grid,#eee);text-align:left;font-size:12px}
th.num,td.num{text-align:right}
@media print{.snap-dl{display:none}details{display:block}}
`;

function tableHTML(t, caption, { limit = Infinity } = {}) {
  if (!t?.header?.length) return '';
  const nums = t.numeric ?? [];
  const head = t.header.map((h, i) => `<th scope="col"${nums[i] ? ' class="num"' : ''}>${escapeHTML(h)}</th>`).join('');
  const rows = t.rows.slice(0, limit).map((r) => `<tr>${r.map((v, i) => `<td${nums[i] ? ' class="num"' : ''}>${escapeHTML(v)}</td>`).join('')}</tr>`).join('\n');
  return `<div class="tw"><table><caption class="visually-hidden">${escapeHTML(caption)}</caption><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>`;
}

function cardHTML(c) {
  const size = /^(S|M|L|full)$/.test(c.size ?? '') ? c.size : 'M';
  let body = '';
  if (c.kind === 'image' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(c.src ?? '')) {
    body = `<img class="snap-img" src="${c.src}" alt="${escapeHTML(c.alt ?? c.title ?? '')}">`;
  } else if (c.kind === 'html' && c.html) {
    body = c.html;
  } else {
    body = `<p class="muted">${escapeHTML(c.alt || 'Gösterilecek veri yok.')}</p>`;
  }
  const data = c.data?.rows?.length
    ? `<details class="wdata"><summary>Tablo olarak göster</summary>${c.alt ? `<p class="wsummary">${escapeHTML(c.alt)}</p>` : ''}${tableHTML(c.data, `${c.title ?? ''}: veriler`, { limit: SNAPSHOT_ROW_LIMIT })}</details>`
    : '';
  return `<section class="card widget w-${size} wt-${escapeHTML(c.type ?? '')}">
<div class="whead"><h3>${escapeHTML(c.title ?? '')}</h3></div>
${c.hint ? `<p class="hint">${escapeHTML(c.hint)}</p>` : ''}
<div class="wbody snap-body">${body}</div>
${data}
</section>`;
}

// opts: { title, theme, css (the app's stylesheet text), meta: [[label, value]],
//   filters: [chip text], cards: [{ type, title, hint, size, kind: 'image' | 'html',
//   src, html, alt, data: { header, rows, numeric } }], data: { header, rows,
//   numeric, total }, csv (full data as CSV text), csvName, createdAt (Date) }
export function snapshotHTML(opts) {
  const created = opts.createdAt instanceof Date ? opts.createdAt : new Date();
  const when = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(created);
  const theme = /^[a-z-]+$/.test(opts.theme ?? '') ? opts.theme : 'light';
  const dark = theme === 'dark' || theme === 'oled';
  const total = opts.data?.total ?? opts.data?.rows?.length ?? 0;
  const shown = Math.min(opts.data?.rows?.length ?? 0, SNAPSHOT_ROW_LIMIT);
  const meta = (opts.meta ?? []).map(([k, v]) => `<li>${escapeHTML(k)}: <b>${escapeHTML(v)}</b></li>`).join('');
  const chips = opts.filters?.length ? `<ul class="snap-chips" aria-label="Etkin filtreler">${opts.filters.map((f) => `<li>${escapeHTML(f)}</li>`).join('')}</ul>` : '';
  const csvLink = opts.csv
    ? `<p><a class="snap-dl" download="${escapeHTML(opts.csvName ?? 'veri.csv')}" href="data:text/csv;charset=utf-8,${encodeURIComponent(opts.csv)}">Verinin tamamını CSV indir (${escapeHTML(total.toLocaleString('tr-TR'))} satır)</a></p>`
    : '';
  // A "<" inside the copied stylesheet could end the element early; CSS
  // allows the escape \3c instead.
  const css = String(opts.css ?? '').replace(/</g, '\\3c ');
  return `<!DOCTYPE html>
<html lang="tr" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="color-scheme" content="${dark ? 'dark' : 'light'}">
<meta name="generator" content="Dashboard Stüdyosu">
<title>${escapeHTML(opts.title ?? 'Dashboard')} · anlık görüntü</title>
<style>
${css}
${EXTRA_CSS}
</style>
</head>
<body>
<header class="snap-head">
<h1>${escapeHTML(opts.title ?? 'Dashboard')}</h1>
<p>Çevrimdışı anlık görüntü · ${escapeHTML(when)}</p>
</header>
<main class="snap-main">
<p class="snap-warn" role="note"><strong>Bu dosya veri içerir.</strong> Grafikler ve ${escapeHTML(total.toLocaleString('tr-TR'))} satırlık veri dosyanın içine gömülüdür. Paylaşmadan önce içeriğini kontrol et.</p>
${meta ? `<ul class="snap-meta">${meta}</ul>` : ''}
${chips}
<div class="wgrid dash-grid">
${(opts.cards ?? []).map(cardHTML).join('\n')}
</div>
${opts.data?.header?.length ? `<section class="card snap-data">
<h2 class="ins-title">Veri</h2>
<p class="hint">${shown < total ? `İlk ${escapeHTML(shown.toLocaleString('tr-TR'))} satır gösteriliyor; tamamı aşağıdaki CSV bağlantısında.` : `${escapeHTML(total.toLocaleString('tr-TR'))} satırın tamamı.`}</p>
${csvLink}
<details><summary>Satırları göster</summary>${tableHTML(opts.data, 'Veri', { limit: SNAPSHOT_ROW_LIMIT })}</details>
</section>` : ''}
<p class="snap-foot">Dashboard Stüdyosu ile oluşturuldu. Bu dosya internet bağlantısı olmadan açılır ve hiçbir sunucuya bağlanmaz.</p>
</main>
</body>
</html>
`;
}
