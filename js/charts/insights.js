// Insight panel (step 9): tabs Özet / Trend / Anomali with Turkish sentences
// computed in the analysis worker from the filtered data. Every sentence has
// a "Nasıl hesaplandı?" disclosure (method, formula, inputs). Anomalies can
// filter the detail table ("Tabloda göster"); the panel copies its text and
// downloads its insights as CSV.
//   widget.fields: { y: measure, x: time column, series: breakdown, target }
//   widget.grain: 'auto' | 'day' | 'week' | 'month' | 'quarter'
// ctx (from the dashboard): analyze(widget) -> Promise<result>,
//   changeWidget(next), focusRows({ id, label, rows }), focusId.
// Without ctx.analyze (editor preview) the analysis runs here on the table.
import { LIBS } from '../core/cdn.js?v=10.0';
import { configFromWidget, analysisChoices, runAnalysis } from '../analysis/engine.js?v=10.0';
import { resultText, resultRows, SEVERITY_LABELS } from '../analysis/narrative.js?v=10.0';
import { GRAIN_WORDS } from '../analysis/series.js?v=10.0';
import { toCSV } from '../io/exporter.js?v=10.0';
import { formatCount, formatValue } from '../locale/numbers.js?v=10.0';
import { el } from '../ui/dom.js?v=10.0';
import { baseOption, axisStyle, colorOf } from './common.js?v=10.0';

export const kind = 'html';

export function prepare(tbl, widget) {
  return { table: tbl, config: configFromWidget(tbl, widget), empty: !tbl.rows.length };
}

// The panel has its own copy / CSV buttons and is text already.
export const data = () => null;
export const summary = () => 'Yönetici özeti, trend ve anomali yorumları sekmelerde; her yorumun altında nasıl hesaplandığı yazar.';

const TABS = [
  { id: 'summary', label: 'Özet' },
  { id: 'trend', label: 'Trend' },
  { id: 'anomaly', label: 'Anomali' },
];
const GROUPS = { time: 'Zaman serisi', category: 'Kırılımlar', values: 'Değerler (IQR)' };
const VALUES_SHOWN = 6;

const state = new WeakMap(); // host -> { tab, seq, result, expanded: Set, chart }
let echartsPromise = null;
const loadECharts = () => (echartsPromise ??= import(LIBS.echarts.url));

let uid = 0;

function csvValue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number.parseFloat(v.toFixed(6))).replace('.', ',') : '';
  return v ?? '';
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older Safari / no permission: a hidden textarea and execCommand.
    const ta = el('textarea', { class: 'visually-hidden', readonly: true });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function calcBlock(x) {
  return el('details', { class: 'ins-how' }, [
    el('summary', { text: 'Nasıl hesaplandı?' }),
    el('div', { class: 'ins-how-body' }, [
      el('p', { text: x.calc.method }),
      el('p', { class: 'ins-formula' }, [el('span', { class: 'ins-k', text: 'Formül: ' }), el('code', { text: x.calc.formula })]),
      x.calc.inputs.length
        ? el('dl', { class: 'ins-inputs' }, x.calc.inputs.flatMap((i) => [el('dt', { text: i.label }), el('dd', { text: i.text })]))
        : null,
    ]),
  ]);
}

function itemEl(x, ctx) {
  const sevLabel = x.severity ? SEVERITY_LABELS[x.severity] : null;
  const canFocus = ctx.focusRows && x.rows?.length;
  const active = ctx.focusId === x.id;
  return el('li', { class: `ins-item${x.kind === 'insufficient' || x.kind.endsWith('none') ? ' is-note' : ''}${active ? ' is-focused' : ''}`, 'data-id': x.id }, [
    el('p', { class: 'ins-text' }, [
      sevLabel ? el('span', { class: `sev sev-${x.severity}`, text: sevLabel }) : null,
      el('span', { text: x.text }),
    ]),
    el('div', { class: 'ins-foot' }, [
      calcBlock(x),
      canFocus
        ? el('button', {
          type: 'button',
          class: 'btn btn-small ins-focus',
          'aria-pressed': String(active),
          text: active ? 'Tablo süzmesini kaldır' : `Tabloda göster (${formatCount(x.rows.length)} satır)`,
          onclick: () => ctx.focusRows(active ? null : { id: x.id, label: focusLabel(x), rows: x.rows }),
        })
        : null,
    ]),
  ]);
}

function focusLabel(x) {
  const d = x.data ?? {};
  if (x.kind === 'anomaly.time') return d.label;
  if (x.kind === 'anomaly.category') return `${d.label} · ${d.category}`;
  if (x.kind === 'anomaly.value') return `${d.column}, satır ${formatCount(d.rowNo)}`;
  if (x.kind === 'anomaly.values') return `${d.column} aykırı değerleri`;
  return 'Seçili satırlar';
}

function listEl(items, ctx) {
  return el('ul', { class: 'ins-list' }, items.map((x) => itemEl(x, ctx)));
}

function anomalyBody(items, ctx, s, config) {
  const groups = new Map();
  for (const x of items) {
    const g = x.group ?? 'note';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(x);
  }
  const out = [];
  const counts = { high: 0, medium: 0, low: 0 };
  for (const x of items) if (x.severity) counts[x.severity]++;
  const total = counts.high + counts.medium + counts.low;
  out.push(el('p', { class: 'ins-overview', text: total ? `${formatCount(total)} anomali: ${formatCount(counts.high)} yüksek, ${formatCount(counts.medium)} orta, ${formatCount(counts.low)} düşük önemli.` : 'Listelenecek anomali yok.' }));
  for (const [g, list] of groups) {
    const title = g === 'note' ? null : g === 'category' && config.breakdown ? `${GROUPS.category}: ${config.breakdown}` : GROUPS[g];
    let shown = list;
    let more = null;
    if (g === 'values' && list.length > VALUES_SHOWN && !s.expanded.has(g)) {
      shown = list.slice(0, VALUES_SHOWN);
      more = el('button', { type: 'button', class: 'btn btn-link ins-more', text: `Tümünü göster (${formatCount(list.length)})`, onclick: () => { s.expanded.add(g); s.redraw?.(); } });
    }
    out.push(el('section', { class: 'ins-group' }, [title ? el('h4', { text: title }) : null, listEl(shown, ctx), more]));
  }
  return out;
}

async function drawTrendChart(host, result, ctx) {
  const c = result.chart;
  if (!c) return null;
  const echarts = await loadECharts();
  if (!host.isConnected) return null;
  const fmt = result.format;
  const ax = axisStyle(ctx);
  const points = (result.marks?.points ?? []).filter((p) => p.category === null);
  const chart = echarts.init(host, null, { renderer: 'canvas' });
  const measure = result.config.measure ?? 'Kayıt sayısı';
  const short = (v) => formatValue(v, { ...fmt, short: true });
  chart.setOption({
    ...baseOption(ctx),
    animation: false,
    legend: { ...baseOption(ctx).legend, show: true, top: 0 },
    grid: { left: 8, right: 12, top: 30, bottom: 4, containLabel: true },
    tooltip: {
      ...baseOption(ctx).tooltip,
      trigger: 'axis',
      valueFormatter: (v) => (v === null || v === undefined ? '–' : formatValue(v, { ...fmt, short: false })),
    },
    xAxis: { ...ax, type: 'category', boundaryGap: false, data: c.labels },
    yAxis: { ...ax, type: 'value', axisLabel: { ...ax.axisLabel, formatter: short } },
    series: [
      {
        type: 'line', name: measure, data: c.values, showSymbol: true, symbolSize: 5,
        lineStyle: { width: 2, color: colorOf(ctx, 0) }, itemStyle: { color: colorOf(ctx, 0) },
        markPoint: points.length ? {
          symbol: 'pin', symbolSize: 34,
          label: { formatter: (p) => (p.data.direction === 'up' ? '▲' : '▼'), color: '#fff', fontSize: 11 },
          itemStyle: { color: ctx.theme.dn },
          data: points.map((p) => ({ coord: [p.label, c.values[c.labels.indexOf(p.label)]], direction: p.direction, name: p.label })),
        } : undefined,
      },
      c.ma ? { type: 'line', name: `${formatCount(3)} dönem hareketli ort.`, data: c.ma, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: colorOf(ctx, 1) }, itemStyle: { color: colorOf(ctx, 1) } } : null,
      c.fit ? { type: 'line', name: 'Doğrusal trend', data: c.fit, showSymbol: false, lineStyle: { width: 1.5, type: 'dotted', color: ctx.theme.t2 }, itemStyle: { color: ctx.theme.t2 } } : null,
    ].filter(Boolean),
  });
  return chart;
}

export function render(host, model, ctx, widget) {
  let s = state.get(host);
  if (!s) {
    s = { tab: 'summary', seq: 0, result: null, expanded: new Set(), chart: null, id: `ins-${++uid}` };
    state.set(host, s);
  }
  const table = model.table;
  const choices = analysisChoices(table);
  let config = model.config;

  // ----- Controls -----
  const change = (patch) => {
    const f = { ...(widget.fields ?? {}) };
    if ('measure' in patch) f.y = patch.measure;
    if ('breakdown' in patch) f.series = patch.breakdown || undefined;
    const next = { ...widget, fields: f, ...('grain' in patch ? { grain: patch.grain } : {}) };
    if (ctx.changeWidget) ctx.changeWidget(next);
    else render(host, prepare(table, next), ctx, next);
  };
  const select = (label, id, options, value, onchange, disabled = false) => el('div', { class: 'fgroup ins-ctl' }, [
    el('label', { for: id, text: label }),
    el('select', { id, disabled, onchange: (e) => onchange(e.target.value) }, options.map((o) => el('option', { value: o.value, text: o.label, selected: o.value === (value ?? '') }))),
  ]);
  const grainNow = s.result?.grain;
  const controls = el('div', { class: 'ins-controls' }, [
    select('Ölçü', `${s.id}-m`, choices.measures.map((m) => ({ value: m, label: m })), config.measure, (v) => change({ measure: v })),
    select('Kırılım', `${s.id}-b`, [{ value: '', label: 'Yok' }, ...choices.breakdowns.map((b) => ({ value: b, label: b }))], config.breakdown ?? '', (v) => change({ breakdown: v })),
    select('Dönem', `${s.id}-g`, [{ value: 'auto', label: `Otomatik${config.grain === 'auto' && grainNow ? ` (${GRAIN_WORDS[grainNow]})` : ''}` }, ...choices.grains.map((g) => ({ value: g, label: GRAIN_WORDS[g].charAt(0).toLocaleUpperCase('tr-TR') + GRAIN_WORDS[g].slice(1) }))], config.grain, (v) => change({ grain: v }), !config.time),
  ]);

  // ----- Tabs -----
  const tabBtns = TABS.map((t) => el('button', {
    type: 'button', role: 'tab', id: `${s.id}-tab-${t.id}`, class: 'ins-tab', 'aria-controls': `${s.id}-panel`,
    'aria-selected': String(s.tab === t.id), tabindex: s.tab === t.id ? '0' : '-1',
    onclick: () => select_(t.id, false),
  }, [el('span', { text: t.label }), el('span', { class: 'ins-count', 'aria-hidden': 'true' })]));
  const tablist = el('div', { class: 'ins-tabs', role: 'tablist', 'aria-label': 'İçgörü türü' }, tabBtns);
  tablist.addEventListener('keydown', (e) => {
    const i = TABS.findIndex((t) => t.id === s.tab);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = TABS.length - 1;
    if (j === null) return;
    e.preventDefault();
    select_(TABS[j].id, true);
  });
  const status = el('p', { class: 'ins-status', role: 'status', 'aria-live': 'polite' });
  const panel = el('div', { class: 'ins-panel', id: `${s.id}-panel`, role: 'tabpanel', tabindex: '0' });
  const copyBtn = el('button', { type: 'button', class: 'btn btn-small', text: 'Yorumları kopyala', disabled: true });
  const csvBtn = el('button', { type: 'button', class: 'btn btn-small', text: 'İçgörüleri CSV indir', disabled: true });
  const actions = el('div', { class: 'ins-actions' }, [copyBtn, csvBtn]);

  function select_(id, focus) {
    s.tab = id;
    tabBtns.forEach((b, k) => {
      const on = TABS[k].id === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    panel.setAttribute('aria-labelledby', `${s.id}-tab-${id}`);
    draw();
  }

  function draw() {
    const r = s.result;
    s.chart?.dispose();
    s.chart = null;
    if (!r) {
      panel.replaceChildren(el('p', { class: 'hint', text: 'Hesaplanıyor…' }));
      return;
    }
    TABS.forEach((t, k) => {
      const n = t.id === 'anomaly' ? r.anomaly.filter((x) => x.severity).length : null;
      tabBtns[k].querySelector('.ins-count').textContent = n ? ` (${formatCount(n)})` : '';
      tabBtns[k].setAttribute('aria-label', n ? `${t.label}, ${formatCount(n)} anomali` : t.label);
    });
    const items = r[s.tab] ?? [];
    const body = [];
    if (s.tab === 'trend' && r.chart) {
      const chartHost = el('div', { class: 'ins-chart', role: 'img', 'aria-label': `${r.config.measure ?? 'Kayıt sayısı'} dönem serisi, 3 dönem hareketli ortalama ve doğrusal trend. Değerler aşağıdaki yorumlarda.` });
      body.push(chartHost);
      requestAnimationFrame(() => drawTrendChart(chartHost, r, ctx).then((c) => { if (c) s.chart = c; }).catch((err) => console.warn('[insights] trend grafiği çizilemedi', err)));
    }
    if (s.tab === 'anomaly') body.push(...anomalyBody(items, ctx, s, r.config));
    else body.push(listEl(items, ctx));
    panel.replaceChildren(...body);
  }
  s.redraw = draw;

  copyBtn.addEventListener('click', async () => {
    if (!s.result) return;
    const note = s.result.rows === s.result.totalRows ? `${formatCount(s.result.rows)} satırın tamamı` : `Filtre: ${formatCount(s.result.rows)} / ${formatCount(s.result.totalRows)} satır`;
    const ok = await copyText(resultText({ ...s.result, filterNote: note }, { title: widget.title || 'İçgörüler' }));
    status.textContent = ok ? 'Yorumlar hesaplarıyla birlikte panoya kopyalandı.' : 'Kopyalanamadı; tarayıcı panoya erişime izin vermedi.';
  });
  csvBtn.addEventListener('click', () => {
    if (!s.result) return;
    const rows = resultRows(s.result).map((r) => r.map(csvValue));
    download('icgoruler.csv', new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }));
  });

  host.replaceChildren(el('div', { class: 'ins-wrap' }, [controls, tablist, status, panel, actions]));
  panel.setAttribute('aria-labelledby', `${s.id}-tab-${s.tab}`);
  draw();

  // ----- Analysis (worker; locally without one) -----
  // A redraw with the same table and settings (theme change, focus change)
  // keeps the last result instead of computing it again.
  const configKey = JSON.stringify(config);
  const statusText = (res) => (res.rows === res.totalRows
    ? `${formatCount(res.rows)} satırın tamamı üzerinden hesaplandı.`
    : `Filtrelenmiş ${formatCount(res.rows)} / ${formatCount(res.totalRows)} satır üzerinden hesaplandı.`);
  if (s.result && s.table === table && s.configKey === configKey) {
    copyBtn.disabled = false;
    csvBtn.disabled = false;
    status.textContent = statusText(s.result);
    return;
  }
  s.table = table;
  s.configKey = configKey;
  const seq = ++s.seq;
  status.textContent = 'Hesaplanıyor…';
  const job = ctx.analyze ? ctx.analyze(widget) : Promise.resolve().then(() => runAnalysis(table, config));
  job.then((res) => {
    if (seq !== s.seq || !res || !host.isConnected) return;
    s.result = res;
    copyBtn.disabled = false;
    csvBtn.disabled = false;
    const grainOpt = host.querySelector(`#${s.id}-g option[value="auto"]`);
    if (grainOpt) grainOpt.textContent = `Otomatik${res.grain ? ` (${GRAIN_WORDS[res.grain]})` : ''}`;
    status.textContent = statusText(res);
    draw();
  }).catch((err) => {
    if (seq !== s.seq) return;
    s.table = null;
    status.textContent = `Analiz yapılamadı: ${err.message}`;
  });
}
