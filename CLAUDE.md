# Dashboard Stüdyosu — Proje Kuralları

Bu dosya tüm oturumlar için temel referanstır. Burada yazan bir kuralı değiştirmeden önce Selomo'ya sor. İlerleme durumu `ROADMAP.md` dosyasındadır.

## 1. Ürün tanımı

Dashboard Stüdyosu, tarayıcıda çalışan bir dashboard hazırlama aracıdır. Kullanıcı yapısını önceden bilmediğimiz bir veri dosyası yükler: kolon adları, satır sayısı ve veri tipleri belirsizdir. Araç bu dosyayı 5 adımlı bir sihirbazla dashboard'a dönüştürür.

| # | Adım | Ne yapar |
|---|------|----------|
| 1 | **Yükle** | CSV, TSV, TXT, XLSX, XLS, JSON. Sürükle-bırak veya dosya seç. |
| 2 | **Analiz** | Her kolonun tipini (metin, sayı, tarih, yüzde, para, mantıksal vb.) ve rolünü (boyut, ölçü, tarih, kimlik vb.) tespit eder ve gösterir. Kullanıcı ikisini de değiştirebilir. |
| 3 | **Temizlik** | Sorunları tespit eder, öneri listesini gösterir, kullanıcının onayını alır, temiz veriyi arka planda üretir. **Ham veri asla değişmez.** |
| 4 | **Şablon** | Veriye uygun dashboard şablonlarını kullanıcının kendi verisiyle canlı önizleme olarak gösterir. Kullanıcı birini seçer. |
| 5 | **Dashboard ve özelleştirme** | Türetilebilecek ek kolonları, grafik ve görsel seçeneklerini önerir. Kullanıcı widget ekler, değiştirir, siler. |

Dashboard üzerinde ayrıca şunlar bulunur:
- Otomatik **Yönetici Özeti**, **Trend Analizi** ve **Anomali Analizi** (Türkçe yorumlu)
- Yeni veri yükleme (aynı yapılandırmayla yenileme)
- CSV dışa aktarma
- Renk paleti ve tema seçimi
- Yapılandırmayı JSON olarak kaydetme ve yükleme

### Dashboard yerleşimi (satış/pipeline dashboard yaklaşımı)
1. **KPI kartları** en üstte: değer, önceki döneme göre değişim oku, mini trend çizgisi (sparkline).
2. **Global filtre çubuğu**: tarih aralığı ve kategori filtreleri. Filtreler tüm widget'ları etkiler. Aktif filtreler çip olarak görünür.
3. **Ana grafikler** ortada: dönemsel trend, kategori kırılımı, hedef/gerçekleşme, huni.
4. **Altta**: sıralanabilir detay tablosu ve içgörü paneli.

Görsel dil: sade, kurumsal, kart tabanlı, yüksek kontrastlı.

## 2. Mimari

> Bu bölümdeki kararları değiştirmeden önce Selomo'ya sor.

- **Saf HTML + CSS + JavaScript, ES modülleri.** Framework, derleme aracı ve çalışma zamanında npm bağımlılığı yok.
- **Kütüphaneler CDN'den, sürümleri sabitlenmiş** (URL'de tam sürüm numarası olur, `latest` veya aralık kullanılmaz):
  - Apache ECharts: grafikler
  - PapaParse: CSV/TSV/TXT ayrıştırma
  - SheetJS: Excel. Yalnızca resmi `cdn.sheetjs.com` dağıtımı kullanılır. npm'deki eski `xlsx` paketi kullanılmaz.
  - SortableJS: dokunmatik uyumlu sürükle-bırak
  - Bir kütüphaneyi eklemeden önce güncel kararlı sürümünü kontrol et. Sabitlenen sürümü ve kontrol tarihini aşağıdaki tabloya yaz.

  | Kütüphane | Sürüm | CDN adresi | Kontrol tarihi |
  |-----------|-------|------------|----------------|
  | ECharts | 6.1.0 | https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js | 2026-12-06 |
  | PapaParse | 5.7.1 | https://cdn.jsdelivr.net/npm/papaparse@5.7.1/+esm | 2026-12-06 |
  | SheetJS | 0.20.3 | https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs | 2026-12-06 |
  | SortableJS | 1.15.7 | https://cdn.jsdelivr.net/npm/sortablejs@1.15.7/modular/sortable.esm.js | 2026-12-06 |

  Adresler tek kaynak olarak `js/core/cdn.js` içinde durur; `tests/cdn.test.js` bu tabloyla eşleştiğini kontrol eder. PapaParse'ın resmi paketi ES modülü içermediği için jsDelivr'in aynı sürümden ürettiği `+esm` derlemesi kullanılır.

- **Tüm işleme tarayıcıda yapılır.** Veri hiçbir sunucuya, API'ye veya analitik servisine gitmez. Analitik ve takip betiği eklenmez. Arayüzde bunu söyleyen kısa bir not bulunur: "Verileriniz cihazınızdan çıkmaz; tüm işlemler tarayıcınızda yapılır."
- **Ağır işler Web Worker'da çalışır:** ayrıştırma, profil, temizlik ve analiz. Arayüz donmaz, ilerleme çubuğu görünür. Ana iş parçacığı yalnızca `worker-client.js` üzerinden mesajlaşır. Mesajlarda `{ id, type, payload }` ve ilerleme için `{ id, progress }` biçimi kullanılır.
- **Barındırma:** GitHub Pages, `main` dalı, kök klasör. Tüm yollar göreli olur (`./css/...`, `./js/...`). Kök-mutlak yol (`/js/...`) kullanılmaz. Site `https://KULLANICI.github.io/dashboard-studyo/` altında çalışmalıdır. Not: Ücretsiz GitHub hesabında Pages yalnızca herkese açık (public) depoda çalışır. Depo Adım 2'de herkese açık yapılır.
- **Durum yönetimi:** Tek bir store modülü (`js/core/store.js`) kullanılır. Abone ol / yayınla mantığıyla çalışır. Alanlar ayrıdır ve birbirinin üzerine yazılmaz:
  - `raw`: ham veri. Yüklendikten sonra salt okunurdur (`Object.freeze`).
  - `profile`: kolon profili (tip, rol, istatistik, kullanıcı düzeltmeleri)
  - `cleanPlan`: temizlik planı (öneriler ve kullanıcı onayları)
  - `clean`: temiz veri, `raw` + `cleanPlan` kullanılarak üretilir
  - `derived`: türetilmiş kolon tanımları
  - `dashboard`: dashboard yapılandırması (JSON)
  - `ui`: geçici arayüz durumu (aktif adım, açık paneller). Kaydedilmez.
- **Dashboard yapılandırması JSON ile tanımlanır.** İçeriği: şablon, widget listesi, alan eşleşmeleri, palet, tema, filtreler, türetilmiş kolonlar ve `schemaVersion`. Kaydetme ve yükleme bu JSON üzerinden olur. Yapılandırmaya veri satırı girmez, yalnızca kolon adları ve ayarlar girer.

## 3. Klasör yapısı

```
index.html
package.json            # yalnızca "type": "module" ve test betiği; bağımlılık yok
css/
  tokens.css            # renk, tipografi, boşluk değişkenleri; temalar
  layout.css            # ızgara, sihirbaz, dashboard yerleşimi
  components.css        # kart, KPI, buton, tablo, filtre, çip, panel
js/
  app.js                # giriş noktası; store, router, worker'ı başlatır
  core/                 # store.js, router.js, worker-client.js
  locale/               # tr-TR ayrıştırma ve biçimlendirme (aşağıda gerekçe)
    numbers.js          # TR/EN sayı, yüzde, para tanıma ve biçimlendirme
    dates.js            # tarih biçimleri, Türkçe ay adları, Excel seri tarih
    text.js             # tr-TR büyük/küçük harf, karşılaştırma, mantıksal değerler
  io/                   # loader.js, encoding.js, exporter.js
  profile/              # type-detect.js, stats.js
  clean/                # issues.js, cleaner.js
  charts/               # registry.js + grafik türü başına bir dosya
  templates/            # definitions.js, mapper.js
  derive/               # suggest.js, expression.js
  analysis/             # summary.js, trend.js, anomaly.js, narrative.js
  ui/                   # sihirbaz adımları ve paneller
workers/
  analysis.worker.js    # modül worker; js/ altındaki saf fonksiyonları içe aktarır
sample-data/            # yalnızca sentetik örnek dosyalar
tools/                  # yardımcı betikler (ör. sentetik veri üretici)
tests/
  fixtures/             # sentetik test girdileri (TR/EN biçimler, bozuk kodlama)
  *.test.js             # node --test
```

### Özgün öneriye göre yapılan iyileştirmeler
- **`js/locale/` eklendi.** Türkiye'ye özgü sayı, tarih ve metin kuralları tip tespiti, temizlik, analiz ve dışa aktarmada ortak kullanılır. Tek yerde durmaları, aynı kuralın farklı yerlerde farklı uygulanmasını önler ve testi kolaylaştırır.
- **`tests/fixtures/` eklendi.** Biçim çeşitlemeleri ve Windows-1254 kodlu örnek gibi girdiler testlerden ayrı tutulur.
- **`package.json` eklendi.** Yalnızca `"type": "module"` ve `"test": "node --test tests/"` içerir, bağımlılık içermez. Node, `.js` dosyalarını bu alan olmadan ES modülü olarak çalıştırmaz. Bu alan, tarayıcının kullandığı aynı dosyaların testte de doğrudan içe aktarılmasını sağlar.
- `workers/` kökte kalır. Worker, `js/` altındaki saf modülleri göreli yolla içe aktarır (`new Worker(url, { type: 'module' })`).

### Katman kuralı
- `locale/`, `profile/`, `clean/`, `derive/`, `analysis/`, `templates/mapper.js` ve toplama fonksiyonları **saf** olur: DOM'a, `window`'a, `document`'a ve store'a dokunmazlar. Hem worker'da hem Node testlerinde çalışırlar.
- DOM'a yalnızca `ui/`, `charts/` ve `app.js` dokunur.
- CDN kütüphaneleri yalnızca ilgili modülde içe aktarılır: `io/loader.js` ve worker (PapaParse, SheetJS), `charts/` (ECharts), `ui/` (SortableJS). Saf modüller CDN'e bağımlı olmaz, böylece Node'da test edilebilirler.

## 4. Türkiye'ye özgü kurallar (kritik)

Bu kuralların tamamı `js/locale/` altında uygulanır ve her biri `tests/` altında örneklerle test edilir.

### Sayı
- Hem `1.234.567,89` (TR) hem `1,234,567.89` (EN) biçimi **kolon bazında** tanınır. Karar, kolonun tüm (veya örneklenen) değerlerine bakılarak verilir.
- Belirsiz tekil değerler (`1.234`, `1,234`) kolonun geri kalanına göre yorumlanır.
- Aynı kolonda karışık biçim varsa kullanıcı uyarılır ve sorunlu satırlar gösterilir.

### Yüzde
- `%12,5`, `% 12,5`, `12,5%`, `12.5%` tanınır.
- 0–1 arası oranlar yüzde adayıdır. Kolon adı (ör. "oran", "pay", "%") ve değer aralığı birlikte değerlendirilir, sonuç kullanıcıya önerilir.

### Para
- `₺1.234,50`, `1.234,50 TL`, `TRY`, `$`, `€`, `USD`, `EUR`. Sembol veya kod başta da sonda da olabilir.
- Para birimi kolon profiline kaydedilir. Aynı kolonda birden fazla para birimi varsa kullanıcı uyarılır, otomatik çevrim yapılmaz.

### Tarih
- `06.12.2026`, `06/12/2026`, `2026-12-06`, `6 Aralık 2026`, `Ara 2026`, Excel seri tarih sayıları.
- Türkçe ay adları ve kısaltmaları tanınır (Ocak/Oca … Aralık/Ara).
- Excel seri tarih için 1900 sistemi (1900 artık yıl hatası dahil) varsayılır. Dosyada 1904 işareti varsa o kullanılır.
- **Gün/ay sırası belirsizse** kolonun tüm değerlerine bakılır (ör. bir değerde ilk kısım 12'den büyükse gün odur). Karar verilemiyorsa kullanıcıya sorulur. Sessizce tahmin edilmez.

### Mantıksal
- Evet/Hayır, Var/Yok, E/H, Doğru/Yanlış, True/False, 1/0. Karşılaştırma tr-TR küçük harfle yapılır.

### Metin
- Büyük/küçük harf dönüşümü ve metin karşılaştırma **her zaman** `toLocaleLowerCase('tr-TR')` / `toLocaleUpperCase('tr-TR')` ile yapılır (İ/ı, I/i sorunu). Sıralama `Intl.Collator('tr-TR')` ile yapılır. Düz `toLowerCase()` / `toUpperCase()` kullanılmaz.

### Kodlama (CSV/TSV/TXT)
- Önce UTF-8 denenir. Bozuk karakter (`�`) çıkarsa dosya Windows-1254 ile yeniden okunur (`TextDecoder('windows-1254')`). Hangi kodlamanın kullanıldığı kullanıcıya gösterilir.
- Ayraç otomatik tanınır (`,` `;` `\t` `|`). Türkçe Excel çıktısında `;` yaygındır.

### CSV dışa aktarma
- UTF-8 BOM eklenir (Excel'de Türkçe karakterler bozulmasın diye).
- Ayraç seçeneği: virgül (varsayılan) veya noktalı virgül.
- Ondalık ayracı seçilebilir: nokta (varsayılan) veya virgül. Varsayılan Selomo'nun isteğiyle 2026-12-06'da virgül + nokta yapıldı: noktalı virgül + ondalık virgül onun Excel'inde ilk ondalık sayıdan sonraki hücreleri kaybettirdi. Ondalık ve alan ayracı aynı olamaz, arayüz bunu engeller.

### Gösterim
- Sayı, para ve yüzde `Intl.NumberFormat('tr-TR', …)` ile, tarih `Intl.DateTimeFormat('tr-TR', …)` ile gösterilir.
- Büyük değerler kısaltılabilir (bin, milyon, milyar). Tam değer metin özetinde veya ipucunda görünür.

## 5. Çalışma kuralları

- **Dil:** Arayüz metinleri Türkçe. Kod, değişken, fonksiyon ve dosya adları İngilizce. Kod yorumları İngilizce. Selomo ile iletişim Türkçe.
- **Saf fonksiyonlar test edilir:** Tip tespiti, temizlik, istatistik, trend, anomali, türetilmiş kolon ve toplama fonksiyonları DOM'a dokunmaz ve `tests/` altında `node --test` ile test edilir. Her adımın sonunda `node --test` geçmelidir.
- **Uydurma yok:** Yorum metinleri yalnızca hesaplanmış gerçeklere dayanır. Her içgörünün yanında hangi hesapla bulunduğu görülebilir (ör. "Son 3 dönem ortalamasına göre +%14,2; hesap: (x − ort) / ort"). Veri bir sonucu desteklemiyorsa yorum yazılmaz.
- **Mobil öncelikli, iPhone Safari uyumlu:** Duyarlı ızgara kullanılır. Dokunma alanları en az 44×44 px olur. Hover'a bağımlı özellik olmaz: ipuçları dokunarak da açılır. Güvenli alan boşlukları (`env(safe-area-inset-*)`) uygulanır. Form alanlarında yazı en az 16 px olur (iOS yakınlaştırmasını önlemek için).
- **Erişilebilirlik:** Tüm işlevler klavyeyle kullanılabilir ve odak görünür olur. Metin kontrastı en az WCAG AA (4.5:1) olur, bu her temada sağlanır. Her grafiğin bir metin özeti bulunur (ekran okuyucu ve "tablo olarak göster"). Renk tek bilgi taşıyıcısı olmaz: değişim oklarında işaret (▲/▼) ve +/− de bulunur.
- **Gerçek veri asla depoya girmez.** `.gitignore` içinde `data-private/` ve `reference/` bulunur. `sample-data/` ve `tests/fixtures/` yalnızca sentetik veri içerir.
- **Her adımın sonunda:**
  1. `node --test` çalıştırılır ve geçmesi sağlanır.
  2. `ROADMAP.md` güncellenir (kutular, tarih, notlar).
  3. Anlamlı bir mesajla commit edilir (ör. `feat(profile): TR/EN sayı biçimi tespiti`).
  4. Depoya push edilir.
- **Kapsam:** Bir adımda yalnızca o adımın işi yapılır. Mimariyi veya bu dosyadaki kuralları değiştirmeden önce Selomo'ya sorulur.

## 6. Tasarım referansı

Kaynak: Selomo'nun önceki satış dashboard demosu, `selomoojalvo-coder/pipeline-dashboard-demo` (`demo.html` masaüstü, `demo-apple.html` iPhone/iPad). Veriler kurgusaldır. Stüdyo bu görsel dili temel alır.

### Yazı tipi
- Web fontu yüklenmez, sistem yazı tipleri kullanılır: `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "Helvetica Neue", Arial, sans-serif`.
- Temel boyut 13 px (masaüstü). Dokunmatik cihazlarda (`pointer:coarse`) 15–16 px, form alanlarında 16 px.
- Başlık 19 px / 600. Kart başlığı 15 px / 650, ortalı, `--title` renginde. KPI değeri 20 px / 650. Etiketler 10.5–11 px. Filtre etiketleri büyük harf ve hafif harf aralıklı.
- Tüm sayılarda `font-variant-numeric: tabular-nums` kullanılır.

### Renk değişkenleri (temalar)
Demoda 4 açık tema var. Hepsi aynı değişken adlarını kullanır. Stüdyoya bunlara ek olarak bir **koyu tema** ve bir **OLED siyahı** tema (`#000` sayfa zemini) eklenir (Adım 6). Koyu temaların kontrastı AA olmalı, `color-scheme: dark` ayarlanır.

| Değişken | Mavi (light) | Lacivert (navy) | Grafit (graphite) | Petrol (petrol) |
|----------|--------------|-----------------|-------------------|-----------------|
| `--bg` sayfa | #f4f5f7 | #f3f4f7 | #f2f2f0 | #f5f2ec |
| `--surface` kart | #fff | #fff | #fff | #fffdf9 |
| `--line` kenar | #e3e5e8 | #dfe3ea | #e2e2df | #e6e0d4 |
| `--t1` ana metin | #1a1c20 | #14213d | #1f2328 | #1d2b2f |
| `--t2` ikincil metin | #565b64 | #4a5568 | #555b63 | #55625f |
| `--t3` soluk metin | #8d919a | #8a94a6 | #8b9098 | #8e9693 |
| `--hdr` üst bant | #0d366b | #14213d | #23282f | #0d4e5d |
| `--title` kart başlığı | #1c5cab | #1d3766 | #b35210 | #00748c |
| `--accent` vurgu | #1c5cab | #2f5fa7 | #c75c10 | #00748c |
| `--up` artış | #006300 | #1e7b3a | #1e7b3a | #2e7d32 |
| `--dn` düşüş | #b42323 | #b42323 | #b42323 | #b03a2e |
| `--insBg` / `--insBd` içgörü kutusu | #eef4fc / #b7d3f6 | #faf5e8 / #e2cc93 | #fdf3ea / #f2c39a | #eef6f7 / #a9d3dc |

Diğer değişkenler: `--raise` (giriş alanları), `--grid` (tablo çizgisi), `--axis` (eksen, giriş kenarı), `--th` (tablo başlığı), `--tot` (toplam satırı), `--hov` (vurgu arka planı), `--track` (bar zemini), `--hdrT`/`--hdrM` (üst bant metni), `--tag*` (etiket), `--tip*` (ipucu).

### Grafik paletleri (tema başına)
Her temada üç palet bulunur: `cat` (8 renk, kategorik), `ramp` (5 ton, sıralı) ve `pc` (11 renk, uzun kategori listesi; son renk "Diğer" için gri #b5b8bd).
- Mavi: cat `#2a78d6 #eb6834 #1baf7a #eda100 #e87ba4 #008300 #6250d6 #e34948`, ramp `#86b6ef → #104281`
- Lacivert: cat `#2f5fa7 #c9902a #7a5cc4 #6f9a2e #b0477c #e0a526 #5b8fd1 #c2410c`, ramp `#7f9fd0 → #1d3766`
- Grafit: cat `#e8711c #3f7fb8 #c99a12 #9a6fd0 #6b9e3a #5c7cfa #d1495b #3d8fd1`, ramp `#f2a66a → #6e3008`
- Petrol: cat `#008aa6 #d08a2e #3f6fb5 #c79a1e #8a63b8 #5f9a3c #9a6fd0 #2e9e6e`
Arayüz renkleri `css/tokens.css` içindedir. Grafik paletlerinin tek kaynağı `js/charts/palettes.js`'tir (Adım 6, Selomo'nun isteğiyle genişletildi):
- Palet seçimi temadan bağımsızdır. Varsayılan **Tema paleti** yukarıdaki tema renkleridir (koyu ve OLED için açık tonlu karşılıkları). Ayrıca 6 hazır palet vardır: Okabe-Ito (renk körü dostu), Kurumsal, Canlı, Pastel, Toprak, Okyanus. "Kendi rengim" seçilen ana renkten OKLCH ile 8 renk türetir ve zemine karşı kontrastı ölçer (grafik öğesi 3:1, metin 4,5:1); yetersizse okunabilir ton önerilir.
- Ardışık skala (ısı haritası) ve ıraksak skala (negatif/pozitif, mor–turuncu) paletten ve temadan üretilir. "Diğer" her zaman nötr gridir.
- Seçim `store.dashboard.palette` (`{ id, base }`) ve `store.dashboard.theme` içine yazılır; değişiklik tüm grafiklere anında yansır.

### Yerleşim ve bileşenler
- **Üst bant (`header`):** `--hdr` zemin, beyaz başlık, yanında soluk meta satırı (veri kaynağı, dönem).
- **Filtre çubuğu (`.fbar`):** Sayfanın üstüne yapışık (sticky), `--surface` zemin, alt kenar çizgisi. Etiket üstte, kontrol altta. Çoklu seçim açılır listelerinde arama, "Tümü/Hiçbiri" düğmeleri ve onay kutuları vardır. Altında aktif filtre çipleri bulunur.
- **Sekme çubuğu:** Alt çizgili sekmeler. Aktif sekme `--accent` renginde ve 3 px alt çizgili. Mobilde yatay kaydırılır.
- **İçerik:** `max-width: 1360px`, ortalı, 16–20 px kenar boşluğu.
- **KPI ızgarası:** `repeat(auto-fit, minmax(170px, 1fr))`, 10 px aralık. Kartta etiket (11 px, `--t2`), değer (20 px), değişim satırı (`--up`/`--dn`) bulunur. Stüdyoda buna sparkline eklenir.
- **Kart (`.card`):** `--surface`, 1 px `--line` kenar, 8 px köşe yarıçapı, 12×14 px iç boşluk, gölge yok. Ortalı başlık ve altında kısa açıklama (`.hint`).
- **Izgara:** `.g2` iki kolonlu, 980 px altında tek kolon. Mobil (≤700 px) tek kolon.
- **Tablo:** `--th` başlık, ince `--grid` satır çizgisi, sayılar sağa hizalı, toplam satırı kalın ve üstte 2 px çizgili. Sıralanabilir başlıklar tıklanabilir. Hiyerarşik satırlar girintili. Mobilde yatay kaydırma (`.tw`).
- **Yatay bar listesi:** Etiket, `--track` zeminli bar ve sağa hizalı değer. Değerde kalın ana sayı ve soluk ikincil sayı bulunur.
- **İçgörü paneli (`.ins`):** `--insBg` zemin, `--insBd` kenar, madde işaretli kısa cümleler.
- **İpucu (`#tip`):** Koyu zemin (`--tipBg`), küçük yazı, çok satırlı. Stüdyoda dokunarak da açılır.
- **Durum renkleri:** açık = `--accent`, kazanıldı = yeşil, kaybedildi = kırmızı. Değişimlerde ▲/▼ işareti kullanılır.
- **Mobil (demo-apple):** `pointer:coarse` ve `hover:none` medya sorguları, 700 px ve 380 px kırılım noktaları, büyütülmüş dokunma alanları, güvenli alan boşlukları.
- **Genel his:** düz (gölgesiz) kartlar, ince çizgiler, tek vurgu rengi, yoğun ama okunaklı veri, kurumsal ve sakin.
