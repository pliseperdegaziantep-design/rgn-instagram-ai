import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { scoreHook, violations, finalScore, PLISE_PRESET, PASS, pickHooks, scoreHooks, rewriteWeak, tagsOf } from '../server/hooklib.js';
import { isPriceQuestion, isQuestion, tokens, similarity, clusterQuestions, rankClusters, normTr } from '../server/faqideas.js';
import { freshApp, signup, drain, pool, type App } from './helpers.js';

describe('kanca puanı (5×20)', () => {
  it('hazır plise setindeki her örnek kurallara uyar ve 60 ve üstü alır', () => {
    for (const p of PLISE_PRESET) {
      const s = scoreHook(p.example);
      expect(s.flags, p.example).toEqual([]);
      expect(s.total, `${p.example} → ${JSON.stringify(s.parts)}`).toBeGreaterThanOrEqual(PASS);
    }
  });
  it('selamla açılan, belirsiz kanca 60 altında kalır', () => {
    expect(scoreHook('Merhaba arkadaşlar bugün size perde anlatacağım').total).toBeLessThan(PASS);
    expect(scoreHook('Perde').total).toBeLessThan(PASS);
  });
  it('her ölçüt 0-20 arasında, toplam 100ü geçmez', () => {
    const s = scoreHook('Cam balkonun yazın fırın gibi oluyorsa sebebi bu, 3 saniyede göstereyim!');
    for (const v of Object.values(s.parts)) expect(v >= 0 && v <= 20).toBe(true);
    expect(s.total).toBeLessThanOrEqual(100);
  });
  it('içerik kuralları: fiyat, ön ödeme, kancalı pencere, korku, yapay zekâ dili', () => {
    expect(violations('Bu perde sadece 485 TL')).toContain('fiyat');
    expect(violations('Fiyatı görünce şaşıracaksın')).toContain('fiyat');
    expect(violations('Ön ödeme yap, hemen gönderelim')).toContain('ön ödeme');
    expect(violations('PVC pencereye kancalı montaj')).toContain('kancalı montaj yalnız cam balkon');
    expect(violations('Cam balkona kancalı montaj, pencere değil')).not.toContain('kancalı montaj yalnız cam balkon');
    expect(violations('Sakın bu perdeyi alma, felaket')).toContain('korkuyla satış');
    expect(violations('Kronometreyi başlat')).toContain('yapay zekâ dili');
    // ihlal varsa yapay zekâ ne kadar yüksek puan verse de 40'ı geçmez
    expect(finalScore('Bu perde sadece 485 TL', { netlik: 20, duygu: 20, kirilma: 20, onem: 20, vaat: 20 }).score).toBeLessThanOrEqual(40);
  });
  it('yapay zekâ puanı geçersizse sezgisel puana düşer', () => {
    const t = 'Ölçü alırken yapılan 2 hata';
    expect(finalScore(t, { netlik: 'x' }).score).toBe(scoreHook(t).total);
    expect(finalScore(t, { netlik: 20, duygu: 20, kirilma: 20, onem: 20, vaat: 20 }).score).toBeGreaterThan(scoreHook(t).total - 1);
  });
  it('nişe göre etiketler ve konuya uygun farklı türden 3 kanca', () => {
    expect(tagsOf('Cam balkona delmeden perde, Almanya kargo')).toEqual(expect.arrayContaining(['cam_balkon', 'delmesiz', 'kargo_avrupa']));
    const lib = PLISE_PRESET.map((p, i) => ({ id: String(i), ...p, score: scoreHook(p.example).total }));
    const hs = pickHooks(lib, 'Cam balkona delmeden perde nasıl takılır?', 3);
    expect(hs).toHaveLength(3);
    expect(new Set(hs.map((h) => h.type)).size).toBe(3);
  });
  it('60 altı kanca kütüphaneden yeniden yazılır, 3 kanca her zaman dolar', async () => {
    const lib = PLISE_PRESET.map((p, i) => ({ id: `00000000-0000-0000-0000-00000000000${i % 10}${i}`.slice(-36), ...p, score: scoreHook(p.example).total }));
    const cards = [{ topic: 'Ölçü nasıl alınır', hooks: scoreHooks([{ type: 'merak', text: 'Merhaba arkadaşlar bugün size perde' }], lib, 'Ölçü nasıl alınır') }];
    expect(cards[0].hooks).toHaveLength(3);
    expect(cards[0].hooks.some((h) => h.score < PASS)).toBe(true);
    await rewriteWeak('ws-yok', cards, lib, { ai: false });
    expect(cards[0].hooks.every((h) => h.score >= PASS)).toBe(true);
    expect(cards[0].hooks.some((h) => h.rewritten === 'kutuphane')).toBe(true);
  });
});

describe('en çok sorulan: fiyat ayıklama ve kümeleme', () => {
  it('fiyat sorularını ayırır, süre/ölçü "ne kadar" sorularını tutar', () => {
    for (const t of ['Fiyatı nedir?', 'Bu perde ne kadar?', 'm2 kaç TL', 'Kaça satıyorsunuz', 'Metrekaresi kaç', 'İndirim var mı?', '1 cam kaç para'])
      expect(isPriceQuestion(t), t).toBe(true);
    for (const t of ['Kargo ne kadar sürede gelir?', 'Avrupaya gönderiyor musunuz?', 'Delmeden takılır mı?', 'Ne kadar güneş geçirir?', 'Ölçüyü nasıl alacağım?'])
      expect(isPriceQuestion(t), t).toBe(false);
  });
  it('soru olmayan kısa yorumları almaz', () => {
    expect(isQuestion('Çok güzel olmuş')).toBe(false);
    expect(isQuestion('👍👍')).toBe(false);
    expect(isQuestion('Pvc pencereye olur mu')).toBe(true);
    expect(isQuestion('Almanyaya kargo var mı')).toBe(true);
  });
  it('Türkçe normalleştirme ve eş anlamlılar', () => {
    expect(normTr('Ölçü ŞIK Çağ')).toBe('olcu sik cag');
    expect(tokens('Delmeden takılıyor mu?')).toEqual(expect.arrayContaining(['delme', 'montaj']));
    expect(similarity(tokens('Almanyaya kargo yapıyor musunuz?'), tokens('Avrupaya gönderim var mı?'))).toBeGreaterThanOrEqual(0.5);
    expect(similarity(tokens('Delmeden takılır mı?'), tokens('Kargo kaç günde gelir?'))).toBeLessThan(0.5);
  });
  it('benzer soruları kümeler, aynı konuşmayı bir kez sayar, 30/90 güne göre sıralar', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const d = (days: number) => new Date(now.getTime() - days * 864e5);
    const items = [
      { text: 'Almanyaya kargo yapıyor musunuz?', channel: 'instagram_comment', at: d(2), conv: 'a' },
      { text: 'Avrupaya gönderim var mı?', channel: 'whatsapp', at: d(5), conv: 'b' },
      { text: 'Almanya kargo var mı acaba', channel: 'whatsapp', at: d(6), conv: 'b' }, // aynı konuşma
      { text: 'Hollandaya kargo gönderiyor musunuz?', channel: 'site', at: d(60), conv: 'c' },
      { text: 'Delmeden takılıyor mu?', channel: 'facebook_comment', at: d(1), conv: 'd' },
      { text: 'Delmeden montaj olur mu?', channel: 'youtube_comment', at: d(3), conv: 'e' },
      { text: 'Delmeden takılır mı balkonda?', channel: 'whatsapp', at: d(40), conv: 'f' },
      { text: 'Delmeden takılır mı?', channel: 'whatsapp', at: d(80), conv: 'g' },
      { text: 'Fiyatı ne kadar?', channel: 'whatsapp', at: d(1), conv: 'h' },
      { text: 'Kaç TL acaba?', channel: 'instagram_comment', at: d(1), conv: 'i' },
      { text: 'Delmeden takılır mı?', channel: 'whatsapp', at: d(200), conv: 'j' }, // pencere dışı
      { text: 'Çok güzel', channel: 'instagram_comment', at: d(1), conv: 'k' },
    ];
    const r = clusterQuestions(items, now);
    expect(r.skippedPrice).toBe(2);
    const ranked90 = rankClusters(r.clusters, 90);
    expect(ranked90[0].tokens).toContain('delme');
    expect(ranked90[0].count90).toBe(4);
    expect(ranked90[0].count30).toBe(2);
    const kargo = r.clusters.find((c) => c.tokens.includes('kargo'))!;
    expect(kargo.count90).toBe(3);
    expect(kargo.count30).toBe(2);
    expect(kargo.channels.whatsapp).toBe(1);
    expect(r.clusters.every((c) => !/fiyat|tl/i.test(c.question))).toBe(true);
  });
});

describe('kanca kütüphanesi ve en çok sorulan (API)', () => {
  let app: App;
  beforeAll(async () => { app = await freshApp(); });
  afterAll(async () => { await app.close(); await pool.end(); });

  it('Plise Perde Gaziantep alanına hazır set kendiliğinden yüklenir, başka markaya yüklenmez; düzenle/ekle/sil', async () => {
    const { c: plise } = await signup(app, 'kanca@test.local', 'Plise Perde Gaziantep');
    const { c: other } = await signup(app, 'diger@test.local', 'Elexus Ofis');
    const a = await plise.get('/api/ws/hooks');
    expect(a.status).toBe(200);
    expect(a.json.items.length).toBe(PLISE_PRESET.length);
    expect(new Set(a.json.items.map((x: any) => x.type)).size).toBe(7);
    const b = await other.get('/api/ws/hooks');
    expect(b.json.items.length).toBe(0);
    expect(b.json.seeded).toBe(false);

    const add = await plise.post('/api/ws/hooks', { type: 'sayi', template: 'Kargoyla gelen perdede ilk bakılacak {sayi} şey', example: 'Kargoyla gelen perdede ilk bakılacak 2 şey' });
    expect(add.status).toBe(200);
    expect(add.json.score).toBeGreaterThan(0);
    const badOne = await plise.post('/api/ws/hooks', { type: 'sonuc', template: 'Sadece 485 TL', example: 'Sadece 485 TL' });
    expect(badOne.status).toBe(400);
    const up = await plise.patch(`/api/ws/hooks/${add.json.id}`, { is_active: false });
    expect(up.json.is_active).toBe(false);
    // başka çalışma alanı başkasının kancasını göremez/silemez
    expect((await other.del(`/api/ws/hooks/${add.json.id}`)).status).toBe(404);
    expect((await plise.del(`/api/ws/hooks/${add.json.id}`)).status).toBe(200);
  });

  it('en çok sorulan sorulardan "sss" kartı üretir (WhatsApp dahil, fiyat hariç), 3 puanlı kanca + dopamin', async () => {
    const { c, wsId } = await signup(app, 'sss@test.local', 'Plise Perde Gaziantep');
    const ws = wsId!;
    const qs: [string, string][] = [
      ['whatsapp', 'Delmeden takılıyor mu?'], ['instagram_comment', 'Delmeden montaj olur mu?'], ['whatsapp', 'Balkona delmeden takılır mı?'],
      ['facebook_comment', 'Almanyaya kargo var mı?'], ['whatsapp', 'Avrupaya gönderiyor musunuz?'],
      ['whatsapp', 'Fiyatı ne kadar?'], ['instagram_comment', 'm2 kaç TL?'], ['whatsapp', 'Kaça satıyorsunuz?'],
    ];
    for (const [ch, body] of qs) {
      const v = (await pool.query(`INSERT INTO conversations(workspace_id,channel) VALUES ($1,$2) RETURNING id`, [ws, ch])).rows[0];
      await pool.query(`INSERT INTO messages(workspace_id,conversation_id,direction,body) VALUES ($1,$2,'in',$3)`, [ws, v.id, body]);
    }
    const top = await c.get('/api/ws/ideas/faq');
    expect(top.status).toBe(200);
    expect(top.json.skippedPrice).toBe(3);
    expect(top.json.clusters[0].tokens).toContain('delme');
    expect(top.json.clusters[0].channels.whatsapp).toBe(2);

    const r = await c.post('/api/ws/ideas/faq/refresh', {});
    expect(r.status).toBe(200);
    await drain();
    const ideas = await c.get('/api/ws/ideas');
    const sss = ideas.json.items.filter((i: any) => i.kind === 'sss');
    expect(sss.length).toBe(2);
    for (const i of sss) {
      expect(i.hooks).toHaveLength(3);
      for (const h of i.hooks) expect(h.score).toBeGreaterThanOrEqual(PASS);
      expect(i.dopamin.soru).toBeTruthy();
      expect(i.faq.count30).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(i)).not.toMatch(/\d\s*TL|fiyat/i);
    }
    // ikinci yenileme aynı soruya yeni kart açmaz, sayıları günceller
    await c.post('/api/ws/ideas/faq/refresh', {});
    await drain();
    expect((await c.get('/api/ws/ideas')).json.items.filter((i: any) => i.kind === 'sss').length).toBe(2);
    // takvime alma: başlık "En çok sorulan", senaryoda kanca seçenekleri ve dopamin döngüsü
    const s = await c.post(`/api/ws/ideas/${sss[0].id}/schedule`, { local: '2030-01-05T19:00' });
    expect(s.status).toBe(200);
    const ci = (await pool.query(`SELECT title, body FROM content_items WHERE id=$1`, [s.json.content_id])).rows[0];
    expect(ci.title).toMatch(/^En çok sorulan · /);
    expect(ci.body).toMatch(/KANCA SEÇENEKLERİ/);
    expect(ci.body).toMatch(/DOPAMİN DÖNGÜSÜ/);
  });
});
