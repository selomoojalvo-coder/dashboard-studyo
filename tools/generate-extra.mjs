// Extra synthetic datasets for end-to-end, performance and error-case checks.
// Everything is fictional and produced from a fixed seed.
//
// Usage:
//   node tools/generate-extra.mjs            survey + sensor samples into sample-data/
//   node tools/generate-extra.mjs --perf     also a 250 000-row sales file into data-private/ (git-ignored)
//   node tools/generate-extra.mjs --perf=N   same, with N rows
//
// Outputs:
//   sample-data/anket_ornek.csv       survey results, no date column (Likert scores, yes/no, segments)
//   sample-data/sensor_saatlik.csv    hourly sensor readings (timestamp, device, temperature, humidity, ...)
//   data-private/satis_buyuk.csv      large sales file in Turkish Excel style (';', TR numbers)

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

function createRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
function weighted(rnd, pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let x = rnd() * total;
  for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; }
  return pairs[pairs.length - 1][0];
}
const pad2 = (n) => String(n).padStart(2, '0');
const trNum = (v, d = 2) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const field = (v, sep) => {
  const s = String(v ?? '');
  return s.includes(sep) || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header, rows, sep) => [header, ...rows].map((r) => r.map((v) => field(v, sep)).join(sep)).join('\r\n') + '\r\n';

// Survey: no date column at all. 1 200 respondents.
export function survey(seed = 7101) {
  const rnd = createRandom(seed);
  const header = ['Katılımcı No', 'Şehir', 'Yaş Grubu', 'Cinsiyet', 'Departman', 'Memnuniyet (1-5)', 'Tavsiye Puanı (0-10)', 'Ücret Memnuniyeti (1-5)', 'Yönetici Desteği (1-5)', 'Uzaktan Çalışma', 'Kıdem (yıl)', 'Yorum'];
  const cities = [['İstanbul', 40], ['Ankara', 18], ['İzmir', 14], ['Bursa', 8], ['Antalya', 7], ['Eskişehir', 5], ['Kayseri', 4], ['Trabzon', 4]];
  const ages = [['18-24', 12], ['25-34', 35], ['35-44', 28], ['45-54', 17], ['55+', 8]];
  const depts = { 'Satış': 0.2, 'Pazarlama': 0.4, 'Bilgi İşlem': 0.6, 'Finans': 0.1, 'İnsan Kaynakları': 0.5, 'Operasyon': -0.4, 'Müşteri Hizmetleri': -0.7 };
  const comments = ['', '', '', 'İletişim daha iyi olabilir', 'Esnek çalışma çok iyi', 'Ücretler düşük', 'Ekip uyumu güçlü', 'Eğitim imkânı az', 'Yönetim ilgili'];
  const rows = [];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  for (let i = 0; i < 1200; i++) {
    const dept = pick(rnd, Object.keys(depts));
    const remote = rnd() < 0.45;
    const base = 3.2 + depts[dept] + (remote ? 0.35 : 0) + (rnd() - 0.5) * 2.2;
    const sat = clamp(base, 1, 5);
    rows.push([
      `K-${String(i + 1).padStart(4, '0')}`,
      weighted(rnd, cities),
      weighted(rnd, ages),
      weighted(rnd, [['Kadın', 48], ['Erkek', 48], ['Belirtmek istemiyor', 4]]),
      dept,
      rnd() < 0.02 ? '' : sat,
      clamp(sat * 2 + (rnd() - 0.5) * 3, 0, 10),
      clamp(base - 0.6 + (rnd() - 0.5) * 2, 1, 5),
      clamp(base + 0.2 + (rnd() - 0.5) * 2, 1, 5),
      remote ? 'Evet' : 'Hayır',
      trNum(Math.round(rnd() * 180) / 10, 1),
      pick(rnd, comments),
    ]);
  }
  return toCsv(header, rows, ';');
}

// Hourly sensor readings: 6 devices x 60 days x 24 hours = 8 640 rows.
export function sensor(seed = 7202) {
  const rnd = createRandom(seed);
  const header = ['Zaman', 'Cihaz', 'Konum', 'Sıcaklık (°C)', 'Nem %', 'CO2 (ppm)', 'Enerji (kWh)', 'Durum'];
  const devices = [['S-01', 'Depo A'], ['S-02', 'Depo A'], ['S-03', 'Depo B'], ['S-04', 'Ofis'], ['S-05', 'Ofis'], ['S-06', 'Soğuk Oda']];
  const rows = [];
  const start = Date.UTC(2026, 8, 1); // 1 Sep 2026
  for (let h = 0; h < 60 * 24; h++) {
    const t = new Date(start + h * 3600e3);
    const hour = t.getUTCHours();
    const stamp = `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())} ${pad2(hour)}:00`;
    const daily = Math.sin(((hour - 8) / 24) * 2 * Math.PI);
    for (const [id, loc] of devices) {
      const cold = loc === 'Soğuk Oda';
      let temp = (cold ? 3.5 : 21) + daily * (cold ? 0.6 : 2.5) - h / 1440 * (cold ? 0 : 3) + (rnd() - 0.5) * 0.8;
      if (id === 'S-06' && h >= 900 && h < 906) temp += 9; // a fridge failure the anomaly test should find
      const occupied = loc === 'Ofis' && hour >= 9 && hour < 18 && t.getUTCDay() % 6 !== 0;
      const co2 = 420 + (occupied ? 450 + rnd() * 250 : rnd() * 60);
      const energy = (cold ? 2.4 : 0.6) + (occupied ? 1.8 : 0) + rnd() * 0.3;
      const status = temp > (cold ? 8 : 27) ? 'Alarm' : 'Normal';
      rows.push([stamp, id, loc, trNum(temp, 1), trNum(45 + daily * 8 + (rnd() - 0.5) * 6, 1), Math.round(co2), trNum(energy, 2), status]);
    }
  }
  return toCsv(header, rows, ';');
}

// Large sales file: same shape as satis_ornek.csv (TR formats, ';').
export function bigSales(n = 250000, seed = 7303) {
  const rnd = createRandom(seed);
  const header = ['Tarih', 'Bölge', 'İl', 'Satış Temsilcisi', 'Ürün Grubu', 'Kanal', 'Adet', 'Birim Fiyat', 'Ciro (TL)', 'Hedef (TL)', 'Gerçekleşme %', 'İndirim %', 'Müşteri No', 'Fırsat Aşaması'];
  const regions = {
    Marmara: [['İstanbul', 'Bursa', 'Kocaeli'], ['Ayşe Yılmaz', 'Mert Çelik', 'Gülşen Arıkan']],
    'İç Anadolu': [['Ankara', 'Konya', 'Kayseri'], ['İpek Demir', 'Ömer Şahin']],
    Ege: [['İzmir', 'Manisa', 'Aydın'], ['Çağla Öztürk', 'Barış Koç']],
    Akdeniz: [['Antalya', 'Adana', 'Mersin'], ['Şükrü Aydın', 'Elif Kaya']],
    Karadeniz: [['Samsun', 'Trabzon'], ['Ilgın Yıldız']],
    'Güneydoğu': [['Gaziantep', 'Diyarbakır'], ['Murat Doğan']],
  };
  const groups = [['Beyaz Eşya', 9000, 42000], ['Elektronik', 3500, 60000], ['Küçük Ev Aletleri', 600, 6500], ['Mobilya', 4000, 35000], ['Aydınlatma', 250, 4500], ['Bahçe', 400, 12000]];
  const channels = ['Bayi', 'Mağaza', 'E-Ticaret', 'Doğrudan Satış'];
  const stages = [['Potansiyel', 15], ['Teklif', 20], ['Müzakere', 15], ['Kazanıldı', 35], ['Kaybedildi', 15]];
  const start = Date.UTC(2024, 0, 1);
  const days = 3 * 365;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(start + Math.floor((i / n) * days) * 86400e3);
    const region = pick(rnd, Object.keys(regions));
    const [cities, reps] = regions[region];
    const [group, lo, hi] = pick(rnd, groups);
    const qty = 1 + Math.floor(rnd() * 20);
    const price = Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
    const disc = pick(rnd, [0, 0, 5, 10, 15]);
    const revenue = Math.round(qty * price * (1 - disc / 100) * 100) / 100;
    const target = Math.round(revenue * (0.7 + rnd() * 0.7) / 100) * 100 || 100;
    rows.push([
      `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`,
      region, pick(rnd, cities), pick(rnd, reps), group, pick(rnd, channels),
      qty, trNum(price), trNum(revenue), trNum(target, 0),
      `%${trNum(Math.round((revenue / target) * 1000) / 10, 1)}`, `%${disc}`,
      String(100000 + Math.floor(rnd() * 900000)), weighted(rnd, stages),
    ]);
  }
  return toCsv(header, rows, ';');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  writeFileSync(join(root, 'sample-data', 'anket_ornek.csv'), '﻿' + survey());
  writeFileSync(join(root, 'sample-data', 'sensor_saatlik.csv'), '﻿' + sensor());
  console.log('sample-data/anket_ornek.csv ve sample-data/sensor_saatlik.csv yazıldı.');
  const perf = process.argv.find((a) => a.startsWith('--perf'));
  if (perf) {
    const n = Number(perf.split('=')[1]) || 250000;
    mkdirSync(join(root, 'data-private'), { recursive: true });
    writeFileSync(join(root, 'data-private', 'satis_buyuk.csv'), bigSales(n));
    console.log(`data-private/satis_buyuk.csv yazıldı (${n.toLocaleString('tr-TR')} satır).`);
  }
}
