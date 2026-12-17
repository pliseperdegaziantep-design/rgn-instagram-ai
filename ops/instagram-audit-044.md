# RGNfix Instagram v1.1 · Yerel düzeltme ve kabul kaydı

**Karar — NO-GO.** Aday dizin `RGNfix-Instagram-v1.1-5724944-5357842`. Kaynakta 11 bulgunun da karşılığı görüldü. Aşağıdaki konumlar düzenleme sonrası yerel dosyalara aittir. Önceki durum denetim talimatıyla kaynak okumasının karşılaştırmasına dayanır. Git karşılaştırması ve canlı sürüm tespiti yapılmadı.

**Bütün satırlar için çalışma zamanı durumu aynıdır.** Hiçbir test, TypeScript kontrolü, derleme, psql komutu veya migration çalıştırılmadı. Başarılı ya da başarısız test sonucu yoktur. Rol ve yetki ifadeleri yalnız taslaktır. 041–043 dosyaları değişmedi. 044 uygulanmadı. Örnek içerik, yayın veya veri dönüşümü eklenmedi.

## Bulgular ve değişiklikler

Aşağıdaki kısa adlar yalnız dosya konumlarını gösterir. SQL, `migrations/044_ig_control.sql`. API, `server/ig-api.ts`. UI, `web/src/ig-studio.tsx`. Dört TypeScript testinin yolları `tests/instagram-api.test.ts`, `tests/instagram-recovery.test.ts`, `tests/instagram-boundaries.test.ts` ve `tests/instagram-method.test.ts`. Rol taslağı `tests/instagram-roles.psql`.

### P0-01 · Uzlaştırma ve ücretli tekrar

- İlk bulgudaki nüans önemli. `migrations/043_ig_recovery.sql` 6–17 zaten sonucu saklıyordu. Eski uzlaştırma ve tekrar kararı bu iki sonucu aynı sayıyordu.
- **044 gerekli.** SQL 7–27, 65–117, 143–172, API 18–32, 45–109 ve 111–153, `server/ig-worker.ts` 89–125, UI 155–182. Karar tüm üretim zincirini kapsar. Belirsizlik alanı, kesin işlenmiş sonuç aynı üretimi kilitler. İşlenmemiş sonuç için yeni kullanıcı onayı, önceki deneme ve işçi kontrolü gerekir. Aynı üretimin tamamlanmış fikirleri korunur. Saklanan sonuç ayrı yoldan tüketilir.
- Normal yanıtta `server/ai/provider.ts` 34–37 tarifesi tahmindir. Uzlaştırmada bağımsız kayıttaki maliyet kullanılır. Üretim/deneme ve sağlayıcı/istek referansı tekilleştirilir. Bilinmeyen veya çelişkili maliyette sıfır üretilmez. Mali inceleme gerekir. Yetkili kullanıcı sonuç, doğrulayan ve zamanı görür.
- **Çalıştırılmayan kontroller** — API testi 98–110, 244–254, 277–307, recovery 140–178 ve 192–208, roles 106–146. Eşzamanlı istek, kapalı ücret yolu, onaysız tekrar, belirsiz tutar ve çift uzlaştırma.
- **Kalan risk** — Eski işçi kimliği veya güvenilir sonuç eksikse otomatik geçiş yoktur. Mali incelemeyi kapatacak bağımsız süreç ayrıca tasarlanmalı. Diğer muhasebe yazarları aynı kilidi kullanmayabilir. Sağlayıcının tek ücret uyguladığı kanıtlanamaz.

### P0-02 · Rol ve kanıt sınırı

- Önceki doğrudan dispatch yazma hakları uygulamanın durum geçişini bağımsız denetimden kaçırabiliyordu. **044 gerekli.** SQL 2–27, 38–42, 55–191, 274–321 ve `ops/instagram-provision.psql` 39–71. Taslak doğrudan yazma haklarını kaldırır. Sahip kontrollü fonksiyonlar tek kullanımlık izin, normal yanıt, tüketim ve bağımsız uzlaştırmayı ayırır. Sabit arama yolu, sahiplik, üyelik, sütun ve fonksiyon izinleri denetlenir.
- Marka ve iddia doğrulayıcısı ile bağımsız sonuç kaydını oluşturan rol ayrıdır. Alan, üretim, deneme, başlangıç, işçi, nesil, üyelik, doğrulayan, zamanlar ve kanıt özeti eşleştirilir. Önceki kayıtlar değişmez.
- **Çalıştırılmayan kontroller** — roles 1–146. Doğrudan yazma, rol geçişi, kanıtsız deneme, hatalı alan/deneme/işçi, kendi işlemini onaylama, tek kullanımlık izin ve tüketim. SQL yetkisini taklit eden bir TypeScript testiyle yetinilmedi.
- **Kalan risk** — Gerçek PostgreSQL hakları ve güvenilir ilk kurulum bilinmiyor. Dış kanıtın gerçekliğini bağımsız görevli doğrulamalı. Normal sağlayıcı yanıtı kriptografik olarak doğrulanmıyor. Uygulamanın tamamı ele geçirilirse kendisine verilmiş normal çağrı izni, çekirdek kuyruk, üyelikler veya kullanıcı kimliği kötüye kullanılabilir. Gerçek süreç ayrımı ayrıca gereklidir.

### P1-01 · Hazırlık denetimi

- Migration adları tek başına nesne ve izinlerin varlığını göstermiyordu. **044 gerekli.** `server/ig-schema.ts` 1–7, 21–26, SQL 193–321, API 46, 113, 159, 309 ve işçi 43–46, 102–108. API ile işçi aynı olumlu sonucu bekler. Eksik kayıt, beklenmeyen tip, indeks, kritik dış anahtar, koruma veya rol durumunda işlem açılmaz.
- Ortak başlangıç 041–044’ü atlar. Tarihsel satırlar için tasarlanmış NOT VALID kontrolleri zorla doğrulanmaz. Yeni satırlara uygulanır. Eski çekirdek migration yolu korunur.
- **Çalıştırılmayan kontroller** — boundaries 12–22, API testi 180–184, roles 14–36. Sütun, indeks ve ilişki adı sapması, aşırı sütun ve üyelik hakkı. Kısıt adı değişimi fiziksel dış anahtar kaybı deneyi yerine geçmez.
- **Kalan risk** — Katalog sorgusunun PostgreSQL sürümü, adlandırma, ifadelerin gösterimi, çekirdek haklar ve maliyeti doğrulanmalı. Tüm CHECK gövdelerinin anlamsal eşitliği kanıtlanmadı. Kurulumdaki fonksiyon özetleri bağımsız kaynak imzası sağlamaz.

### P1-02 · İşçi sahipliği

- Kuyruk sonlanması fiziksel duruşu göstermiyordu. **044 gerekli.** `server/jobs.ts` 22–49, `server/ig-worker.ts` 43–56, 89–128, SQL 55–101 ve 118–191. Her sahiplenmede işçi UUID değeri ve artan deneme sayacı kullanılır. Eski sahip son durumu yazamaz. Modelden hemen önce izin yeniden kontrol edilir. Geç yanıt ayrı saklanır. Yalnız eşleşen bağımsız incelemeyle kurtarılabilir.
- **Çalıştırılmayan kontroller** — recovery 99–115, 192–208 ve 237–son, roles 54–105. Bekletilen işçi, izin kaybı, sonradan gelen yanıt, farklı nesil ve yanlış kanıt. Otomatik ikinci çağrı kapalı kalır.
- **Kalan risk** — İzin işleminin tamamlanması ile dış istek arasındaki kesinti önlenemez. Zaman aşımı duruş belgesi değildir. Çelişkili terminal kanıt ile çok geç yanıtın bağımsız incelemesi gerekir.

### P1-03 · Aynı sürümde indeksleme yarışı

- Önceden aynı sürümün iki işi aynı processing durumunu paylaşabiliyordu. `server/knowledge.ts` 86–163, `server/jobs.ts` 26–48, `server/app.ts` 31, 349, 379, 399–407, 628, 648, `server/qamemory.ts` 45–55, `server/walearn.ts` 132–142. Ek migration yok. Her kuyruk girişine ayrı işlem kimliği verilir. Kaynak kilidi, alan, sürüm, en yeni iş, sahiplik, metin ve dosya referansı başarı ve hata öncesinde tekrar kontrol edilir.
- Eski işler yalnız tanınan kaynak/sürüm anahtarı ve güncel sahiplikle işlenebilir. Boş veya başarısız çıkarım eski parçaları topluca değiştirmez. Başarılı yeniden indeksleme mevcut parçaları önceki yöntemle tek işlemde yeniler. Bağlı iddiaların tekrar doğrulanması gerekebilir.
- **Çalıştırılmayan kontroller** — boundaries 24–68. İki işlem, farklı sürüm, yanlış alan, geç hata ve normal başarı.
- **Kalan risk** — Ortak bilgi kaynağı yolu etkilenir. İş kimliğinin artması, iş satırlarının korunması ve dosyanın aynı referans altında dışarıdan değiştirilmemesi varsayılıyor. Kaynak düzenleme ve kuyruğa ekleme arasında kesintiyle sıraya alınmamış kayıt kalabilir.

### P1-04 · Değişen belgeyle ücretsiz kurtarma

- Eski sürüm bulunamayınca kayıtlı yanıtın tüketimi de duruyordu. **044 gerekli.** `server/ig-receipt.ts` 29–80, `server/ig-review.ts` 64–87, API 111–153 ve 171–187, UI 144–176. Özgün girdi ve paket özetleri korunur. Yetkili kişi aynı belgenin geçerli yeni sürümünü gerekçeli olarak seçer. Yalnız boş yuvalar taslakla doldurulur. Eski onaylar taşınmaz, yeniden insan incelemesi gerekir.
- **Çalıştırılmayan kontroller** — recovery 160–178 ve 209–226, API testi 226–243. Kesinti, özet değişimi, yanlış belge, v4’ten v5’e geçiş, ikinci tüketim.
- **Kalan risk** — Uygun sürüm veya güvenilir paket özeti yoksa kayıt korunur ve otomatik kurtarma kapanır. 043 döneminden kalan özetsiz yanıtlar için bağımsız karar gerekir.

### P1-05 · Marka ve çalışma alanı

- Düzenlenebilir ad tek başına marka erişimi sağlayabiliyor veya doğrulanmayan alana ayrıntı dönebiliyordu. API 33–38, 45–56, 111–123, 156–170, 306–376, `server/ppg-generate.ts` 10–34 ve 42–49, UI 11–76, 193–218, `web/src/studio.tsx` 113–125. Yeni kayıt işlemleri ve marka üretimi doğrulanmış bağ ister. Ad yalnız eski arayüz yönlendirmesinde kalır. GET başlangıçta ve dönüş öncesinde denetim yapar. Şema veya bağ yoksa yalnız durum döner. Ek tablo gerektirmez, ortak 044 kapısına bağlıdır.
- Eski sekme uyuşmazlığı, bağımsız marka kaydı, bölüm ve kaynak kanıtları korunur. Hatalı yükleme ve gizlenen sekme veriyi görünümden kaldırır. Odak dönüşü ve periyodik yenileme erişimi yeniden kontrol eder.
- **Çalıştırılmayan kontroller** — API testi 120–123 ve 185–211, recovery 153–159. Geçersiz marka, eski sekme, iptal sonrası kopyalama, ölçüm ve sınırlı GET.
- **Kalan risk** — İptal anlık bildirim değildir. Açık görünüm sonraki sorguya dek eski kalabilir. Daha önce alınmış çıktı geri çağrılamaz. İstemcideki statik sözlükler gizli veri kabul edilmemelidir. Eski PPG üretim işleri geçerli bağ yoksa durur.

### P1-06 · Bozuk puan

- Puan biçimi hatalıysa yaratıcı gövde de eleniyordu. `server/ig-method.ts` 25–57 ve 145–163, `server/ig-receipt.ts` 12–25 ve 51–72, `server/ig-review.ts` 13–17 ve 38–60, API 187–200 ve 352–368, UI 237–240 ve 303–331. Ek migration yok.
- Gövde bağımsız doğrulanır. Güvensiz metin geçemez. Hatalı puan sıfıra çevrilmez. Güvenli sayısal değerler, biçim durumu ve gerektiğinde özet saklanır. Altı boyut, düz toplam, sınırlar, gerekçe, kişi, zaman ve düzeltme geçmişi korunur. Puan ve insan onayı olmadan kullanım kapanır.
- **Çalıştırılmayan kontroller** — method 66–74 ve 156–167, recovery 227–236, API testi 212–225 ve 264–276. Eksik, yanlış tip, taşma, yanlış toplam, güvensiz metin ve sağlam komşu kart.
- **Kalan risk** — Keyfî metin ve sınırsız bozuk diziler kayıpsız saklanmaz. Bozuk dizinin en fazla 32 sayısal konumu ve özeti tutulur. İçerik filtresi tek başına kişisel bilgi veya iddia doğrulaması sağlamaz.

### P1-07 · A/B ve onay kimliği

- Önceki ölçüm okuması inceleme kimliğini taşımıyordu. **044 gerekli.** SQL 28–35 ve 44–52, API 215–218, 245–289 ve 321–353, `server/ig-metrics.ts` 50–95, `server/ig-sources.ts` 73–117, UI 445–466. Ortak deney özeti alanı, fikri, biçimi, yaratıcı gövdeyi, sahneleri, markayı ve belgeyi kapsar. Her kolun ayrı insan onayı ve farklı medyası gerekir.
- Eski ve doğrulanamayan gözlemler ayrılır. Yeniden onaylanan aynı kolun eski ölçümü güncele taşınmaz. Diğer kolun son ayrı onayı ancak koşullar eşleşirse eşleştirilebilir. Dönem özetleri yalnız güncel uygun kayıtları kullanır. Aynı medya ve bilinen süre korunur.
- **Çalıştırılmayan kontroller** — API testi 111–119 ve 146–179, boundaries 70–115. Aynı medya, farklı hesap/süre/dağıtım, onay geçmişi ve eksik bağ.
- **Kalan risk** — Çekilen gerçek iki videonun eşitliği insan beyanına dayanır. İlk sözle değişen altyazı karıştırıcı etkidir. Eski tekil kol/yaş anahtarı doluysa yeniden onay aynı hücreyi yeniden yazmaz. Tarihsel veri için yeni deney gerekebilir.

### P1-08 · Yayın anı ve ölçüm yaşı

- Önceden dakika eşleşmesinden sonra yaş istemci saatinden hesaplanıyordu. **044 ile yeni gözlemlere kesin zaman işareti eklenir.** `server/ig-media.ts` 15–46, API 263–289, `server/ig-metrics.ts` 25–34 ve 51–90, `server/ig-sources.ts` 81–117, UI 424–478. Yerel hesap ve medya doğrulanır. İstemci dakikası tutarlılık kontrolüdür. Yerel posted_at milisaniyeyle kullanılır. 24, 72 ve 168. saatler dahil, sonraki saat hariçtir. 7/30 gün hesabı veri anına dayanır.
- **Çalıştırılmayan kontroller** — method 86–96, API testi 61–83 ve 146–179, boundaries 99–115. Eşiğin iki yanı, gerçek saniye farkı, rapor penceresi ve eksik hikâye medyası.
- **Kalan risk** — Yerel Meta senkronizasyonunun doğruluğu ve hikâye kapsamı bilinmiyor. Dakikası farklı eski gözlem geriye dönük düzeltilmez. Doğrulanamayan kayıt karşılaştırılmaz.

### P1-09 · Yanlış nedenle geçen test

- Önceki sıra tabanlı taklit kart sorgusuna boş sonuç verebiliyordu. `tests/instagram-api.test.ts` 31–60 ve 185–211. Yeni taslak sorguyu amacına göre yanıtlar. Geçerli yönetici ve karttan sonra marka sorgusuna ulaşıldığını, SOURCE mesajını ve yazma olmadığını ayrı bekler. Eksik kart ve üyelik ayrı MISSING beklentileridir. Olumlu planlama ve beklenmeyen SQL için ayrı kontroller vardır. Migration gerektirmez. Uygulamanın rol kontrolü değişmez.
- **Çalıştırılmayan kontroller** — eksik, süresi dolmuş, iptal edilmiş bağ, olumlu bağ, eksik kart ve yetkisiz üye. Bu taklitler tarih veya üyelik koşullarının PostgreSQL tarafından doğru değerlendirildiğini göstermez.

## Uyumluluk ve kalan kabul kapıları

- **U-01 ve U-06.** `server/ideas.ts` 140–146, 188–207 ve 226–252 eski kayıt ve yeni kart ayrımını korur. Yeni modül kapalıyken otomatik eski üretime dönüş yoktur. Sosyal yayın, reklam, video merkezi, SSS ve diğer platformlara doğrudan yayın değişikliği yapılmadı. Ortak iş kuyruğu, bilgi kaynağı, hesap silme ve içerik ekranı için dolaylı regresyon riski sürer.
- **U-02.** `server/modules.ts` 1108–1153. Kullanıcıya bağlı operatör, marka/iddia doğrulayıcısı, uzlaştıran, bağımsız doğrulayıcı, ölçümü giren ve medya bağlayan alanları 041 19–32, 042 16–48, 043 6–27 ve 044 7–27’de yer alır. Alan → marka → kanıt, üretim → çağrı → kanıt/maliyet, fikir → kol → gözlem ilişkileri silmeyi durdurabilir. Kopyada marka bağı engeli ve dış anahtar hatası açıklanır. Hesap silmede ilişkisel işlemler tek işlemde, depolama temizliği yalnız sonrasında planlandı. Yeni otomatik silme veya CASCADE eklenmedi. Dosya temizliği DB ile atomik değildir. Saklama ve yetkili kaldırma kararı açık kalır.
- **U-03 ve U-04.** Eski puanların legacy-unknown ayrımı korunur. API 311–322 ve UI 149–164, 200–214 son 30 dışındaki üretim kimliğini ve açık incelemeleri erişilebilir kılar. Açık liste büyük alanlarda sayfalama gerektirebilir.
- **U-05 ve U-07.** `shared/instagram.ts` 52, işçi 89–108, UI 458–478. Eksik sağlayıcı veya deneme sağlayıcısı için çağrı kaydı öncesinde durulur. Yerel medya yoksa hikâye ölçümü açıkça reddedilir.
- **Sonraki adım.** Önce 044 ve rol taslağını bağımsız PostgreSQL incelemesine verin. Ayrı izin ve kanıtlanmış yalıtım sonrasında doğrulanmış araçlarla sentetik TypeScript ve arayüz kontrollerini, ardından tek kullanımlık PostgreSQL üzerinde hak, geçiş, çok oturumlu yarış ve geriye uyumluluk kontrollerini ayrı yürütün. `ops/instagram-preconditions.md` önkoşulları ve sınırları açıklar. Sahte bağımlılıkların çözümlemesi bozulursa gerçek modüller yüklenebilir. Mock veya veritabanı adı ağ ve dosya yalıtımı sağlamaz. Bu rapor çalıştırma veya dağıtım izni vermez.
