# Dashboard Stüdyosu

Yapısını önceden bilmediğin bir veri dosyasını (CSV, TSV, TXT, XLSX, XLS, JSON) tarayıcında, 5 adımlı bir sihirbazla dashboard'a dönüştüren araç:

**Yükle → Analiz → Temizlik → Şablon → Dashboard**

- Canlı: https://selomoojalvo-coder.github.io/dashboard-studyo/
- Durum: Adım 2 (iskelet). Ekranlar "Yakında" yer tutucularıdır; ilerleme için [ROADMAP.md](ROADMAP.md), kurallar için [CLAUDE.md](CLAUDE.md).

## Gizlilik

🔒 **Verin bu cihazdan çıkmaz; tüm işlemler tarayıcında yapılır.** Dosya hiçbir sunucuya, API'ye veya analitik servisine gönderilmez. Sayfada analitik ya da takip betiği yoktur. Ağdan yalnızca sürümü sabitlenmiş kütüphaneler (ECharts, PapaParse, SheetJS, SortableJS) indirilir.

## Yerelde çalıştırma

Gereken tek şey [Node.js](https://nodejs.org/) 20 veya üstü. Paket kurulumu yok.

```sh
npm run serve     # http://localhost:8080/  (başka port: PORT=3000 npm run serve)
npm test          # node --test
```

ES modülleri ve Web Worker `file://` üzerinden çalışmadığı için sayfayı doğrudan dosyadan açmak yerine yerel sunucuyu kullan.

## Örnek veri

`sample-data/` içindeki dosyaların tamamı sentetiktir ve `node tools/generate-sample.mjs` ile sabit tohumdan üretilir. Ayrıntılar: [sample-data/README.md](sample-data/README.md).

## Teknik özet

- Saf HTML + CSS + JavaScript (ES modülleri); framework, derleme aracı ve npm bağımlılığı yok.
- Ağır işler Web Worker'da (`workers/analysis.worker.js`).
- Tek store (`js/core/store.js`), ayrı alanlar: `raw` (donmuş), `profile`, `cleanPlan`, `clean`, `derived`, `dashboard`, `ui`.
- 5 tema: Mavi, Lacivert, Grafit, Petrol ve Koyu. Seçim tarayıcıda hatırlanır.
- GitHub Pages: `main` dalı, kök klasör; tüm yollar göreli.
