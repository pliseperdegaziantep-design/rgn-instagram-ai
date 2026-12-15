# Ekips.ai Referans İncelemesi ve Özellik Matrisi

İnceleme tarihi: 13 Kasım 2026. İncelenen sayfalar: `https://ekips.ai/` (TR) ve `https://ekips.ai/en` (EN).

## Erişim durumu (dürüst not)

- Ekips.ai şu an **lansman öncesi bekleme listesi** aşamasında. Kayıt açık değil; sayfadaki ana eylem "Bekleme listesine kaydol".
- Uygulama `app.ekips.ai/login` arkasında. **Giriş gerektiren hiçbir ekranı görmedik, hiçbir işlemi çalıştırmadık.** Aşağıda "Ürün tanıtımında belirtiliyor" yazan her satır yalnızca pazarlama metnine dayanır.
- Alt sayfa olarak yalnızca hukuki sayfalar var: `/gizlilik`, `/veri-silme`, `/kullanim-koşulları`. Navigasyon tek sayfa içi çapalardan oluşuyor (Ekip, Özellikler, Entegrasyonlar, Fiyat, SSS, Nasıl çalışır).
- Fiyat tutarı, paket kademesi ve limit sayısı yayınlanmamış.
- Ekran görüntüsü veya yetkili oturum verirsen "doğrulanamadı" satırlarını güncelleriz.

## Kısa ürün değerlendirmesi

Ekips, birden fazla müşteri işletmesini yöneten danışman/ajanslara Instagram + Meta Ads + DM odaklı dar ama net bir paket vaat ediyor: 4 yapay zekâ çalışanı, tek kutudan görev verme, kaynak gösteren "Beyin" (bilgi deposu), rakip Reels/reklam araştırması ve müşteri başına çalışma alanı. Güçlü yanı odak ve güven dili (resmî OAuth, şifreli token, onaylı yanıt varsayılanı, değişiklik kaydı). Zayıf/açık yanları: WhatsApp, Google Ads, TikTok "yakında"; CRM/satış hattı, otomasyon oluşturucu, içerik onay akışı, satış ilişkilendirmesi ve maliyet şeffaflığı tanıtımda yok. RGN AI bu boşlukları — özellikle **içerik → mesaj → satış fırsatı → gerçekleşen satış** zincirini ve **doğrulanmış fiyat/kural alanlarını** — temel fark olarak hedefliyor.

## Özellik matrisi

Doğrulama: **G** = Doğrudan gözlemlendi · **T** = Ürün tanıtımında belirtiliyor · **D** = Erişim olmadığı için doğrulanamadı · **B** = Bizim ekleyeceğimiz geliştirme
Öncelik: P0 = Aşama 2 (ilk uçtan uca akış) · P1 = Aşama 3 · P2 = Aşama 4 · P3 = Aşama 5–6

| Özellik | Kaynak / ekran | Doğrulama | Kullanıcı ihtiyacı | Bizim uygulamamız | Öncelik | Kabul testi |
|---|---|---|---|---|---|---|
| Bekleme listesi formu (e-posta, telefon +90, onay kutusu) | Ana sayfa | G | Lansman öncesi talep toplama | Tanıtım sitesinde demo/iletişim formu (DB'ye kayıt) | P3 | Form gönderimi DB'de kayıt oluşturur |
| TR/EN dil değişimi | Üst menü | G | Çok dilli kullanım | Arayüz metinleri tek sözlükte; TR varsayılan | P3 | Dil değişince metinler değişir |
| Hukuki sayfalar (gizlilik, veri silme, koşullar) | Alt bilgi linkleri | G (link) | Güven, Meta uygulama incelemesi | Admin'den düzenlenebilir hukuki sayfalar, uyumluluk iddiası yok | P3 | Sayfa düzenlenip yayınlanabilir |
| Kayıt / giriş | app.ekips.ai/login | D | Hesap açma | E-posta+şifre kayıt, oturum, çıkış, şifre sıfırlama | P0 | Test 1, 2 |
| Müşteri çalışma alanları, tek tıkla geçiş | Özellikler | T | Ajansın birden çok markayı ayrı yönetmesi | Çalışma alanı + üyelik; sunucu ve veri katmanında izolasyon | P0 | Test 3 |
| Ekip davet etme | Nasıl çalışır 1. adım | T | Ekip çalışması | Rol tabanlı üyelik (sahip/yönetici/editör/temsilci/görüntüleyici) | P1 | Test 4 |
| Kullanıcı rolleri ve yetki detayı | — | D | Güvenli yetki | 5 rol + izin matrisi, sunucuda zorunlu | P0 | Test 4 |
| 4 YZ çalışanı (Reklam, İçerik, Metin yazarı, Müşteri temsilcisi) | Ekip bölümü | T | Uzman işi hızlı yaptırmak | 7 rol: + Strateji, Satış asistanı, Performans analisti | P0 (3 rol) / P1 | Test 7 |
| Tek kutudan görev, doğru çalışanın devralması | Ekip bölümü | T | Az işlemle iş bitirme | Görev merkezi: koordinatör planlar, rol atar, çıktıları ilgili modüle yazar | P1 | Doğal dil talebi ≥2 modülde kayıt oluşturur |
| "Beyin": fiyat listesi, kampanya şartları, belge, geçmiş konuşma | Beyin bölümü | T | YZ'nin markayı bilmesi | Kaynaklı marka hafızası: sürüm, geçerlilik, işleme durumu, bölüm bazlı alıntı | P0 | Test 5, 6 |
| Cevaplarda kaynak gösterme | Beyin bölümü | T | Güvenilir cevap | Her çıktıda kaynak + bölüm linki; kaynak yoksa açıkça söyler | P0 | Test 5 |
| Çalışanların "her işte gelişmesi" | Beyin bölümü | T | Öğrenen sistem | Otomatik kesin bilgi YOK; konuşmalardan **onaylanabilir bilgi önerisi** | P1 | Öneri onaylanmadan cevaba girmez |
| Doğrulanmış fiyat/stok/teslim/garanti alanları | — | B | Yanlış fiyat vermemek | Yapılandırılmış "doğrulanmış bilgi" alanları; model tahmin etmez | P0 | Fiyat sorusu yalnız doğrulanmış alandan cevaplanır |
| Çelişki ve süresi geçmiş kampanya uyarısı | — | B | Hatalı bilgiyle satış yapmamak | Kaynak taramasında çelişkili fiyat / süresi geçmiş kayıt uyarısı | P1 | Süresi geçmiş kaynak uyarı üretir |
| İçerik takvimi, gönderi fikri, çekim planı | İçerik yöneticisi | T | Planlı içerik | İçerik stüdyosu + takvim, taslak→inceleme→onay→planlandı→yayımlandı→başarısız | P0 (stüdyo) / P1 (takvim) | Test 8 |
| Reklam metni, başlık, açıklama, DM metni | Metin yazarı | T | Hızlı metin | Varyasyonlu metin üretimi, her metin hedef+CTA'ya bağlı | P0 | Çıktı kaydedilir, düzenlenir, sürümlenir |
| Rakip Reels araştırması + 3 marka senaryosu | Özellikler | T | Çalışan içeriği uyarlamak | Araştırma alanı: kaynak linki + gözlem tarihi, özgün açı ve deney hipotezi | P3 | Kaynak/tarih kaydedilir |
| Videonun senaryosunu çekme | Özellikler (EN) | T | Hızlı analiz | İzinli kaynaklarda transkript; izinsiz kazıma yok | P3 | — |
| Rakip reklam kütüphanesi, yayın süresi | Özellikler | T | Rakip izleme | Meta Ad Library API (desteklenen kapsamda); "uzun yayın = kârlı" varsayımı yok | P3 | Varsayım etiketlenir |
| Görsel reklamı markaya klonlama | Özellikler (EN) | T | Hızlı kreatif | Özgün brief üretimi; birebir kopya yok, korunacak ürün özellikleri işaretlenir | P3 | — |
| Meta Ads bağlantısı, harcama, lead maliyeti, ROAS | Reklam sonuçları | T | Performans görmek | Kaynak/dönem/para birimi/son güncelleme etiketli metrikler; gelir yoksa ROAS yok | P2 | Test 14 |
| "Hesap röntgeni", kazanan kreatif | Reklam sonuçları | T | Neyin işe yaradığını bilmek | Dönem/örneklem/ölçüt açıklamalı; az veride kesin karar yok | P3 | Az veride "yetersiz veri" gösterilir |
| Ortak gelen kutusu (IG DM + yorum), YZ taslak | Gelen kutusu | T | Mesajlara hızlı dönüş | Atama, etiket, not, devir, kapatma, yanıt süresi, kaynak görünür taslak | P2 | Test 9, 10 |
| Yorum yapan herkese DM | Gelen kutusu (EN) | T | Etkileşimi lead'e çevirmek | Otomasyon kuralı, Meta politika kapsamında ve günlük limitle | P3 | Limit aşılınca durur |
| Varsayılan onaylı yanıt, opsiyonel otomatik yanıt | SSS | T | Kontrol | Kapsamlı otomatik yanıt (hesap, konu, sınır), iade/fiyat istisnası insana | P2 | Test 9 |
| WhatsApp, Google Ads, TikTok | Entegrasyonlar | T ("yakında") | Tüm kanallar | Ortak bağlantı mimarisi; sırayla IG/Meta → WhatsApp → Google → TikTok | P2–P3 | Test 11 |
| MCP sunucusu (Claude, ChatGPT, Cursor…) | Entegrasyonlar | T | Dış araçtan kullanım | API + MCP; aynı yetki, alan sınırı, onay ve kayıt kuralları | P3 | Yetkisiz anahtar 403 alır |
| Resmî OAuth, şifre istememe | SSS | T | Güvenlik | OAuth; tokenlar AES-256-GCM ile şifreli | P2 | Token DB'de düz metin değil |
| Reklam hesabı değişikliklerinin kaydı | Güvenlik | T | Hesap verebilirlik | Tüm dış işlemler ve yetkili işlemler denetim kaydında | P0 (altyapı) | Denetim kaydı oluşur |
| Bağlantı kaldırınca veri silme, hesap silme | SSS | T | KVKK/veri hakları | Bağlantı verisi silme, dışa aktarma, saklama ayarı | P3 | Silinen veri sorgulanamaz |
| Tek fiyat, kullanıcı dahil, paylaşılan aylık YZ kredisi | Fiyat | T | Basit fiyat | Plan hakları sunucuda; gerçek token tüketimine dayalı kota ve maliyet tavanı | P0 (ölçüm) / P3 (abonelik) | Test 15 |
| Kurulum "birkaç dakika" (3 adım) | Nasıl çalışır | T | Hızlı başlangıç | Sihirbaz: marka → bilgi ekle → ilk görev | P0 | Sihirbaz tamamlanır |
| Mobil davranış, boş durumlar, hata mesajları | — | D | Her cihazda kullanım | Duyarlı düzen, boş durum rehberi, anlaşılır hata + yeniden dene | P0–P3 | Test 16 |
| CRM, satış fırsatı, teklif, sipariş | — | B | Mesajı satışa bağlamak | Kişi/firma/fırsat/aşama/kayıp nedeni/takip görevi | P1 | Test 13 |
| Otomasyon oluşturucu (tetikleyici→koşul→işlem) | — | B | Tekrarlayan işi azaltmak | Deneme çalıştırma, geçmiş, günlük limit, tek tuşla durdurma | P3 | Durdurulan akış çalışmaz |
| Görev maliyeti/süresi görünürlüğü | — | B | Otomasyonun neye mal olduğunu bilmek | Her görevde token, adım, süre, maliyet | P0 | Görev kartında maliyet görünür |
| Satış ilişkilendirmesi (reklam ↔ CRM sipariş) | — | B | Hangi faaliyet satış getiriyor | Platform dönüşümü / CRM siparişi / manuel satış ayrı | P3 | Test 14 |
| Açıklanabilir öneriler | — | B | Öneriye güvenmek | Bulgu · dayanak · beklenen etki · belirsizlik · işlem | P3 | Alanlar zorunlu |
| Yönetim paneli | — | B | Platform işletimi | Kuruluş/kota/hata/entegrasyon sağlığı; yönetici erişimi kayıtlı | P1 | Yönetici görüntülemesi denetim kaydı üretir |
| Ölçü/teklif hesap kuralları (pilot) | — | B | Doğru teklif | Sürümlü iş kuralları; YZ hesap kaynağı değil | P1 | Aynı girdi aynı sonucu verir |
