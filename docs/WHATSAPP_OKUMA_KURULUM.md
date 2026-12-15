# WhatsApp "yalnız oku / öğren" kurulumu (0530 028 89 03)

RGN AI ve Plisa bu hatta **müşteriye asla yazmaz**. Yalnızca okur ve öğrenir:

- canlı gelen müşteri mesajları (`messages`),
- sizin telefondaki WhatsApp Business uygulamasından verdiğiniz cevaplar (`smb_message_echoes`),
- bağlanırken paylaşılan eski sohbetler (`history`, son 6 aya kadar).

0534 034 66 83 numarası bu kuruluma **hiç** bağlanmaz.

## Ne yapar, ne yapmaz

| | |
|---|---|
| Otomatik yanıt, okundu bilgisi, taslak, gelen kutusundan gönderim | **Yok** (kod düzeyinde kapalı) |
| Müşteri numarası / profil adı | Saklanmaz; yerine anahtarlı özet (takma ad) |
| Mesaj metni | Telefon, e-posta, IBAN, kart, TC kimlik benzeri numara, adres ve ad ayıklanarak saklanır |
| Telefondaki rehber (`smb_app_state_sync`) | Hiç saklanmaz |
| Fiyat, kapora / ön ödeme / IBAN geçen soru-cevap | Öğrenilmez (fiyat her zaman güncel fiyat listesinden) |
| Kritik konu (garanti, teslim, ödeme, iade, bölge…) | Hafızaya kendiliğinden yazılmaz; Onaylar'da size bir kez sorulur (günde en çok 5 yeni soru) |
| Saklama | 12 ay; daha eski mesajlar ve öğrenilenler her gün otomatik silinir |

Öğrenilenler "WhatsApp soru-cevap hafızası (otomatik)" adıyla marka hafızasına yazılır; site satış asistanı (rgnfix.com widget'ı) bunu kendiliğinden kullanır. Liste ve "Kaldır" düğmesi: **Entegrasyonlar → WhatsApp → WhatsApp'tan öğrenilenler**.

## 1. Ortam değişkenleri (Hostinger → Node.js → Ortam değişkenleri)

Yalnız adlar; değerleri panele siz girersiniz:

- `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` (zaten var olmalı; webhook imzası `X-Hub-Signature-256` bu gizli anahtarla doğrulanır)
- `WA_ES_CONFIG_ID` — Embedded Signup yapılandırma kimliği
- `WA_HASH_SECRET` — en az 32 karakterlik rastgele bir değer. Bir kez belirleyin, **sonra değiştirmeyin** (değişirse aynı müşteri yeni kişi gibi görünür). Tanımlanmazsa `APP_ENCRYPTION_KEY`'den türetilir.
- `APP_ENCRYPTION_KEY`, `APP_URL` (zaten var)
- İsteğe bağlı `PLISA_MEMORY_KEY` — sitenin kendi Plisa V2 sohbeti öğrenilenleri sunucudan okuyacaksa
- `WA_ALLOW_SEND` — **tanımlamayın.** Boşken gönderim yolu tamamen kapalıdır.

## 2. Veritabanı

Yeni sürüm açılışta `migrations/036_whatsapp_okuma.sql`'i kendisi uygular (tekrar çalıştırılabilir): mevcut WhatsApp bağlantılarını yalnız oku kipine alır, `wa_learned` tablosunu açar. Elle bir şey yapmanız gerekmez.

## 3. Meta ayarları

1. developers.facebook.com → uygulama → **WhatsApp → Yapılandırma → Webhook**
   - Geri çağırma adresi: `https://rgnfix.com/api/webhooks/meta`
   - Doğrulama jetonu: `META_VERIFY_TOKEN` ile aynı değer
2. Webhook alanlarına abone olun: **messages**, **smb_message_echoes**, **history**, **smb_app_state_sync**
3. Embedded Signup yapılandırmasında "WhatsApp Business uygulaması ile birlikte kullanım" (coexistence) açık olmalı; kimliği `WA_ES_CONFIG_ID`'ye yazın.

## 4. Numarayı bağlama (0530 telefonunda)

1. RGN AI → **Entegrasyonlar → WhatsApp → "Mevcut numarayı bağla (Facebook)"**.
2. Açılan Meta penceresinde işletmeyi ve **0530 028 89 03** numarasını seçin.
3. 0530 telefonundaki WhatsApp Business uygulamasında çıkan **QR kodu okutun**.
4. **"Sohbet geçmişini paylaş"** onayını verin (vermezseniz yalnız yeni mesajlardan öğrenilir; RGN AI bunu bir bildirimle söyler).
5. Geçmiş birkaç dakika–saat içinde parça parça gelir; ilerleme kartta görünür.

Telefonda her şey eskisi gibi çalışır; müşterilere yine siz telefondan yazarsınız.
