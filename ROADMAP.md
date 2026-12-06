# Dashboard Stüdyosu — Yol Haritası

Kurallar ve mimari için `CLAUDE.md` dosyasına bak. Her adımın sonunda: `node --test` geçer, bu dosya güncellenir, commit edilir ve push edilir (bkz. CLAUDE.md §5).

Gösterim: `[x]` bitti, `[ ]` yapılacak. Bir adım, tüm "bitti sayılma kriterleri" sağlandığında işaretlenir.

---

## [x] Adım 1 — Proje kuralları
- [x] `CLAUDE.md`: ürün tanımı, mimari, klasör yapısı, Türkiye kuralları, çalışma kuralları, tasarım referansı
- [x] `ROADMAP.md`: Adım 2–11, bitti sayılma kriterleriyle

**Bitti sayılma kriterleri:** İki dosya depoda bulunur ve Selomo onaylamıştır. _(Tamamlandı: 2026-12-06)_

---

## [x] Adım 2 — İskelet, sentetik örnek veri, GitHub deposu ve canlı link
- [x] CLAUDE.md'deki klasör yapısı (boş modüller ve kısa açıklamalarıyla)
- [x] `index.html`: sihirbazın 5 adımını gösteren boş kabuk, "veriniz cihazınızdan çıkmaz" notu
- [x] `css/tokens.css`: 4 açık tema + koyu tema; `layout.css`, `components.css` temel stiller
- [x] `js/core/store.js` (abone ol / yayınla, ayrı alanlar), `router.js` (sihirbaz adımları), `worker-client.js` + `workers/analysis.worker.js` ile ping/pong
- [x] CDN kütüphanelerinin güncel kararlı sürümleri kontrol edilir, sabitlenir ve CLAUDE.md'deki tabloya yazılır
- [x] `package.json` (yalnızca `"type": "module"`, `test` ve `serve` betikleri), `.gitignore` (`data-private/`, `reference/`)
- [x] `tools/` içinde sentetik veri üretici; `sample-data/` içinde en az 3 sentetik dosya (TR biçimli CSV, EN biçimli CSV, XLSX)
- [x] Depo herkese açık yapılır (Selomo) ve GitHub Pages `main` / kök klasörden açılır

**Bitti sayılma kriterleri:**
- Canlı link `https://KULLANICI.github.io/dashboard-studyo/` açılır. Konsolda hata yoktur ve tüm yollar görelidir.
- Tema değiştirici 5 temayı değiştirir ve seçim kalıcıdır.
- Store ve worker ping/pong için en az birer test vardır ve `node --test` geçer.
- `sample-data/` yalnızca üreticiyle oluşturulmuş sentetik veri içerir.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Sürümler (2026-12-06): ECharts 6.1.0, PapaParse 5.7.1 (jsDelivr `+esm`), SheetJS 0.20.3 (`cdn.sheetjs.com`), SortableJS 1.15.7. Tek kaynak `js/core/cdn.js`; açılışta her biri konsolda doğrulanır, alt bilgide "Kütüphaneler: 4/4 yüklendi" görünür.
- Örnek veri: `satis_ornek.csv` (TR biçimli, kirli, 5.041 satır), `satis_ornek_temiz.csv` (EN biçimli temiz karşılık), `satis_ornek.xlsx` (2 sayfa, 2 satır rapor başlığı), `satis_ornek_kirlilik.json` (eklenen sorunların listesi; Adım 3–5 testleri için). Üretici bağımlılıksızdır (XLSX kendi küçük ZIP yazıcısıyla yazılır).
- Sihirbaz: tamamlanmamış adıma atlanamaz; adresler `#/yukle`, `#/analiz` … Yer tutucu ekranlarda "Bu adımı tamamlandı say (iskelet denemesi)" kutusu var; gerçek adımlar geldikçe kaldırılacak.
- Kontrast: `tests/tokens.test.js` 5 temada metin çiftlerini AA'ya göre denetler. Grafit temasında `--accent` (#c75c10) beyaz üzerinde 4,2:1 kaldığı için metin ve dolu düğmelerde `--accentInk` (temanın kendi #b35210 rengi) kullanılır; `--accent` çizgi, kenar ve odak halkasında kalır.
- `--t3` (soluk metin) demodaki gibi AA altında; yalnızca süs amaçlı kullanılmalı, okunması gereken metinde kullanılmamalı.
- `.nojekyll` kökte; `tests/paths.test.js` kök-mutlak yol olmadığını denetler.

---

## [x] Adım 3 — Veri yükleme
- [x] Sürükle-bırak alanı, "Dosya seç" ve "Örnek veriyle dene" düğmeleri (klavye ve dokunmatik ile erişilebilir; iPhone'da Dosyalar uygulamasından seçim için `accept` hem uzantı hem MIME tipi içerir)
- [x] CSV, TSV, TXT (ayraç otomatik tanıma), XLSX, XLS (sayfa seçimi), JSON (nesne dizisi; iç içe yapı düzleştirilir)
- [x] `io/encoding.js`: önce UTF-8; `�` görülürse Windows-1254 ile yeniden okuma, kullanılan kodlamanın gösterilmesi
- [x] Ayrıştırma worker'da yapılır; ilerleme çubuğu ve iptal düğmesi bulunur
- [x] İlk 20 satırın yatay kaydırılabilir önizlemesi (Selomo'nun Adım 3 isteğine göre 50 yerine 20); satır ve kolon sayısı; ham veri store'da donmuş (`raw`)
- [x] Hatalar Türkçe ve anlaşılır gösterilir (boş dosya, desteklenmeyen biçim, bozuk JSON, çok büyük dosya)
- [x] Başlık satırı tespiti (rapor başlığı satırları atlanır), elle değiştirme; başlıksız veride "Kolon 1, Kolon 2…"; boş/tekrarlı kolon adları benzersizleştirilir
- [x] Excel birleştirilmiş hücreleri: aralığın değeri aralıktaki tüm hücrelere yazılır

**Bitti sayılma kriterleri:**
- `sample-data/` altındaki tüm biçimler ve `tests/fixtures/` altındaki Windows-1254 örneği doğru okunur. Türkçe karakterler (ç ğ ı İ ö ş ü) bozulmaz.
- 100.000 satırlık sentetik dosya yüklenirken arayüz donmaz.
- Kodlama tespiti, ayraç tespiti ve JSON düzleştirme için testler geçer.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Saf mantık `js/io/encoding.js` (kodlama, satır sonu, tırnak duyarlı ayraç tespiti) ve `js/io/loader.js` (biçim, başlık satırı, kolon adları, birleştirilmiş hücreler, JSON, `parseFile`, `createRaw`) içinde. PapaParse ve SheetJS yalnızca gerektiğinde, worker içinde CDN'den yüklenir; Node testlerinde PapaParse yerine `tests/helpers/fake-papa.js`, XLSX için `tests/helpers/xlsx-lite.js` kullanılır.
- Ayraç seçimi: her aday için satır başına alan sayısının tutarlılığı; ilk satırın (başlık) aynı sayıda alana bölünmesi ek puan alır. Böylece her satırda ondalık virgül olan `;` dosyası virgülle karıştırılmaz.
- Başlık satırı: tablonun yarısından az dolu satırlar (rapor başlığı, not) atlanır; ilk geniş satır, hücreleri metinse ve altındaki değerlerden farklıysa başlıktır, değilse veri başlıksız kabul edilir. Kullanıcı ilk 20 satırdan birini veya "Başlık yok"u seçebilir.
- Ham veri `{ source, header, columns, rows, renamed, notes, warnings }` biçiminde, satırlar dizi dizisi olarak `store.raw`'a dondurulmuş yazılır. Excel değerleri ham tipiyle kalır (tarih = seri sayı); çeviri Adım 4'te. Yeni veri yüklenince `profile`, `cleanPlan`, `clean`, `derived`, `dashboard` sıfırlanır ve sonraki adımlar kilitlenir.
- Worker tek yerden gelir (`js/core/worker-host.js`); modüller onu doğrudan içe aktarır. iPad'de önbellekteki eski `app.js` ile yeni `upload.js` karışınca "worker.request" hatası çıkmıştı; bu yüzden `index.html` giriş dosyalarına sürüm eki (`?v=3.1`) konur ve her adımda artırılır.
- İptal: okuma sırasında `FileReader.abort()`, ayrıştırma sırasında worker sonlandırılıp yenisi başlatılır.
- 50 MB / 500.000 satır üstü uyarı verir, engellemez. Yerel denemede 52 MB / 620.000 satırlık CSV ~2,6 sn'de yüklendi; ayrıştırma sırasında ana iş parçacığı serbest, sonunda verinin aktarımı ve dondurulması ~0,8 sn sürüyor (100.000 satırda tahminen ~0,1 sn).
- Örnek XLSX'e birleştirilmiş hücreler eklendi (başlık satırları yatay, Hedefler'de ay hücreleri dikey). Test girdileri `tools/generate-fixtures.mjs` ile üretilir; `tests/fixtures.test.js` depodakilerle eşleştiğini denetler.
- `js/locale/text.js` (tr-TR küçük/büyük harf, karşılaştırma) ve `js/locale/numbers.js` (sayı/boyut gösterimi) yükleme için gereken kadarıyla başlatıldı; Adım 4'te genişletilecek.

---

## [ ] Adım 4 — Kolon profili ve veri tipi tespiti
- [ ] `js/locale/` modülleri: TR/EN sayı, yüzde, para, tarih (Türkçe ay adları, Excel seri tarih), mantıksal, tr-TR metin
- [ ] `profile/type-detect.js`: kolon bazında tip (metin, sayı, tarih, yüzde, para, mantıksal, kimlik) ve güven skoru
- [ ] Rol tespiti: boyut, ölçü, tarih, kimlik, yok sayılacak
- [ ] `profile/stats.js`: boş oranı, benzersiz sayısı, min/max/ortalama/medyan, en sık değerler
- [ ] Analiz ekranı: kolon kartları; tip ve rol kullanıcı tarafından değiştirilebilir; karışık biçim uyarıları
- [ ] Gün/ay sırası belirsizse kullanıcıya soru

**Bitti sayılma kriterleri:**
- CLAUDE.md §4'teki her örnek biçim için en az bir test vardır ve hepsi geçer (`1.234.567,89`, `1,234,567.89`, `%12,5`, `% 12,5`, `12,5%`, `12.5%`, `₺1.234,50`, `1.234,50 TL`, `06.12.2026`, `6 Aralık 2026`, `Ara 2026`, Excel seri tarih, Evet/Hayır, E/H, İ/ı vb.).
- Karışık biçimli kolon uyarı üretir. Belirsiz gün/ay sırası sessizce tahmin edilmez.
- Kullanıcının düzelttiği tip ve rol store'daki `profile` alanına yazılır, ham veri değişmez.

---

## [ ] Adım 5 — Temizlik önerileri ve kullanıcı onayı
- [ ] `clean/issues.js`: boş değer, yinelenen satır, boşluk/kırpma, tutarsız yazım (tr-TR karşılaştırma), tipe uymayan değer, aykırı değer, karışık biçim
- [ ] Her sorun için öneri: ne yapılacak, kaç satırı etkiliyor, örnek önce/sonra
- [ ] Öneri listesi: tek tek veya toplu onay/ret
- [ ] `clean/cleaner.js`: `raw` + onaylı `cleanPlan` → `clean` (worker'da)
- [ ] Temizlik raporu: uygulanan işlemler ve etkilenen satır sayıları

**Bitti sayılma kriterleri:**
- Ham veri hiçbir koşulda değişmez (testle doğrulanır).
- Aynı ham veri ve aynı plan her zaman aynı temiz veriyi üretir.
- Onaylanmayan öneri uygulanmaz.
- Her sorun türü için tespit ve uygulama testleri geçer.

---

## [ ] Adım 6 — Grafik bileşenleri ve renk paletleri
- [ ] `charts/registry.js`: grafik türü kaydı, ortak seçenekler, tema/palet köprüsü
- [ ] Grafik türleri (her biri ayrı dosya): KPI kartı (değişim oku + sparkline), çizgi/alan (trend), sütun/bar (kategori kırılımı), yığılmış bar, hedef/gerçekleşme, huni, pasta/halka, dağılım, sıralanabilir tablo
- [ ] Tema başına paletler (cat / ramp / pc), CLAUDE.md §6'ya göre; koyu tema paletleri
- [ ] Her grafik için metin özeti ve "tablo olarak göster"
- [ ] Dokunarak açılan ipuçları; hover'a bağımlı işlev yok

**Bitti sayılma kriterleri:**
- Bir galeri sayfasında tüm grafik türleri 5 temada doğru görünür.
- Metin kontrastı her temada AA'dır.
- Grafik metin özeti üreten saf fonksiyonların testleri geçer.
- iPhone genişliğinde (375 px) grafikler taşmaz.

---

## [ ] Adım 7 — Şablon motoru, şablon seçimi ve global filtreler
- [ ] `templates/definitions.js`: en az 4 şablon (ör. satış/pipeline, zaman serisi, kategori karşılaştırma, genel özet). Her biri gerekli alan rollerini tanımlar.
- [ ] `templates/mapper.js`: profile göre şablon uygunluk skoru ve otomatik alan eşleşmesi
- [ ] Şablon seçim ekranı: kullanıcının kendi verisiyle canlı küçük önizlemeler; uygun olmayan şablonlar gerekçesiyle soluk gösterilir
- [ ] Dashboard JSON yapılandırması (`schemaVersion` ile)
- [ ] Global filtre çubuğu: tarih aralığı ve kategori çoklu seçimi, aktif filtre çipleri; tüm widget'ları etkiler
- [ ] Saf toplama fonksiyonları (grupla, topla, dönemlere böl, önceki dönemle karşılaştır)

**Bitti sayılma kriterleri:**
- Her sentetik örnek dosya için en az bir şablon uygun bulunur ve önizlemesi açılır.
- Eşleştirme, uygunluk skoru, toplama ve filtreleme testleri geçer.
- Filtre değişince tüm widget'lar 200 ms içinde güncellenir (10.000 satırda).

---

## [ ] Adım 8 — Özelleştirme paneli ve türetilmiş kolonlar
- [ ] Widget ekle, değiştir, sil; SortableJS ile dokunmatik sürükle-bırak sıralama; klavyeyle sıralama alternatifi
- [ ] Widget ayarları: grafik türü, alan eşleşmesi, toplama, başlık, palet
- [ ] `derive/suggest.js`: türetilmiş kolon önerileri (ör. yıl/ay/çeyrek, oran, fark, büyüme, kategori gruplama)
- [ ] `derive/expression.js`: güvenli ifade değerlendirici (`eval` / `Function` yok); kullanıcı tanımlı türetilmiş kolon
- [ ] Türetilmiş kolonlar `derived` alanında saklanır ve yapılandırma JSON'una girer

**Bitti sayılma kriterleri:**
- Tüm düzenlemeler dashboard JSON'una yansır. Geri yüklenince aynı dashboard oluşur.
- İfade değerlendirici, hatalı veya kötü niyetli ifadeleri reddeder (testle).
- Öneri ve ifade testleri geçer.
- Sıralama dokunmatik ve klavyeyle çalışır.

---

## [ ] Adım 9 — Yönetici özeti, trend ve anomali analizi
- [ ] `analysis/summary.js`: ana KPI'lar, dönem karşılaştırması, en büyük katkı yapanlar
- [ ] `analysis/trend.js`: dönemsel değişim, eğim, hareketli ortalama, mevsimsellik ipucu (yeterli veri varsa)
- [ ] `analysis/anomaly.js`: z-skor / IQR tabanlı aykırı dönem ve kategori tespiti
- [ ] `analysis/narrative.js`: hesaplanmış gerçeklerden Türkçe cümle üretimi; her cümlede hesap yöntemi görünür
- [ ] Yönetici Özeti, Trend ve Anomali panelleri

**Bitti sayılma kriterleri:**
- Her cümle bir hesap nesnesine bağlıdır. Hesabı olmayan cümle üretilmez (testle).
- Veri yetersizse (ör. tek dönem) ilgili analiz "yeterli veri yok" der, tahmin yürütmez.
- Sayılar tr-TR biçimiyle yazılır.
- Trend, anomali ve anlatı testleri bilinen sentetik verilerde beklenen sonucu verir.

---

## [ ] Adım 10 — Dashboard'da veri yenileme, CSV dışa aktarma ve kaydetme
- [ ] Yeni veri yükleme: aynı yapılandırma yeni dosyaya uygulanır; eksik veya yeni kolonlar için eşleştirme ekranı
- [ ] `io/exporter.js`: CSV dışa aktarma; UTF-8 BOM; ayraç `;` (varsayılan) veya `,`; ondalık ayracı seçimi; ham, temiz veya filtrelenmiş veri seçeneği
- [ ] Yapılandırmayı JSON olarak indir / yükle; isteğe bağlı olarak tarayıcıda (localStorage) son yapılandırmayı hatırla. Veri satırı saklanmaz.
- [ ] Renk paleti ve tema seçimi dashboard üzerinden

**Bitti sayılma kriterleri:**
- Dışa aktarılan CSV, Türkçe Excel'de karakterler bozulmadan ve doğru kolonlara ayrılarak açılır.
- Dışa aktar → yeniden yükle döngüsü aynı değerleri verir (testle).
- Kaydedilen JSON yüklenince aynı dashboard oluşur. Uyumsuz `schemaVersion` anlaşılır bir mesaj verir.

---

## [ ] Adım 11 — Son kontrol: iPhone, performans, erişilebilirlik ve yayın
- [ ] iPhone Safari'de uçtan uca deneme (yükle → dashboard → dışa aktar); 44 px dokunma alanları, güvenli alanlar, 16 px form yazısı
- [ ] Performans: 100.000 satırda arayüz donmaz; ilk açılış hızlıdır; CDN betikleri `defer`/modül olarak yüklenir
- [ ] Erişilebilirlik: yalnızca klavyeyle tam akış; odak görünürlüğü; kontrast denetimi (5 tema); grafik metin özetleri; ekran okuyucu etiketleri
- [ ] Gizlilik denetimi: ağ sekmesinde veri içeren istek yok; yalnızca CDN kütüphane istekleri
- [ ] README (Türkçe): ne işe yarar, canlı link, gizlilik notu, desteklenen biçimler
- [ ] Sürüm etiketi (`v1.0.0`) ve canlı linkin son kontrolü

**Bitti sayılma kriterleri:**
- Kontrol listesindeki tüm maddeler işaretlidir ve tüm testler geçer.
- Canlı link iPhone Safari'de ve masaüstü Chrome/Edge/Firefox'ta çalışır.
- Konsolda hata yoktur. Ağ trafiğinde kullanıcı verisi yoktur.
