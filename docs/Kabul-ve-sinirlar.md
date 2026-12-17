# İnceleme notu • yalnız yerel kopya

## Kaynak ve kapsam

Başlangıç dosyası `rgn-ai-ppg-series-20261217-5724944.zip`. SHA-256 `fc3a18cdbf22fc421555b7baa58d8be673004e6dfe44f4f5004b9dada7b6aa22`. Bu özet yerel arşive aittir. Canlıyla ve diğer oturumlarla eşitlik bilinmiyor. Kaynaklar değiştirilmeden önce [eşleme ve tasarım](Instagram-v1.1.md) yazıldı. Buradaki kontroller statik inceleme ve ileriye dönük kabul senaryolarıdır. Çalıştırılmadılar.

**Bu dizinden uygulamayı başlatmayın.** Arşivdeki mevcut `server/index.ts:10–20` dinlemeyi açıyor, migration, kuyruk ve tarayıcıları başlatıyor. `server/db.ts` henüz kaydedilmemiş SQL dosyalarını buluyor. Yeni 041 numarası ile gerçek şema ve varsa başka dallardaki migration sırası uzlaştırılmadan birleştirme yapılamaz. Bu kopyada hazır bir izolasyon veya dağıtım paketi yoktur.

## Değişiklik haritası

| Dosya | İncelenecek sınır |
|---|---|
| server/ideas.ts, web/src/main.tsx, web/src/studio.tsx, web/src/ppg-director.tsx | Yeni yol kaydı, çalışma alanı değişiminde formu sıfırlama, eski önerileri ve çok platformlu takvimi koruma. Önceki PPG üretim çağrısı artık yenileme ister. Eski işlerin yürütücüsü duruyor. |
| shared/instagram.ts | Amaç, anlatım yaklaşımı, malzeme, tek çağrı, sabit kapanış, hata kodları, marka beyanı, puan ve ölçüm tanım sürümleri. |
| server/ig-method.ts, server/ig-response.ts | Sıkı çıktı şeması, marka ve malzeme kontrolleri, seri numarası temizliği, ortak gövde, alt puanlar, kısmi JSON kurtarma. |
| server/ig-worker.ts | Üretim talimatı, aşamalar, maliyet kontrolü, tamamlanmış fikir başına bir işlem, önceki kararlar ve tekrar kontrolü. |
| server/ig-api.ts | /api/ws/ideas/instagram altında alan ve rol kontrolleri, aynı isteği tanıma, yeniden deneme, puan onayı, randevu, ölçüm ve karar. |
| server/ig-sources.ts, server/ig-metrics.ts | Marka politikası üst verisi, aynı yaştaki beyanlar için medyan ve izleme oranı. |
| web/src/ig-studio.tsx ve .css | Form, üç fikir, önceki iş, çekim notu, takvim ve ölçüm görünümü. Görsel ve mobil davranış denenmedi. |
| migrations/041_instagram_method.sql | İki tabloya boş bırakılabilir alanlar, kısmi benzersiz indeksler, bir manuel ölçüm tablosu. Eski satırları yeniden yazan UPDATE, DELETE veya hazır içerik INSERT yok. DDL kilit ve geri dönüş incelemesi gerekir. |

## Kabul ölçütleri ve taslaklar

| Durum | Beklenen davranış | İnceleme türü |
|---|---|---|
| Başka platform, eksik malzeme, ek yayın alanı | Giriş reddedilir. Not alanı yalnız yönlendirme içindir. | tests/instagram-method.test.ts |
| Ticari ifade, ikinci çağrı, uzun kapak, yanlış malzeme, seri numarası | Ret veya numarasızlaştırma. Eski kayıt kendi sürümünde kalır. | Aynı dosya |
| A/B, 24/72/168 saat, alt puan toplamı | İlk söz ve onun altyazısı dışında sahne değişmez. Sınır ve fark ayrılır. Eksik veri sıfır olmaz. | Aynı dosya |
| İki dolu fikir, kesik yanıt, sahipsiz iş, kaynak sürümü veya bütçe hatası | Tek boş yer istenir. Tamamlanmış fikirler kalır. Ham sağlayıcı hatası kullanıcıya taşınmaz. | tests/instagram-recovery.test.ts, sahte bağımlılıklar |
| Aynı anahtar ve eşzamanlı istekler | Aynı girdi aynı işe döner. Aynı anahtar farklı girdiye izin vermez. Aynı deneme sayısıyla iki yeniden deneme tek iş üretir. | İzole PostgreSQL kabulü bekliyor |
| Eski kart ve yeni kart | Eski kart, puan ve zaman korunur. Yeni kaynak eski takvim yolundan alınamaz. Planlama, ölçüm ve karar farklı alan kimliğinden yapılamaz. Okuyucu onay veremez. | Yetki ve API incelemesi bekliyor |
| Aynı anda iki çekim, sürüm değişikliği, eksik onay | Geçersiz istek atomik olarak reddedilir. Yeni çekim, medya, yayın, DM veya reklam işi oluşturmaz. | İzole yarış ve arayüz kabulü bekliyor |
| Eski ve yeni puan | Geçersiz puan saklanır, takvime geçmez. Yalnız geçerli alt puanlarla yetkili yeniden hesaplama yapılır ve ilk kayıt kalır. | Form ve işlem deneyi bekliyor |
| Farklı dağıtım veya yaş | Ayrı gruplar, bilinmeyen dağıtımda medyan yok. Kol başına tek ölçüm. Saat farkında kazanan yok. | SQL ve arayüz kabulü bekliyor |
| Dar ekran ve kesilen bağlantı | Puan, hata, seçili açılış ve izinler okunur. Girdi aynı ekranda korunur. Ağ döndüğünde aynı istek anahtarı ve kayıtlar uzlaştırılır. | Tarayıcı kabulü bekliyor |

## Varsayımlar ve kapsam sınırları

- **VARSAYIM** Çalışma alanı adı mevcut `ppgEnabled` kuralına göre ayırt edicidir. Kimliği sabitlenmiş bir canlı işletme veya hesap ispatı yok. Manuel Insights değerleri ve A/B eşitliği kullanıcı beyanıdır. Instagram hesabından veri alınmadı.
- **VARSAYIM** Altı azami katkı, altı kelimelik açılış, 2–30 saniyelik gövde sahneleri, saniyede üç kelimelik kontrol, 0,8 sözcük benzerliği ve ölçüm saatinin ilk 60 dakikası yerel çalışma seçimleridir. Performans eşiği değildir. Kart süresi ve kaydırmalı gönderideki seslendirme notları çekimde doğrulanmalı.
- **VARSAYIM** Kaynak geçerliliği sunucu tarihine göre değerlendirilir. Mevcut politika kaydının adı, sürümü, geçerliliği ve güncelleme zamanı alınır. Kullanıcı anlatım yöntemini seçer. Ham belge, müşteri konuşmaları ve eski SSS örnekleri modele taşınmaz. Serbest metindeki her kişisel veriyi sözcük süzgeciyle tanımak mümkün değildir.
- Marka hafızası v1 ve v1.1 belgesi kullanıcı beyanıdır. Politika seçimi ticari izni açmaz. Ticari ve teknik doğrulama için kaynak sahibi, inceleyen, yöntem, eşleşen bölüm ve güncellik onay akışı henüz yok. Dil, somut fayda, CTA, gerçek çekim ve kopyalama riskinde insan kontrolü zorunlu kalır.
- Eski 60 kart sınırı korunur. Yeni görünüm son 30 işi, 50 geçerli politika kaydını ve 200 gelecek çekimi listeler. Daha eski işleri sayfalama eksiktir. Tekrar kontrolü son 120 eski başlık ve 80 yeni fikirle sınırlıdır. Önceki üretimi açmak geri dönüş sağlar, kayıtları geri sarmaz.
- İstek kimliği ekranda tutulur. Sayfa kapanmadan önce kaydedilmemiş girdiler ve belirsiz bir sağlayıcı çağrısının maliyeti tam olarak kurtarılamaz. Başarılı birim tam fikirdir. Eksik sahne tek başına yeniden üretilmez. İnceleme ve son kayıt arasında yarış veya süreç kaybı ayrıca denenmelidir.
- Takvimdeki Instagram satırı çekim saatidir. Yayın yeri ve zamanı ayrı bir beyan olarak ölçümde tutulur. Kaydırmalı gönderi ve hikâye planı üretilir, medya üretimi veya biçime özel yayın entegrasyonu yoktur.
- Ölçümler manuel ve eklemelidir. Yanlış ölçüm düzeltme sürümü, API senkronu, tutma eğrisi, anlamlı örneklem kararı, eski çekime yeni kanca bağlama, trend ve kanca kütüphanesine otomatik yazma uygulanmadı. Editoryal kararlardan yalnız sınırlı bağlam alınır. Marka belleğine otomatik öğrenim kaydı yazılmaz.
- Veri kaynağı olarak v1.1 §15 kullanıldı. Instagram tanım bağlantısı kayda alındı, yeniden okunmadı. Diğer dış referanslar doğrulanmış kabul edilmedi. Organik ve ücretli aynı sonuçta birleştirilmez. İzleme oranı birin üzerinde olabilir.

## Güvenli sonraki inceleme

Kaynak, migration sırası, rol matrisi ve gerçek ortam ayrımını bağımsız doğrula. Otomatik başlatma ve dış erişimin engellendiği, sır ve müşteri verisi bulunmayan ayrı bir ortamda önce tip ve saf işlev kontrolleri, ardından sahte işçi ve geçici PostgreSQL yarış senaryoları değerlendirilmeli. Eski sürüme dönüşte yeni işlerin tüketicisi ve şema uyumluluğu ayrıca ele alınmalı.
