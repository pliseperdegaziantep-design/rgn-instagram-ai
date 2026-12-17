# Instagram üretim mantığı • yerel tasarım
17 Aralık 2026 • 5724944 tabanı • v1.1 • yalnız Plise Perde Gaziantep

## 1–3. Envanter ve eşleme

| Mevcut kayıttaki karşılık | Koruma ve yeni karşılık |
|---|---|
| server/ideas.ts 137–244 ve migrations/023 | Yetki, çalışma alanı, üretim kimliği, fikir, konu, biçim ve içerik bağı korunur. Aynı tablolarda sadece yeni Instagram kayıtları için giriş, aşama, sıra ve plan eklenir. |
| server/ppg-generate.ts 9–30, 48–116 | Alan adı sınırı, bütçe ve kullanım kaydı korunur. Yeni işte başarılar tek tek yazılır. Eski kuyruk yükü kendi sürümünde kalır. |
| web/src/ppg-director.tsx ve server/ppg-studio.ts 89–154 | Amaç, malzeme notu, üç fikir, alternatif kanca, kanıt ve akış korunur. Önceki kartların süre, puan ve açılışları yerinde kalır. Yeni kartta ortak gövde ve değişken süre vardır. |
| migrations/037 ve server/hooklib.ts 197 | Eski 5×20 kanca puanı, yeni fikir puanıyla kıyaslanmaz. Yeni yol hazır set yükleyen activeHooks çağrısı yapmaz. |
| server/app.ts 515–524 ve web/src/studio.tsx 236–253 | Mevcut çok platformlu takvim ve medya düğmeleri korunur. Yeni çekim randevuları aynı takvimde ayrı Instagram satırlarıdır. Sosyal dağıtım işine bağlanmaz. |
| migrations/034 ve server/knowledge.ts 98–127 | Günlük ölçüm, kesin 24 saat ölçümü sayılmaz. Kaynağın hazır olması doğrulama sayılmaz. Ham belge ve görüşmeler yaratıcı girdiye girmez. |

## 4–7. Bilgi ve ekran akışı

İçerik → Instagram → kaynak durumu → amaç, biçim ve gerçek malzeme → üç ayrı hipotez → seçili kart → söz A/B, çekim, kurgu, açıklama, kontrol → çekim saati → kullanıcının bildirdiği ölçüm ve karar.
Üstte giriş ve devam eden iş, ortada konu seçimi ve tek ayrıntı, altta geçmiş ve takvim bulunur. Süre saniye, saat İstanbul yerel zamanı, pencere yayın yaşını saat cinsinden ifade eder. Boş metrik bilinmeyendir. İş kimliği üretimi, sıra o iş içindeki fikri, açılış kolu deneyi ayırır. Müşteri sorusu etiketi üretilmez.

## 8–13. Kurallar, durumlar ve öğrenim

* v2.1 başlangıç varsayımıdır. Altı katkı 20/15/20/15/15/15 olarak doğrudan toplanır. Geçersiz değer veya toplam farkı onayı engeller. Eski puana sürüm bilinmiyorsa legacy-unknown yazılır, veri yeniden hesaplanmaz.
* Aynı istek anahtarı aynı işe döner. Çalışıyor → tamamlandı, kısmi veya başarısız. Açık yeniden deneme yalnız boş fikir sıralarını ister. Başarılı kartlar, seçilen girdiler ve önceki üretimler korunur. Teknik ayrıntılar sınırlı kodlardır.
* Marka hafızası v1 için v1.1 §7 bir kullanıcı beyanıdır. Ticari doğrulama yetkisi vermez. Uygulama kuralları sürümlü tutulur. Onaysız iddia yerine eksik bilgi durumu veya iddiasız yeni deneme gerekir.
* Trend kaydı ileride hesap, tarih, format, yaş, dağıtım, medyan, örnek sayısı, yapı, kopyalama riski ve yeni hipotezle bağlanabilir. Şimdilik mevcut radar korunur. Yeni kanca kaydı fikir kimliği, iki söz, tek gövde, ölçüm kolu ve karardan oluşur. Otomatik marka belleği yazımı yoktur.
* 24/72/168 saat bildirimleri içerik, kol, dağıtım ve tanım sürümüyle saklanır. Süre oranı tamamlanma yüzdesi değildir. Tek örnek kazanan göstermez.

## 14–17. Varsayımlar, taşıma ve kabul

| VARSAYIM | Statik karşılık | Eksik kontrol, risk ve geri dönüş |
|---|---|---|
| Kalıcı veri ve eski kimlik/tarih | 001, 023, 037 SQL | Gerçek şema ve sıra bilinmiyor. Eklemeli migration yalnız ayrı denemede incelenmeli. Eski satırlara geri yazma yok. |
| Roller ve üretim kaydı | http.ts wsAuth, authz.ts, jobs.ts ve usage_events | Yetki matrisi ve çift istek deneyi gerekir. Yeni iş üretimini durdur, kuyruğu uzlaştır. |
| Insights ve organik ayrımı | 003 ve 034 eksik bağlamlı | Yalnız beyanlı manuel ölçüm. Dağıtımı bilinmeyeni kıyaslama. Tanımları yeniden doğrula. |
| Marka belgesi | knowledge_sources.version ve geçerlilik tarihleri | Doğrulama iş akışı kanıtlanmadı. Kaynak eklenince kendiliğinden ticari izin verilmez. |
| Kısmi yanıt | Eski üretimde toplu kayıt | Yeni sınır bir tam fikirdir. Yarım model metni kaydedilmez. Kesinti ve yarış senaryoları gerçek veriden ayrı sınanmalı. |

Yayın öncesinde kaynak kimliği, izolasyon, geri yüklenebilir yedek, yetkiler, ileri ve geri uyumluluk doğrulanmalıdır. Önce ayrık bir ortamda gölge incelemesi, sonra yalnız yetkili çalışma alanında sınırlı kabul gerekir. Geri dönüşte iş alımını durdur, işlerin bittiğini doğrula ve yeni kaynak türünü dışlayan uyumlu okuyucuyu koru. Ham eski sürüm yeni satırları normal öneri sanabilir. Tablo veya kayıt silme. Kabul ayrıntıları tests ve kontrol belgesindedir.

### Sistem neyi biliyor?
Kaydedilen girdileri, kendi kurallarını, üretilen yapıyı ve beyan edilen ölçümleri bilir.
### Neyi tahmin ediyor?
İzleyici ihtiyacı, açılışın etkisi, zorluk ve puan editoryal varsayımlardır.
### Neyi doğrulatıyor?
Gerçek malzemeyi, görüntü haklarını, iddiaları, tek faydayı ve çekim yapılabilirliğini kullanıcı doğrular.
### Nerede duruyor?
Yetki, alan, bütçe, malzeme, şema veya marka kontrolü geçmediğinde üretim ilerlemez. Geçersiz puan ve eksik kontrol takvime geçişi engeller.
