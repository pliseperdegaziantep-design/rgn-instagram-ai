// Paylaşım anında her platform için ayrı SEO/GEO metni (Ferhat'ın talebi, 20.11.2026).
// İçeriğin paylaşılacak açıklaması (captionOf) tek doğru kaynaktır; yapay zekâ onu her platformun arama
// alışkanlığına göre yeniden yazar: anahtar kelime başta, konum (GEO) sinyali, yapay zekâ aramalarının alıntılayacağı
// net cümleler. Sonuç content_items.seo.platforms'a bir kez yazılır; tüm platform işleri aynı sonucu kullanır.
import { q, one } from './db.js';
import { chat, costUsd } from './ai/provider.js';
import { captionOf } from './caption.js';
import { searchKnowledge } from './knowledge.js';
import { assertAiAllowed } from './aigate.js';

export type PlatformSeo = {
  instagram?: string; facebook?: string; tiktok?: string; threads?: string; x?: string;
  youtube?: { title: string; description: string; tags: string[] };
  pinterest?: { title: string; description: string; alt: string };
  keywords?: string[]; generated_at?: string;
};

const SYS = `Sen Türkiye'de perakende plise perde (cam balkon perdesi) satan yerel bir markanın sosyal medya SEO ve GEO uzmanısın.
Görev: verilen PAYLAŞIM METNİNİ ana kaynak alarak aynı video için her platforma ayrı açıklama yaz. Amaç: platform içi aramada (Instagram, TikTok, YouTube, Pinterest arama) ve Google / yapay zekâ asistanlarında (GEO) bulunmak.

Kesin kurallar:
- Gerçekler YALNIZCA paylaşım metni, marka kuralları ve marka bilgisinden gelir. Fiyat, rakam, süre, garanti, yüzde uydurma. Fiyat ve ücret YAZMA.
- Kancalı (delmeden) montaj yalnızca cam balkon içindir; PVC/pimapen pencerede vidalı montaj. Bunu asla karıştırma.
- Marka adı: "Plise Perde Gaziantep". Seri adı "Honeycomp" yazılır (Honeycomb değil).
- Her metnin İLK cümlesi ana anahtar kelimeyi içerir (ör. "cam balkon perdesi", "plise perde", "delmeden perde") ve videoda ne olduğunu söyler.
- GEO: en az bir cümlede "Gaziantep" geçer; marka bilgisinde varsa "Türkiye geneline kargo" ifadesi eklenir. Cümleler net, alıntılanabilir, varlık odaklı olsun ("Plise Perde Gaziantep, Gaziantep'te ... yapar.").
- Sipariş/ölçü yönlendirmesi WhatsApp'a: marka bilgisindeki numarayı aynen kullan; yoksa "WhatsApp'tan yazın".
- Siz dili, samimi, reklam dili ve abartı yok. Emoji en fazla 2 (YouTube ve Pinterest'te hiç).
- Paylaşım metninde soru varsa (yorum sorusu) koru.

Platform biçimleri:
- instagram: 500-1000 karakter. İlk satır anahtar kelimeli kanca. Sonunda 4-6 hashtag (ürün + konum, ör. #pliseperde #cambalkonperdesi #gaziantep).
- facebook: 500-1000 karakter, hashtag en fazla 3, sonda kısa "Sık sorulan" tek soru-cevap.
- tiktok: 300-600 karakter. TikTok arama için ilk cümle aranacak ifade gibi ("Cam balkon perdesi nasıl takılır?"). Sonunda 4-6 hashtag.
- threads: en fazla 450 karakter, sohbet tonu, 1 konu etiketi (#pliseperde gibi).
- x: en fazla 260 karakter, 1-2 hashtag.
- youtube.title: 55-90 karakter, anahtar kelime başta, sonunda " #Shorts". youtube.description: 800-1300 karakter: giriş (ilk 150 karakter anahtar kelimeli), videoda gösterilenler, "Sık sorulanlar" başlığı altında 3 kısa soru-cevap (yalnızca verilen bilgilere dayanır), hizmet bölgesi cümlesi, WhatsApp çağrısı, sonda 3-5 hashtag. youtube.tags: 8-15 arama ifadesi (Türkçe, küçük harf).
- pinterest.title: en fazla 100 karakter, anahtar kelime başta. pinterest.description: 300-500 karakter, aranabilir ifadeler, hashtag yok. pinterest.alt: görme engelliler için 1 cümle, videoda görüneni anlatır.
- keywords: 6-10 hedef arama ifadesi.

Yanıtı YALNIZCA geçerli JSON olarak ver:
{"instagram":"","facebook":"","tiktok":"","threads":"","x":"","youtube":{"title":"","description":"","tags":[]},"pinterest":{"title":"","description":"","alt":""},"keywords":[]}`;

function parse(t: string): any {
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(t.slice(s, e + 1));
  } catch {
    return null;
  }
}
const str = (v: any, n: number) => String(v ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);

const inflight = new Map<string, Promise<PlatformSeo | null>>();

/** Paylaşım metni değişmediyse kayıtlı sonucu döndürür; yoksa üretip kaydeder. Hata olursa null (çağıran düz metne düşer). */
export async function ensurePlatformSeo(contentId: string, force = false): Promise<PlatformSeo | null> {
  const k = contentId + (force ? ':f' : '');
  if (inflight.has(k)) return inflight.get(k)!;
  const p = (async () => {
    const c = await one<any>(`SELECT id, workspace_id, title, body, seo FROM content_items WHERE id=$1`, [contentId]);
    if (!c) return null;
    const cap = captionOf(c.body);
    if (!cap) return null;
    const sig = String(cap.length) + ':' + cap.slice(0, 40);
    const have = c.seo?.platforms;
    if (!force && have && c.seo?.platforms_sig === sig) return have as PlatformSeo;
    try { await assertAiAllowed(c.workspace_id); } catch { return (have as PlatformSeo) ?? null; } // bütçe dolu/duraklatılmış: yeni metin üretme
    if (process.env.PLATFORM_SEO === '0') return null;
    const ws = c.workspace_id;
    const w = await one<any>(`SELECT name FROM workspaces WHERE id=$1`, [ws]);
    const note = await one<any>(`SELECT caption_note FROM autopost_settings WHERE workspace_id=$1`, [ws]).catch(() => null);
    const chunks = await searchKnowledge(ws, `${c.title} ${cap}`.slice(0, 300), 4).catch(() => []);
    const user = [
      `Marka: ${w?.name ?? ''}`,
      note?.caption_note ? `MARKA KURALLARI:\n${note.caption_note}` : '',
      `PAYLAŞIM METNİ (ana kaynak):\n${cap}`,
      `İç başlık: ${String(c.title ?? '').replace(/^(Kanıtlı|Tutmuş|Deney)[^·]*·\s*\d+\s*·\s*/, '')}`,
      chunks.length ? `Marka bilgisi:\n${chunks.map((x: any) => `- ${String(x.content).slice(0, 450)}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    try {
      let j: any = null;
      let lastErr = '';
      for (let i = 0; i < 2 && !j; i++) {
        const r = await chat(SYS, i ? user + '\n\nÖNEMLİ: Yalnızca JSON döndür.' : user, { maxTokens: 12000 });
        await q(`INSERT INTO usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
          ws, r.provider, r.model, r.inputTokens, r.outputTokens, costUsd(r.inputTokens, r.outputTokens, r.isMock), r.requestId, r.isMock,
        ]).catch(() => {});
        j = parse(r.text);
        if (!j) lastErr = (r.truncated ? 'yanıt kesildi; ' : 'JSON okunamadı; ') + r.text.slice(-200);
      }
      if (!j) {
        await q(`UPDATE content_items SET seo = coalesce(seo,'{}'::jsonb) || jsonb_build_object('platforms_error', $2::text) WHERE id=$1`, [contentId, lastErr.slice(0, 400)]).catch(() => {});
        return null;
      }
      const out: PlatformSeo = {
        instagram: str(j.instagram, 2200), facebook: str(j.facebook, 5000), tiktok: str(j.tiktok, 2200), threads: str(j.threads, 490), x: str(j.x, 275),
        youtube: { title: str(j.youtube?.title, 100), description: str(j.youtube?.description, 4900), tags: (Array.isArray(j.youtube?.tags) ? j.youtube.tags : []).map((t: any) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 15) },
        pinterest: { title: str(j.pinterest?.title, 100), description: str(j.pinterest?.description, 800), alt: str(j.pinterest?.alt, 500) },
        keywords: (Array.isArray(j.keywords) ? j.keywords : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 10),
        generated_at: new Date().toISOString(),
      };
      // Kural ihlali (fiyat/ön ödeme/pencereye kancalı) varsa o metni kullanma
      const bad = /\d[\d.,]*\s*(TL|₺)|ön ?ödeme iste|kapora|honeycomb/i;
      for (const key of ['instagram', 'facebook', 'tiktok', 'threads', 'x'] as const) if (bad.test(out[key] ?? '')) delete out[key];
      if (out.youtube && bad.test(out.youtube.description + out.youtube.title)) delete out.youtube;
      if (out.pinterest && bad.test(out.pinterest.description + out.pinterest.title)) delete out.pinterest;
      await q(`UPDATE content_items SET seo = coalesce(seo,'{}'::jsonb) || jsonb_build_object('platforms', $2::jsonb, 'platforms_sig', $3::text) WHERE id=$1`, [contentId, JSON.stringify(out), sig]);
      return out;
    } catch (e: any) {
      console.error('[platformseo]', e?.message);
      await q(`UPDATE content_items SET seo = coalesce(seo,'{}'::jsonb) || jsonb_build_object('platforms_error', $2::text) WHERE id=$1`, [contentId, String(e?.message ?? e).slice(0, 400)]).catch(() => {});
      return null;
    }
  })();
  inflight.set(k, p);
  try {
    return await p;
  } finally {
    inflight.delete(k);
  }
}

/** Platform metni; üretilemezse paylaşım metnine düşer. */
export async function platformText(c: any, platform: 'instagram' | 'facebook' | 'tiktok' | 'threads' | 'x'): Promise<string> {
  const s = await ensurePlatformSeo(c.id).catch(() => null);
  return (s?.[platform] as string) || captionOf(c.body);
}
