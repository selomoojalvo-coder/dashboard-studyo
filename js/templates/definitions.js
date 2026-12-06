// Dashboard templates. Each template is plain data:
//   id, name, description,
//   slots: { required: [...], optional: [...] }   (see mapper.SLOTS)
//   filters: slots offered first in the filter bar (up to 3 dimensions)
//   widgets: widget specs in the step 6 widget contract, laid out in order on
//            the 12-column grid by `size` (S = 3, T = 4, M = 6, W = 8, L = 9, full = 12).
//
// In a widget spec, "$slot" stands for the column mapped to that slot:
//   "$a|$b"   column of slot a, else of slot b
//   "$a?"     optional: left out when the slot is empty
//   unless    the widget is used only when that slot is empty (a fallback)
//   preview   the widget appears in the small live preview card
//   {slot} in a title is the slot's column name; {x} / {series} the resolved field.
//   shortBelow / short   when the time slot spans fewer days than shortBelow,
//            `short` is merged into the widget (e.g. a monthly chart of two
//            months turns to the automatic period); short: null leaves it out.
// A widget whose required slot is empty is left out, and the dashboard says why.

const k = (id, title, fields, extra = {}) => ({ id, type: 'kpi', title, fields, aggregation: 'sum', size: 'S', ...extra });

export const TEMPLATES = Object.freeze([
  {
    id: 'executive',
    name: 'Yönetici Özeti',
    description: 'Dört KPI, ana trend, kategori kırılımı, ilk 10 tablosu ve içgörü paneli. Her veriye uyan genel bakış.',
    slots: { required: ['measure'], optional: ['time', 'primary', 'measure2', 'id', 'rep', 'secondary'] },
    filters: ['primary', 'region', 'secondary'],
    widgets: [
      k('ex-k1', '{measure}', { x: '$time?', y: '$measure', target: '$target?' }, { preview: true }),
      k('ex-k2', '{measure2}', { x: '$time?', y: '$measure2' }, { preview: true }),
      k('ex-k2b', 'Kayıt sayısı', { x: '$time?' }, { aggregation: 'count', unless: 'measure2', preview: true }),
      k('ex-k3', 'Ortalama {measure}', { x: '$time?', y: '$measure' }, { aggregation: 'avg' }),
      k('ex-k4', 'Benzersiz {id}', { x: '$time?', y: '$id' }, { aggregation: 'distinct' }),
      k('ex-k4b', 'Medyan {measure}', { x: '$time?', y: '$measure' }, { aggregation: 'median', unless: 'id' }),
      { id: 'ex-trend', type: 'line', title: '{measure} trendi', dropLabel: 'Ana trend', fields: { x: '$time', y: '$measure' }, aggregation: 'sum', size: 'W', options: { smooth: true }, preview: true },
      { id: 'ex-donut', type: 'donut', title: '{primary} kırılımı', dropLabel: 'Kategori kırılımı', fields: { x: '$primary', y: '$measure' }, aggregation: 'sum', size: 'T', preview: true },
      {
        id: 'ex-top', type: 'table', title: '{x} sıralaması (ilk 10)', dropLabel: 'İlk 10 tablosu',
        fields: { x: '$rep|$secondary|$primary', y: ['$measure', '$measure2?', '$target?'] }, aggregation: 'sum', sort: 'value-desc', size: 'full',
        options: { pageSize: 10, conditional: [{ column: '$measure?', type: 'bar' }] },
      },
      { id: 'ex-ins', type: 'insights', title: 'İçgörüler', fields: { x: '$time?', y: '$measure', series: '$primary?', target: '$target?' }, aggregation: 'sum', size: 'full' },
    ],
  },
  {
    id: 'sales',
    name: 'Satış Performansı',
    description: 'Hedef ve gerçekleşme, gerçekleşme yüzdesi göstergesi, bölge ve temsilci sıralaması, aşama varsa huni.',
    slots: { required: ['measure', 'target'], optional: ['time', 'region', 'rep', 'stage', 'primary', 'measure2'] },
    filters: ['region', 'rep', 'primary'],
    widgets: [
      k('sa-k1', '{measure}', { x: '$time?', y: '$measure', target: '$target' }, { preview: true }),
      k('sa-k2', '{target}', { x: '$time?', y: '$target' }, { preview: true }),
      k('sa-k3', '{measure2}', { x: '$time?', y: '$measure2' }),
      k('sa-k3b', 'Kayıt sayısı', { x: '$time?' }, { aggregation: 'count', unless: 'measure2' }),
      k('sa-k4', '{rep} sayısı', { x: '$time?', y: '$rep' }, { aggregation: 'distinct' }),
      k('sa-k4b', 'Ortalama {measure}', { x: '$time?', y: '$measure' }, { aggregation: 'avg', unless: 'rep' }),
      { id: 'sa-combo', type: 'combo', title: 'Hedef ve gerçekleşme', fields: { x: '$time|$primary', y: ['$measure', '$target'] }, aggregation: ['sum', 'sum'], size: 'W', preview: true },
      {
        id: 'sa-gauge', type: 'gauge', title: 'Gerçekleşme %', fields: { y: '$measure', target: '$target' }, aggregation: 'sum', size: 'T', options: { ratio: true },
        hint: 'Toplam {measure} / toplam {target} × 100',
      },
      { id: 'sa-region', type: 'bar', title: '{x} sıralaması', dropLabel: 'Bölge sıralaması', fields: { x: '$region|$primary', y: '$measure' }, aggregation: 'sum', sort: 'value-desc', topN: 10, size: 'M', options: { horizontal: true }, preview: true },
      { id: 'sa-rep', type: 'bar', title: '{rep} sıralaması', dropLabel: 'Temsilci sıralaması', fields: { x: '$rep', y: '$measure' }, aggregation: 'sum', sort: 'value-desc', topN: 10, size: 'M', options: { horizontal: true } },
      { id: 'sa-funnel', type: 'funnel', title: '{stage} hunisi (kayıt sayısı)', dropLabel: 'Huni', fields: { x: '$stage' }, aggregation: 'count', size: 'full', options: { order: '$stageOrder?' } },
      { id: 'sa-ins', type: 'insights', title: 'İçgörüler', fields: { x: '$time?', y: '$measure', series: '$region|$primary?', target: '$target' }, aggregation: 'sum', size: 'full' },
    ],
  },
  {
    id: 'trend',
    name: 'Trend Odaklı',
    description: 'Dönemsel çizgi ve alan grafikleri, hareketli ortalama, yıllara ve çeyreklere göre karşılaştırma, ay × kategori ısı haritası.',
    slots: { required: ['time', 'measure'], optional: ['primary', 'measure2'] },
    filters: ['primary', 'secondary', 'region'],
    widgets: [
      k('tr-k1', '{measure}', { x: '$time', y: '$measure', target: '$target?' }, { preview: true }),
      k('tr-k2', '{measure2}', { x: '$time', y: '$measure2' }, { preview: true }),
      k('tr-k2b', 'Kayıt sayısı', { x: '$time' }, { aggregation: 'count', unless: 'measure2', preview: true }),
      k('tr-k3', 'Ortalama {measure}', { x: '$time', y: '$measure' }, { aggregation: 'avg' }),
      k('tr-k4', 'Son çeyrek {measure}', { x: '$time', y: '$measure' }, { grain: 'quarter', shortBelow: 270, short: { title: 'Medyan {measure}', aggregation: 'median', grain: null } }),
      { id: 'tr-line', type: 'line', title: 'Aylık {measure} ve 3 dönem hareketli ortalama', fields: { x: '$time', y: '$measure' }, aggregation: 'sum', grain: 'month', size: 'full', options: { movingAverage: 3 }, preview: true, shortBelow: 120, short: { title: '{measure} ve 3 dönem hareketli ortalama', grain: 'auto' } },
      { id: 'tr-area', type: 'area', title: '{primary} kırılımında aylık {measure}', dropLabel: 'Kategori alan grafiği', fields: { x: '$time', y: '$measure', series: '$primary' }, aggregation: 'sum', grain: 'month', seriesTopN: 5, size: 'M', options: { stack: true }, preview: true, shortBelow: 120, short: { title: '{primary} kırılımında {measure}', grain: 'auto' } },
      { id: 'tr-yoy', type: 'bar', title: 'Yıllara göre aylık {measure}', fields: { x: '$time', y: '$measure' }, aggregation: 'sum', compare: 'year', size: 'M', shortBelow: 395, short: null },
      { id: 'tr-quarter', type: 'bar', title: 'Çeyreklik {measure}', fields: { x: '$time', y: '$measure' }, aggregation: 'sum', grain: 'quarter', size: 'M', shortBelow: 270, short: null },
      { id: 'tr-heat', type: 'heatmap', title: 'Ay × {primary}: {measure}', dropLabel: 'Isı haritası', fields: { x: '$time', y: '$measure', series: '$primary' }, aggregation: 'sum', grain: 'month', size: 'M', shortBelow: 120, short: { title: 'Dönem × {primary}: {measure}', grain: 'auto' } },
      { id: 'tr-ins', type: 'insights', title: 'İçgörüler', fields: { x: '$time', y: '$measure', series: '$primary?', target: '$target?' }, aggregation: 'sum', size: 'full' },
    ],
  },
  {
    id: 'category',
    name: 'Kategori Karşılaştırma',
    description: 'Yatay bar sıralaması, yığılmış bar, treemap ve pay dağılımı ile kategorileri yan yana karşılaştırır.',
    slots: { required: ['measure', 'primary'], optional: ['secondary'] },
    filters: ['primary', 'secondary', 'region'],
    widgets: [
      k('ca-k1', 'Toplam {measure}', { y: '$measure' }, { size: 'T', preview: true }),
      k('ca-k2', '{primary} sayısı', { y: '$primary' }, { aggregation: 'distinct', size: 'T', preview: true }),
      k('ca-k3', 'Ortalama {measure}', { y: '$measure' }, { aggregation: 'avg', size: 'T' }),
      { id: 'ca-bar', type: 'bar', title: '{primary} sıralaması', fields: { x: '$primary', y: '$measure' }, aggregation: 'sum', sort: 'value-desc', size: 'M', options: { horizontal: true }, preview: true },
      { id: 'ca-stack', type: 'bar', title: '{primary} ve {secondary}: {measure}', dropLabel: 'Yığılmış bar', fields: { x: '$primary', y: '$measure', series: '$secondary' }, aggregation: 'sum', seriesTopN: 6, size: 'M', options: { stack: 'stack' }, preview: true },
      { id: 'ca-tree', type: 'treemap', title: '{primary} ağaç haritası', fields: { x: '$primary', y: '$measure', series: '$secondary?' }, aggregation: 'sum', size: 'M' },
      { id: 'ca-pie', type: 'pie', title: '{x} payı', fields: { x: '$secondary|$primary', y: '$measure' }, aggregation: 'sum', size: 'M' },
      { id: 'ca-pct', type: 'bar', title: '{primary} içinde {secondary} payı (%100)', dropLabel: '%100 yığılmış bar', fields: { x: '$primary', y: '$measure', series: '$secondary' }, aggregation: 'sum', seriesTopN: 6, size: 'full', options: { stack: 'percent', horizontal: true } },
      { id: 'ca-ins', type: 'insights', title: 'İçgörüler', fields: { x: '$time?', y: '$measure', series: '$primary', target: '$target?' }, aggregation: 'sum', size: 'full' },
    ],
  },
  {
    id: 'operational',
    name: 'Operasyonel Detay',
    description: 'Filtre ağırlıklı çalışma ekranı: büyük detay tablosu (veri çubuğu ve eşik renkleri) ve birkaç destek grafiği.',
    slots: { required: [], optional: ['measure', 'time', 'primary', 'secondary', 'ratio'] },
    filters: ['primary', 'secondary', 'stage'],
    widgets: [
      k('op-k1', 'Kayıt sayısı', {}, { aggregation: 'count', size: 'T', preview: true }),
      k('op-k2', 'Toplam {measure}', { y: '$measure' }, { size: 'T', preview: true }),
      // Median, not mean: one mistyped row (e.g. 106.221 %) would move a mean far.
      k('op-k3', 'Medyan {ratio}', { y: '$ratio' }, { aggregation: 'median', size: 'T' }),
      k('op-k3b', 'Ortalama {measure}', { y: '$measure' }, { aggregation: 'avg', size: 'T', unless: 'ratio' }),
      { id: 'op-c1', type: 'bar', title: '{primary} kırılımı (kayıt sayısı)', dropLabel: 'Kırılım grafiği', fields: { x: '$primary' }, aggregation: 'count', sort: 'value-desc', size: 'T', preview: true },
      { id: 'op-c2', type: 'line', title: 'Dönemlere göre kayıt sayısı', dropLabel: 'Dönem grafiği', fields: { x: '$time' }, aggregation: 'count', size: 'T', preview: true },
      { id: 'op-c3', type: 'bar', title: '{secondary} kırılımında {measure}', dropLabel: 'İkincil kırılım grafiği', fields: { x: '$secondary', y: '$measure' }, aggregation: 'sum', sort: 'value-desc', topN: 8, size: 'T', options: { horizontal: true } },
      {
        id: 'op-table', type: 'table', title: 'Detay tablosu', fields: { columns: '$columns' }, size: 'full',
        hint: 'Filtrelenmiş satırların tamamı. {measure} veri çubuklu; {ratio} kolonunda {ratioRule}.',
        options: { pageSize: 25, conditional: [{ column: '$measure?', type: 'bar' }, { column: '$ratio?', type: 'threshold', below: '$ratioBelow?', atLeast: '$ratioAtLeast?' }] },
      },
      { id: 'op-ins', type: 'insights', title: 'İçgörüler', fields: { x: '$time?', y: '$measure', series: '$primary?', target: '$target?' }, aggregation: 'sum', size: 'full' },
    ],
  },
]);

export const templateById = (id) => TEMPLATES.find((t) => t.id === id) ?? null;
