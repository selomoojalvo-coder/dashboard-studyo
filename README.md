# Dashboard Stüdyosu

Yapısını önceden bilmediğin bir veri dosyasını tarayıcında, 5 adımlı bir sihirbazla dashboard'a dönüştüren araç. Kurulum, hesap ve sunucu yok; verin cihazından çıkmaz.

**Canlı:** https://selomoojalvo-coder.github.io/dashboard-studyo/

**Yükle → Analiz → Temizlik → Şablon → Dashboard**

## Özellikler

- **Her yapıda veri:** kolon adlarını, tiplerini ve satır sayısını bilmesi gerekmez. Satış verisi, anket sonucu, saatlik sensör ölçümü gibi farklı yapılarla denendi.
- **Türkiye'ye uygun okuma:** `1.234.567,89` ve `1,234,567.89` sayılar kolon bazında ayırt edilir; `%12,5`, `₺1.234,50`, `1.234,50 TL`, `06.12.2026`, `6 Aralık 2026`, `Ara 2026`, Excel seri tarihleri, Evet/Hayır gibi değerler tanınır. Türkçe karakterler (İ/ı) doğru karşılaştırılır.
- **Analiz:** her kolonun tipi (metin, sayı, tarih, yüzde, para, mantıksal…) ve rolü (boyut, ölçü, tarih, kimlik) tespit edilir, gerekçesiyle gösterilir; ikisini de değiştirebilirsin. Veri kalitesi puanı ve hesabı görünür.
- **Temizlik:** mükerrer ve boş satırlar, yazım farkları (`istanbul` / `İstanbul`), boşluklar, karışık tarih ve sayı biçimleri, aykırı değerler tespit edilir. Öneriler senin onayınla uygulanır; **ham veri hiç değişmez**, temizlik günlüğü indirilebilir.
- **Şablonlar:** Yönetici Özeti, Satış Performansı, Trend Odaklı, Kategori Karşılaştırma, Operasyonel Detay. Önizlemeler senin verinle çizilir; verinin karşılamadığı şablon gerekçesiyle kapalı görünür. Toplanması anlamsız ölçüler (puan, sıcaklık, fiyat) otomatik olarak ortalamayla gösterilir.
- **Dashboard:** KPI kartları (değişim oku ve mini trend), global tarih ve kategori filtreleri, grafiğe dokunarak çapraz filtre, 12 grafik türü (bar, çizgi, alan, kombo, pasta, halka, huni, gösterge, ağaç haritası, ısı haritası, dağılım, şelale), sıralanabilir ve aranabilir tablo.
- **Özelleştirme:** widget ekle / değiştir / kopyala / sil, sürükleyerek veya ▲/▼ ile sırala, hesaplanan kolonlar (güvenli Türkçe formül dili: `EĞER`, `YUVARLA`, `GÜNFARKI`…), geri al / yinele.
- **Otomatik yorumlar:** Yönetici Özeti, Trend Analizi ve Anomali Analizi. Her cümlenin altında "Nasıl hesaplandı?" (yöntem, formül, girdiler); veri desteklemiyorsa yorum yazılmaz.
- **Dışa aktarma ve kayıt:** CSV indir (Excel uyumlu UTF-8 BOM; ayraç ve ondalık seçilebilir), grafiği PNG indir, çevrimdışı anlık görüntü (tek HTML dosyası), yapılandırmayı JSON olarak kaydet / yükle, aynı yapılandırmayı yeni veriye uygula.
- **Görünüm:** 6 tema (Mavi, Lacivert, Grafit, Petrol, Koyu, OLED siyahı), 7 renk paleti ve kendi rengin.
- **Her cihazda:** iPhone ve iPad Safari dahil; dokunmatik, klavye ve ekran okuyucuyla kullanılabilir.

## Kullanım

1. **Yükle:** dosyanı sürükleyip bırak veya "Dosya seç"e dokun (iPhone/iPad'de Dosyalar uygulamasından seçebilirsin). Denemek için "Örnek veriyle dene". Excel'de birden fazla sayfa varsa hangisinin yükleneceğini seçersin; başlık satırı otomatik bulunur, istersen değiştirirsin.
2. **Analiz:** kolon kartlarına bak; yanlış tespit edilen tipi veya rolü düzelt. Gün/ay sırası belirsiz bir tarih kolonu varsa araç tahmin etmez, sana sorar.
3. **Temizlik:** önerileri gözden geçir, istemediklerinin işaretini kaldır, "Uygula"ya dokun.
4. **Şablon:** önizlemelerden birini seç.
5. **Dashboard:** filtrele, grafiklere dokun, "Düzenle" ile widget'ları değiştir. Sonucu CSV, PNG, anlık görüntü veya JSON yapılandırma olarak al. Yapılandırma tarayıcında otomatik saklanır; "Yeni veri yükle" ile aynı düzeni güncel dosyana uygularsın.

## Desteklenen biçimler

| Biçim | Ayrıntı |
|-------|---------|
| CSV, TSV, TXT | Ayraç otomatik bulunur (`,` `;` sekme `\|`). Önce UTF-8 denenir; Türkçe karakterler bozuksa Windows-1254 ile yeniden okunur ve hangisinin kullanıldığı gösterilir. UTF-16 (Excel "Unicode metin") da okunur. |
| XLSX, XLS | Sayfa seçimi, birleştirilmiş başlık hücreleri, Excel tarih tipleri, 1900 ve 1904 tarih sistemleri. |
| JSON | Nesne dizisi: `[{"Ad": "Ayşe", "Ciro": 1200}, …]` veya böyle bir diziyi içeren nesne. |

Boş, bozuk, ikili (binary) veya uzantısıyla içeriği uyuşmayan dosyalarda ne yapman gerektiğini söyleyen Türkçe bir mesaj çıkar.

## Gizlilik

🔒 **Verin bu cihazdan çıkmaz; tüm işlemler tarayıcında yapılır.** Dosya hiçbir sunucuya, API'ye veya analitik servisine gönderilmez. Sayfada analitik ya da takip betiği yoktur. Ağdan yalnızca sürümü sabitlenmiş dört kütüphane indirilir: ECharts 6.1.0, PapaParse 5.7.1, SheetJS 0.20.3 (resmi `cdn.sheetjs.com`), SortableJS 1.15.7. Yapılandırma (kolon adları ve ayarlar, veri satırı değil) yalnızca bu tarayıcının yerel deposunda tutulur.

## Yerelde çalıştırma

Gereken tek şey [Node.js](https://nodejs.org/) 20 veya üstü. Paket kurulumu yok.

```sh
npm run serve     # http://localhost:8080/  (başka port: PORT=3000 npm run serve)
npm test          # node --test (birim testleri)
```

ES modülleri ve Web Worker `file://` üzerinden çalışmadığı için sayfayı doğrudan dosyadan açmak yerine yerel sunucuyu kullan. Konsolda zamanlama ayrıntıları için adrese `?debug` ekle.

Örnek ve deneme verileri:

```sh
node tools/generate-sample.mjs           # sample-data/satis_ornek.* (kirli satış verisi)
node tools/generate-extra.mjs            # sample-data/anket_ornek.csv, sensor_saatlik.csv
node tools/generate-extra.mjs --perf     # data-private/satis_buyuk.csv (250.000 satır, depoya girmez)
```

`sample-data/` içindeki dosyaların tamamı sentetiktir; ayrıntılar: [sample-data/README.md](sample-data/README.md).

## Performans

250.000 satırlık sentetik satış dosyasında (30 MB CSV, 14 kolon), masaüstü Chromium'da ölçüldü:

| Aşama | Süre |
|-------|------|
| Dosyayı okuma ve ayrıştırma | ~1,3 sn |
| Kolon profili ve tip tespiti | ~3,5 sn |
| Temizlik önerileri + temiz veri + şablon önizlemeleri | ~10,7 sn |
| Dashboard çizimi (8–10 widget) | ~0,4–0,6 sn |

Ağır işler Web Worker'da çalışır ve ilerleme çubuğuyla izlenir; arayüz donmaz (ana iş parçacığında en uzun kesintisiz iş ~0,5 sn). Toplamalar önbelleğe alınır; tema, palet, şablon değişimi ve geri almada yeniden hesaplanmaz. Uzun zaman serileri LTTB ile, satır düzeyindeki dağılım grafikleri eşit aralıklı örneklemle (en çok 4.000 nokta) çizilir; özet ve korelasyon tüm satırlardan hesaplanır.

## Bilinen sınırlar

- Çok büyük dosyalar cihazın belleğiyle sınırlıdır. 250.000 satır masaüstünde rahat çalışır; eski iPhone'larda birkaç yüz bin satırın üstü yavaşlayabilir veya sekme yeniden yüklenebilir. 50 MB üstü dosyalarda yükleme ekranı uyarır.
- Otomatik para birimi çevrimi yapılmaz; bir kolonda birden fazla para birimi varsa yalnızca uyarılır.
- Excel formülleri yeniden hesaplanmaz, dosyada kayıtlı son değerleri okunur. Parola korumalı Excel dosyaları açılamaz.
- Şablonlar kolon adlarından ipucu alır (ör. "Hedef", "Bölge", "Aşama"); farklı adlandırılmış bir kolon için eşleşmeyi Analiz adımında rolünü değiştirerek veya dashboard'da widget ayarından düzeltebilirsin.
- Anlık görüntü (HTML) etkileşimsizdir: grafikler resim, tablolar metin olarak gömülür.
- Yapılandırmalar tarayıcı bazında saklanır; başka cihazda kullanmak için JSON olarak indirip orada yükle. Gizli pencerede kayıtlar sekme kapanınca silinir.
- İnternet bağlantısı ilk açılışta kütüphaneleri indirmek için gerekir.

## Teknik özet

- Saf HTML + CSS + JavaScript (ES modülleri); framework, derleme aracı ve npm bağımlılığı yok. Kurallar: [CLAUDE.md](CLAUDE.md), ilerleme: [ROADMAP.md](ROADMAP.md).
- Ağır işler Web Worker'da (`workers/analysis.worker.js`); hesap modülleri (`js/locale`, `profile`, `clean`, `derive`, `analysis`, `templates/mapper.js`) DOM'a dokunmaz ve Node'da test edilir.
- Tek store (`js/core/store.js`), ayrı alanlar: `raw` (donmuş), `profile`, `cleanPlan`, `clean`, `derived`, `dashboard`, `ui`.
- GitHub Pages: `main` dalı, kök klasör; tüm yollar göreli. Safari önbelleği yüzünden her modül adresi aynı `?v=` ekini taşır (`node tools/bump-version.mjs <sürüm>`).
