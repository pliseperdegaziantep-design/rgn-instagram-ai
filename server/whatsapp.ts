// WhatsApp Business Platform (Cloud API) entegrasyonu.
// Bağlantı yolları: (1) Meta Embedded Signup "birlikte kullanım" (WhatsApp Business uygulamasındaki numara telefonda da kalır),
// (2) Meta Cloud API elle (Phone Number ID + kalıcı erişim anahtarı), (3) 360dialog API anahtarı (BSP; birlikte kullanımı onlar kurar).
// Gelen mesaj → Ortak gelen kutusu → satış asistanı otomatik yanıt (riskli mesaj/insana devir → onay). İşletme telefondan yazarsa bot o sohbette susar.
//
// YALNIZ OKU / ÖĞREN KİPİ (Ferhat'ın kesin kararı, 15.12.2026): RGN AI / Plisa WhatsApp'ta müşteriye ASLA yazmaz.
// Varsayılan AÇIK; kapatmak için hem WA_ALLOW_SEND=1 ortam değişkeni hem de bağlantı ayarında learn_only=false gerekir (arayüzde böyle bir düğme yok).
// Bu kipte: otomatik yanıt yok, okundu bilgisi yok, taslak/onay kuyruğu yok, gelen kutusundan gönderim yok.
// Gelen mesajlar, işletmenin telefondan verdiği cevaplar (smb_message_echoes) ve geçmiş (history) yalnız öğrenmek için saklanır:
// ham numara/profil adı yerine anahtarlı özet (waHash), metinler KVKK ayıklayıcısından (redactWaText) geçer, 12 ay sonra silinir.
import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one, tx } from './db.js';
import { config } from './config.js';
import { wsAuth, bad, notFound, HttpError, encrypt, decrypt } from './http.js';
import { audit } from './settings.js';
import { enqueue, registerJob, NonRetryableError } from './jobs.js';
import { metaConfig } from './meta/graph.js';
import { botReply, monthlyBudgetOk } from './salesbot.js';
import { normalizePhone } from './modules.js';
import { emit } from './automations.js';
import { redactWaText, waHash } from './waprivacy.js';

const D360 = process.env.D360_BASE ?? 'https://waba-v2.360dialog.io';
const AUTO_ON = () => process.env.WA_AUTO_REPLY !== '0';
const HOURLY_CAP = 60;
const PER_CONV_DAILY_CAP = 30;
const PAUSE_AFTER_HUMAN_H = 3;
const RISKY = /şikayet|şikâyet|iade|bozuk|kırık|kırıl|hasar|yırt|kötü|rezalet|berbat|dolandır|sahtekar|mağdur|parayı|param |geri öde|avukat|tüketici hakem|gelmedi|geç geldi|yanlış geldi|eksik geldi|memnun değil|cevap vermiyor|ulaşamıyorum|kandır/i;
const HUMAN_ASK = /(usta|yetkili|insan|gerçek kişi|sizi aray|beni ara|telefonla|sesli)/i;

/** Bu bağlantı yalnız okuma/öğrenme kipinde mi? (Varsayılan: evet. Müşteriye gönderim yolu bu kipte kapalıdır.) */
export function isLearnOnly(conn: { config?: any } | null | undefined) {
  if (process.env.WA_ALLOW_SEND !== '1') return true;
  return conn?.config?.learn_only !== false;
}
export const LEARN_ONLY_NOTE = 'Bu WhatsApp hattı yalnız okuma/öğrenme kipinde: RGN AI müşteriye WhatsApp\'tan mesaj göndermez. Cevabı telefondaki WhatsApp Business uygulamasından yazın; RGN AI o cevaptan öğrenir.';
const RETENTION = '12 months';

export const WA_NEEDS =
  'Mevcut numara (WhatsApp Business uygulamasında kalır) için: Meta Embedded Signup "birlikte kullanım" veya 360dialog. Ayrı numara için Meta Cloud API: Phone Number ID + kalıcı erişim anahtarı. Bağlantı ayrıntıları Entegrasyonlar kartında.';

type Creds = { mode: 'meta' | '360dialog'; phone_number_id?: string; waba_id?: string; token?: string; api_key?: string; display_phone?: string; coexist?: boolean; hook_secret?: string };

class WaError extends Error {
  constructor(message: string, public status = 0, public code?: number) {
    super(message);
  }
  get auth() {
    return this.status === 401 || this.code === 190;
  }
}

async function http(url: string, init: RequestInit, timeoutMs = 25000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    const data: any = await r.json().catch(() => ({}));
    if (!r.ok || data?.error) {
      const e = data?.error ?? {};
      throw new WaError(String(e.error_user_msg ?? e.message ?? data?.meta?.developer_message ?? `WhatsApp API hatası (${r.status})`).slice(0, 300), r.status, e.code);
    }
    return data;
  } catch (e: any) {
    if (e instanceof WaError) throw e;
    throw new WaError(e?.name === 'AbortError' ? 'WhatsApp API zaman aşımı' : 'WhatsApp API erişilemedi');
  } finally {
    clearTimeout(t);
  }
}
const graph = (path: string) => `${metaConfig.graphBase}/${metaConfig.version}${path}`;

async function waPost(c: Creds, payload: any) {
  // Son savunma hattı: yalnız oku kipinde hiçbir mesaj/okundu bilgisi Meta'ya gönderilmez
  if (process.env.WA_ALLOW_SEND !== '1') throw new WaError('WhatsApp yalnız okuma kipinde; gönderim kapalı.', 403);
  if (c.mode === '360dialog') return http(`${D360}/messages`, { method: 'POST', headers: { 'D360-API-KEY': c.api_key!, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  return http(graph(`/${c.phone_number_id}/messages`), { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
}
async function sendText(c: Creds, to: string, text: string) {
  const r = await waPost(c, { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: text.slice(0, 4000), preview_url: true } });
  return String(r?.messages?.[0]?.id ?? '');
}
async function markRead(c: Creds, messageId: string) {
  await waPost(c, { messaging_product: 'whatsapp', status: 'read', message_id: messageId }).catch(() => {});
}
const credsOf = (conn: any): Creds => JSON.parse(decrypt(conn.token_enc));

// ---------------- Gelen webhook ----------------
function textOf(m: any): string | null {
  switch (m.type) {
    case 'text': return m.text?.body ?? '';
    case 'image': return m.image?.caption ? `[Fotoğraf] ${m.image.caption}` : '[Fotoğraf gönderdi]';
    case 'video': return m.video?.caption ? `[Video] ${m.video.caption}` : '[Video gönderdi]';
    case 'audio': return '[Sesli mesaj gönderdi]';
    case 'document': return `[Belge: ${m.document?.filename ?? 'dosya'}]`;
    case 'sticker': return '[Çıkartma]';
    case 'location': return `[Konum: ${m.location?.name ?? ''} ${m.location?.address ?? ''} (${m.location?.latitude},${m.location?.longitude})]`.replace(/\s+/g, ' ');
    case 'contacts': return '[Kişi kartı gönderdi]';
    case 'button': return m.button?.text ?? '[Buton]';
    case 'interactive': return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '[Seçim]';
    case 'reaction': return null; // tepki: yanıt tetiklemez
    case 'media_placeholder': return '[Medya]'; // geçmiş eşitlemede medya içeriği gelmez
    case 'unsupported': return null;
    default: return '[Desteklenmeyen mesaj türü]';
  }
}

async function upsertConversation(conn: any, waId: string, name: string | null) {
  const phone = normalizePhone('+' + waId.replace(/\D/g, ''));
  return tx(async (c) => {
    let conv = (await c.query(`SELECT id, contact_id, status FROM conversations WHERE workspace_id=$1 AND channel='whatsapp' AND external_thread_id=$2`, [conn.workspace_id, `wa:${waId}`])).rows[0];
    let created = false;
    if (!conv) {
      let contact = phone ? (await c.query(`SELECT id FROM contacts WHERE workspace_id=$1 AND phone=$2 ORDER BY created_at LIMIT 1`, [conn.workspace_id, phone])).rows[0] : null;
      if (!contact) contact = (await c.query(`INSERT INTO contacts(workspace_id,name,phone,source) VALUES ($1,$2,$3,'whatsapp') RETURNING id`, [conn.workspace_id, (name || phone || waId).slice(0, 120), phone])).rows[0];
      conv = (
        await c.query(
          `INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id,last_message_at,tags) VALUES ($1,$2,'whatsapp',$3,$4,$5,now(),$6) RETURNING id, contact_id`,
          [conn.workspace_id, conn.id, contact.id, `WhatsApp · ${name || phone || waId}`.slice(0, 80), `wa:${waId}`, ['whatsapp']],
        )
      ).rows[0];
      created = true;
    }
    return { id: conv.id as string, contactId: conv.contact_id as string, created, phone };
  });
}

// ---------------- Yalnız oku: takma adlı kayıt ----------------
const digitsOf = (v: any) => String(v ?? '').replace(/\D/g, '');
async function learnConversation(conn: any, customerWaId: string) {
  const h = waHash(customerWaId);
  const ext = `wah:${h}`;
  const short = h.slice(0, 6);
  return tx(async (c) => {
    // Geçmiş parçaları eşzamanlı gelebilir: aynı kişi için tek sohbet açılsın
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${conn.workspace_id}:${ext}`]);
    const conv = (await c.query(`SELECT id FROM conversations WHERE workspace_id=$1 AND channel='whatsapp' AND external_thread_id=$2`, [conn.workspace_id, ext])).rows[0];
    if (conv) return conv.id as string;
    // Ad/numara yok: kişi kaydı yalnız takma adla tutulur (gelen kutusu modeli kişi ister)
    const contact = (await c.query(`INSERT INTO contacts(workspace_id,name,phone,source,tags) VALUES ($1,$2,NULL,'whatsapp',$3) RETURNING id`, [conn.workspace_id, `WhatsApp kişi ${short}`, ['wa_okuma']])).rows[0];
    // Kapalı + okunmuş: gelen kutusunu ve "yanıtsız sohbet" otomasyonlarını doldurmaz (cevap telefondan verilir)
    const r = await c.query(
      `INSERT INTO conversations(workspace_id,connection_id,channel,contact_id,subject,external_thread_id,status,is_unread,last_message_at,tags)
       VALUES ($1,$2,'whatsapp',$3,$4,$5,'closed',false,now(),$6) RETURNING id`,
      [conn.workspace_id, conn.id, contact.id, `WhatsApp · kişi ${short}`, ext, ['whatsapp', 'wa_okuma']],
    );
    return r.rows[0].id as string;
  });
}

type LearnSource = 'live' | 'echo' | 'history';
/** Tek mesajı takma adlı ve ayıklanmış olarak saklar; aynı mesaj (wamid) ikinci kez gelirse yazmaz. */
async function learnStore(conn: any, customerWaId: string, m: any, direction: 'in' | 'out', source: LearnSource) {
  if (!m?.id || !digitsOf(customerWaId)) return false;
  const raw = textOf(m);
  if (raw === null) return false;
  const body = redactWaText(raw).text || '[Mesaj]';
  const convId = await learnConversation(conn, customerWaId);
  const ts = Number(m.timestamp) || Date.now() / 1000;
  const meta = direction === 'out' ? { type: m.type, source, via: 'business_app' } : { type: m.type, source };
  const ins = await one<any>(
    `INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,provider_message_id,external_ref,meta,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$6,$7,to_timestamp($8)) ON CONFLICT DO NOTHING RETURNING id`,
    [conn.workspace_id, convId, direction, body.slice(0, 5000), direction === 'out' ? 'sent' : null, String(m.id), JSON.stringify(meta), ts],
  );
  if (!ins) return false;
  await q(
    `UPDATE conversations SET last_message_at=GREATEST(last_message_at, to_timestamp($2)), ${direction === 'in' ? 'last_inbound_at=GREATEST(coalesce(last_inbound_at, to_timestamp($2)), to_timestamp($2))' : 'first_response_at=coalesce(first_response_at, to_timestamp($2))'} WHERE id=$1`,
    [convId, ts],
  );
  return true;
}
async function scheduleLearn(ws: string) {
  await enqueue('wa_learn', { workspaceId: ws }, { workspaceId: ws, key: `walearn:${ws}:${Math.floor(Date.now() / 600000)}`, maxAttempts: 2, delaySec: 60 }).catch(() => {});
}

async function handleInbound(conn: any, c: Creds, value: any) {
  if (isLearnOnly(conn)) {
    // Yalnız oku: profil adı okunmaz, okundu bilgisi gönderilmez, bildirim/otomasyon/otomatik yanıt yok
    let n = 0;
    for (const m of value.messages ?? []) if (m?.from && (await learnStore(conn, String(m.from), m, 'in', 'live'))) n++;
    if (n) await scheduleLearn(conn.workspace_id);
    return;
  }
  const names = new Map<string, string>((value.contacts ?? []).map((x: any) => [String(x.wa_id), x.profile?.name ?? null]));
  for (const m of value.messages ?? []) {
    if (!m?.id || !m.from) continue;
    const text = textOf(m);
    if (text === null) continue;
    const conv = await upsertConversation(conn, String(m.from), names.get(String(m.from)) ?? null);
    const ins = await one<any>(
      `INSERT INTO messages(workspace_id,conversation_id,direction,body,provider_message_id,external_ref,meta,created_at) VALUES ($1,$2,'in',$3,$4,$4,$5, to_timestamp($6)) ON CONFLICT DO NOTHING RETURNING id`,
      [conn.workspace_id, conv.id, text.slice(0, 5000), m.id, JSON.stringify({ type: m.type, wa_id: m.from, media_id: m[m.type]?.id ?? null }), Number(m.timestamp) || Date.now() / 1000],
    );
    if (!ins) continue; // aynı mesaj ikinci kez geldi
    await q(`UPDATE conversations SET last_inbound_at=now(), last_message_at=now(), is_unread=true, status=CASE WHEN status='closed' THEN 'open' ELSE status END WHERE id=$1`, [conv.id]);
    if (conv.created) {
      await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'inbox','Yeni WhatsApp sohbeti',$2,$3,$4) ON CONFLICT DO NOTHING`, [
        conn.workspace_id, `${names.get(String(m.from)) ?? conv.phone}: ${text.slice(0, 120)}`, `/gelen/${conv.id}`, `wanew:${conv.id}`,
      ]);
      await emit(conn.workspace_id, 'lead.created', `lead:${conv.id}`, { contact_id: conv.contactId, contact_name: names.get(String(m.from)) ?? conv.phone, conversation_id: conv.id, channel: 'whatsapp', category: null, city: null, utm: {}, message: text.slice(0, 500) }).catch(() => {});
    }
    await markRead(c, m.id);
    if (AUTO_ON() && conn.config?.auto_reply !== false)
      await enqueue('wa_auto_reply', { conversationId: conv.id, messageId: ins.id }, { workspaceId: conn.workspace_id, key: `waauto:${ins.id}`, maxAttempts: 4, delaySec: 6 });
  }
}

/** İşletme WhatsApp Business uygulamasından (telefondan) yazdı: gelen kutusuna işle, bot bu sohbette bir süre sussun */
async function handleEchoes(conn: any, value: any) {
  if (isLearnOnly(conn)) {
    // İşletmenin telefondan verdiği gerçek cevap: öğrenmenin asıl kaynağı
    let n = 0;
    for (const m of value.message_echoes ?? []) if (m?.to && (await learnStore(conn, String(m.to), m, 'out', 'echo'))) n++;
    if (n) await scheduleLearn(conn.workspace_id);
    return;
  }
  for (const m of value.message_echoes ?? []) {
    if (!m?.id || !m.to) continue;
    const text = textOf(m) ?? '[Mesaj]';
    const conv = await upsertConversation(conn, String(m.to), null);
    const ins = await one<any>(
      `INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,provider_message_id,external_ref,meta,created_at) VALUES ($1,$2,'out',$3,'sent',$4,$4,$5,to_timestamp($6)) ON CONFLICT DO NOTHING RETURNING id`,
      [conn.workspace_id, conv.id, text.slice(0, 5000), m.id, JSON.stringify({ via: 'business_app' }), Number(m.timestamp) || Date.now() / 1000],
    );
    if (!ins) continue;
    await q(`UPDATE conversations SET first_response_at=coalesce(first_response_at, now()), last_message_at=now(), bot_paused_until=now() + interval '${PAUSE_AFTER_HUMAN_H} hours' WHERE id=$1`, [conv.id]);
  }
}

/** Coexistence geçmiş eşitlemesi: parça parça gelen eski sohbetler (son 6 aya kadar). Hata 2593109 = işletme geçmiş paylaşımını kapattı. */
async function handleHistory(conn: any, value: any) {
  const biz = digitsOf(value.metadata?.display_phone_number);
  let n = 0;
  for (const h of value.history ?? []) {
    if (h?.errors?.length) {
      const off = h.errors.some((e: any) => Number(e?.code) === 2593109);
      await q(`UPDATE connections SET config = config || $2::jsonb WHERE id=$1`, [conn.id, JSON.stringify({ history_status: off ? 'off' : 'error', history_error: String(h.errors[0]?.title ?? h.errors[0]?.message ?? '').slice(0, 200) })]);
      await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'token',$2,$3,'/entegrasyonlar',$4) ON CONFLICT DO NOTHING`, [
        conn.workspace_id,
        off ? 'WhatsApp geçmişi paylaşılmadı' : 'WhatsApp geçmişi alınamadı',
        off ? 'Bağlanırken telefonda "sohbet geçmişini paylaş" kapalı seçilmiş. Yeni mesajlardan öğrenmeye devam ediliyor; geçmiş için bağlantıyı yeniden kurup paylaşımı onaylayın.' : 'Meta geçmiş eşitlemesinde hata bildirdi. Yeni mesajlardan öğrenmeye devam ediliyor.',
        `wahist:${conn.id}:${off ? 'off' : 'err'}`,
      ]);
      continue;
    }
    for (const t of h?.threads ?? []) {
      const cust = String(t?.id ?? '');
      for (const m of t?.messages ?? []) {
        const from = digitsOf(m?.from);
        const out = biz ? from === biz : from !== digitsOf(cust);
        if (await learnStore(conn, cust, m, out ? 'out' : 'in', 'history')) n++;
      }
    }
    const progress = Number(h?.metadata?.progress);
    if (Number.isFinite(progress)) await q(`UPDATE connections SET config = config || $2::jsonb WHERE id=$1`, [conn.id, JSON.stringify({ history_status: progress >= 100 ? 'done' : 'running', history_progress: progress })]);
  }
  if (n) await scheduleLearn(conn.workspace_id);
  return n;
}

async function handleStatuses(value: any) {
  for (const s of value.statuses ?? []) {
    if (!s?.id || !['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
    await q(`UPDATE messages SET delivery_status=$2, meta = meta || $3::jsonb WHERE provider_message_id=$1 AND direction='out' AND coalesce(delivery_status,'') <> 'read'`, [
      s.id, s.status, JSON.stringify(s.errors?.length ? { wa_error: String(s.errors[0].title ?? s.errors[0].message ?? '').slice(0, 200) } : {}),
    ]);
  }
}

async function processPayload(body: any, onlyConn?: any) {
  let handled = 0;
  for (const entry of body?.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const v = ch.value ?? {};
      const pnid = String(v.metadata?.phone_number_id ?? '');
      const conns = onlyConn ? [onlyConn] : await q<any>(`SELECT * FROM connections WHERE provider='whatsapp' AND status='connected' AND external_account_id=$1`, [pnid]);
      for (const conn of conns) {
        const c = credsOf(conn);
        if (ch.field === 'messages') {
          await handleInbound(conn, c, v);
          await handleStatuses(v);
        } else if (ch.field === 'smb_message_echoes') await handleEchoes(conn, v);
        else if (ch.field === 'history') await handleHistory(conn, v);
        // smb_app_state_sync: telefondaki rehber (ad + numara) gelir — KVKK gereği HİÇBİR alanı saklanmaz, okunmaz
        else if (ch.field === 'smb_app_state_sync') { /* bilinçli olarak yok sayılır */ }
        handled++;
      }
    }
  }
  return { handled };
}
/** Meta webhook'u (object = whatsapp_business_account); imza instagram.ts'te doğrulanır */
export async function handleWhatsAppWebhook(body: any) {
  return processPayload(body);
}

// ---------------- Otomatik yanıt ----------------
async function widgetFor(ws: string) {
  const w = await one<any>(`SELECT * FROM chat_widgets WHERE workspace_id=$1`, [ws]);
  return { ...(w ?? { bot_name: 'Satış asistanı', pricing_base: null }), workspace_id: ws, whatsapp: null };
}
async function hold(ws: string, convId: string, why: string, text: string) {
  await q(`UPDATE conversations SET needs_human=true WHERE id=$1`, [convId]);
  await q(`INSERT INTO notifications(workspace_id,kind,title,body,link,dedupe_key) VALUES ($1,'inbox','WhatsApp mesajı size devredildi',$2,$3,$4) ON CONFLICT DO NOTHING`, [
    ws, `${why}: "${text.slice(0, 100)}"`, `/gelen/${convId}`, `wahold:${convId}:${new Date().toISOString().slice(0, 13)}`,
  ]);
}

class NotYet extends Error {}
registerJob('wa_auto_reply', async (p: { conversationId: string; messageId: string }) => {
  if (!AUTO_ON()) return;
  const conv = await one<any>(`SELECT v.*, c.status conn_status, c.token_enc, c.config conn_config FROM conversations v JOIN connections c ON c.id=v.connection_id WHERE v.id=$1`, [p.conversationId]);
  if (!conv || conv.conn_status !== 'connected' || conv.conn_config?.auto_reply === false) return;
  if (isLearnOnly({ config: conv.conn_config })) return; // yalnız oku: kuyrukta kalmış eski iş de gönderemez
  if (conv.needs_human) return;
  if (conv.bot_paused_until && new Date(conv.bot_paused_until) > new Date()) return;
  const ws = conv.workspace_id;
  const msgs = await q<any>(`SELECT id, direction, body, delivery_status, created_at FROM messages WHERE conversation_id=$1 AND direction<>'note' AND coalesce(delivery_status,'')<>'draft' ORDER BY created_at DESC, id DESC LIMIT 30`, [p.conversationId]);
  if (!msgs.length || msgs[0].direction !== 'in') return; // son söz zaten bizde
  if (msgs[0].id !== p.messageId) return; // daha yeni mesaj var; onun işi yanıtlayacak (art arda mesajlar tek yanıtla)
  // 24 saat penceresi (gelen mesaj az önce geldi, yine de denetle)
  if (Date.now() - new Date(msgs[0].created_at).getTime() > 23 * 3600 * 1000) return;
  const pending: string[] = [];
  let i = 0;
  for (; i < msgs.length && msgs[i].direction === 'in'; i++) pending.unshift(msgs[i].body);
  const userText = pending.slice(-6).join('\n');
  if (RISKY.test(userText)) return hold(ws, p.conversationId, 'Şikâyet/iade olabilir, otomatik yanıt verilmedi', userText);
  const hour = await one<any>(`SELECT count(*)::int n FROM messages m JOIN conversations v ON v.id=m.conversation_id WHERE m.workspace_id=$1 AND v.channel='whatsapp' AND m.direction='out' AND m.meta->>'via'='bot' AND m.created_at > now() - interval '1 hour'`, [ws]);
  if (hour.n >= HOURLY_CAP) {
    await enqueue('wa_auto_reply', p, { workspaceId: ws, key: `waauto:${p.messageId}:cap:${Math.floor(Date.now() / 600000)}`, delaySec: 300 });
    return;
  }
  const today = await one<any>(`SELECT count(*)::int n FROM messages WHERE conversation_id=$1 AND direction='out' AND meta->>'via'='bot' AND created_at > now() - interval '1 day'`, [p.conversationId]);
  if (today.n >= PER_CONV_DAILY_CAP) return hold(ws, p.conversationId, 'Günlük otomatik yanıt sınırı doldu', userText);
  if (!(await monthlyBudgetOk(ws))) return hold(ws, p.conversationId, 'Aylık yapay zekâ bütçesi doldu', userText);
  const history = msgs.slice(i, i + 12).reverse().map((m) => ({ role: m.direction === 'in' ? 'user' : 'assistant', text: m.body }));
  let out;
  try {
    out = await botReply(await widgetFor(ws), { messages: history }, userText, 'whatsapp');
  } catch (e: any) {
    console.error('[whatsapp] bot hatası', e?.message ?? e);
    throw new NotYet('bot');
  }
  let reply = String(out.reply ?? '').trim();
  reply = reply.replace(/Dilerseniz iletişim bilgilerinizi bırakın, sizi arayalım\.?/, 'Dilerseniz ustamız bu numaradan sizi arasın.').replace(/WhatsApp[’']?tan (ustamıza da )?yazabilirsiniz\.?/gi, '').trim();
  if (!reply) return hold(ws, p.conversationId, 'Yanıt üretilemedi', userText);
  // Göndermeden hemen önce: bu arada yeni mesaj geldiyse ya da insan yanıtladıysa vazgeç
  const latest = await one<any>(`SELECT id, direction FROM messages WHERE conversation_id=$1 AND direction<>'note' AND coalesce(delivery_status,'')<>'draft' ORDER BY created_at DESC, id DESC LIMIT 1`, [p.conversationId]);
  if (latest?.id !== p.messageId) return;
  const wa = String(conv.external_thread_id).replace(/^wa:/, '');
  const c = credsOf({ token_enc: conv.token_enc });
  const ins = await one<any>(`INSERT INTO messages(workspace_id,conversation_id,direction,body,delivery_status,idempotency_key,meta) VALUES ($1,$2,'out',$3,'queued',$4,$5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`, [
    ws, p.conversationId, reply, `waauto:${p.messageId}`, JSON.stringify({ via: 'bot' }),
  ]);
  if (!ins) return;
  try {
    const id = await sendText(c, wa, reply);
    await q(`UPDATE messages SET delivery_status='sent', provider_message_id=$2 WHERE id=$1`, [ins.id, id || null]);
    await q(`UPDATE conversations SET first_response_at=coalesce(first_response_at, now()), last_message_at=now() WHERE id=$1`, [p.conversationId]);
    await audit({ workspaceId: ws, action: 'message.auto_sent', targetId: p.conversationId, meta: { channel: 'whatsapp' } });
  } catch (e: any) {
    await q(`UPDATE messages SET delivery_status='failed', meta = meta || $2::jsonb WHERE id=$1`, [ins.id, JSON.stringify({ error: String(e?.message ?? e).slice(0, 200) })]);
    if (e instanceof WaError && e.auth) await q(`UPDATE connections SET status='expired', last_error=$2 WHERE id=$1`, [conv.connection_id, `WhatsApp: ${e.message}`]);
    return hold(ws, p.conversationId, `Gönderilemedi (${String(e?.message ?? e).slice(0, 100)})`, userText);
  }
  if (out.handoff || HUMAN_ASK.test(userText)) await hold(ws, p.conversationId, 'Müşteri ustayla/yetkiliyle görüşmek istiyor', userText);
});

/** Gelen kutusundan elle gönderim (yalnızca son müşteri mesajından sonraki 24 saat içinde serbest metin) */
export async function sendWhatsAppReply(conversationId: string, ws: string, text: string) {
  const conv = await one<any>(`SELECT v.external_thread_id, v.last_inbound_at, c.status, c.token_enc, c.config FROM conversations v JOIN connections c ON c.id=v.connection_id WHERE v.id=$1 AND v.workspace_id=$2 AND v.channel='whatsapp'`, [conversationId, ws]);
  if (!conv) throw notFound();
  if (isLearnOnly(conv) || String(conv.external_thread_id).startsWith('wah:')) throw bad(LEARN_ONLY_NOTE);
  if (conv.status !== 'connected') throw bad('WhatsApp bağlantısı yok veya süresi dolmuş.');
  if (!conv.last_inbound_at || Date.now() - new Date(conv.last_inbound_at).getTime() > 24 * 3600 * 1000)
    throw bad('Müşterinin son mesajının üzerinden 24 saat geçti; WhatsApp kuralı gereği serbest mesaj gönderilemez. Müşteriyi arayın veya telefondaki WhatsApp\'tan yazın.');
  try {
    const id = await sendText(credsOf(conv), String(conv.external_thread_id).replace(/^wa:/, ''), text);
    // İnsan yanıtladı: bot bu sohbette bir süre sussun
    await q(`UPDATE conversations SET bot_paused_until=now() + interval '${PAUSE_AFTER_HUMAN_H} hours' WHERE id=$1`, [conversationId]);
    return { id };
  } catch (e: any) {
    throw new HttpError(e instanceof WaError && e.status >= 400 && e.status < 500 ? 400 : 502, `WhatsApp kabul etmedi: ${String(e?.message ?? e).slice(0, 200)}`, 'WA_REJECTED');
  }
}

// ---------------- Bağlantı kurulumu ----------------
async function saveConnection(ws: string, userId: string, c: Creds, display: string) {
  const hookKey = crypto.randomBytes(18).toString('base64url');
  const ext = c.phone_number_id ?? `d360:${(c.api_key ?? '').slice(-8)}`;
  const conn = await one<any>(
    `INSERT INTO connections(workspace_id,provider,status,display_name,external_account_id,token_enc,public_key,config) VALUES ($1,'whatsapp','connected',$2,$3,$4,$5,'{"auto_reply":false,"learn_only":true}')
     ON CONFLICT (workspace_id,provider,external_account_id) DO UPDATE SET status='connected', token_enc=EXCLUDED.token_enc, config = connections.config || '{"auto_reply":false,"learn_only":true}'::jsonb, display_name=EXCLUDED.display_name, last_error=NULL, updated_at=now()
     RETURNING id, public_key`,
    [ws, `WhatsApp ${display}`.slice(0, 120), ext, encrypt(JSON.stringify(c)), hookKey],
  );
  await audit({ workspaceId: ws, userId, action: 'whatsapp.connect', meta: { mode: c.mode, coexist: !!c.coexist } });
  return conn;
}

async function metaPhoneInfo(c: Creds) {
  const r = await http(graph(`/${c.phone_number_id}?fields=display_phone_number,verified_name`), { headers: { authorization: `Bearer ${c.token}` } });
  return { display: `${r.display_phone_number ?? ''} ${r.verified_name ? '· ' + r.verified_name : ''}`.trim() };
}
async function subscribeWaba(c: Creds) {
  if (!c.waba_id) return;
  await http(graph(`/${c.waba_id}/subscribed_apps`), { method: 'POST', headers: { authorization: `Bearer ${c.token}` } });
}

export async function registerWhatsApp(app: FastifyInstance) {
  const esConfigId = process.env.WA_ES_CONFIG_ID ?? '';

  app.get('/api/ws/whatsapp/setup', async (req) => {
    await wsAuth(req, 'integrations.manage');
    return {
      embedded: !!(esConfigId && metaConfig.appId && metaConfig.appSecret),
      webhook_url: `${config.appUrl}/api/webhooks/meta`,
      verify_token_set: !!metaConfig.verifyToken,
      signup_url: `${config.appUrl}/wa-signup`,
      learn_only: process.env.WA_ALLOW_SEND !== '1',
      webhook_fields: ['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync'],
    };
  });

  // (1) Embedded Signup sonucu: kod → işletme erişim anahtarı → WABA aboneliği → (birlikte kullanımda) kişi ve geçmiş eşitleme
  app.post('/api/ws/whatsapp/embedded', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const b = z.object({ code: z.string().min(10).max(2000), waba_id: z.string().regex(/^\d{5,25}$/).optional(), phone_number_id: z.string().regex(/^\d{5,25}$/).optional(), coexist: z.boolean().default(true) }).parse(req.body);
    if (!esConfigId) throw bad('Embedded Signup yapılandırılmamış (WA_ES_CONFIG_ID).');
    const tok = await http(graph(`/oauth/access_token?client_id=${encodeURIComponent(metaConfig.appId)}&client_secret=${encodeURIComponent(metaConfig.appSecret)}&code=${encodeURIComponent(b.code)}`), { method: 'GET' }).catch((e) => {
      throw bad(`Meta kodu doğrulanamadı: ${e.message}`);
    });
    const c: Creds = { mode: 'meta', token: tok.access_token, waba_id: b.waba_id, phone_number_id: b.phone_number_id, coexist: b.coexist };
    if (!c.phone_number_id && c.waba_id) {
      const ph = await http(graph(`/${c.waba_id}/phone_numbers?fields=id,display_phone_number`), { headers: { authorization: `Bearer ${c.token}` } });
      c.phone_number_id = ph?.data?.[0]?.id;
    }
    if (!c.phone_number_id) throw bad('Telefon numarası kimliği alınamadı; bağlantıyı yeniden deneyin.');
    await subscribeWaba(c).catch((e) => console.error('[whatsapp] subscribed_apps', e.message));
    const info = await metaPhoneInfo(c);
    const conn = await saveConnection(ctx.workspaceId, ctx.userId, c, info.display);
    if (c.coexist) {
      // Meta: onboarding'den sonraki 24 saat içinde bir kez çağrılmalı
      for (const sync_type of ['smb_app_state_sync', 'history'])
        await http(graph(`/${c.phone_number_id}/smb_app_data`), { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', sync_type }) }).catch((e) =>
          console.error('[whatsapp] smb_app_data', sync_type, e.message),
        );
    }
    return { id: conn.id, display: info.display };
  });

  // (2)/(3) Elle bağlantı: Meta Cloud API anahtarı ya da 360dialog API anahtarı
  app.post('/api/ws/whatsapp/connect', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const b = z
      .discriminatedUnion('mode', [
        z.object({ mode: z.literal('meta'), phone_number_id: z.string().trim().regex(/^\d{5,25}$/, 'Phone Number ID yalnızca rakam'), waba_id: z.string().trim().regex(/^\d{5,25}$/).optional().or(z.literal('').transform(() => undefined)), token: z.string().trim().min(30).max(1000) }),
        z.object({ mode: z.literal('360dialog'), api_key: z.string().trim().min(10).max(300), display_phone: z.string().trim().max(30).optional() }),
      ])
      .parse(req.body);
    let display = '';
    const c: Creds = { ...b } as any;
    if (b.mode === 'meta') {
      try {
        display = (await metaPhoneInfo(c)).display;
        await subscribeWaba(c);
      } catch (e: any) {
        throw bad(`Meta bilgileri doğrulanamadı: ${e.message}`);
      }
    } else {
      c.hook_secret = crypto.randomBytes(24).toString('base64url');
      display = b.display_phone ?? '360dialog';
    }
    const conn = await saveConnection(ctx.workspaceId, ctx.userId, c, display);
    if (b.mode === '360dialog') {
      // Webhook'u 360dialog'a kaydet (aynı zamanda API anahtarını doğrular)
      try {
        await http(`${D360}/v1/configs/webhook`, { method: 'POST', headers: { 'D360-API-KEY': b.api_key, 'content-type': 'application/json' }, body: JSON.stringify({ url: `${config.appUrl}/api/webhooks/whatsapp/${conn.public_key}`, headers: { 'X-RGN-Key': c.hook_secret } }) });
      } catch (e: any) {
        await q(`DELETE FROM connections WHERE id=$1`, [conn.id]);
        throw bad(`360dialog anahtarı doğrulanamadı: ${e.message}`);
      }
    }
    return { id: conn.id, display };
  });

  app.post('/api/ws/whatsapp/auto-reply', async (req) => {
    const ctx = await wsAuth(req, 'integrations.manage');
    const b = z.object({ enabled: z.boolean() }).parse(req.body);
    if (b.enabled && process.env.WA_ALLOW_SEND !== '1') throw bad(LEARN_ONLY_NOTE);
    await q(`UPDATE connections SET config = config || jsonb_build_object('auto_reply', $2::boolean) WHERE workspace_id=$1 AND provider='whatsapp'`, [ctx.workspaceId, b.enabled]);
    await audit({ workspaceId: ctx.workspaceId, userId: ctx.userId, action: 'whatsapp.auto_reply', meta: b });
    return { ok: true };
  });

  // 360dialog webhook'u (yol anahtarı + başlık sırrı)
  app.post('/api/webhooks/whatsapp/:key', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
    const key = String((req.params as any).key ?? '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return reply.status(404).send({ error: 'yok' });
    const conn = await one<any>(`SELECT * FROM connections WHERE provider='whatsapp' AND public_key=$1 AND status='connected'`, [key]);
    if (!conn) return reply.status(404).send({ error: 'yok' });
    const c = credsOf(conn);
    const got = String(req.headers['x-rgn-key'] ?? '');
    if (!c.hook_secret || got.length !== c.hook_secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(c.hook_secret))) return reply.status(401).send({ error: 'imza geçersiz' });
    // 360dialog yanıtı hızlı bekler: işle ve dön (işlem kısa; yapay zekâ yanıtı iş kuyruğunda)
    try {
      return await processPayload(req.body, conn);
    } catch (e: any) {
      console.error('[whatsapp] webhook', e?.message ?? e);
      return { ok: false };
    }
  });

  // Embedded Signup sayfası (Facebook SDK yalnızca bu sayfada yüklenir)
  app.get('/wa-signup', async (_req, reply) => {
    const cfg = JSON.stringify({ appId: metaConfig.appId, configId: esConfigId, version: metaConfig.version });
    reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WhatsApp bağla · RGN AI</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1b1f24}button{background:#25d366;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-size:16px;cursor:pointer}#s{margin-top:16px;white-space:pre-wrap}</style></head>
<body><h2>WhatsApp Business numaranızı bağlayın</h2><p>Mevcut WhatsApp Business uygulamanızdaki numara telefonda kalmaya devam eder. RGN AI bu hatta <b>yalnız okur ve öğrenir; müşteriye mesaj göndermez</b>. Açılan Meta penceresinde işletmenizi ve numaranızı seçin, telefonunuzdaki WhatsApp Business uygulamasında çıkan QR kodu okutup <b>sohbet geçmişini paylaşma</b> onayını verin.</p>
<button id="b">Facebook ile bağla</button><div id="s"></div>
<script id="cfg" type="application/json">${cfg.replace(/</g, '\\u003c')}</script><script src="/wa-signup.js"></script></body></html>`);
  });
  app.get('/wa-signup.js', async (_req, reply) => {
    reply.type('application/javascript; charset=utf-8').send(`(function(){var C=JSON.parse(document.getElementById('cfg').textContent),s=document.getElementById('s'),b=document.getElementById('b'),info={};
if(!C.configId){s.textContent='Embedded Signup henüz yapılandırılmadı (WA_ES_CONFIG_ID).';b.disabled=true;return;}
window.addEventListener('message',function(e){if(!/facebook\\.com$/.test(new URL(e.origin).hostname))return;try{var d=typeof e.data==='string'?JSON.parse(e.data):e.data;if(d&&d.type==='WA_EMBEDDED_SIGNUP'){if(d.data&&d.data.waba_id)info.waba_id=d.data.waba_id;if(d.data&&d.data.phone_number_id)info.phone_number_id=d.data.phone_number_id;if(d.event==='CANCEL')s.textContent='İşlem iptal edildi.';}}catch(_){}});
window.fbAsyncInit=function(){FB.init({appId:C.appId,autoLogAppEvents:true,xfbml:false,version:C.version});};
var sc=document.createElement('script');sc.src='https://connect.facebook.net/tr_TR/sdk.js';sc.async=true;sc.crossOrigin='anonymous';document.body.appendChild(sc);
b.onclick=function(){if(!window.FB){s.textContent='Facebook yükleniyor, birkaç saniye sonra tekrar deneyin.';return;}
FB.login(function(r){if(!r.authResponse||!r.authResponse.code){s.textContent='Bağlantı tamamlanmadı.';return;}s.textContent='Bağlanıyor…';
setTimeout(function(){fetch('/api/ws/whatsapp/embedded',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-rgn':'1'},body:JSON.stringify({code:r.authResponse.code,waba_id:info.waba_id,phone_number_id:info.phone_number_id,coexist:true})}).then(function(x){return x.json().then(function(j){if(!x.ok)throw new Error(j.message||j.error||'Hata');s.textContent='Bağlandı: '+(j.display||'')+'\\nBu pencereyi kapatıp RGN AI Entegrasyonlar sayfasına dönebilirsiniz.';});}).catch(function(e){s.textContent='Hata: '+e.message;});},1500);
},{config_id:C.configId,response_type:'code',override_default_response_type:true,extras:{setup:{},featureType:'whatsapp_business_app_onboarding',sessionInfoVersion:'3'}});};})();`);
  });
}
