# Instagram / Meta Entegrasyonu — Araştırma ve Mimari Kararı

Araştırma tarihi: 13 Kasım 2026. Kaynak: Meta geliştirici dokümantasyonu (developers.facebook.com) ve 2026 tarihli teknik rehberler. Bu belge kodun neden böyle yazıldığını açıklar; Meta kuralları değişirse önce burası güncellenmeli.

## 1. Hangi giriş yolu?

Meta iki ayrı yol sunuyor:

| | Business Login for Instagram | Facebook Login for Business |
|---|---|---|
| Sunucu | graph.instagram.com | graph.facebook.com |
| Facebook Sayfası | Gerekmez | Gerekir (IG hesabı bir Sayfaya bağlı olmalı) |
| İzinler | instagram_business_* | instagram_basic, instagram_manage_insights, instagram_manage_comments, instagram_content_publish, instagram_manage_messages, pages_show_list, pages_read_engagement |
| Kendi Reels istatistikleri | Var | Var |
| Yorum, DM, Reels yayınlama | Var | Var |
| **Rakip analizi (Business Discovery)** | **Yok** | **Var** |
| **Hashtag araması** | **Yok** | **Var** (Instagram Public Content Access özelliği gerekir) |

**Karar: Facebook Login for Business.** Rakip analizi ve hashtag araştırması yalnızca bu yolda var. Bedeli: Instagram hesabının bir Facebook Sayfasına bağlı olması gerekir.

## 2. Ne alınabilir, ne alınamaz (resmî yoldan)

**Kendi hesabımız (tam veri):**
- Medya listesi: açıklama, tür (REELS), zaman, bağlantı, beğeni, yorum.
- Reels istatistikleri: views, reach, saved, shares, comments, likes, total_interactions, ig_reels_avg_watch_time, ig_reels_video_view_total_time, reels_skip_rate (2026'da eklendi). `video_views` ve `plays` gibi eski metrikler kaldırıldı; kod yalnızca güncel adları kullanır ve desteklenmeyen metriği tek tek düşürür.
- Yorumları okuma, yanıtlama, gizleme; DM alma ve yanıtlama (DM için Human Agent özelliği ve uygulama incelemesi).
- Reels yayınlama: kapsayıcı oluştur (media_type=REELS, herkese açık video_url) → status_code FINISHED olana kadar bekle → media_publish. Kapsayıcı 24 saatte geçersiz olur; hesap başına 24 saatte en fazla 100 API yayını (eski dokümanlarda 50; kod `content_publishing_limit` ile anlık kotayı sorar).

**Rakipler (Business Discovery — yalnızca İşletme/İçerik Üretici hesapları):**
- Takipçi ve gönderi sayısı, biyografi.
- Son medyalar: açıklama, tür, beğeni, yorum, **view_count (Reels izlenme)**, zaman, bağlantı.
- **Alınamayan:** rakibin kaydetme, paylaşma, erişim, izlenme süresi verileri; takipçi listesi. Kişisel (normal) hesaplar hiç sorgulanamaz.

**Hashtag:** Hesap başına 7 günde en fazla 30 benzersiz hashtag; popüler/son medya, sayfa başına 50 sonuç; reklamlar dönmez; kullanıcı adı alanı dönmez.

**Rakip reklamları (Ad Library API):** AB'ye ulaşmayan ticari reklamlar API'den dönmez; Türkiye'ye özel ticari reklamlar resmî API ile alınamaz. **Karar:** Rakip reklamları Araştırma ekranında elle (bağlantı + gözlem tarihiyle) kaydedilir; kazıma yapılmaz.

## 3. Token yaşam döngüsü

1. Kod → kısa ömürlü kullanıcı tokenı.
2. `fb_exchange_token` ile ~60 günlük uzun ömürlü kullanıcı tokenı.
3. `/me/accounts` → Sayfa tokenı (uzun ömürlü kullanıcı tokenından türetildiğinde kendi bitiş tarihi yok) + bağlı `instagram_business_account`.
4. Tokenlar AES-256-GCM ile şifreli saklanır. Kullanıcı tokenının bitişi izlenir; 7 gün kala uyarı, süresi dolunca bağlantı "süresi doldu" olur.

## 4. Webhook

- GET doğrulama: `hub.mode=subscribe`, `hub.verify_token` eşleşirse `hub.challenge` düz metin döner.
- POST: `X-Hub-Signature-256: sha256=<HMAC-SHA256(ham gövde, App Secret)>` — imza **ham gövde** üzerinden doğrulanır (JSON yeniden serileştirilirse eşleşmez). İmzada zaman damgası yok; tekrar oynatmaya karşı olay kimliği tekilleştirilir.
- Alanlar: `comments`, `messages` (Instagram nesnesi). Sayfanın `subscribed_apps` aboneliği gerekir.

## 5. Uygulama incelemesi ve hesap koşulları (kurulumda birlikte)

- Meta geliştirici uygulaması, iş doğrulaması (Business Verification), gizlilik politikası ve veri silme URL'si.
- Geliştirme modunda uygulamada rolü olan hesaplarla inceleme olmadan çalışır — **kendi markalarımız için ilk gün kullanılabilir**.
- Başka müşterilerin hesapları için uygulama incelemesi gerekir (üçüncü taraf kaynaklarına göre 2–4 hafta).
- Instagram hesabı Profesyonel (İşletme veya İçerik Üretici) olmalı ve bir Facebook Sayfasına bağlı olmalı.

## 6. Büyüme beyni — ölçüt seçimi

2026'da Reels dağıtımında izlenme süresi, paylaşım (özellikle DM ile gönderim) ve kaydetme beğeniden daha belirleyici kabul ediliyor. Bu nedenle her Reel şu oranlarla puanlanır:
- Paylaşım oranı = shares / reach
- Kaydetme oranı = saved / reach
- Etkileşim/erişim = total_interactions / reach
- Ortalama izlenme süresi (ig_reels_avg_watch_time)
- Hesabın kendi medyanına göre izlenme katsayısı (views / medyan views)

Bir Reel'i "kazanan" saymak için en az 7 günlük veri ve hesabın kendi medyanının 1,5 katı şartı aranır; az veride etiket "erken" kalır. Rakipte yalnızca view_count, beğeni ve yorum olduğu için rakip Reels'i rakibin **kendi medyanına** göre değerlendirilir (rakipler arası mutlak kıyas yapılmaz).
