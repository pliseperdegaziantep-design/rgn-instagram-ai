# CODEX_BRIEF — RGN AI ortak akıl çalışması

Merhaba Codex. Bu projeyi Claude ile birlikte geliştiriyorsun. Claude Aşama 1–6'nın harici hesap gerektirmeyen kısmını tamamladı (29 kabul testi geçiyor); senden **bağımsız ikinci göz** ve Aşama 3 için **karşı tasarım** istiyoruz. Kod yazmadan önce bu dosyayı ve `docs/` klasörünü oku.

## Bağlam
- Ürün: işletme/ajanslar için çok markalı yapay zekâ platformu (referans: ekips.ai). Proje sahibi: Ferhat Ergan.
- Pilot markalar: Plise Perde Gaziantep (Gaziantep ölçü+montaj ve Türkiye geneli demonte sipariş ayrı süreç), RGN Plise Perde (bayi/toptan/kumaş/profil/aksesuar/makine/üretime başlama sınıfları), Elexus Ofis Perdeleri (proje → keşif → teklif → revizyon).
- Yığın: TypeScript, Fastify 5, React 19 + Vite, PostgreSQL 16, Postgres tabanlı kuyruk. Ayrıntı: `docs/02-mimari-ve-durum.md`.
- Değişmez kurallar: çalışma alanı kimliği istemciden alınmaz; fiyat/teslim/garanti modelden değil `verified_facts`'ten gelir; dış işlem onaysız yapılmaz; sahte sağlayıcı sonucu "canlı doğrulandı" diye raporlanmaz; gizli anahtar koda/günlüğe yazılmaz.

## Görev 1 — Bağımsız güvenlik ve izolasyon incelemesi (öncelik)
`server/app.ts`, `server/modules.ts`, `server/http.ts`, `server/automations.ts`, `server/knowledge.ts`, `server/ai/tasks.ts`, `server/jobs.ts`, `server/auth.ts` dosyalarını incele. Özellikle herkese açık uçlar (`/api/public/forms/:key`, `/api/webhooks/custom/:key`), API anahtarı ve `/mcp`. Özellikle:
1. `workspace_id` filtresi eksik olan tek bir sorgu var mı? (IDOR)
2. Rol kontrolü atlanabilen bir uç nokta var mı?
3. Prompt injection: `<kaynak>` sarmalaması ve çıktı doğrulaması yeterli mi?
4. Kuyrukta yarış durumu, çift işlem veya sonsuz yeniden deneme riski var mı?
5. Dosya yükleme: yol geçişi, boyut, tür sahteciliği.
Her bulgu için: dosya:satır, somut saldırı senaryosu, önerilen düzeltme. Bulgu yoksa "bulunamadı" yaz; uydurma.

## Görev 2 — Testleri çalıştır
```bash
createdb rgn_test -O rgn   # gerekiyorsa
npm install && npm test && npm run typecheck
```
Geçmeyen test varsa çıktısını ekle.

## Görev 3 — Pilot markalar için CRM akışı değerlendirmesi
`migrations/002_core.sql` şemasının üç pilot markanın satış akışını (Gaziantep ölçü+montaj / Türkiye geneli demonte; bayi-toptan sınıfları; kurumsal proje-keşif-teklif-revizyon) karşılayıp karşılamadığını değerlendir. Eksik gördüğün alanları `migrations/003_oneri.sql` adlı **ayrı** taslak dosyada öner; mevcut dosyalara dokunma.

## Görev 4 — Instagram modülünü incele
- `server/meta/graph.ts`, `server/meta/instagram.ts`, `server/growth.ts`, `tests/instagram.test.ts`, `tests/fake-graph.ts`.
- Kontrol: OAuth state tek kullanımlık mı; webhook HMAC ham gövde üzerinde mi; yayın durum makinesi ağ hatasında çift yayın yapabilir mi; imzalı video adresinde yol geçişi var mı; yorum/DM metni YZ istemlerine talimat olarak sızabilir mi; sektör tespiti kullanıcının yazdığı alanların üzerine yazıyor mu.
- Meta dokümanıyla karşılaştır: insights metrik adları, Business Discovery alanları, Reels yayın sınırı.

## Çıktı
Bulgularını ve önerilerini `CODEX_REVIEW.md` dosyasına yaz. Mevcut dosyaları **değiştirme**; Claude inceleyip uygulayacak. Sonra Ferhat'a "CODEX_REVIEW.md hazır" de.
