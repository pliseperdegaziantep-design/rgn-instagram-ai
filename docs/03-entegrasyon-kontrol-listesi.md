# Entegrasyon ve İzin Kontrol Listesi

Durum: Yapay zekâ sağlayıcısı, web sitesi talep formu, imzalı webhook ve reklam CSV içe aktarma hazır. Platform API entegrasyonları kurulum oturumunda, o günkü **resmî dokümantasyon** okunarak uygulanacak. Aşağıdaki maddeler doğrulanacak başlıklardır; API sürümü, izin adı veya limit gibi ayrıntılar bilerek yazılmadı — ezbere yazılırsa yanlış olabilir.

| # | Entegrasyon | Durum | Canlı doğrulama için gereken |
|---|---|---|---|
| 1 | Anthropic (Claude) | Kod hazır, **anahtar bekliyor** | `.env` → `ANTHROPIC_API_KEY`, sonra `npx tsx scripts/live-ai-check.ts` |
| 1b | OpenAI uyumlu | Kod hazır | `OPENAI_API_KEY`, `OPENAI_MODEL` |
| 1c | Web sitesi talep formu | **Hazır** | Entegrasyonlar → Bağla → kodu sitenize ekleyin |
| 1d | İmzalı webhook (Zapier/Make) | **Hazır** | HMAC-SHA256 `x-rgn-signature`; event_id ile tekil |
| 1e | Reklam raporu CSV | **Hazır** | Raporlar → CSV içe aktar |
| 2 | Instagram + Meta Ads | Henüz uygulanmadı | Meta geliştirici uygulaması, iş doğrulaması, uygulama incelemesi, gizlilik ve veri silme URL'leri |
| 3 | WhatsApp Business | Henüz uygulanmadı | WhatsApp Business hesabı, telefon numarası, şablon mesaj onayı |
| 4 | Google Ads + GA4 | Henüz uygulanmadı | Google Cloud projesi, OAuth onay ekranı, Ads geliştirici jetonu |
| 5 | TikTok | Henüz uygulanmadı | TikTok geliştirici uygulaması ve kapsam onayı |
| 6 | E-posta (şifre sıfırlama, davet) | Kuyruk hazır, **sağlayıcı yok** | SMTP veya e-posta API seçimi |

Her entegrasyon için Aşama 4'te belgelenecek başlıklar: desteklenen hesap türleri · gerekli izinler · uygulama incelemesi/sağlayıcı onayı · kimlik doğrulama (OAuth) · API sürümü · veri ve işlem limitleri · webhook desteği ve imza doğrulama · token yenileme · bağlantı kaldırma ve veri silme · hata/yeniden bağlanma akışı.

Bağlantı durumları (arayüzde tek tip): Bağlı · İzin eksik · Onay bekliyor · Bağlantı süresi doldu · Desteklenmiyor.
Ortak kurallar: tokenlar AES-256-GCM ile şifreli saklanır; gizli anahtarlar yalnızca ortam değişkeni/secret yöneticisinde; webhook olayları benzersiz olay kimliğiyle tekilleştirilir; sonucu belirsiz dış işlem körlemesine tekrarlanmaz, sağlayıcıdan durum sorgulanır; API'nin desteklemediği işlem için CSV içe aktarma/manuel aktarım sunulur.
