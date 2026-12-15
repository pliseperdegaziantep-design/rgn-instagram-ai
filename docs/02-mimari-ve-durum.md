# RGN AI — Mimari, Veri Modeli ve Durum Raporu

Rapor tarihi: 13 Kasım 2026 · Kapsam: Aşama 1–6 (harici hesap kurulumu gerektirenler hariç)

## 1. Mimari kararı

Tek, modüllere ayrılmış uygulama (modüler monolit). Mikroservis için şu an ölçülmüş bir gerekçe yok.

| Katman | Seçim | Gerekçe |
|---|---|---|
| Dil | TypeScript (sunucu + arayüz) | Tek dil, ortak tipler |
| Sunucu | Node 22 + Fastify 5 | Hızlı, şema doğrulamaya uygun, az bağımlılık |
| Arayüz | React 19 + Vite (SPA) | Uygulama paneli için yeterli; pazarlama sitesi Aşama 6'da ayrı statik üretilecek |
| Veritabanı | PostgreSQL 16 | İlişkisel iş verisi, işlem güvenliği, `FOR UPDATE SKIP LOCKED` kuyruğu |
| Bilgi erişimi | PostgreSQL tam metin (Türkçe sözlük + unaccent) + pg_trgm | Ek servis gerektirmez. **pgvector bu ortamda kurulu değil**; anlamsal (embedding) arama Aşama 3'te pgvector ile eklenecek, arayüz değişmeden |
| Dosya depolama | Yerel disk, `storage/<workspace_id>/<uuid>.<ext>` | S3 uyumlu nesne depolamaya geçiş tek modül (Aşama 6) |
| Kuyruk | Postgres `jobs` tablosu, idempotency anahtarı, üstel geri çekilme, kilit zaman aşımı | Sunucu yeniden başlasa da iş kaybolmaz |
| Kimlik | E-posta + scrypt şifre, sunucu tarafı oturum (httpOnly, SameSite=Lax), CSRF başlığı | Harici bağımlılık yok |
| Yapay zekâ | Sağlayıcı soyutlaması: Anthropic Messages API / OpenAI uyumlu / mock / none | Model seçimi `.env`'den; anahtar yoksa arayüz açıkça "bağlı değil" der |

## 2. Güvenlik ve izolasyon nasıl uygulanıyor

- **Çalışma alanı kimliği istemciden alınmaz.** Aktif alan oturum kaydında tutulur; her `/api/ws/*` isteği üyeliği yeniden doğrular. Her sorgu `WHERE id=$1 AND workspace_id=$2` biçimindedir → başka alanın kayıt kimliğini bilmek 404 döndürür.
- Arama, dosya yolu, kuyruk işleri, kullanım ölçümü ve YZ kaynak getirimi aynı `workspace_id` filtresinden geçer.
- Rol → izin matrisi `server/authz.ts`'de; arayüz yalnızca menüyü sadeleştirmek için okur.
- Yüklenen belge içeriği modele `<kaynak>` etiketinde **güvenilmeyen veri** olarak verilir; etiket kapatma denemeleri etkisizleştirilir. Model çıktısı zod şemasıyla doğrulanır; uydurulan kaynak referansları atılır. Aşama 2'de modelin araç çağırma yetkisi yoktur — yalnızca taslak içerik kaydı üretir.
- Fiyat/teslim/garanti/iletişim yalnızca `verified_facts` tablosundan gelir; model bunları tahmin etmesin diye sistem talimatına zorunlu kural olarak eklenir.
- Konuşma/çıktıdan çıkan yeni bilgiler `approvals` tablosuna öneri olarak düşer; onaylanmadan hafızaya girmez.
- Eşzamanlı görev ve aylık token/maliyet sınırı, çalışma alanı satırı kilitlenerek uygulanır (yarış durumunda aşılmaz).
- Yönetim paneli toplu metrik gösterir; görüntülenmesi denetim kaydına yazılır, çalışma alanı belge/içerik metnini göstermez.
- Hata cevaplarında iç ayrıntı yoktur; çerez ve yetki başlıkları günlüklerde maskelenir.

## 3. Veri modeli (migrations/001_init.sql)

```
organizations 1─* workspaces 1─* memberships *─1 users
workspaces 1─* knowledge_sources 1─* knowledge_chunks (tsvector)
workspaces 1─* verified_facts
workspaces 1─* tasks 1─1 content_items 1─* content_versions
workspaces 1─* approvals · usage_events · jobs · audit_events
users 1─* sessions · password_resets ; email_outbox ; platform_settings(product_name)
```

`migrations/002_core.sql` ile eklenenler: `companies`, `contacts`, `contact_match_suggestions` (belirsiz eşleşme önerisi), `pipelines`, `deal_stages` (yönetilebilir), `deals` (tahmini/gerçekleşen değer, kayıp nedeni, UTM), `deal_activities`, `followups`, `orders`, `pricing_rule_sets` (sürümlü), `quotes` (kullanılan sürümü saklar), `invitations`, `connections` (şifreli token, durum, son senkron), `webhook_events` (tekil olay), `conversations`, `messages` (teslim durumu yalnızca sağlayıcı bildirirse), `automations`, `automation_runs` (olay başına tekil), `research_items`, `api_keys` (yalnızca özet saklanır), `demo_requests`, `notifications`, `ad_metrics` (kaynak/platform/tarih/kampanya tekil).

## 4. Özellik durum tablosu

Durum etiketleri: **Canlı doğrulandı** · **Yerelde doğrulandı** (tarayıcıda denendi) · **Test verisiyle doğrulandı** (otomatik test) · **Bağlantı/izin bekliyor** · **Henüz uygulanmadı**. Bu oturumda canlı (gerçek sağlayıcıyla) doğrulanan özellik yok.

| Alan | Özellik | Durum |
|---|---|---|
| Hesap | Kayıt, giriş, çıkış, oturum, şifre sıfırlama | Test verisiyle + yerelde doğrulandı; e-posta gönderimi **bağlantı bekliyor** (bağlantılar yönetim panelindeki kuyrukta) |
| Hesap | E-posta ile ekip daveti (yalnızca davet edilen adresle kabul) | Test verisiyle doğrulandı; e-posta gönderimi bağlantı bekliyor (davet bağlantısı arayüzde gösterilir) |
| Hesap | Hesap ve marka silme, veri dışa aktarma | Test verisiyle doğrulandı |
| Çalışma alanı | Çoklu marka, izolasyon (kayıt, dosya, arama, YZ, API, MCP) | Test verisiyle doğrulandı |
| Çalışma alanı | 5 rol + sunucu tarafı izinler | Test verisiyle doğrulandı |
| Marka hafızası | Metin/CSV/TXT yükleme, sürüm, geçerlilik, uyarılar, doğrulanmış bilgiler | Test verisiyle doğrulandı |
| Marka hafızası | PDF/DOCX ayrıştırma | Kod hazır; **gerçek dosyayla denenmedi** |
| YZ ekibi | 7 uzman + koordinatör (doğal dille görev bölme) | **Sahte sağlayıcıyla** doğrulandı; gerçek sağlayıcı **bağlantı bekliyor** |
| YZ ekibi | Satış asistanının fırsat kartında takip görevi açması | Test verisiyle doğrulandı |
| YZ ekibi | Analistin açıklanabilir öneri alanları (bulgu/dayanak/etki/belirsizlik/işlem) | Şema ve arayüz hazır; gerçek model çıktısıyla denenmedi |
| İçerik | Stüdyo, sürüm geçmişi, çakışma koruması, onay akışı | Test verisiyle + yerelde doğrulandı |
| İçerik | Takvim (sürükle-bırak, filtre, sorumlu), saat dilimi dönüşümü | Test verisiyle + yerelde doğrulandı |
| İçerik | Zamanı gelince otomatik yayın | **Instagram Reels: kod hazır, sahte Graph sunucusuyla test edildi**; canlı kullanım Meta uygulaması + inceleme bekliyor. TikTok: bağlantı yok, hatırlatma |
| İçerik | Korunacak ürün özellikleri (renk/biçim) alanı | Veri ve API hazır; arayüzde henüz düzenleme ekranı yok |
| Satış | CRM: kişi, firma, fırsat, aşamalar, kayıp nedeni, gerçekleşen satış, notlar, takip, sipariş | Test verisiyle + yerelde doğrulandı |
| Satış | Belirsiz kişi eşleşmesi otomatik birleşmez; insan onayıyla birleştirme | Test verisiyle doğrulandı |
| Satış | Sürümlü teklif kuralları ve teklif hesabı | Test verisiyle + yerelde doğrulandı (fiyatlar test değeri) |
| Gelen kutusu | Web formu, imzalı webhook, elle talep; YZ taslağı, atama, etiket, not, devir, kapatma | Test verisiyle + yerelde doğrulandı |
| Gelen kutusu | Instagram DM/yorum | **Kod hazır, testli** (imzalı webhook, yorum yanıtı, 24 saat kuralıyla DM); canlı için Meta incelemesi gerekir. WhatsApp: bağlantı bekliyor |
| Otomasyon | Tetikleyici→koşul→işlem, deneme, geçmiş, günlük limit, tümünü durdurma, tekil çalışma | Test verisiyle doğrulandı |
| Reklam | CSV içe aktarma (tekrar yüklemede çift sayım yok), kazanan değerlendirmesi (az veride karar yok) | Test verisiyle doğrulandı |
| Reklam | Meta Ads / Google Ads API, bütçe değişikliği uygulama | **Bağlantı/izin bekliyor** |
| Raporlar | Gelir kaynakları ayrı; gelir yoksa ROAS yok; UTM son temas atfı; veri eksikleri listesi | Test verisiyle doğrulandı |
| Araştırma | Kaynak + gözlem tarihiyle kayıt; özgün açı/deney hipotezi görevi | Yerelde doğrulandı |
| API / MCP | API anahtarı (rol + alan sınırlı, iptal), REST v1, MCP (initialize, tools/list, tools/call) | Test verisiyle doğrulandı; gerçek MCP istemcisinden (Claude/Cursor) **denenmedi** |
| Yönetim | Kotalar, başarısız işler, e-posta kuyruğu, ürün adı, hukuki metinler, demo talepleri; erişim kaydı | Yerelde doğrulandı |
| Site | Ana sayfa, özellikler, senaryolar, çözümler, entegrasyonlar, paketler, yardım, iletişim/demo, gizlilik, koşullar | Yerelde doğrulandı (masaüstü + 390 px) |
| İşletim | Yedekleme / geri yükleme | Yerelde doğrulandı |
| İşletim | Abonelik ve ödeme | **Henüz uygulanmadı** (fiyat kararı bekliyor) |

## 5. Kabul testleri (29 otomatik test, hepsi geçti)

| # | Senaryo | Sonuç |
|---|---|---|
| 1 | Kayıt, giriş, hesap kurtarma | Geçti |
| 2 | Yeniden girişte veri korunur | Geçti |
| 3 | İki alanın verisi, dosyası, YZ kaynakları karışmaz | Geçti (CRM, API ve MCP dahil) |
| 4 | Yetkisiz rol sunucu üzerinden de işlem yapamaz | Geçti (API anahtarı ve MCP dahil) |
| 5 | Yüklenen bilgi işlenir, doğru kaynak gösterilir | Geçti (sahte sağlayıcı) |
| 6 | Kaynak güncelleme/silme sonraki cevaplara yansır | Geçti |
| 7 | YZ gerçek sağlayıcıyla çıktı üretir; hata anlaşılır | Hata durumu geçti; **gerçek çıktı bağlantı bekliyor** |
| 8 | Görev, içerik, onay kayıtları kalıcı | Geçti |
| 9 | Onay gerektiren dış işlem onaysız uygulanamaz | Geçti |
| 10 | Aynı webhook/yeniden deneme mükerrer oluşturmaz | Geçti (webhook olayı, mesaj gönderimi, otomasyon, kuyruk) |
| 11 | Süresi dolan bağlantı doğru tespit edilir | Geçti |
| 12 | Zamanlanmış işlem seçilen saat diliminde çalışır | Geçti (İstanbul, Berlin yaz/kış saati) |
| 13 | CRM aşamaları, notlar ve takip görevleri korunur | Geçti |
| 14 | Raporlar kaynakla tutarlı; eksik veri uydurulmaz | Geçti |
| 15 | Kullanım ve harcama sınırları eşzamanlı işlemlerde uygulanır | Geçti |
| 16 | Mobil temel akışlar kullanılabilir | Tarayıcıda 390 px ile kontrol edildi |
| 17 | Belgedeki kötü niyetli talimatlar yetkiyi değiştiremez | Geçti |
| 18 | Yedekleme ve geri yükleme denendi | Geçti |

Otomatik testlerdeki yapay zekâ cevapları **sahte sağlayıcıdandır** ve gerçek entegrasyon doğrulaması sayılmaz. Gerçek doğrulama: `npx tsx scripts/live-ai-check.ts`.

## 6. Maliyet hesabı (varsayımlar belirtilmiş)

Kaynak: Anthropic resmî fiyat sayfası (platform.claude.com/docs/en/about-claude/pricing), 13.11.2026'da kontrol edildi.
- Claude Sonnet 5.5: girdi $2 / 1M token, çıktı $10 / 1M token
- Claude Haiku 5.5 (100K token altı istem): girdi $0.10, çıktı $0.50

Varsayım: bir içerik görevi ≈ 2.500 girdi + 700 çıktı token, tek model çağrısı. Koordinatör planı ≈ 1.000 girdi + 300 çıktı token ek.

| Model | Görev başı | 1.000 görev / ay | 5.000 görev / ay |
|---|---|---|---|
| Sonnet 5.5 | ≈ $0,012 | ≈ $12 | ≈ $60 |
| Haiku 5.5 | ≈ $0,0006 | ≈ $0,60 | ≈ $3 |

Geçersiz JSON'da ikinci deneme maliyeti ikiye katlar (en fazla 2 çağrı). Barındırma, veritabanı ve e-posta maliyetleri dahil değil; sağlayıcı seçilince eklenecek.

## 7. Bilinen eksikler ve engeller (kurulumda birlikte yapılacaklar)

1. **Yapay zekâ anahtarı** → `.env` içine `ANTHROPIC_API_KEY`. Sonra `scripts/live-ai-check.ts`.
2. **Yayın sunucusu ve alan adı** → uygulama şu an yalnızca yerelde çalışıyor; erişim adresi yok.
3. **E-posta sağlayıcısı** (şifre sıfırlama, davet).
4. **Meta geliştirici uygulaması** (Instagram DM/yorum/içerik, Meta Ads) + uygulama incelemesi; **WhatsApp Business**; sonra Google Ads/GA4, TikTok. Bağlantı kodu, resmî dokümantasyon o gün okunarak yazılacak.
5. **APP_ENCRYPTION_KEY** üretimde zorunlu (32 bayt, base64). Geliştirmede türetilmiş anahtar kullanılıyor.
6. **pgvector** yok → arama anahtar kelime + benzerlik tabanlı; anlamsal arama sunucuda pgvector kurulunca eklenecek.
7. **Fiyatlandırma ve abonelik** → paket fiyatı sizin kararınız; ödeme altyapısı ondan sonra.
8. PDF/DOCX gerçek dosyayla, MCP gerçek istemciyle henüz denenmedi.
9. Ekips.ai'nin giriş arkası ekranları görülmedi; matristeki "T" satırları yalnızca tanıtım metnine dayanıyor.
10. Codex incelemesi yapılmadı: Mac'te Masaüstü klasör erişimi bu oturumda onaylanmadı. Görev `CODEX_BRIEF.md` içinde hazır.

## 8. Sonraki adım

Kurulum oturumu: sunucu + alan adı → `.env` (YZ anahtarı, şifreleme anahtarı, e-posta) → canlı YZ doğrulaması → pilot markaların doğrulanmış bilgileri ve fiyat kuralları → Meta uygulaması ve WhatsApp başvurusu.


## Instagram modülü (Kasım 2026)

| Özellik | Durum |
|---|---|
| Facebook ile giriş (OAuth, state, uzun ömürlü token, şifreli sayfa tokenı) | Testli (sahte Graph) |
| Bağlanınca sektör ve marka profilini YZ ile tanıma (biyografi + son 30 açıklama; boş alanları doldurur, dolu alanlara dokunmaz, kanıt ve güven gösterir) | Testli (YZ: TEST sağlayıcı) |
| Reels istatistikleri (izlenme, erişim, paylaşım, kayıt, ort. izlenme süresi); desteklenmeyen metrik atlanır | Testli |
| Medyana göre kazanan/zayıf, kanca türü öğrenimi | Testli |
| Rakip takibi (Business Discovery), öne çıkan içerik (≥2x kendi medyanı), takipçi büyümesi | Testli |
| Hashtag araması (7 günde 30 benzersiz sınırı) | Testli; canlıda "Instagram Public Content Access" onayı gerekir |
| Haftalık Reels planı → takvime taslak + her Reel için deney kaydı; 7 gün sonra otomatik değerlendirme | Testli (YZ: TEST) |
| Rakip raporu, kazanan dille reklam metni | Görev olarak çalışır |
| Reels yayınlama (kapsayıcı → işleme → yayın; belirsizlikte uzlaştırma, çift yayın yok) | Testli |
| Yorum/DM webhook'u ve gelen kutusundan gönderim | Testli |
| Rakip reklamları (Türkiye) | Ad Library API ticari reklam vermez; elle gözlem kaydı |

Ekranlar: docs/screens/20–23.

## GA4, Google Ads, TikTok (Kasım 2026)
- `server/integrations/external.ts`: OAuth (state tek kullanımlık, 15 dk, kullanıcı+marka bağlı), şifreli belirteç, otomatik yenileme.
- GA4 Data API `runReport` → `ga4_daily`; Google Ads API v26 `googleAds:search` → `ad_metrics` (source=google_ads_api); TikTok Display API v2 → `tiktok_videos`, `channel_snapshots`.
- Durum: kod ve testler hazır (sahte sunucuyla); canlı için Google Cloud OAuth istemcisi, Ads geliştirici jetonu (Google onayı gerekir) ve TikTok geliştirici uygulaması kurulmalı. Kurulana kadar arayüzde "Uygulama kurulumu bekliyor" görünür.

## Trend radarı (Kasım 2026)
- `server/trends.ts`, `/trendler` sayfası. Anthropic web arama aracı (`web_search_20250305`) + (Meta bağlıysa) gerçek rakip Reels verisi.
- Her trendin kanıtı doğrulanır: web adresi API'nin döndürdüğü arama sonuçlarında olmalı, Instagram kanıtı gerçek rakip medyası olmalı; aksi halde öneri atılır ve sayılır.
- Haftalık (veya günlük) otomatik tarama; maliyet (token + arama başı ücret) aylık bütçeye yazılır. Trend → içerik taslağı (onay akışından geçer). Rakip hamleleri Araştırma kayıtlarına ve büyüme bağlamına girer.

## Güvenlik sertleştirmesi (Kasım 2026)
- Başlıklar: CSP (satır içi tema betiği özetle izinli), HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy; API yanıtları `no-store`.
- Genel IP sınırı (dakikada 600), ters vekil sayısına göre istemci IP'si (`TRUST_PROXY_HOPS`, üretimde 1).
- Giriş: hesap başına kilit (15 dk'da 10 hatalı deneme), kullanıcı yokken de aynı süre (zamanlama ile e-posta sızdırmama), girişte eski oturum kapatılır.
- nodemailer 10.5 (bilinen açıklar kapandı; `npm audit` = 0). Site kapalıyken demo formu kapalı. Instagram OAuth state'i sağlayıcıya bağlı.
- DAST (HawkScan) çalıştırılamadı: HAWK_API_KEY yok.
