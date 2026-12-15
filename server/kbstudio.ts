// Marka hafızasındaki çekim planı senaryolarını (KANCA A/B, Sarı kutu, GÖVDE…) içerik stüdyosuna takvim kartı olarak gönderir.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, notFound, idParam } from './http.js';
import { audit } from './settings.js';
import { zonedToUtc } from './time.js';
import { CAPTION_MARK } from './caption.js';

const TZ = 'Europe/Istanbul';
const FOOTER = `📦 81 ile kargo · Ön ödeme yok, perdeniz elinize ulaşınca kapıda ödersiniz\n📍 Gaziantep'te ücretsiz keşif ve montaj\nÖlçü ve sipariş için WhatsApp: 0530 028 89 03 · pliseperdegaziantep.com`;
const CTA = '"Kaybetmemek için kaydet, perde alacak birine gönder."';

export const isScenario = (t: string) => /KANCA\s*A\s*:/i.test(t);

function tags(t: string) {
  const s = t.toLowerCase();
  const out = ['#plisePerde'];
  if (/cam balkon|kanca|delme/.test(s)) out.push('#camBalkonPerdesi', '#delmedenPerde');
  if (/vida|pvc|pencere|pimapen/.test(s)) out.push('#pencerePerdesi');
  if (/kirac/.test(s)) out.push('#kiracı');
  out.push('#gaziantep');
  return [...new Set(out)].slice(0, 5).join(' ');
}

/** Senaryo bölümünü içerik stüdyosu biçimine çevirir (renkli görünüm ve A/B paylaşım kuralıyla uyumlu). */
export function toStudio(text: string) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  let title = '', proof = '', hookA = '', hookB = '', boxA = '', boxB = '', body = '', question = '', closing = '';
  const extra: string[] = [];
  for (const l of lines) {
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^={2,}\s*(.*)$/))) title = m[1].split('·').map((x) => x.trim()).filter((x) => x && !/^\d+$/.test(x) && !/^\d{4}-\d{2}-\d{2}$/.test(x)).join(' · ');
    else if ((m = l.match(/^Kaynak[^:]*:\s*(.*)$/i))) proof = m[1];
    else if ((m = l.match(/^KANCA\s*A\s*:\s*(.*)$/i))) hookA = m[1];
    else if ((m = l.match(/^KANCA\s*B\s*:\s*(.*)$/i))) hookB = m[1];
    else if ((m = l.match(/^Sar[ıi] kutu\s*A\s*:\s*(.*)$/i))) boxA = m[1];
    else if ((m = l.match(/^Sar[ıi] kutu\s*B\s*:\s*(.*)$/i))) boxB = m[1];
    else if ((m = l.match(/^(GÖVDE|KONUŞMA[^:]*)\s*:\s*(.*)$/i))) body = m[2];
    else if ((m = l.match(/^YORUM SORUSU\s*:\s*(.*)$/i))) question = m[1];
    else if ((m = l.match(/^KAPANIŞ\s*:\s*(.*)$/i))) closing = m[1];
    else extra.push(l);
  }
  if (!hookA) throw bad('Bu bölümde senaryo (KANCA A) yok.');
  if (!title) title = (hookA.match(/"([^"]+)"/)?.[1] ?? hookA).slice(0, 80);
  // GÖVDE'deki (çekim notu) "söz" çiftlerini adım adım akışa böl
  const steps = body ? body.split(/(?<=["”])\s+(?=\()/).map((s) => s.trim()).filter(Boolean) : [];
  const flow = [...steps, `(kapanış, kameraya) ${CTA}${closing ? ' ' + closing.replace(/\+.*$/, '').trim() : ''}`].join(' → ');
  const spokenA = hookA.match(/"([^"]+)"/)?.[1] ?? '';
  const caption = [spokenA, question, '', FOOTER, '', tags(`${title} ${body}`)].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n').trim();
  const script = [
    '🎬 ÇEKİM SENARYOSU (paylaşılmaz)',
    proof ? `KANIT: ${proof}` : '',
    `KANCA A: ${hookA}`,
    hookB ? `KANCA B: ${hookB}` : '',
    '',
    boxA ? `SARI KUTU A: ${boxA.toLocaleUpperCase('tr-TR')}` : '',
    boxB ? `SARI KUTU B: ${boxB.toLocaleUpperCase('tr-TR')}` : '',
    '',
    `KONUŞMA / AKIŞ: ${flow}`,
    question ? `SORU: ${question}` : '',
    ...extra,
    '',
    'EDİT (Skool): ilk 2 sn selam yok, el perdede; kanca başlığı en az 6 sn (beyaz yuvarlak kutu + siyah yazı, ortalı, başın üstünde) + riser/pop sesi; girişte yavaş yakınlaşma, sabit kliplerde punch-in; filtre + keskinlik 25-30; ses %400; boşluk ve "ııı" silinir; en geç 10 sn de bir açı değişimi; kelime kelime altyazı; 15-30 sn; 1080p 30fps HDR kapalı.',
  ].filter((x, i, a) => x !== '' || (a[i - 1] !== '' && i > 0)).join('\n');
  return { title: `${proof ? 'Kanıtlı' : 'İçerik'} · ${title}`.slice(0, 200), body: `${script}\n\n${CAPTION_MARK}\n\n${caption}` };
}

async function nextFreeSlot(ws: string, taken: Set<string>) {
  const rows = await q<any>(
    `SELECT to_char(scheduled_at AT TIME ZONE $2, 'YYYY-MM-DD') d FROM content_items WHERE workspace_id=$1 AND format='reels_script' AND ab_parent_id IS NULL AND scheduled_at > now() AND status <> 'published'`,
    [ws, TZ],
  );
  for (const r of rows) taken.add(r.d);
  for (let i = 1; i < 120; i++) {
    const d = new Date(Date.now() + i * 864e5).toLocaleDateString('sv-SE', { timeZone: TZ });
    if (!taken.has(d)) { taken.add(d); return d; }
  }
  throw bad('Takvimde boş gün bulunamadı.');
}

export async function registerKbStudio(app: FastifyInstance) {
  // Takvim kartından paylaşım açıklamasını (SEO metni) kaydet: senaryo korunur, onay durumu değişmez
  app.post('/api/ws/content/:id/caption', async (req) => {
    const ctx = await wsAuth(req, 'content.write');
    const id = idParam(req);
    const b = z.object({ caption: z.string().trim().min(1).max(2200) }).parse(req.body);
    const c = await one<any>(`SELECT id, body, status FROM content_items WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId]);
    if (!c) throw notFound();
    if (c.status === 'published') throw bad('Yayımlanmış içeriğin açıklaması değiştirilemez.');
    const withCap = (body: string) => {
      const s = String(body ?? '');
      const i = s.indexOf(CAPTION_MARK);
      return `${(i >= 0 ? s.slice(0, i) : s).trimEnd()}\n\n${CAPTION_MARK}\n\n${b.caption}`;
    };
    await q(`UPDATE content_items SET body=$2, seo = coalesce(seo,'{}'::jsonb) - 'platforms' - 'platforms_sig', updated_at=now() WHERE id=$1`, [id, withCap(c.body)]);
    await q(`UPDATE ig_publish_jobs SET caption=$2, updated_at=now() WHERE content_item_id=$1 AND status='queued'`, [id, b.caption]);
    // B kancası da aynı açıklamayı kullanır
    for (const ch of await q<any>(`SELECT id, body FROM content_items WHERE ab_parent_id=$1 AND status <> 'published'`, [id])) {
      await q(`UPDATE content_items SET body=$2, seo = coalesce(seo,'{}'::jsonb) - 'platforms' - 'platforms_sig' WHERE id=$1`, [ch.id, withCap(ch.body)]);
      await q(`UPDATE ig_publish_jobs SET caption=$2 WHERE content_item_id=$1 AND status='queued'`, [ch.id, b.caption]);
    }
    // Platform SEO metinlerini (Instagram, YouTube, TikTok…) yeni açıklamaya göre arka planda yeniden yaz
    import('./platformseo.js').then((m) => m.ensurePlatformSeo(id, true)).catch(() => {});
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'content.caption', targetId: id });
    return { ok: true };
  });

  // Bölümleri stüdyoya gönder: her senaryo boş ilk güne 19:00'a (ya da verilen saate) onaylı kart olarak düşer
  app.post('/api/ws/knowledge/:id/to-studio', async (req) => {
    const ctx = await wsAuth(req, 'content.approve');
    const id = idParam(req);
    const b = z.object({ chunk_ids: z.array(z.coerce.string()).min(1).max(40), local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional() }).parse(req.body);
    const src = await one<any>(`SELECT id FROM knowledge_sources WHERE id=$1 AND workspace_id=$2`, [id, ctx.workspaceId]);
    if (!src) throw notFound();
    const chunks = await q<any>(`SELECT id, idx, content FROM knowledge_chunks WHERE source_id=$1 AND workspace_id=$2 AND id::text = ANY($3::text[]) ORDER BY idx`, [id, ctx.workspaceId, b.chunk_ids]);
    const taken = new Set<string>();
    const out: any[] = [];
    for (const c of chunks) {
      if (!isScenario(c.content)) continue;
      const ref = `kb:${c.id}`;
      const ex = await one<any>(`SELECT id, scheduled_at FROM content_items WHERE workspace_id=$1 AND source_ref=$2`, [ctx.workspaceId, ref]);
      if (ex) { out.push({ chunk_id: c.id, id: ex.id, scheduled_at: ex.scheduled_at, existed: true }); continue; }
      const s = toStudio(c.content);
      const local = b.local && chunks.length === 1 ? b.local : `${await nextFreeSlot(ctx.workspaceId, taken)}T19:00`;
      const at = zonedToUtc(local, TZ);
      const r = await one<any>(
        `INSERT INTO content_items(workspace_id,title,format,channel,status,body,scheduled_at,created_by,auto_publish,source_ref) VALUES ($1,$2,'reels_script','instagram','approved',$3,$4,$5,true,$6) RETURNING id, scheduled_at`,
        [ctx.workspaceId, s.title, s.body, at, ctx.userId, ref],
      );
      out.push({ chunk_id: c.id, id: r.id, scheduled_at: r.scheduled_at });
    }
    if (!out.length) throw bad('Seçilen bölümlerde gönderilecek senaryo yok.');
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'knowledge.to_studio', targetId: id, meta: { count: out.filter((o) => !o.existed).length } });
    return { items: out };
  });
}

/** Bilgi kaynağı sayfası için: hangi bölümler stüdyoya gönderilmiş */
export async function sentMap(ws: string, chunkIds: string[]) {
  if (!chunkIds.length) return {};
  const rows = await q<any>(`SELECT id, source_ref, scheduled_at, status FROM content_items WHERE workspace_id=$1 AND source_ref = ANY($2::text[])`, [ws, chunkIds.map((c) => `kb:${c}`)]);
  return Object.fromEntries(rows.map((r) => [r.source_ref.slice(3), { id: r.id, scheduled_at: r.scheduled_at, status: r.status }]));
}
