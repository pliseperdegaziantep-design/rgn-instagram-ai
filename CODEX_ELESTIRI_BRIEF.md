# CODEX — RGN AI eleştiri turu (26.11.2026)

Codex, bu turda görevin **acımasız eleştirmen** olmak. Claude sistemi kurdu; sen kusurlarını bul. Övgü yazma, yalnızca kanıtlı bulgu yaz.
Kaynak: bu klasördeki `rgn-ai-karne-v33.zip` (açınca tüm proje: `server/`, `web/src/`, `migrations/`, `tests/`, `docs/`). Canlı sistem: rgnfix.com (yalnızca Plise Perde Gaziantep çalışma alanı kullanılıyor).

## Ana amaç
RGN AI'nin tek işi, tanımlı markayı (Plise Perde Gaziantep) büyütmek: daha çok izlenme → daha çok mesaj → daha çok satış. Bu amaca hizmet etmeyen her parça yüktür.

## Claude'un kendi denetiminde bulduğu gerçekler (26.11)
1. Otomatik paylaşım iddia edildiği kadar çalışmıyor: Instagram ve Facebook'u artık Ferhat elle paylaşıyor (kendi kararı). TikTok yalnızca taslak gönderiyor (uygulama denetimi geçmedi). YouTube bağlantısı 25.11'de koptu. Pinterest hiç kurulmadı. Fiilen tam otomatik giden tek kanal Threads.
2. Son 30 Reels'te tek kazanan format var (ilk karede ürün takma hareketi, geçme oranı %42–50, 39K ve 55K izlenme). Diğerlerinin hepsi %65–77 geçme, <3.400 izlenme. Sistem bunu kendiliğinden fark edip takvimi değiştirmedi.
3. 115 "bilgi önerisi" onay bekliyor, kimse bakmıyor. 7 günde 47 başarısız arka plan işi var ve ekranda görünmüyordu.
4. Kullanılmayan 3 çalışma alanı YZ bütçesi harcıyor (~6 $/ay). Ana alan ayın 26'sında 30/40 $.
5. A/B kanca (deneme Reels) mantığı, Instagram elle paylaşıma geçince işlevsiz kaldı (`server/trials.ts`).
Bu turda eklenen: `server/karne.ts` + `web/src/karne.tsx` (açılış notu + sistem sağlığı), kopan bağlantı bildirimi, yanlış "süresi doldu" etiketinin düzeltilmesi.

## Senden istenenler
1. **Ölü kod ve yük**: 40'a yakın arka plan işi var (`server/automations.ts` zamanlayıcı). Hangileri markayı büyütmeye katkı vermiyor ya da artık çalışamıyor? Kaldırılacaklar listesi ver.
2. **Sessiz hata**: Hata olduğu hâlde kullanıcıya "tamam" görünen yerler (ör. TikTok taslağının "yayında" sayılması, `catch(() => {})` ile yutulan hatalar). Dosya:satır ile.
3. **Geri besleme döngüsü tasarımı**: `server/karne.ts` açılış notunu üretiyor. Notun içerik üretimine (`server/ideas.ts`, `server/skool.ts`, `server/trials.ts`) nasıl bağlanması gerektiğini somut tasarla: hangi veri, hangi istemde, hangi kararla. Instagram elle paylaşıldığı için `content_items` ↔ `ig_media` eşleştirmesi nasıl yapılmalı?
4. **Güvenlik/izolasyon**: önceki CODEX_BRIEF.md Görev 1 ve 4'ü yeni dosyalar için tekrarla (`karne.ts`, `planned.ts`, `kbstudio.ts`, `videohub.ts`, `social.ts`, `staffchat.ts`, `finance.ts`).
5. **Satışa bağlama**: İzlenme → WhatsApp mesajı → sipariş zinciri ölçülebiliyor mu (`server/attribution.ts`, `server/finance.ts`)? Ölçülemeyen halkayı göster.
6. **Testler**: `npm install && npm test && npm run typecheck` çalıştır, kırılanları yaz.

## Çıktı
`CODEX_REVIEW_2.md`: her bulgu = önem (kritik/yüksek/orta) · dosya:satır · kanıt · önerilen düzeltme. Koda dokunma; Claude uygulayacak. Bulgu yoksa "bulunamadı" yaz, uydurma.
