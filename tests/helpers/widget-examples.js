// One example widget configuration per chart type and option (the step 6
// gallery, kept as test input for the widget contract). Fictional data:
// ./synthetic-sales.js.

const T = 'Tarih';
export const WIDGET_EXAMPLES = [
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
      { id: 'insights', type: 'insights', title: 'İçgörüler', fields: { x: T, y: 'Ciro (TL)', series: 'Bölge', target: 'Hedef (TL)' }, aggregation: 'sum', size: 'M' },
      { id: 'gauge-ratio', type: 'gauge', title: 'Gerçekleşme %', fields: { y: 'Ciro (TL)', target: 'Hedef (TL)' }, aggregation: 'sum', size: 'T', options: { ratio: true } },
      { id: 'bar-yoy', type: 'bar', title: 'Yıllara göre aylık ciro', fields: { x: T, y: 'Ciro (TL)' }, aggregation: 'sum', compare: 'year', size: 'M' },
      { id: 'empty', type: 'bar', title: 'Boş veri örneği', fields: { x: 'Bölge', y: 'Ciro (TL)' }, aggregation: 'sum', size: 'S', filterEmpty: true },
    ],
  },
];
