# RGN AI · Instagram v1.1 · tek rollü sürüm (17.12.2026)

Temel: canlıdaki `rgn-ai-ppg-series-20261217-5724944` + Codex'in v1.1 çalışması (`RGNfix-Instagram-v1.1-5724944-5357842`).

## Codex sürümüne göre değişenler
- `migrations/044_ig_control.sql`: `ig_guard.ready()` dört ayrı veritabanı rolü aramaz; şema ve migration kaydı varsa hazırdır. `settle()` içindeki "doğrulayan kişi operatörden farklı olmalı" koşulu kaldırıldı.
- `server/ig-schema.ts`, `server/db.ts`: 041–044 olağan başlangıç migration'ı olarak uygulanır. Bu dört dosyadan biri başarısız olursa çekirdek uygulama açılır, Instagram bölümü kapalı kalır (5 sn kilit zaman aşımı).
- `server/ig-sources.ts`: marka beyanı sorgusundan veritabanı yetki denetimleri çıkarıldı; kanıt kaydında "doğrulayan farklı kişi" koşulu kaldırıldı.
- `server/ig-api.ts`: `POST /api/ws/ideas/instagram/brand` (sahip/yönetici marka beyanını onaylar, 180 gün); `reconcile` için `ownerClear` (takılı kalan çağrıyı sahip onayıyla kapatma); tip hatası düzeltildi.
- `web/src/ig-studio.tsx`: "Marka beyanını onayla ve stüdyoyu aç" ve "Sahip onayıyla kapat" düğmeleri; uyarı metinleri.
- `shared/instagram.ts`: ortalama izleme süresi tanımı 17.12.2026'da Instagram Yardım Merkezi'nden doğrulandı olarak işaretlendi.
- `server/hooklib.ts`, `web/src/hooklib.tsx`: Codex'in kaldırdığı hazır plise kanca seti ve "Hazır seti yükle" düğmesi canlıdaki haliyle geri alındı.
- `tests/`: beş test yeni davranışa göre güncellendi.

## Yapılan denemeler (yalıtılmış ortam, PostgreSQL 16)
- Tip denetimi: sunucu ve arayüz temiz. `npm run build` tamam.
- 100 Instagram testi geçti.
- Eski kabul testleri (v63 deposundan): 143 geçti, 8 kaldı; aynı 8 test canlıdaki sürümde de kalıyor.
- Gerçek veritabanıyla uçtan uca: kayıt → marka onayı → üretim isteği → işçi → sahte sağlayıcı yanıtı → 2 fikir kaydı, 1 fikir marka süzgecinde elendi (kısmi sonuç), ücret kaydı tekil.
- Yükseltme: 040 düzeyinde 60 eski fikir içeren veritabanında 041–044 uygulandı; eski satırlar değişmedi.

## Denenmeyenler
- Arayüz tarayıcıda görsel olarak açılmadı.
- Gerçek yapay zekâ sağlayıcısıyla üretim yapılmadı.
- Canlı veritabanında hiçbir şey çalıştırılmadı.
- Trend radarı, kanca kütüphanesine otomatik yazma, tutma eğrisi ve Instagram'dan otomatik ölçüm bu sürümde yok.
