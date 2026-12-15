# Meta App Review başvurusu — WhatsApp (Tech Provider)

İstenen izinler: **whatsapp_business_management** ve **whatsapp_business_messaging**.

Bu belge üç şey içerir: (1) test mesajı özelliğini açmak için ortam değişkenleri, (2) App Review formuna yapıştırılacak İngilizce metinler, (3) iki ekran kaydı senaryosu (her biri en çok 2 dakika, ekranda İngilizce altyazı).

Önemli: 0530 hattı **yalnız oku / öğren** kipinde kalır (bkz. `WHATSAPP_OKUMA_KURULUM.md`). RGN AI müşteriye WhatsApp'tan mesaj göndermez; kodda gönderim yolu kapalıdır ve testlerle kanıtlanır. Bu başvuru için eklenen tek gönderim, **Meta'nın test numarasından, yalnız sizin telefonunuza, yalnız Meta'nın örnek şablonu `hello_world`** gönderen yönetici düğmesidir.

---

## 1. "Meta inceleme testi" düğmesini açma

### Değerleri nereden bulursunuz

developers.facebook.com → **Uygulamalarım** → RGN AI uygulaması → sol menü **WhatsApp → API Setup** (bazı panellerde "Quickstart → Step 1: Try it out"):

1. **From** kutusunda Meta'nın verdiği **test numarası** seçili olsun (gerçek 0530 numarası DEĞİL). Altındaki **Phone number ID** değerini kopyalayın → `WA_TEST_PHONE_NUMBER_ID`.
2. Aynı sayfadaki **Temporary access token** → `WA_TEST_TOKEN`. Bu jeton **24 saat** geçerlidir; kayıt gününde yenileyip panele tekrar girin. (Kalıcı istenirse: Business Settings → System users → sadece test WABA'sına `whatsapp_business_messaging` yetkili jeton.)
3. **To** kutusunda **"Manage phone number list"** → kendi kişisel WhatsApp numaranızı ekleyin → telefonunuza gelen **doğrulama kodunu** girin. Test numarası yalnız bu listedeki (en çok 5) numaraya yazabilir.
4. O numarayı ülke koduyla, yalnız rakam olarak yazın (ör. `90532…`) → `WA_TEST_TO`.

### Hostinger → Node.js → Ortam değişkenleri

| Ad | Değer |
|---|---|
| `WA_TEST_PHONE_NUMBER_ID` | Test numarasının Phone number ID'si |
| `WA_TEST_TOKEN` | Temporary access token |
| `WA_TEST_TO` | Doğruladığınız kendi numaranız (yalnız rakam) |

Üçünden biri eksikse özellik tamamen kapalıdır (uç 404 döner, düğme görünmez). `WA_ALLOW_SEND` **tanımlanmaz**; gerçek hat kapalı kalır.

### Korumalar (kodda: `server/watest.ts`)

- Yalnız oturum açmış **sahip / yönetici**; API anahtarıyla çalışmaz.
- Alıcı ve şablon istekten alınmaz; gövdeye herhangi bir alan yazılırsa 400. Alıcı her zaman `WA_TEST_TO`, şablon her zaman `hello_world` / `en_US`.
- `WA_TEST_PHONE_NUMBER_ID`, kayıtlı herhangi bir gerçek WhatsApp bağlantısının numara kimliğiyle aynıysa gönderim **reddedilir**.
- Saatte en çok 5 deneme; her deneme (başarılı/başarısız) denetim kaydına yazılır.
- Gerçek hattın gönderim fonksiyonu (`waPost`) kullanılmaz ve açılmaz.

### Kullanım

RGN AI → **Entegrasyonlar → WhatsApp** kartının altında **"Meta inceleme testi"** → **"Test mesajı gönder"**. Sonuç satırında maskeli alıcı ve Meta mesaj kimliği (`wamid…`) görünür; telefonunuza İngilizce "Hello World" şablon mesajı gelir.

Not: App Review sayfası her izin için son günlerde yapılmış başarılı API çağrısı görmek isteyebilir; kayıttan önce düğmeye bir kez basmak ve bağlantı kurulumunu bir kez yapmak bunu sağlar.

---

## 2. App Review formuna yapıştırılacak metinler (İngilizce)

### App / platform description (genel)

> RGN AI is the in-house management platform of Plise Perde Gaziantep, a retail pleated-blind business in Gaziantep, Turkey. It is used only by the business owner and staff (not offered to the public). The platform connects the business's own WhatsApp Business App number through Embedded Signup (coexistence), so the owner keeps replying to customers from the WhatsApp Business App on his phone. RGN AI reads incoming messages and the owner's own replies to build a privacy-filtered FAQ knowledge base for the business's website assistant. RGN AI does not send marketing messages and does not send automated replies to customers on WhatsApp.

### whatsapp_business_management

> We use whatsapp_business_management to onboard the business's own WhatsApp Business App phone number to our platform via Embedded Signup with coexistence, and to manage that single asset: read the WhatsApp Business Account and phone number information (display number, verified name, phone number ID), subscribe our app to the WABA's webhooks (messages, smb_message_echoes, history, smb_app_state_sync), and receive the shared chat history and message echoes.
>
> This data is used only to build an internal, privacy-filtered FAQ knowledge base: phone numbers, e-mail addresses, IBANs, ID numbers, addresses and names are removed before storage, customer numbers are replaced with keyed pseudonyms, contact-sync data is discarded, and everything is deleted after 12 months. The owner can review and remove every learned Q&A item in the "WhatsApp'tan öğrenilenler" (Learned from WhatsApp) list.
>
> Without this permission we cannot complete Embedded Signup, read the connected phone number, or subscribe to the webhooks that deliver the history and the owner's replies.
>
> Screencast: Video 1 shows login, Integrations → WhatsApp → "Connect existing number" (Embedded Signup up to business/number selection), the read-only status and the learned list.

### whatsapp_business_messaging

> We use whatsapp_business_messaging to receive messages for the business's own number through webhooks (incoming customer messages and echoes of replies the owner sends from the WhatsApp Business App). These are processed only for the privacy-filtered FAQ knowledge base described above; our platform does not reply to customers.
>
> The only message our platform can send is a test: an admin-only "Meta review test" button sends Meta's sample template "hello_world" (en_US) from the Meta-provided test phone number to the owner's own verified phone number. The recipient and template are fixed on the server and cannot be changed from the UI or API; the button refuses to run if the test phone number ID matches a connected business number. No marketing, no promotional, no automated or bulk messages are sent.
>
> Without this permission we cannot receive message webhooks for the connected number or send the test template.
>
> Screencast: Video 2 shows the "Meta review test" section, pressing "Send test message", the returned message ID, and the hello_world message arriving on the owner's phone.

### Test kullanıcı bilgileri (reviewer instructions)

> Login URL: https://rgnfix.com — use the reviewer account provided in the "Test credentials" field. After login go to Integrations (Entegrasyonlar) → WhatsApp. The interface is in Turkish; on-screen English captions in the videos explain each step. "Mevcut numarayı bağla" = Connect existing number; "Test mesajı gönder" = Send test message; "WhatsApp'tan öğrenilenler" = Learned from WhatsApp.

(Başvurudan önce gözden geçirici için ayrı bir **yönetici** test hesabı açın ve şifresini yalnız formdaki "Test credentials" alanına yazın.)

---

## 3. Ekran kaydı senaryoları

Genel: 1080p, tarayıcı tam ekran, adres çubuğunda `rgnfix.com` görünsün. Altyazıları kurgu programında İngilizce ekleyin. Müşteri numarası, isim veya mesaj içeriği görünmesin (gerekirse bulanıklaştırın). Ses gerekmez.

### Video 1 — whatsapp_business_management (≤ 2 dk)

| Süre | Ekranda | İngilizce altyazı |
|---|---|---|
| 0:00–0:10 | rgnfix.com giriş sayfası, yönetici hesabıyla giriş | "RGN AI – the in-house management platform of Plise Perde Gaziantep. Logging in as the business owner (admin)." |
| 0:10–0:20 | Sol menü → **Entegrasyonlar** → WhatsApp kartı | "Integrations → WhatsApp. We connect the business's own WhatsApp Business App number." |
| 0:20–0:30 | **"Mevcut numarayı bağla (Facebook)"** düğmesine basın | "Clicking 'Connect existing number' opens Meta Embedded Signup (coexistence)." |
| 0:30–1:05 | Meta penceresi: Facebook girişi → izin ekranı → işletme portföyü ve WhatsApp hesabı seçimi → numara seçimi ekranına kadar | "Embedded Signup: the owner logs in with Facebook, reviews permissions and selects the business portfolio and WhatsApp Business Account." / "The owner selects the existing WhatsApp Business App number. The app keeps working on the phone (coexistence)." |
| 1:05–1:10 | (İsterseniz burada durdurun; QR adımına girmeyin) | "We stop before the final step; the number is already connected in production." |
| 1:10–1:30 | WhatsApp kartı: bağlı durum, "yalnız oku" notu | "Read-only mode: RGN AI never sends messages to customers. The owner replies from the WhatsApp Business App on his phone." |
| 1:30–1:55 | **"WhatsApp'tan öğrenilenler"** listesi, bir maddede "Kaldır" düğmesini gösterin | "Webhooks deliver history and the owner's replies. Personal data is removed; only anonymized FAQ pairs are kept. The owner can delete any item." |

### Video 2 — whatsapp_business_messaging (≤ 2 dk)

Hazırlık: ortam değişkenleri girili, jeton günceli; telefon ekranı kaydı (iPhone: Ekran Kaydı, Android: Ekran kaydedici) **veya** kendi numaranızla açılmış WhatsApp Web ikinci sekmede.

| Süre | Ekranda | İngilizce altyazı |
|---|---|---|
| 0:00–0:10 | Giriş yapılmış RGN AI → Entegrasyonlar → WhatsApp | "Integrations → WhatsApp, logged in as admin." |
| 0:10–0:25 | **"Meta inceleme testi"** bölümü, maskeli alıcı | "Meta review test: sends Meta's sample template 'hello_world' from the Meta test phone number to the owner's own verified phone only." |
| 0:25–0:35 | Açıklama satırını gösterin | "Recipient and template are fixed on the server. Sending to customers and from the business number is disabled." |
| 0:35–0:45 | **"Test mesajı gönder"** → sonuç satırı (`wamid…`) | "Clicking 'Send test message' – the WhatsApp Cloud API returns a message ID." |
| 0:45–1:15 | Telefon ekran kaydı / WhatsApp Web: test numarasından gelen "Hello World" mesajı | "The owner's phone receives the hello_world template message from the test number." |
| 1:15–1:30 | Kapanış: WhatsApp kartı | "No marketing or automated replies are sent. Messaging permission is used for receiving webhooks and this test only." |

---

## 4. Başvuru öncesi kontrol listesi

- [ ] Üç ortam değişkeni girildi, jeton son 24 saat içinde alındı
- [ ] Kendi numaranız API Setup'ta doğrulandı
- [ ] "Test mesajı gönder" bir kez başarıyla çalıştı (telefona mesaj geldi)
- [ ] Gözden geçirici için yönetici test hesabı açıldı
- [ ] Gizlilik politikası URL'si ve veri silme talimatı uygulama ayarlarında güncel
- [ ] İki video yüklendi, metinler ilgili izin kutularına yapıştırıldı
- [ ] İnceleme sonrası istenirse `WA_TEST_*` değişkenleri silinir (düğme kaybolur)
