# Sentetik örnek veri

Bu klasördeki her şey kurgusaldır: kişi, müşteri ve tutarlar rastgele üretilmiştir. Dosyalar elle düzenlenmez; `node tools/generate-sample.mjs` her çalıştığında aynı tohumla (20261206) aynı dosyaları üretir. `tests/sample-data.test.js` bunu doğrular.

| Dosya | İçerik |
|-------|--------|
| `satis_ornek.csv` | Kirli veri. 5.041 satır (5.000 kayıt + 40 mükerrer + 1 boş satır), 18 ay (Haziran 2025 – Kasım 2026). Ayraç `;`, TR sayı biçimi, UTF-8. |
| `satis_ornek.xlsx` | Aynı kirli veri, iki sayfa: **Satışlar** (üstte 2 satır rapor başlığı, yatay birleştirilmiş; başlık 3. satırda) ve **Hedefler** (ay × bölge toplamları; ay hücreleri bölgeler boyunca dikey birleştirilmiş). Sayılar, yüzdeler ve `gg.aa.yyyy` tarihler Excel'in kendi tipinde; diğer tarih biçimleri metin. |
| `satis_ornek_temiz.csv` | Aynı 5.000 kaydın temiz hali (karşılaştırma için). |
| `satis_ornek_kirlilik.json` | Eklenen her sorunun listesi ve satır numaraları (testler için). |
| `anket_ornek.csv` | Satıştan tamamen farklı yapı: 1.200 kişilik çalışan anketi. **Tarih kolonu yok.** Şehir, yaş grubu, departman, 1–5 ve 0–10 puanlar, Evet/Hayır, kıdem (yıl), serbest yorum. Ayraç `;`, UTF-8 BOM. `node tools/generate-extra.mjs` ile üretilir. |
| `sensor_saatlik.csv` | Saatlik sensör ölçümleri: 6 cihaz × 60 gün × 24 saat = 8.640 satır. Zaman (`2026-09-01 00:00`), cihaz, konum, sıcaklık, nem %, CO2, enerji (kWh), durum. Soğuk odada 6 saatlik bir arıza (sıcaklık +9 °C) yerleştirildi. Ayraç `;`, TR ondalık. |

Büyük dosya performans denemesi için `node tools/generate-extra.mjs --perf` 250.000 satırlık bir satış dosyasını `data-private/satis_buyuk.csv` olarak yazar (~30 MB; `data-private/` depoya girmez).

## Kolonlar

Tarih, Bölge, İl, Satış Temsilcisi, Ürün Grubu, Kanal, Açıklama (tamamen boş), Adet, Birim Fiyat, Ciro (TL), Hedef (TL), Gerçekleşme %, İndirim %, Müşteri No, Fırsat Aşaması.

## Bilinçli kirlilik (kirli dosyalarda)

- TR sayı biçimi: `12.313,00`, `62.200` (belirsiz binlik), `%67,3`, `% 100,6`, `87,5%`
- Karışık tarih biçimleri: `01.06.2025`, `01/06/2025`, `2025-06-01`, `1 Haziran 2025`
- Hücrelerin ~%3'ü boş
- 40 birebir mükerrer satır ve 1 boş satır (yalnızca ayraçlar)
- `İstanbul / istanbul / ISTANBUL / Istanbul` ve `İzmir / izmir / IZMIR` yazım farkları
- Metin hücrelerinin ~%2'sinde baş/son boşluk
- 10 aykırı değer (adet ×40 veya birim fiyat ×80; ciro ve gerçekleşme buna göre)
- Başında sıfır olan Müşteri No (`067282`)
- Tamamen boş kolon (`Açıklama`)

## Temiz dosyanın kuralları

ISO tarih (`2025-06-01`), nokta ondalık, ayraç `,`, UTF-8 BOM. Mükerrer satırlar, boş satır ve boş kolon kaldırıldı; yazım farkları ve boşluklar düzeltildi; Müşteri No metin olarak korundu. **Aykırı değerler bilerek bırakıldı** (temizlikte silinmez, işaretlenir). **Boş hücreler boş kaldı** (eksik veri uydurulmaz).
