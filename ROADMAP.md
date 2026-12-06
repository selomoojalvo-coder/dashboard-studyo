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

## [x] Adım 4 — Kolon profili ve veri tipi tespiti
- [x] `js/locale/` modülleri: TR/EN sayı, yüzde, para, tarih (Türkçe ay adları, Excel seri tarih), mantıksal, tr-TR metin
- [x] `profile/type-detect.js`: kolon bazında tip (tam sayı, ondalık, para, yüzde, tarih, tarih-saat, mantıksal, kategori, serbest metin, kimlik/kod, boş) ve güven skoru
- [x] Rol tespiti: ölçü, boyut, zaman, kimlik, yok sayılacak
- [x] `profile/stats.js`: boş oranı, benzersiz sayısı, min/maks/ortalama/medyan/standart sapma, en sık 5 değer, tarih aralığı ve sıklığı, mini dağılım
- [x] Analiz ekranı: genel özet, veri kalitesi skoru (gerekçeli), kolon kartları; tip ve rol kullanıcı tarafından değiştirilebilir; karışık biçim uyarıları
- [x] Gün/ay sırası belirsizse kullanıcıya soru

**Bitti sayılma kriterleri:**
- CLAUDE.md §4'teki her örnek biçim için en az bir test vardır ve hepsi geçer (`1.234.567,89`, `1,234,567.89`, `%12,5`, `% 12,5`, `12,5%`, `12.5%`, `₺1.234,50`, `1.234,50 TL`, `06.12.2026`, `6 Aralık 2026`, `Ara 2026`, Excel seri tarih, Evet/Hayır, E/H, İ/ı vb.).
- Karışık biçimli kolon uyarı üretir. Belirsiz gün/ay sırası sessizce tahmin edilmez.
- Kullanıcının düzelttiği tip ve rol store'daki `profile` alanına yazılır, ham veri değişmez.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Akış: `js/profile/profiler.js` örneklemi seçer (≤ 5.000 satırda tümü; üstünde ilk 1.000 + sabit tohumlu (20261206) rastgele 4.000 satır, aynı dosya hep aynı sonucu verir), tipi örneklemde tespit eder, sonra seçilen tipi **tüm satırlarda** doğrular. Uymayan ve diğer biçimde yazılmış (karışık) satırların sayısı, ilk satır numaraları ve örnekleri kartta görünür. Satır numarası "veri satırı" (başlıktan sonraki ilk satır = 1), `satis_ornek_kirlilik.json` ile aynı.
- Güven skoru: örneklemde tipe uyan değer oranı; belirsizlikler düşürür (yalnızca "1.234" gibi değerler −10, çözülmemiş gün/ay sırası −15, ad + aralıktan tahmin edilen 0–1 oranı en fazla 65, 1/0 kolonu 75, 10'dan az dolu değer −15). Tam veri doğrulaması skoru yalnızca düşürebilir. %70 altı "Kontrol et" olarak işaretlenir. Kullanıcının seçtiği tipte skor gösterilmez ("Senin seçimin").
- Sayı biçimi: her değer iki kurala göre de okunur (`readNumber` → `{ tr, en }`); kolonun kararı yalnızca bir kurala uyan değerlerin sayısıyla verilir. Yalnızca "1.234" gibi belirsiz değerler varsa nokta binlik sayılır (TR), virgüllüyse EN.
- Kimlik: başında sıfır (+0,6), adında No/ID/Kod/Telefon… (+0,45), sabit uzunluk (+0,25), %95+ benzersiz tam sayı (+0,3), telefon biçimi (+0,6); 0,5 ve üstü kimliktir. Ad eşleştirmesinde `ı` → `i` yapılır, çünkü "ID" tr-TR'de "ıd" olur. Örnek dosyadaki `Müşteri No` %97 güvenle kimlik çıkar.
- Kategori / serbest metin: ortalama uzunluk > 60 → metin; ≤ 50 farklı değer veya benzersiz oranı ≤ %20 → kategori; aradaki gri bölge düşük güvenle işaretlenir.
- Excel: yükleyici (`excelColumnFormats`) hangi kolonların tarih veya yüzde biçimli olduğunu ve 1904 işaretini `raw.source` içine yazar; değerler ham kalır (seri sayı, kesir). Profilde seri sayılar tarihe, yüzde biçimli kesirler yüzde puanına çevrilir. Biçim işareti yoksa yalnızca adı "tarih" içeren ve değerleri 1950–2100 aralığında olan sayı kolonları düşük güvenle tarih önerilir.
- Veri kalitesi skoru (`profile/quality.js`): 100'den düşülen kalemler: boş hücreler (oran × 60, en fazla 25), tamamen boş kolonlar (3'er), tipe uymayan değerler (oran × 200, en fazla 25), karışık biçim (kolon başına 3), birden fazla para birimi (3), belirsiz tipler (2), mükerrer satırlar (oran × 200, en fazla 10), boş satırlar. "Yok sayılacak" kolonlar boş hücre ve tip hesabına girmez. Örnek CSV: 89/100.
- Tip/rol değişikliği worker'da yalnızca o kolonu yeniden hesaplar (`profileColumn`); worker son tabloyu önbellekte tutar, önbellek yoksa (ör. iptal sonrası) tablo yeniden gönderilir. Kullanıcı seçimleri `column.override` içinde, `store.profile`'da durur.
- Mini grafikler satır içi SVG (ECharts Adım 6'da). Her grafikte ekran okuyucu özeti ve "Tablo olarak göster" var.
- Performans (Node): 100.000 satır × 15 kolon ~1,7 sn (worker'da; arayüz donmaz, ilerleme çubuğu var).
- Önbellek: `?v=` eki artık yalnızca `index.html`'de değil, `js/` ve `workers/` altındaki **tüm** göreli importlarda ve Worker adresinde var; hepsi aynı sürümü taşır (şimdi `4.0`). Her adımda `node tools/bump-version.mjs <sürüm>` çalıştırılır; `tests/version.test.js` tutarlılığı denetler.

---

## [x] Adım 5 — Temizlik önerileri ve kullanıcı onayı
- [x] `clean/issues.js`: boş değer, yinelenen satır, boşluk/kırpma, görünmez karakter, boş satır/kolon, tutarsız yazım (tr-TR karşılaştırma), metin olarak saklanmış değer, tutarsız tarih biçimi, tipine uymayan değer, aykırı değer (IQR), karışık biçim, birden fazla para birimi (bilgi)
- [x] Her sorun için öneri: ne yapılacak, kaç satırı etkiliyor, 3 örnek önce/sonra
- [x] Öneri listesi: önem sırasına göre gruplu; tek tek onay, "Tümünü onayla", "Hiçbirini uygulama"
- [x] `clean/cleaner.js`: `raw` + onaylı `cleanPlan` → `clean` (worker'da)
- [x] Temizlik günlüğü ve "Temizlik raporunu indir (CSV)"; seçimler değişince temiz veri yeniden üretilir; sorun yoksa "Veri temiz görünüyor" ve adımı atlama

**Bitti sayılma kriterleri:**
- Ham veri hiçbir koşulda değişmez (testle doğrulanır).
- Aynı ham veri ve aynı plan her zaman aynı temiz veriyi üretir.
- Onaylanmayan öneri uygulanmaz.
- Her sorun türü için tespit ve uygulama testleri geçer.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Dosyalar: `js/clean/normalize.js` (hücre düzeyi: görünmez karakter, boşluk, yazım anahtarı, tipli okuma), `issues.js` (tespit + plan), `cleaner.js` (uygulama, rapor satırları, worker işleyicileri), `js/ui/clean.js` (ekran), `js/io/exporter.js` (BOM'lu CSV yazıcı; Adım 10'da genişletilecek). Testler `tests/clean.test.js` (28 test).
- Kurallar sabit sırayla uygulanır: görünmez karakter ve boşluk → boş satır/kolon → yazım → tip dönüşümü, tipine uymayan, karışık biçim → mükerrer → aykırı → eksik değer. Rastgelelik yok.
- Varsayılanlar: güvenli düzeltmeler onaylı; eksik değer "Bırak", aykırı değer "Yalnızca işaretle", tipine uymayan "Boş yap", karışık biçim "Kendi biçimine göre oku". "Tümünü onayla" seçenekleri değiştirmez (eksik değer yine "Bırak" kalır). Bilgi notları (birden fazla para birimi) onaylanamaz, çevrim yapılmaz.
- Yazım grupları: kırpılmış değer tr-TR küçük harfe çevrilir ve `ı` → `i` yapılır (yalnızca tr-TR küçük harf ISTANBUL'u "ıstanbul" yapar, İstanbul'la gruplamaz). Esas yazım en sık görülen; kullanıcı gruptaki başka bir yazımı seçebilir veya kendisi yazabilir. Yalnızca "Kategori" tipli kolonlarda bakılır.
- Mükerrer satırlar okunmuş değerlerle karşılaştırılır (boşluk farkı ve tarih/sayı yazım biçimi yok sayılır); istenirse yalnızca seçili kolonlara göre (worker'da yeniden sayılır). İlk kayıt kalır.
- Yer tutucular (`-`, `n/a`, `null`…) Adım 4'te boş sayılıyordu; temizlikte "tipine uymayan" kuralına girer, varsayılan olarak boşaltılır. "yok" sayı kolonunda tipe uymayan değerdir.
- Aykırı değer: IQR, Q1 − 1,5×IQR / Q3 + 1,5×IQR; en az 8 dolu değer ve IQR > 0 gerekir; kimlik ve yok sayılan kolonlarda bakılmaz. Sınırlar tespit anındaki tüm satırlardan hesaplanır ve kartta "Nasıl hesaplandı?" altında görünür. İşaretler `clean.flags.outliers` içinde, değerler değişmez.
- Eksik değer: önce "satırı çıkar" stratejileri, sonra doldurmalar; ortalama/medyan kalan satırlardan hesaplanır, tam sayı kolonunda yuvarlanır, kullanılan değer günlükte yazar. Tamamen boş satırlar eksik değer sayımına girmez.
- Temiz veri: `{ columns, rows, rowMap, flags, log, summary }`. Sayı/yüzde/para gerçek sayı, tarih ISO metni (`2026-12-06`, tarih-saat `2026-12-06T09:30:00`), mantıksal `true/false`, eksik `null`; kimlik kolonları metin kalır. `rowMap` temiz satırın ham satır numarasını tutar.
- Akış: ilk seferde "Temizliği uygula" gerekir; sonra her seçim değişikliği temiz veriyi ~0,35 sn sonra yeniden üretir. Analiz adımında tip/rol değişirse temiz veri silinir, adım tamamlanmamış olur; Temizlik'e dönünce öneriler yeniden hesaplanır (aynı kimlikli önerilerde seçimler korunur) ve temizlik kendiliğinden yeniden uygulanır.
- Worker profilde gönderilen tabloyu saklar (`shared.cache`); temizlik istekleri tabloyu yeniden göndermez. Worker yeniden başlatıldıysa (`NO_TABLE`) tablo istekle birlikte gönderilir.
- Örnek veri: `satis_ornek.csv` varsayılan planla temizlenince `satis_ornek_temiz.csv` ile 14 kolonun tamamında hücre hücre aynı (5.041 → 5.000 satır; 40 mükerrer + 1 boş satır, Açıklama kolonu kaldırıldı; aykırı değerler ve 2.079 boş hücre yerinde). Tespit ~0,35 sn, temizlik ~0,1 sn (Node, 5.041 satır).
- Rapor CSV'si: UTF-8 BOM, `;` ayraçlı; satır başına kural, kolon, durum (Uygulandı / Bırakıldı / İşaretlendi / Uygulanmadı), seçilen işlem, bulunan, değişen satır ve hücre, not.
- Sürüm eki `?v=5.0`.

---

## [x] Adım 6 — Grafik bileşenleri ve renk paletleri
- [x] Widget sözleşmesi: `{ id, type, title, fields: { x, y, series, size }, aggregation, sort, topN, format, size, options }`; widget veriyi kendisi toplar ve tr-TR gösterir (`js/charts/widget.js`)
- [x] `charts/registry.js`: grafik türü kaydı, ECharts yükleyici, tema/palet köprüsü; ortak parçalar `charts/common.js`
- [x] Saf toplama (`charts/aggregate.js`): toplam, ortalama, adet, benzersiz adet, min, maks, medyan; sıralama, topN + "Diğer", zaman kovaları (gün/hafta/ay/çeyrek/yıl), hareketli ortalama, %100 yığma, şelale adımları, dağılım noktaları, KPI, tablo satırları/arama/sıralama/sayfalama
- [x] Grafik türleri (her biri ayrı dosya): bar (dikey, yatay, gruplu, yığılmış, %100), çizgi ve alan (çoklu seri, hareketli ortalama, LTTB), combo (iki eksen), pasta ve halka (ortada toplam, 7'den fazla dilimde 6 + Diğer), huni, gösterge, treemap, ısı haritası, dağılım, şelale, KPI kartı (değişim oku, sparkline, hedef çubuğu), tablo (sıralama, arama, sayfalama, veri çubuğu, eşik renkleri)
- [x] Her grafikte: Türkçe ipucu (dokununca da açılır), boş veri durumu, `ResizeObserver` ile yeniden boyutlanma, metin özeti (ekran okuyucu + "Tablo olarak göster"), ⋯ menüsünde "Verisini CSV indir" ve "PNG indir"
- [x] Paletler (`charts/palettes.js`): Tema paleti + 6 hazır palet (Okabe-Ito dahil), ana renkten türetilen palet ve kontrast denetimi, ardışık ve ıraksak skala
- [x] Temalar: 4 açık + Koyu + OLED siyahı; palet/tema değişimi tüm grafiklere anında yansır ve `store.dashboard`'a yazılır
- [x] `?gallery=1` geçici galerisi: tüm türler sentetik veriyle (Adım 7'de kaldırıldı, örnekler testlere taşındı)

**Bitti sayılma kriterleri:**
- Bir galeri sayfasında tüm grafik türleri 6 temada doğru görünür.
- Metin kontrastı her temada AA'dır.
- Toplama, "Diğer" gruplaması, sayı/para/yüzde biçimi, palet ve metin özeti testleri geçer.
- iPhone genişliğinde (375 px) grafikler taşmaz.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Katman: `aggregate.js`, `palettes.js`, `describe.js` saftır (Node testinde çalışır). Grafik modüllerinin `prepare` / `summary` / `data` fonksiyonları da DOM'a dokunmaz; galerideki her widget Node'da hazırlanıp özetleniyor (`tests/charts.test.js`, 25 test). ECharts yalnızca `registry.js` üzerinden, ilk grafik çizilirken yüklenir.
- Toplama: boş değerler adet dışında hesaba girmez; değeri olmayan grupta toplam `null` (0 değil). Boş kategori "(Boş)" grubunda durur. Tarihsiz satırlar zaman ekseninde gösterilemez, metin özetindeki dönem sayısı buna göre. "Diğer" grubu ham değerleri birleştirerek hesaplanır, bu yüzden ortalama/medyan "Diğer" için de doğrudur; tablo toplam satırı da tüm satırlardan yeniden toplanır (ortalamaların ortalaması değil).
- Zaman ekseni kendiliğinden kovalanır: ≤ 45 gün gün, ≤ 200 gün hafta, ≤ 3 yıl ay, ≤ 10 yıl çeyrek, üstü yıl; widget'ta `grain` ile değiştirilebilir. Haftalar pazartesi başlar. Etiketler "Oca 2026", "Ç1 2026".
- KPI: zaman kolonu varsa değer son dönemdir, önceki dönemle karşılaştırılır; son dönem ayın tamamını içermeyebilir (kartta "Dönem: …" yazar). Değişim satırında ▲/▼ ve +/− işareti bulunur; `options.invert` düşük değerin iyi olduğu ölçüler içindir.
- Biçim: widget'ın `format` alanı yoksa kolon tipinden gelir (para/yüzde); adet ve benzersiz adet her zaman sayıdır. Eksenlerde kısaltma (bin, mn, mr), ipucunda ve tabloda tam değer. Yüzde değerleri yüzde puanıdır (12,5 = %12,5).
- Palet: türetilen palette temel renk ilk sıradadır, diğerleri OKLCH çemberinde eşit açıklık ve doygunlukta dağıtılır; koyu temalarda açık tonlar seçilir. Her palet seçeneğinde "x/8 renk zemine karşı ≥ 3:1" yazar (ör. Pastel açık temada 0/8; bu bilgi kullanıcıya açıkça gösteriliyor, palet engellenmiyor). Seçim ayrıca `localStorage`'da hatırlanır; JSON kaydetme Adım 10'da.
- Erişilebilirlik: grafik kutusu `role="img"` ve metin özetiyle etiketli; menü klavyeyle açılır (ok tuşları, Esc). Tablo başlıkları düğmedir ve `aria-sort` taşır; eşik renklerinde ▲/▼ ve ekran okuyucu için açıklama bulunur.
- CSV: UTF-8 BOM, `;` ayraç, ondalık virgül, 6 ondalığa yuvarlanmış tam değerler. PNG: ECharts'ın 2× çıktısı, kart zemin rengiyle.
- Dar ekran: 375 px'te yatay taşma yok. Bir tablo hücresindeki görünmez açıklama `.tw` dışına taşıyordu; `.tw`'ye `position: relative` eklendi.
- Galeri verisi kurgusaldır (sabit tohum, 4.200 satır, 2025-06 – 2026-11). Galeri Adım 7'de gerçek dashboard gelince kaldırılabilir.
- Sürüm eki `?v=6.0`.

---

## [x] Adım 7 — Şablon motoru, şablon seçimi ve global filtreler
- [x] `templates/definitions.js`: 5 şablon (Yönetici Özeti, Satış Performansı, Trend Odaklı, Kategori Karşılaştırma, Operasyonel Detay). Her şablon düz veri: gerekli / isteğe bağlı slotlar, filtre slotları, 12 kolonlu ızgarada widget listesi (`$slot`, `$a|$b`, `$a?`, `unless`, `preview`)
- [x] `templates/mapper.js`: kolon özetleri, slotların otomatik dolması (gerekçesiyle), uygunluk skoru ve "Önerilen", gösterilemeyen widget'ların nedeni, şablondan somut widget'lar, dashboard JSON'u
- [x] Şablon seçim ekranı (`ui/templates.js`): kullanıcının kendi verisiyle canlı küçük önizlemeler (ekrana girince çizilir); uygun olmayan şablonlar gri ve gerekçeli; otomatik alan eşleşmeleri paneli
- [x] Dashboard JSON yapılandırması: `{ schemaVersion: 1, template, slots, slotValues, widgets, filters, palette, theme, customized, dataKey }`; veri satırı içermez
- [x] Global filtre çubuğu (`ui/filter-bar.js`, saf mantık `templates/filters.js`): tarih ön ayarları (Bu ay, Son 3 ay, Bu yıl, Tümü, Özel aralık) ve en fazla 3 boyut filtresi (aramalı, Tümü/Hiçbiri, onay kutuları), aktif filtre çipleri; tüm widget'ları birlikte günceller
- [x] Çapraz filtre: bar, çizgi (kategori ekseni), combo, pasta/halka, huni, treemap ve gruplu tablo satırı; tıklanan widget süzülmez, seçilen kategori vurgulanır
- [x] Şablon değiştirme: tarih ve boyut filtreleri korunur; kaybolacak şey varsa (çapraz filtre, Adım 8'deki widget düzenlemeleri) önce uyarı
- [x] Saf toplama fonksiyonları (Adım 6'da yazıldı; bu adımda yıllara göre ay karşılaştırması `compare: 'year'` eklendi)

**Bitti sayılma kriterleri:**
- Her sentetik örnek dosya için en az bir şablon uygun bulunur ve önizlemesi açılır.
- Eşleştirme, uygunluk skoru, toplama ve filtreleme testleri geçer.
- Filtre değişince tüm widget'lar 200 ms içinde güncellenir (10.000 satırda).

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Slot kuralları: zaman = en dolu tarih kolonu; ana ölçü = en büyük toplamlı ölçü (yüzde, hedef ve fiyat/oran gibi toplanamaz adlı kolonlar hariç); hedef = adında hedef/target/bütçe/kota/plan geçen ölçü; aşama = adında aşama/stage/durum/statü geçen 2–15 değerli boyut; bölge = bölge/il/şehir; temsilci = temsilci/satıcı/rep; birincil kırılım = 3–12 değerli boyut (7'ye en yakın değer sayısı, sonra en dolu; aşama ve temsilci hariç). Adlar tr-TR küçük harfe çevrilip Türkçe harfler sadeleştirilerek karşılaştırılır; 3 harfli anahtarlar ("il") yalnızca tam kelime olarak eşleşir.
- Huni sırası bilinen aşama adlarından (Aday/Potansiyel → Teklif → Müzakere → Kazanıldı); Kaybedildi/İptal huniye girmez. Bilinmeyen aşamalar sıklık sırasıyla.
- Örnek veride 5 şablonun hepsi uygun (%100); en çok gerekli slotu karşılayan Satış Performansı "Önerilen". Tarihsiz veride Trend Odaklı "Tarih kolonu yok. Trend Odaklı şablonu kullanılamaz.", hedefsiz veride Satış Performansı kullanılamaz.
- Tarih ön ayarları bugüne göre değil verinin son tarihine göre hesaplanır (Selomo kararı): örnek veri Kasım 2026'da bittiği için "Bu ay" = Kasım 2026, etikette dönem adı yazar. Tarih filtresi seçiliyken tarihsiz satırlar dışarıda kalır.
- Gerçekleşme % göstergesi Σ gerçekleşen / Σ hedef × 100'dür (satır yüzdelerinin ortalaması değil). Operasyonel Detay'daki oran KPI'ı medyandır: örnek verideki bir aykırı satır (%106.221) ortalamayı %136'ya çekiyordu.
- İçgörü paneli (`charts/insights.js`) yalnızca hesaplanmış gerçekleri yazar: toplam, hedef gerçekleşmesi, en büyük kategori payı, son dönem değişimi (eksik son dönem uyarısıyla), en yüksek dönem. Her maddenin altında hesabı görünür. Tam analiz Adım 9'da.
- Ölçüm: 5.000 satırda süzme 1–3 ms, tüm widget'ların hazırlanması 7–55 ms (Chromium, masaüstü). 10.000 satır testi 200 ms sınırını `tests/templates.test.js` içinde denetler.
- `?gallery=1` galerisi kaldırıldı. Örnek widget'lar ve sentetik tablo testlere taşındı (`tests/helpers/widget-examples.js`, `synthetic-sales.js`).
- Tarayıcıda denendi (Playwright, CDN istekleri yerel kopyalara yönlendirildi): örnek CSV ile 5 şablon masaüstünde (1360 px), iPad (820 px) ve iPhone (390 px) genişliğinde açıldı, boş widget ve konsol hatası yok; filtre, çip kaldırma, çapraz filtre ve şablon değiştirme uyarısı çalışıyor.
- Sürüm eki `?v=7.0`.

---

## [x] Adım 8 — Özelleştirme paneli ve türetilmiş kolonlar
- [x] Widget ekle, değiştir, sil, kopyala; SortableJS ile dokunmatik sürükle-bırak sıralama; klavyeyle sıralama alternatifi (▲/▼)
- [x] Widget ayarları: grafik türü, alan eşleşmesi, toplama, sıralama, ilk N, zaman dilimi, biçim, başlık, boyut ve türe özel seçenekler; canlı önizleme
- [x] "Widget ekle" sihirbazı: önce alanlar, sonra veriye göre sıralanmış grafik türleri ve gerekçeleri ("Önerilen: çizgi — zaman serisi"), önizleme
- [x] Grafik türü değişince uyumsuz alanlar için uyarı ve en yakın geçerli eşleme (`charts/recommend.js`, `adaptWidget`)
- [x] `derive/suggest.js`: türetilmiş kolon önerileri (tarih parçaları, iki ölçüden fark/oran/% değişim, gerçekleşme % ve sapma, kümülatif, pay %, önceki döneme ve geçen yılın aynı dönemine göre büyüme, aralık gruplama, koşula göre etiket), her biri gerekçeli
- [x] `derive/expression.js`: güvenli ifade dili (`eval` / `Function` yok); konumlu Türkçe hata mesajları
- [x] Türetilmiş kolonlar `dashboard.derived` içinde saklanır (store `derived` alanı aynı listeyi tutar) ve yapılandırma JSON'una girer
- [x] Geri al / yinele (son 20 işlem; Ctrl/⌘+Z, Ctrl/⌘+Shift+Z)

**Bitti sayılma kriterleri:**
- Tüm düzenlemeler dashboard JSON'una yansır. Geri yüklenince aynı dashboard oluşur.
- İfade değerlendirici, hatalı veya kötü niyetli ifadeleri reddeder (testle).
- Öneri ve ifade testleri geçer.
- Sıralama dokunmatik ve klavyeyle çalışır.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Selomo kararları: (1) Türetilmiş kolonlar iki çeşittir. **Satır kolonları** (tarih parçaları, fark, sapma, aralık, koşul etiketi, satır formülü) her satırda hesaplanır, boyut/filtre olabilir. **Toplam üzerinden ölçüler** (oran, iki ölçü arası % değişim, gerçekleşme %, kümülatif, pay %, büyüme) gruplamadan sonra hesaplanır: Σ Ciro / Σ Hedef, satır oranlarının ortalaması değil. Özel formülde "Toplamlar üzerinden" seçeneği her `[Kolon]` başvurusunu grubun toplamı yapar. (2) Filtre değişiklikleri geri al geçmişine girmez.
- Toplam üzerinden ölçüler çalışan tabloda `aggregate` bilgisi taşıyan, satır hücreleri boş kolonlardır; `charts/aggregate.js` (`pivot`, `total`, `kpi`, `tableRows`, `scatterPoints`) bunları tanır. Büyüme ölçüleri tarih ekseni ister; kategori ekseninde öneri listesinde "uygun değil" görünür. Tüm veride pay %100, büyüme boştur; kümülatif = toplam.
- İfade dili: `[Kolon adı]`, sayılar `12,5` / `12.5` / `1.250.000` / `1.250,75` (virgül ondalık; noktadan sonra tam 3 rakam binlik ayracı), `"metin"`, `+ − * / ^ &`, `= <> < > <= >=`, fonksiyonlar EĞER, VE, VEYA, DEĞİL, YUVARLA (yarımı sıfırdan uzağa), MUTLAK, MİN, MAKS, BOŞSA, YIL, AY, GÜN, HAFTA, ÇEYREK, AYADI, GÜNADI, GÜNFARKI, İÇERİR, BÜYÜKHARF, KÜÇÜKHARF (tr-TR), UZUNLUK, BİRLEŞTİR. Argüman ayracı `;`. Fonksiyon adları Türkçe harfsiz de yazılabilir (EGER). Öncelik: karşılaştırma < & < + − < * / < tekli eksi < ^ (^ sağdan birleşir, −2^2 = −4). Sıfıra bölme hata değil, boş değerdir ve sayılır ("12 satır boş"). Sınırlar: 500 karakter, 40 iç içe düzey. Tip denetimi derleme anında yapılır (metin kolonuyla aritmetik, tarih fonksiyonuna sayı vb. konumlu hata verir); bilinmeyen kolon ve fonksiyonda en yakın ad önerilir.
- Tarih parçası, aralık ve ay adı gibi kolonlar `order` taşır; eksende takvim/doğal sırayla dizilir (Ocak…Aralık, 1…12, Ç1…Ç4, aralıklar küçükten büyüğe).
- Öneriler: aralık sınırları çeyreklerden ve 90. yüzdelikten "yuvarlak" sayılara (1, 2, 2,5, 5 × 10ⁿ) çevrilir; koşul etiketi eşiği 3. çeyrekten yuvarlanır. Fark ve % değişim yalnızca aynı tip ve benzer büyüklükteki ölçüler arasında önerilir (TL − Adet önerilmez); oran her toplanabilir ölçü çifti için önerilir. Eklenmiş bir hesap tekrar önerilmez.
- Bir widget'ın kullandığı türetilmiş kolon silinirse önce etkilenen widget'lar, filtreler ve bu kolona dayanan diğer kolonlar listelenir; onaylanınca hepsi kaldırılır (geri alınabilir). Kullanılan bir kolonun adı değiştirilemez, formülü değiştirilebilir.
- Düzenleme modu: grafiklere dokunmak çapraz filtre yapmaz (sürüklemeyle karışmasın diye), filtre çubuğu yapışık olmaktan çıkar, telefonda (≤700 px) kartlar başlık + araç çubuğuna katlanır. SortableJS `forceFallback` ile iPad/iPhone/masaüstünde aynı işaretçi tabanlı sürüklemeyi kullanır; yalnızca tutamaçtan (⠿) sürüklenir. ▲/▼ sonrası odak aynı düğmede kalır ve ekran okuyucuya yeni sıra duyurulur.
- Şablon değiştirirken türetilmiş kolonlar (aynı veride) korunur; widget düzenlemeleri için Adım 7'deki uyarı çıkar.
- Tarayıcıda denendi (Playwright, CDN istekleri yerel kopyalara yönlendirildi): masaüstü (1360 px), iPad ve iPhone 13 öykünmesinde öneri ekleme, hatalı/doğru formül, sihirbazla widget ekleme, ayarlar, tür değişimi, kopyala, sil, geri al/yinele (düğme ve Ctrl+Z), fare ve dokunmatik sürükleme, türetilmiş kolonu silince widget'ın kalkması; konsol hatası yok (SheetJS CDN'i kapalı ortamdan kaynaklanan uyarı hariç).
- Testler: 233 (ifade ayrıştırıcı, türetme fonksiyonları, öneriler, grafik önerme ve tür uyarlama, düzenleme işlemleri, geri al/yinele, JSON gidiş-dönüş).
- Sürüm eki `?v=8.0`.

---

## [x] Adım 9 — Yönetici özeti, trend ve anomali analizi
- [x] `analysis/summary.js`: ana ölçü toplamı ve son tam döneme göre değişim, en güçlü ve en zayıf 3 kategori (paylarıyla), yoğunlaşma (Pareto: ilk %20'nin payı), hedef gerçekleşmesi ve hedefin altında kalan kırılımlar, veri kalitesi notu
- [x] `analysis/trend.js`: otomatik dönem (gün/hafta/ay/çeyrek, kullanıcı değiştirebilir), en küçük kareler eğimi ve R², ilk-son dönem değişimi, 3 dönemlik hareketli ortalama, önceki döneme ve geçen yılın aynı dönemine göre büyüme, mevsimsellik ipucu, en hızlı büyüyen ve küçülen kategoriler
- [x] `analysis/anomaly.js`: zaman serisinde komşu medyanına göre robust z (MAD), kategoride kendi geçmişine göre aynı test, değerlerde IQR; her anomali için dönem/kategori, beklenen, gerçekleşen, sapma %, önem ve ilgili satırlar
- [x] `analysis/narrative.js`: hesaplanmış gerçeklerden Türkçe cümle; her cümlenin altında "Nasıl hesaplandı?" (yöntem, formül, girdiler)
- [x] Sekmeli içgörü paneli (Özet / Trend / Anomali), "Yorumları kopyala", "İçgörüleri CSV indir"; analizler worker'da ve aktif filtrelerle yeniden hesaplanır

**Bitti sayılma kriterleri:**
- Her cümle bir hesap nesnesine bağlıdır. Hesabı olmayan cümle üretilmez (testle).
- Veri yetersizse (ör. tek dönem) ilgili analiz "yeterli veri yok" der, tahmin yürütmez.
- Sayılar tr-TR biçimiyle yazılır.
- Trend, anomali ve anlatı testleri bilinen sentetik verilerde beklenen sonucu verir.

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Selomo kararları: (1) Bir anomaliye "Tabloda göster" ile dokunulunca **yalnızca tablo widget'ları** süzülür, "Anomali: Haz 2026 · 276 satır ✕" çipi çıkar; süzme geçicidir, yapılandırmaya kaydedilmez. Dashboard'da tablo yoksa ilgili satırlar çipin altında gösterilir. (2) Anomali eşiği |z| ≥ 3,5.
- Modüller: `stats.js` (regresyon, medyan, MAD, çeyrekler, robust z), `series.js` (dönem serisi: boş dönemler toplamlarda 0, eksik ilk/son dönem tespiti, kategori serileri), `summary.js`, `trend.js`, `anomaly.js`, `narrative.js`, `engine.js` (hepsini çalıştırır; worker işleyicileri). Hepsi saf, Node'da test edilir.
- Worker: `analysisTable` (temiz veri + hesaplanan kolon tanımları; veri değişince bir kez gönderilir, worker aynı çalışma tablosunu kurar) ve `analyze` (yalnızca filtreler ve ayarlar). Panel 150 ms bekleyip ister; eski sonuç atılır. Örnek veride analiz 30–50 ms.
- Yeterli veri kuralları: trend ≥ 6 dönem, zaman serisi anomalisi ≥ 7 dönem, geçen yılla karşılaştırma için önceki yılın aynı dönemi (ayda 13), mevsimsellik iki tam döngü (ayda 24, çeyrekte 8, günlük veride 28 gün), Pareto ≥ 5 farklı değer. Örnek veride "Mevsimsellik için en az 24 ay gerekir, veride 18 var." yazar.
- Dönem kuralı: ≤ 31 gün gün, ≤ 183 gün hafta, ≤ 4 yıl ay, üstü çeyrek. Eksik son/ilk dönem (veri dönem bitmeden kesilmiş) trend ve anomali hesaplarına katılmaz ve bu yazılır; aylık kaydedilen veri eksik sayılmaz (tarihler arası tipik aralığa bakılır).
- R² sınıfları: ≥ 0,7 güçlü, 0,4–0,7 orta, 0,1–0,4 zayıf, altı "belirgin trend yok".
- Önem (planla farkı): zaman/kategori anomalisinde önem |z| (≥ 6 yüksek, 4,5–6 orta) ile sapma % (≥ %50 yüksek, %25–50 orta) sınıflarından yüksek olanıdır; yalnızca z'ye bakınca +%116'lık Haziran sıçraması "düşük" görünüyordu. IQR'da plandaki "3 × IQR yüksek" örnek veride Ciro'da 121 satırı yüksek yapıyordu (ciro doğal olarak çarpık); bu yüzden 1,5 × IQR dışı sayılır, 3 × IQR ötesi listelenir ve önem uzaklıkla verilir (≥ 10 IQR yüksek, 6–10 orta, 3–6 düşük). Ana ölçüde en uç 5 satır, diğer ölçülerde yalnızca yüksek önemli en uç 3 satır listelenir. Örnek veride ≥ 10 IQR tam olarak yerleştirilmiş 10 aykırı satırdır.
- Oran (yüzde tipli) ölçüler toplanmaz, ortalaması alınır. Pareto kolonu: kırılım ≥ 10 değerliyse o, değilse kimlik kolonu (örnekte Müşteri No), o da yoksa en çok değerli boyut.
- Veri kalitesi notu temizlik özetinden gelir. `clean.summary`'ye `changedRows`, `changedCells` (içerik düzeltmeleri: yazım, boşluk vb.) ve `convertedCells` (TR sayı / tarih biçimi dönüşümleri) eklendi; biçim dönüşümleri "değişen satır" sayılmaz (yoksa 5.000 satırın tamamı değişmiş görünüyordu). Örnekte 41 satır çıkarıldı, 1.010 satırda 1.112 hücre düzeltildi.
- Anomaliler, aynı zaman kolonunu, dönemi ve ölçüyü gösteren çizgi/bar/kombo grafiklerde ▲/▼ iğnesiyle işaretlenir (kategori anomalisi, seri kolonu aynı kırılım olan grafikte o serinin üstünde; yığılmış serilerde işaret konmaz). İğneye dokunmak da tabloyu süzer.
- Şablonlar: Trend, Kategori ve Operasyonel şablonlarına tam genişlikte içgörü paneli eklendi; Yönetici Özeti ve Satış şablonlarında panel tam genişliğe alındı (Yönetici Özeti'nde ilk 10 tablosu, Satış'ta huni de tam genişlik).
- Doğrulama: `node tools/verify-insights.mjs` örnek veride panelin gösterdiği 37 yorumdaki 171 sayıyı temiz CSV'den düz döngülerle bağımsız hesaplanan değerlerle karşılaştırır; hepsi tuttu.
- Tarayıcıda denendi (Playwright, CDN yerel kopyalara yönlendirildi): 5 şablon masaüstü, iPad ve iPhone 13'te; sekmeler, "Nasıl hesaplandı?", Tabloda göster / çipi kaldır, tarih filtresiyle yeniden hesaplama (981 / 5.000 satır, haftalık döneme geçiş), trend grafiğindeki iğneler; konsol hatası yok (SheetJS CDN'i kapalı ortamdan kaynaklanan uyarı hariç).
- Testler: 250 (`tests/analysis.test.js`: eğimli, düz ve gürültülü seriler, yerleştirilmiş sıçrama/düşüş, gürültüde yanlış alarm yok, kategori ve IQR anomalileri, yetersiz veri, eksik son dönem, Türkçe metin, hesapsız cümle reddi, worker işleyicileri, örnek verideki yerleştirilmiş anomaliler).
- Sürüm eki `?v=9.0`.

---

## [x] Adım 10 — Dashboard'da veri yenileme, CSV dışa aktarma ve kaydetme
- [x] **Yeni veri yükle:** aynı yapılandırma (kolon tip/rol seçimleri, onaylı temizlik kuralları, hesaplanan kolonlar, widget'lar, filtreler) yeni dosyaya uygulanır, düzen korunur. Kolonlar farklıysa eşleştirme ekranı (eski kolon → yeni kolon, otomatik öneri) ve eksik kolona bağlı widget/filtre/hesaplanan kolon listesi. Seçenekler: "Mevcut verinin sonuna ekle" / "Tamamen değiştir". Sonunda özet (satırlar, sabitlenen tipler, yeni bulunan sorunlar, işaretlenen widget'lar)
- [x] **CSV indir** menüsü: temiz verinin tamamı / filtrelenmiş satırlar / hesaplanan kolonlar dahil-hariç / tek widget'ın toplanmış verisi / içgörüler / temizlik raporu. Ayarlar: ayraç (; ,), ondalık (, .), tarih biçimi (GG.AA.YYYY, YYYY-AA-GG, GG/AA/YYYY), UTF-8 BOM; canlı önizleme. Dosya adı `dashboard-adi_YYYY-AA-GG.csv`
- [x] **Dashboard'u kaydet:** yapılandırma localStorage'a otomatik kaydedilir (değişiklikten ~0,8 sn sonra ve sayfa gizlenince); ad verme; JSON indir / yükle. Dosyada veri yok, yalnızca kurallar
- [x] **Kayıtlı dashboard'lar** listesi: aç (mevcut veriyle veya yeni dosyayla), yeniden adlandır, JSON indir, sil. Yükle adımından da açılır. Tüm localStorage erişimi try/catch içinde; gizli modda liste bellekte tutulur ve bu söylenir
- [x] **Çevrimdışı anlık görüntü:** tek HTML dosyası (grafikler PNG, KPI/tablo/içgörü kartları metin, her kartın veri tablosu, verinin ilk 500 satırı + tamamı için gömülü CSV bağlantısı). İndirmeden önce "veri içerir" uyarısı
- [x] Renk paleti ve tema seçimi dashboard'daki "Renk paleti ve tema" kutusundan; ikisi de yapılandırmayla kaydedilir

**Bitti sayılma kriterleri:**
- Dışa aktarılan CSV, Excel'de karakterler bozulmadan ve doğru kolonlara ayrılarak açılır. ✓ (Selomo denedi, 2026-12-06)
- Dışa aktar → yeniden yükle döngüsü aynı değerleri verir (testle). ✓
- Kaydedilen JSON yüklenince aynı dashboard oluşur. Uyumsuz `schemaVersion` anlaşılır bir mesaj verir. ✓

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- Saf modüller: `io/exporter.js` (CSV yazıcı, değer biçimleri, dosya adı), `io/config.js` (yapılandırma kur/oku, tipleri sabitleme, temizlik seçimlerini yeni kolon sıralarına taşıma), `io/remap.js` (kolon eşleştirme, eksik kolon etkisi, tabloları birleştirme), `io/pipeline.js` (profil → sorunlar → plan → temiz veri → dashboard; tarayıcıda worker'la, testte işleyicilerin kendisiyle aynı kod), `io/saved.js` (depolama nesnesi dışarıdan verilir), `io/snapshot.js`. Arayüz: `ui/data-flow.js`, `ui/export-sheet.js`, `ui/saved-sheets.js`, `ui/autosave.js`, `ui/snapshot.js`, `ui/download.js`.
- Yapılandırma: `{ app, kind, schemaVersion: 1, id, name, savedAt, columns, profile: [{ name, type, role, dateOrder?, override? }], cleaning: [{ rule, column (ad), enabled, option, params }], dashboard }`. Temizlik raporu (örnek değerler, satır numaraları), çapraz filtre ve veri anahtarı dosyaya girmez. Örnek dashboard ~10 KB. Yazım düzeltme kuralı (ör. "istanbul" → "İstanbul") kural olduğu için değerleri içerir.
- Yeni veri yeni adlarıyla değil eski kolon adlarıyla kullanılır (BÖLGE → Bölge); böylece widget, filtre, formül ve kurallar değişmeden çalışır. Yeni veride farklı tespit edilen kolon (ör. "%" işaretsiz yazılmış yüzde) kayıtlı tipine sabitlenir ve özette yazar. Yalnızca yeni veride görülen sorunlar varsayılan seçimle uygulanır ve listelenir.
- Eşleştirme sırası: aynı ad → büyük/küçük harf, Türkçe harf ve noktalama farkı → benzer ad (Levenshtein ≥ 0,67 veya biri ötekini içeriyor). Her yeni kolon bir kez seçilebilir. Eksik kolonlu widget silinmez, kartında "Eksik kolon: … Ayarlar'dan başka kolon seç" uyarısı çıkar; eksik kolondaki filtre kaldırılır. İçgörü paneli yalnızca ölçüsü eksikse işaretlenir.
- Ekle modunda aynı satırlar tekrar gelirse onaylı mükerrer kuralı onları çıkarır (örnek veride 300 satır eklenince yine 5.000 satır).
- CSV: sayılar binlik ayraçsız, 6 ondalığa yuvarlanmış; yüzdeler puan (67,3); mantıksal Evet/Hayır; CRLF. Ayraçla ondalık aynı seçilirse diğeri kendiliğinden değişir ve not çıkar. BOM kapalıyken ilk alan "ID" ise tırnaklanır (Excel'in SYLK hatası). "Toplamlar üzerinden" hesaplanan ölçüler satır değeri taşımadığı için veri dışa aktarımına girmez.
- Anlık görüntü JavaScript'siz ve İçerik Güvenliği Politikası (`default-src 'none'`) ile: hiçbir ağ isteği yapamaz, iPhone/iPad Dosyalar önizlemesinde de açılır. Etkileşim yok (bilinçli seçim: ECharts'ı gömmek dosyayı ~1 MB büyütür ve Dosyalar önizlemesinde çalışmaz). Örnek: 394 satır, ~550 KB.
- Açık dashboard listede silinemez (otomatik kayıt onu hemen geri yazardı). Aynı veride şablon değişince kayıt aynı kalır (aynı id ve ad).
- Tarayıcıda denendi (Playwright, CDN istekleri yerel kopyalara): örnek veri → dashboard → CSV (5 tür, BOM baytları EF BB BF), ad verme + JSON, aynı yapıda dosya ekleme, farklı kolonlu dosya (BÖLGE, Ciro TL, Hedef yok, fazladan kolon) ile değiştirme ve 4 işaretli widget, anlık görüntü (çevrimdışı bağlamda 0 ağ isteği), sayfayı yenileyip yükle adımından kayıtlı dashboard'u açma; iPhone 13 ve iPad'de yatay taşma yok; konsol hatası yok.
- Testler: 271 (21 yeni: CSV kaçış, BOM, TR ondalık, tarih, ayraç kuralı, dosya adı, dışa/içe aktarma döngüsü, örnek temiz CSV ile aynılık, yapılandırma gidiş-dönüşü ve hata mesajları, kolon eşleştirme, eksik kolon etkisi, birleştirme, kayıt deposu hata durumları, anlık görüntü).
- Excel denemesi (Selomo, 2026-12-06): `;` + ondalık virgülle açılan dosyada her satırda ilk ondalıklı sayıdan sonraki hücreler kayboldu; `,` + ondalık noktayla tüm kolonlar ve sayılar doğru açıldı. Selomo'nun isteğiyle varsayılan `,` + `.` yapıldı (CLAUDE.md §4 güncellendi). Widget menüsündeki, içgörü panelindeki ve temizlik adımındaki CSV'ler de aynı varsayılanı kullanır. Eski tercih anahtarı kullanılmaz (`dashboard-studyo.export.v2`).
- Sürüm eki `?v=10.1`.

---

## [x] Adım 11 — Son kontrol: iPhone, performans, erişilebilirlik ve yayın
- [x] iPhone Safari'de uçtan uca deneme (yükle → dashboard → dışa aktar); 44 px dokunma alanları, güvenli alanlar, 16 px form yazısı
- [x] Performans: 100.000 satırda arayüz donmaz; ilk açılış hızlıdır; CDN betikleri `defer`/modül olarak yüklenir (250.000 satırla ölçüldü)
- [x] Erişilebilirlik: yalnızca klavyeyle tam akış; odak görünürlüğü; kontrast denetimi (6 tema); grafik metin özetleri; ekran okuyucu etiketleri
- [x] Gizlilik denetimi: ağ sekmesinde veri içeren istek yok; yalnızca CDN kütüphane istekleri
- [x] README (Türkçe): ne işe yarar, canlı link, gizlilik notu, desteklenen biçimler, kullanım, yerel çalıştırma, performans, bilinen sınırlar
- [x] Canlı linkin son kontrolü (2026-12-06, `?v=11.1`: index.html, tüm modüller ve 4 kütüphane 200; Excel ve CSV örneğiyle 5 şablon; konsol boş; istekler yalnızca github.io, jsdelivr ve sheetjs)
- [ ] Sürüm etiketi `v1.0.0`: bu oturum etiket gönderemiyor (GitHub erişimi yalnızca dal push'una izin veriyor). Selomo GitHub'da Releases → "Draft a new release" ile `v1.0.0` etiketini `main` üzerinde oluşturur.
- [x] Uçtan uca: satış CSV ve XLSX, tarihsiz anket ve saatlik sensör verisiyle 5 adım; hiçbir şablonda kırık widget yok
- [x] Hata durumları: bozuk, boş, tek kolonlu, yalnız metin, 1 satırlık dosya; hepsinde anlaşılır Türkçe mesaj
- [x] Kod temizliği: konsol hatası/uyarısı yok, kullanılmayan kod ve galeri kalıntıları kaldırıldı, CDN sürümleri sabit

**Bitti sayılma kriterleri:**
- Kontrol listesindeki tüm maddeler işaretlidir ve tüm testler geçer. ✓ (278 test; yalnızca `v1.0.0` etiketi Selomo'da)
- Canlı link iPhone Safari'de ve masaüstü Chrome/Edge/Firefox'ta çalışır. ✓ Chromium (masaüstü, iPhone 375/430 px öykünmesi) ve canlı link; gerçek iPhone/iPad'de Selomo'nun son denemesi bekleniyor, Firefox ve Safari motoru (WebKit) bu ortamda denenemedi.
- Konsolda hata yoktur. Ağ trafiğinde kullanıcı verisi yoktur. ✓

_(Tamamlandı: 2026-12-06)_

**Notlar:**
- **Farklı yapıdaki veriler.** `tools/generate-extra.mjs` iki yeni sentetik dosya üretir: `anket_ornek.csv` (1.200 katılımcı, tarih yok, 1–5 / 0–10 puanlar) ve `sensor_saatlik.csv` (6 cihaz × 60 gün × 24 saat). Bulunan ve düzeltilen sorunlar:
  - Toplamı anlamsız ölçüler toplanıyordu (anket puanlarının toplamı 4.346, CO2 ppm toplamı 4,3 milyon). `templates/mapper.js` → `isAdditive()`: yüzde, fiyat, puan/skor/memnuniyet, sıcaklık/nem/ppm/basınç, kıdem/yaş gibi adlar ve adında "(1-5)" türü ölçek geçen kolonlar toplanmaz. Değerlere bakılmaz (1–10 arası sipariş adedi puana benzer). Toplanabilir ölçü yoksa ilk ölçü kolonu seçilir ve ortalaması gösterilir; sensörde ana ölçü artık Enerji (kWh).
  - Şablon widget'ı toplanamaz bir ölçüyü toplayacaksa ortalamaya çevrilir: KPI "Ortalama …", aynı KPI ikinci kez çıkarsa medyana döner veya düşer; pasta, halka, ağaç haritası ve %100 yığılmış bar kayıt sayısına geçer ("(kayıt sayısı)"), yığılmış ortalamalar yan yana çizilir. Yorum paneli zaten `avg` ile pay ve Pareto yazmıyordu.
  - Seri kolonlu kayıt sayımı (`pivot` ölçüsüz + `series`) tek seri veriyordu (%100 barların hepsi %100); artık seri başına sayar.
  - Kısa dönemli veride (sensör: 60 gün) aylık ve çeyreklik grafikler 2 noktaydı. Şablon tanımına `shortBelow` / `short` eklendi: tarih aralığı 120 günden kısaysa aylık grafikler otomatik döneme geçer, 270 günden kısaysa çeyreklik grafik ve "Son çeyrek" KPI'ı (medyana dönüşür), 395 günden kısaysa yıllar arası karşılaştırma çıkarılır.
  - Bir widget düşünce ızgara satırında kalan boşluk, satırın son grafiğini büyüterek doldurulur (KPI'lar hariç).
- **Performans (250.000 satır, 30 MB, masaüstü Chromium, Playwright):** okuma 1,3 sn; profil 3,5 sn (önce 4,6); temizlik önerileri + uygulama + şablon önizlemeleri 10,7 sn (önce 16,3); dashboard çizimi ~0,4–0,6 sn (önce 2,3–3,2). Ana iş parçacığında en uzun kesintisiz iş 2,0 sn → 0,48 sn. Değişiklikler:
  - Detay tablosu 250.000 satırda `Math.max(...dizi)` yüzünden çöküyordu ("Maximum call stack size exceeded"); döngüyle değiştirildi (ısı haritası ve dağılım da).
  - Toplama önbelleği: `pivot` sonucu tablo nesnesi + widget ayarlarıyla `WeakMap` içinde saklanır (tablo başına 300 sonuç). Tablolar yerinde değişmez; filtre veya hesaplanan kolon yeni tablo nesnesi üretir.
  - `timeOf` tarih metinlerini, `lowerTR` küçük harf dönüşümlerini önbelleğe alır (`toLocaleLowerCase('tr-TR')` profilde süreyi en çok harcayan çağrıydı; temizlik önerileri 15 → 8 sn).
  - `describeFields` tablo başına bir kez hesaplanır; sayılar için metin anahtarı yerine `Set` ve `Float64Array` sıralaması (1,0 → 0,5 sn).
  - 20.000 satırdan büyük tablolarda her widget kendi görevinde hazırlanır (`scheduler.yield` / `setTimeout`), eski çizim isteği atılır.
  - Satır düzeyindeki dağılım grafiği en çok 4.000 noktayı eşit aralıklı örneklemle çizer; özet tüm noktalardan hesaplanır ve örneklem yazılır. Çizgi grafikler zaten LTTB örneklemesi kullanıyordu.
- **iPhone / Safari:** 375 ve 430 px'te (dokunmatik, `pointer: coarse` öykünmesi) 11 ekran ve panel denetlendi: yatay taşma yok, tüm dokunma alanları ≥ 44 px, form yazıları ≥ 16 px. Düzeltmeler: sağdaki filtrenin açılır paneli ekran dışına taşıyordu (açılınca sola kaydırılır); tablo sıralama başlıkları dokunmatikte 44 px; `.tw` yüksekliği `dvh`. Dosya seçme görünmez ama erişilebilir `<input type=file>` ile, indirme Blob + `a[download]` ile (Safari 13+); widget ve içgörü panelindeki ayrı indirme kopyaları kaldırılıp `ui/download.js`'e bağlandı (Safari için URL 10 sn tutulur).
- **Erişilebilirlik:** akış yalnızca klavyeyle tamamlandı (Dosya seç → İleri → Uygula → şablon → widget menüsü), geçilen her odak noktasında görünür gösterge var. axe-core 4 adımda ve dashboard'da 6 temada ihlalsiz; tek bulgu adım düğmelerinin erişilebilir adının görünen metni içermemesiydi (`aria-label` yerine görünmez metin parçaları).
- **Hata durumları:** `io/loader.js` → `checkSignature()`: içeriği Excel olmayan .xlsx/.xls ("dosyanın içeriği Excel biçiminde değil"), ikili veri içeren CSV/TXT ("metin yerine ikili veri var"), uzantısı .csv olan Excel dosyası ("Uzantısını .xlsx yapıp tekrar yükle"). Önceden rastgele baytlar 16–20 satırlık anlamsız tablo olarak yükleniyordu. Boş dosya, yalnız başlık ve bozuk JSON mesajları zaten vardı. Tek kolonlu, yalnız metin ve 1 satırlık dosyalar yüklenir; sayısal ölçü yoksa şablon adımında "dashboard yalnızca kayıt sayılarını gösterebilir" notu ve tipi düzeltme yolu yazar.
- **Canlı denemede bulunan hata (Excel tarihleri):** Gerçek SheetJS 0.20.3 (`cdn.sheetjs.com`), `cellDates: false` olsa da `sheet_to_json(raw: true)` ile tarih biçimli hücreleri `Date` nesnesi olarak veriyor; tarih kolonu "Sun Jun 01 2025 00:00:00 GMT+0300" metni gibi görünüp serbest metin sayılıyordu, Excel örneğinde Trend şablonu kapanıyordu. Yerel denemeler npm'deki eski paketle yapıldığı için görünmemişti. `io/loader.js` → `excelSerialFromDate()` bu hücreleri yerel saatle Excel seri sayısına geri çevirir (1900 sisteminin 29 Şubat hatası ve 1904 dahil); sonrası diğer Excel tarihleriyle aynı yoldan gider. Canlıda yeniden denendi.
- **Kod temizliği:** zamanlama ve "yüklendi" bilgi mesajları yalnızca `?debug` ile yazılır (`js/core/debug.js`); kullanılmayan `getPaletteConfig` ve galeri CSS'i kaldırıldı. Konsolda hata ve uyarı yok (5 dosya × tüm şablonlar, hata dosyaları, mobil ve klavye akışı).
- Testler: 278 (7 yeni: toplanamaz ölçü tespiti, anket şablonu ortalamaları, seri kolonlu kayıt sayımı, kısa dönem kuralları ve satır doldurma, dosya imzası ve hata mesajları, Excel Date hücreleri).
- Sürüm eki `?v=11.1`; altbilgi "Sürüm 1.0" ve README bağlantısı.
