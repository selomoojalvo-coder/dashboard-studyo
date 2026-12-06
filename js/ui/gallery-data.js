// Synthetic sales data for the chart gallery (?gallery=1). Fictional values,
// fixed seed: the gallery looks the same on every load. No DOM.

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REGIONS = {
  Marmara: ['İstanbul', 'Bursa', 'Kocaeli', 'Tekirdağ'],
  'İç Anadolu': ['Ankara', 'Konya', 'Kayseri', 'Eskişehir'],
  Ege: ['İzmir', 'Manisa', 'Aydın', 'Denizli'],
  Akdeniz: ['Antalya', 'Adana', 'Mersin'],
  Karadeniz: ['Samsun', 'Trabzon'],
  'Güneydoğu Anadolu': ['Gaziantep', 'Diyarbakır'],
  'Doğu Anadolu': ['Erzurum', 'Malatya'],
};
const REGION_WEIGHT = { Marmara: 3.2, 'İç Anadolu': 1.8, Ege: 1.6, Akdeniz: 1.3, Karadeniz: 0.8, 'Güneydoğu Anadolu': 0.7, 'Doğu Anadolu': 0.45 };
const PRODUCTS = { 'Beyaz Eşya': 14000, 'Küçük Ev Aletleri': 2400, Elektronik: 9000, Aydınlatma: 900, 'Isıtma-Soğutma': 16000 };
const CHANNELS = ['Mağaza', 'Bayi', 'E-Ticaret'];
// Target bias per region: some regions beat their target, others miss it.
const TARGET_BIAS = { Marmara: 0.93, 'İç Anadolu': 1.01, Ege: 0.96, Akdeniz: 1.07, Karadeniz: 1.1, 'Güneydoğu Anadolu': 0.95, 'Doğu Anadolu': 1.08 };
const STAGES = [['Aday', 0.38], ['Teklif', 0.26], ['Müzakere', 0.16], ['Kazanıldı', 0.13], ['Kaybedildi', 0.07]];

export const GALLERY_COLUMNS = Object.freeze([
  { name: 'Tarih', type: 'date', role: 'time' },
  { name: 'Bölge', type: 'category', role: 'dimension' },
  { name: 'İl', type: 'category', role: 'dimension' },
  { name: 'Ürün Grubu', type: 'category', role: 'dimension' },
  { name: 'Kanal', type: 'category', role: 'dimension' },
  { name: 'Fırsat Aşaması', type: 'category', role: 'dimension' },
  { name: 'Adet', type: 'integer', role: 'measure' },
  { name: 'Ciro (TL)', type: 'currency', role: 'measure', currency: 'TRY' },
  { name: 'Hedef (TL)', type: 'currency', role: 'measure', currency: 'TRY' },
  { name: 'Hedef Sapması (TL)', type: 'currency', role: 'measure', currency: 'TRY' },
  { name: 'Gerçekleşme %', type: 'percent', role: 'measure' },
]);

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

export function galleryTable({ rows: count = 4200, seed = 20261206 } = {}) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const weighted = (pairs) => {
    let x = r() * pairs.reduce((a, [, w]) => a + w, 0);
    for (const [v, w] of pairs) if ((x -= w) <= 0) return v;
    return pairs.at(-1)[0];
  };
  const start = Date.UTC(2025, 5, 1);
  const days = 548; // 2025-06-01 .. 2026-11-30
  const regions = Object.entries(REGION_WEIGHT);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const day = Math.floor(r() * days);
    const t = start + day * 86_400_000;
    const month = new Date(t).getUTCMonth();
    const season = 1 + 0.18 * Math.sin(((month - 2) / 12) * 2 * Math.PI) + (month === 10 ? 0.25 : 0); // Kasım kampanyası
    const growth = 1 + day / days / 3;
    const region = weighted(regions);
    const city = pick(REGIONS[region]);
    const product = pick(Object.keys(PRODUCTS));
    const channel = weighted([['Mağaza', 0.45], ['Bayi', 0.35], ['E-Ticaret', 0.2 + day / days / 4]]);
    const qty = 1 + Math.floor(r() * 12 * season);
    const price = PRODUCTS[product] * (0.85 + r() * 0.3);
    const revenue = Math.round(qty * price * growth * 100) / 100;
    const target = Math.round((revenue * TARGET_BIAS[region] * (0.8 + r() * 0.4)) / 100) * 100;
    rows.push([
      iso(t), region, city, product, channel, weighted(STAGES),
      qty, revenue, target, Math.round((revenue - target) * 100) / 100, Math.round((revenue / target) * 1000) / 10,
    ]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { columns: GALLERY_COLUMNS, rows };
}

export { CHANNELS };
