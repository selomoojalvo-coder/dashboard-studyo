// Temporary chart gallery (?gallery=1): every chart type with synthetic data,
// with the palette picker and the dashboard configuration it writes.
// Step 7 replaces it with the real dashboard; the widgets here double as examples
// of the widget contract.

import { createWidget } from '../charts/widget.js?v=6.0';
import { mountPalettePicker, bindPaletteToStore } from './palette-picker.js?v=6.0';
import { galleryTable } from './gallery-data.js?v=6.0';
import { el } from './dom.js?v=6.0';

const T = 'Tarih';
export const GALLERY_SECTIONS = [
  {
    title: 'KPI kartları',
    widgets: [
      { id: 'kpi-ciro', type: 'kpi', title: 'Ciro', fields: { x: T, y: 'Ciro (TL)', target: 'Hedef (TL)' }, aggregation: 'sum', size: 'S' },
      { id: 'kpi-adet', type: 'kpi', title: 'Satış adedi', fields: { x: T, y: 'Adet' }, aggregation: 'sum', size: 'S' },
      { id: 'kpi-ort', type: 'kpi', title: 'Ortalama sipariş tutarı', fields: { x: T, y: 'Ciro (TL)' }, aggregation: 'avg', size: 'S' },
      { id: 'kpi-ger', type: 'kpi', title: 'Gerçekleşme (medyan)', fields: { x: T, y: 'Gerçekleşme %' }, aggregation: 'median', size: 'S', target: 100 },
    ],
  },
  {
    title: 'Sütun ve bar',
    widgets: [
      { id: 'bar-v', type: 'bar', title: 'Bölgelere göre ciro', fields: { x: 'Bölge', y: 'Ciro (TL)' }, aggregation: 'sum', sort: 'value-desc', size: 'M' },
      { id: 'bar-h', type: 'bar', title: 'İllere göre ciro (ilk 8 + Diğer)', fields: { x: 'İl', y: 'Ciro (TL)' }, aggregation: 'sum', topN: 8, size: 'M', options: { horizontal: true } },
      { id: 'bar-g', type: 'bar', title: 'Ürün grubu ve kanala göre adet (gruplu)', fields: { x: 'Ürün Grubu', y: 'Adet', series: 'Kanal' }, aggregation: 'sum', size: 'M' },
      { id: 'bar-s', type: 'bar', title: 'Aylık ciro, kanal kırılımı (yığılmış)', fields: { x: T, y: 'Ciro (TL)', series: 'Kanal' }, aggregation: 'sum', size: 'M', options: { stack: 'stack' } },
      { id: 'bar-p', type: 'bar', title: 'Bölgelerde kanal payı (%100 yığılmış)', fields: { x: 'Bölge', y: 'Ciro (TL)', series: 'Kanal' }, aggregation: 'sum', size: 'full', options: { stack: 'percent', horizontal: true } },
    ],
  },
  {
    title: 'Çizgi, alan ve combo',
    widgets: [
      { id: 'line-m', type: 'line', title: 'Aylık ciro, ürün grupları (3 ay hareketli ortalama)', fields: { x: T, y: 'Ciro (TL)', series: 'Ürün Grubu' }, aggregation: 'sum', seriesTopN: 3, size: 'L', options: { movingAverage: 3 } },
      { id: 'area-s', type: 'area', title: 'Kanal bazında adet (yığılmış alan)', fields: { x: T, y: 'Adet', series: 'Kanal' }, aggregation: 'sum', size: 'S', options: { stack: true, smooth: true } },
      { id: 'line-d', type: 'line', title: 'Günlük ciro (548 gün, LTTB örnekleme)', fields: { x: T, y: 'Ciro (TL)' }, aggregation: 'sum', grain: 'day', size: 'full', options: { movingAverage: 30 } },
      { id: 'combo', type: 'combo', title: 'Aylık ciro ve ortalama gerçekleşme %', fields: { x: T, y: ['Ciro (TL)', 'Gerçekleşme %'] }, aggregation: ['sum', 'avg'], size: 'full' },
    ],
  },
  {
    title: 'Pay ve süreç',
    widgets: [
      { id: 'pie', type: 'pie', title: 'İllere göre ciro payı (6 + Diğer)', fields: { x: 'İl', y: 'Ciro (TL)' }, aggregation: 'sum', size: 'M' },
      { id: 'donut', type: 'donut', title: 'Ürün grubuna göre ciro', fields: { x: 'Ürün Grubu', y: 'Ciro (TL)' }, aggregation: 'sum', size: 'M' },
      { id: 'funnel', type: 'funnel', title: 'Fırsat hunisi (kayıt sayısı)', fields: { x: 'Fırsat Aşaması' }, aggregation: 'count', size: 'M', options: { order: ['Aday', 'Teklif', 'Müzakere', 'Kazanıldı'] } },
      { id: 'gauge', type: 'gauge', title: 'Toplam ciro / hedef', fields: { y: 'Ciro (TL)', target: 'Hedef (TL)' }, aggregation: 'sum', size: 'M' },
    ],
  },
  {
    title: 'Dağılım, yoğunluk ve katkı',
    widgets: [
      { id: 'treemap', type: 'treemap', title: 'Bölge ve ürün grubuna göre ciro', fields: { x: 'Bölge', y: 'Ciro (TL)', series: 'Ürün Grubu' }, aggregation: 'sum', size: 'M' },
      { id: 'heatmap', type: 'heatmap', title: 'Aylık ciro, bölgelere göre', fields: { x: T, y: 'Ciro (TL)', series: 'Bölge' }, aggregation: 'sum', size: 'M' },
      { id: 'heatmap-d', type: 'heatmap', title: 'Ortalama hedef sapması (ıraksak skala)', fields: { x: 'Ürün Grubu', y: 'Hedef Sapması (TL)', series: 'Bölge' }, aggregation: 'avg', size: 'M' },
      { id: 'scatter', type: 'scatter', title: 'İl bazında adet ve ciro (boyut: hedef)', fields: { x: 'Adet', y: 'Ciro (TL)', size: 'Hedef (TL)', series: 'Bölge', detail: 'İl' }, aggregation: 'sum', size: 'M' },
      { id: 'wf-c', type: 'waterfall', title: 'Bölgelerin hedef sapmasına katkısı', fields: { x: 'Bölge', y: 'Hedef Sapması (TL)' }, aggregation: 'sum', size: 'M' },
      { id: 'wf-t', type: 'waterfall', title: 'Çeyrekten çeyreğe ciro değişimi', fields: { x: T, y: 'Ciro (TL)' }, aggregation: 'sum', grain: 'quarter', size: 'M' },
    ],
  },
  {
    title: 'Tablo ve boş durum',
    widgets: [
      {
        id: 'table', type: 'table', title: 'İl özeti', fields: { x: 'İl', y: ['Ciro (TL)', 'Hedef (TL)', 'Gerçekleşme %', 'Adet'] }, aggregation: ['sum', 'sum', 'avg', 'sum'], size: 'L',
        options: { pageSize: 10, conditional: [{ column: 'Ciro (TL)', type: 'bar' }, { column: 'Gerçekleşme %', type: 'threshold', below: 95, atLeast: 105 }] },
      },
      { id: 'empty', type: 'bar', title: 'Boş veri örneği', fields: { x: 'Bölge', y: 'Ciro (TL)' }, aggregation: 'sum', size: 'S', filterEmpty: true },
    ],
  },
];

export function mountGallery({ root, store }) {
  const table = galleryTable();
  const emptyTable = { columns: table.columns, rows: [] };
  bindPaletteToStore(store);

  const pickerHost = el('div');
  const configPre = el('pre', { class: 'config-json' });
  const sections = GALLERY_SECTIONS.map((s) => {
    const grid = el('div', { class: 'wgrid' });
    return { s, grid, node: el('section', { class: 'gsection', 'aria-label': s.title }, [el('h2', { text: s.title }), grid]) };
  });

  root.replaceChildren(el('div', { class: 'gallery' }, [
    el('div', { class: 'step-panel gintro' }, [
      el('h2', { text: 'Grafik galerisi' }),
      el('p', { text: `Geçici test görünümü: tüm grafik türleri ${table.rows.length.toLocaleString('tr-TR')} satırlık sentetik (kurgusal) satış verisiyle. Tema üstteki menüden, palet aşağıdan değişir; tüm grafikler anında yeniden boyanır.` }),
      el('p', { class: 'gnote' }, [el('a', { href: './', text: '← Sihirbaza dön' })]),
    ]),
    el('section', { class: 'card gpalette', 'aria-labelledby': 'g-palette-title' }, [
      el('h3', { id: 'g-palette-title', text: 'Renk paleti' }),
      el('p', { class: 'hint', text: 'Okabe-Ito renk körlüğüne uygundur. "Kendi rengim" seçilen ana renkten 8 renk türetir ve zemine karşı kontrastı ölçer.' }),
      pickerHost,
      el('details', { class: 'wdata' }, [el('summary', { text: 'Dashboard yapılandırması (JSON)' }), configPre]),
    ]),
    ...sections.map((x) => x.node),
  ]));

  mountPalettePicker(pickerHost, store);
  const widgets = [];
  for (const { s, grid } of sections) {
    for (const w of s.widgets) widgets.push(createWidget(grid, w, w.filterEmpty ? emptyTable : table));
  }
  // The configuration a dashboard would save: palette, theme, widgets (no data rows).
  const widgetJson = GALLERY_SECTIONS.flatMap((s) => s.widgets.map(({ filterEmpty, ...w }) => w));
  const showConfig = () => {
    configPre.textContent = JSON.stringify({ ...store.get('dashboard'), widgets: widgetJson }, null, 2);
  };
  store.subscribe('dashboard', showConfig);
  showConfig();
  return { widgets, table };
}
