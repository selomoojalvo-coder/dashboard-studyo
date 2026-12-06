// Writes the synthetic test inputs in tests/fixtures/ (no real data).
// Usage: node tools/generate-fixtures.mjs
// tests/fixtures.test.js checks that the committed files match this output.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Windows-1254 encoder built from the platform decoder (byte -> char table).
const CP1254 = (() => {
  const decoder = new TextDecoder('windows-1254');
  const map = new Map();
  for (let b = 0; b < 256; b++) {
    const ch = decoder.decode(Uint8Array.of(b));
    if (ch !== '�' && !map.has(ch)) map.set(ch, b);
  }
  return map;
})();

export function encodeWindows1254(text) {
  return Uint8Array.from([...text].map((ch) => {
    const b = CP1254.get(ch);
    if (b === undefined) throw new Error(`Not encodable in Windows-1254: ${ch}`);
    return b;
  }));
}

const CITIES = ['İstanbul', 'Iğdır', 'Çanakkale', 'Muğla', 'Şanlıurfa', 'Gümüşhane', 'Ağrı', 'Kırşehir'];
const PRODUCTS = ['Çay', 'Şeker', 'Gözlük', 'Ütü', 'Işıklı Ayna', 'Öğle Menüsü'];

function rows(n, fn) {
  return Array.from({ length: n }, (_, i) => fn(i));
}

export function fixtures() {
  const win1254Text = [
    'Şehir;Ürün;Satış Tutarı;Müşteri Adı',
    ...rows(12, (i) => `${CITIES[i % CITIES.length]};${PRODUCTS[i % PRODUCTS.length]};${(1000 + i * 137).toLocaleString('tr-TR')},${String(i * 7 % 100).padStart(2, '0')};Ayşe Öztürk ${i + 1}`),
  ].join('\r\n') + '\r\n';

  return {
    // Turkish Excel "CSV (noktalı virgülle ayrılmış)" export: Windows-1254, ';', CRLF
    'win1254.csv': Buffer.from(encodeWindows1254(win1254Text)),

    // ',' delimiter; quoted fields with commas, semicolons, quotes and line breaks; LF
    'quoted.csv': [
      'Ürün,Açıklama,Fiyat',
      'Kalem,"Mavi, siyah; kırmızı",12.50',
      'Defter,"""Lüks"" seri, 80 yaprak",45.00',
      'Çanta,"İki satırlık\naçıklama, virgüllü",320.00',
      'Silgi,Beyaz,3.25',
      'Cetvel,"30 cm, şeffaf",9.90',
    ].join('\n') + '\n',

    // Tab separated
    'sekme.tsv': ['İl\tİlçe\tNüfus', ...rows(8, (i) => `${CITIES[i]}\tMerkez\t${100000 + i * 5113}`)].join('\n') + '\n',

    // Pipe separated, old Mac CR line endings
    'dikey.txt': ['Kod|Ad|Adet', ...rows(6, (i) => `K${i + 1}|${PRODUCTS[i]}|${i * 3 + 1}`)].join('\r') + '\r',

    // Mixed line endings and a decimal comma in a ';' file
    'karisik-satir-sonu.csv': 'Ad;Tutar\r\nAli;1,5\nVeli;2,25\rCan;3\r\n',

    // Report title rows above the real header (as exported from a reporting tool)
    'rapor-basligi.csv': [
      'Bölge Satış Raporu;;;',
      'Hazırlayan: Sentetik Veri · Dönem: 2026;;;',
      ';;;',
      'Tarih;Bölge;Adet;Tutar',
      ...rows(10, (i) => `0${(i % 9) + 1}.06.2026;${['Ege', 'Marmara', 'Akdeniz'][i % 3]};${i + 2};${(i + 1) * 1250},00`),
    ].join('\r\n') + '\r\n',

    // No header row: the first line is already data
    'basliksiz.csv': rows(10, (i) => `${CITIES[i % 4]};${PRODUCTS[i % 3]};${i * 10 + 5};${i % 2 ? 'Evet' : 'Hayır'}`).join('\n') + '\n',

    // Empty and repeated column names (İL / il clash in tr-TR)
    'kolon-adlari.csv': ['Ad;;Ad;İL;il;Tutar;;Ad (2)', ...rows(5, (i) => `A${i};x;B${i};İzmir;izmir;${i};y;z`)].join('\n') + '\n',

    // JSON array of objects with nested objects and lists
    'kayitlar.json': JSON.stringify([
      { id: 1, ad: 'Ayşe', adres: { il: 'İzmir', ilce: 'Konak' }, etiketler: ['vip'], tutar: 1250.5 },
      { id: 2, ad: 'Mehmet', adres: { il: 'Ankara', ilce: 'Çankaya' }, etiketler: [], tutar: 980 },
      { id: 3, ad: 'Işıl', adres: { il: 'Iğdır' }, tutar: null, not: 'eksik ilçe' },
    ], null, 2) + '\n',

    // Broken JSON (missing closing bracket)
    'bozuk.json': '[\n  {"ad": "Ayşe", "tutar": 10},\n  {"ad": "Ali", "tutar": 20}\n',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = fileURLToPath(new URL('../tests/fixtures/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(fixtures())) writeFileSync(join(dir, name), content);
  console.log(`tests/fixtures/ yazıldı: ${Object.keys(fixtures()).length} dosya.`);
}
