// Departmanlar: yapay zekâ ekibinin rollerini marka işlevlerine göre gruplar ve düzenli rutinleri (günlük/haftalık/aylık)
// kendiliğinden görev olarak başlatır. Çıktılar her zaman TASLAK olarak İçerik stüdyosu ve Onay bekleyenler'e düşer; yayın/gönderim insan onayıyla.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q, one } from './db.js';
import { wsAuth, bad, notFound } from './http.js';
import { audit } from './settings.js';
import { enqueue, registerJob } from './jobs.js';
import { aiStatus } from './ai/provider.js';
import { AGENTS } from './ai/agents.js';

type Cadence = { every: 'daily' | 'weekly' | 'monthly'; dow?: number; dom?: number; hour: number }; // İstanbul saati; dow 1=Pzt
type Routine = { key: string; title: string; role: keyof typeof AGENTS; format: string; goal: string; cadence: Cadence };
type Dept = { key: string; name: string; icon: string; mission: string; kpis: string[]; routines: Routine[] };

export const DEPARTMENTS: Dept[] = [
  {
    key: 'marka', name: 'Marka departmanı', icon: '🏷️',
    mission: 'Plisa ve Plise Perde Gaziantep kimliğini korur: tek ses, tek vaat (ölçüye özel üretim, ücretsiz keşif, ön ödeme yok). Her içeriğin markaya uygunluğunu denetler, güven ve hikâye içerikleri üretir.',
    kpis: ['Marka tutarlılık puanı (aylık denetim)', 'Profil ziyaretinden takipçiye dönüş', 'Markalı aramalar (GSC)'],
    routines: [
      { key: 'marka_denetim', title: 'Aylık marka denetimi', role: 'brand_manager', format: 'report_summary', cadence: { every: 'monthly', dom: 1, hour: 9 },
        goal: 'Son 30 günün içeriklerini, Reels performansını ve müşteri sorularını marka açısından denetle: ses tonu tutarlılığı, vaatler (ücretsiz keşif, ön ödeme yok, ölçüye özel üretim), Plisa asistanının kullanımı, yasaklı ifadeler (fiyat yazmak, kanıtsız en iyi/en ucuz, PVC pencereye kancalı önermek). Bulguları puanla ve gelecek ay için en fazla 5 net düzeltme öner.' },
      { key: 'marka_hikaye', title: 'Haftalık güven ve hikâye fikirleri', role: 'brand_manager', format: 'idea_list', cadence: { every: 'weekly', dow: 2, hour: 10 },
        goal: 'Bu hafta için markaya güven katacak 5 içerik fikri üret: usta-atölye perde arkası, montaj öncesi/sonrası, müşteri deneyimi (gerçek yorumlara dayan, uydurma yok), ölçü alma eğitimi, Gaziantep yerel bağ. Her fikir için kanca cümlesi ve çekim notu yaz. Fiyat yazma.' },
    ],
  },
  {
    key: 'icerik', name: 'İçerik ve sosyal medya', icon: '🎬',
    mission: 'Instagram, TikTok, YouTube Shorts ve Facebook için veriye dayalı Reels üretim hattı: tutan içerikleri geliştirip yeniden çeker, her hafta 6 kanıtlanmış + 1 deney.',
    kpis: ['Reels başına izlenme ve kaydetme', '3 sn tutma oranı', 'Haftalık paylaşım sayısı (hedef 7)'],
    routines: [
      { key: 'icerik_plan', title: 'Haftalık Reels planı (6 kanıtlanmış + 1 deney)', role: 'content_manager', format: 'reels_plan', cadence: { every: 'weekly', dow: 1, hour: 8 },
        goal: 'Önümüzdeki hafta için 7 Reels planla: son 18 ayda en çok tutan formatlardan 6 geliştirilmiş tekrar + 1 deney. Her biri A/B kancalı, fiyat yok, ödeme dili "ön ödeme yok", ücretsiz keşif vurgusu. Müzik ekleme (trend sesi Ferhat ekler).' },
      { key: 'icerik_caption', title: 'Haftalık açıklama ve hashtag paketi', role: 'copywriter', format: 'caption', cadence: { every: 'weekly', dow: 1, hour: 11 },
        goal: 'Bu haftanın Reels planı için kısa, merak uyandıran açıklamalar ve yerel hashtag setleri yaz (Gaziantep, Şahinbey, Şehitkamil, cam balkon, plise perde). Fiyat yazma; CTA: "Ölçünü yaz, Plisa fiyatını söylesin" veya "Ücretsiz keşif için DM".' },
    ],
  },
  {
    key: 'reklam', name: 'Reklam departmanı', icon: '📣',
    mission: 'Meta ve Google reklamlarında tutan organik içerikleri reklama çevirir, hedef kitle ve metin varyasyonları hazırlar. Bütçe ve yayın kararı her zaman Ferhat\'ta.',
    kpis: ['Mesaj/lead başına maliyet', 'Reklamdan gelen keşif talebi', 'Kreatif yorgunluğu (frekans)'],
    routines: [
      { key: 'reklam_kreatif', title: 'Haftalık reklam kreatifi ve metin varyasyonları', role: 'ads_specialist', format: 'ad_copy', cadence: { every: 'weekly', dow: 3, hour: 10 },
        goal: 'Son 30 günde organikte en iyi performans gösteren 2 Reels\'i reklama çevirmek için 3\'er metin varyasyonu yaz (Gaziantep içi keşif kampanyası ve Türkiye geneli kargo ayrı). Hedef kitle önerisi ekle. Fiyat ve indirim uydurma.' },
    ],
  },
  {
    key: 'satis', name: 'Satış ve müşteri', icon: '🤝',
    mission: 'Plisa site asistanı, Instagram yorum/DM, WhatsApp ve pazaryeri sorularını yanıtlar; kimseyi boş çevirmez, ölçüyü alır, fiyatı verir, siparişe/keşfe yönlendirir. Riskli konuları insana devreder.',
    kpis: ['İlk yanıt süresi', 'Sohbetten iletişim bırakma oranı', 'Keşif/sipariş dönüşümü'],
    routines: [
      { key: 'satis_takip', title: 'Günlük takip mesajları (yanıtsız ve sıcak müşteriler)', role: 'sales_assistant', format: 'followup', cadence: { every: 'daily', hour: 10 },
        goal: 'Dün iletişim bırakıp henüz dönüş yapılmamış ya da fiyat alıp sipariş vermemiş müşteriler için kibar, kısa takip mesajı taslakları hazırla. Baskı kurma, "ön ödeme yok, ücretsiz keşif" güvencesini hatırlat.' },
    ],
  },
  {
    key: 'analiz', name: 'Analiz ve rakip izleme', icon: '📊',
    mission: 'Gerçek veriden (Reels, site, CRM, rakipler) haftalık rapor çıkarır; neyin işe yaradığını, neyin bırakılacağını ve bir sonraki deneyi söyler.',
    kpis: ['Haftalık rapor zamanında', 'Deney sonucu ölçülmüş', 'Rakip trendi yakalanmış'],
    routines: [
      { key: 'analiz_hafta', title: 'Haftalık performans raporu', role: 'analyst', format: 'report_summary', cadence: { every: 'weekly', dow: 1, hour: 9 },
        goal: 'Geçen haftanın performansını özetle: Reels, gelen talepler, satış hunisi, site sohbetleri. Her bulgu için dayanak, beklenen etki ve tek bir net aksiyon yaz.' },
      { key: 'analiz_rakip', title: 'Haftalık rakip ve trend raporu', role: 'analyst', format: 'competitor_report', cadence: { every: 'weekly', dow: 5, hour: 10 },
        goal: 'Takip edilen 9 rakibin son paylaşımlarını ve sektör trendlerini analiz et: hangi kanca/format tuttu, bizde nasıl uyarlanır (kopyalamadan). En fazla 5 uygulanabilir fikir.' },
    ],
  },
  {
    key: 'seo', name: 'Web sitesi ve SEO', icon: '🔎',
    mission: 'pliseperdegaziantep.com\'u Google\'da ve yapay zekâ aramalarında görünür kılar: yerel SEO, sık sorulan sorular, rehber içerikler, iç bağlantılar.',
    kpis: ['Organik tıklama (GSC)', 'İndekslenen sayfa', 'Rehber sayfalardan sohbet başlatma'],
    routines: [
      { key: 'seo_blog', title: 'Haftalık rehber/blog taslağı', role: 'seo_specialist', format: 'blog', cadence: { every: 'weekly', dow: 4, hour: 10 },
        goal: 'Müşterilerin gerçekten sorduğu bir soruyu (gelen kutusu ve site sohbetlerinden) hedefleyen 700-900 kelimelik rehber taslağı yaz: başlık, meta açıklama, H2\'ler, SSS bölümü, iç bağlantı önerileri (ölçü ve montaj rehberi, fiyat hesaplama). Fiyat rakamı yazma.' },
    ],
  },
  {
    key: 'arge', name: 'Ar-Ge merkezi', icon: '🧠',
    mission: 'Sistemin ve ürünün kendini sürekli geliştirmesi: her masa kendi alanını haftalık araştırır (montaj sistemleri, ürün, fiyat-tedarik, müşteri deneyimi, rakip ürünler, trendler), kanıtla bulgu çıkarır ve ölçülebilir bir deney önerir. Öğrenilenler onayla marka hafızasına eklenir; fiyat/garanti değişikliği her zaman Ferhat onayıyla.',
    kpis: ['Haftalık Ar-Ge raporu (masa başına)', 'Uygulanan deney sayısı', 'Şikâyet/iade oranında düşüş', 'Yeni ürün/hizmet fikri'],
    routines: [
      { key: 'arge_vidali', title: 'Vidalı plise Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 1, hour: 13 },
        goal: 'PVC pencere ve kapıda vidalı plise montajını araştır: aparat ve profil seçenekleri, kasa tipine (standart/ince-slim) uyum, ölçü toleransları, en sık montaj hataları ve müşterinin vidalı hakkında sorduğu sorular/itirazlar (delme korkusu, kiracı). Kanıtla bulgu, iyileştirme önerisi, müşteriye anlatım için 3 kısa açıklama ve 1 ölçülebilir deney öner.' },
      { key: 'arge_kancali', title: 'Kancalı plise Ar-Ge masası (cam balkon)', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 2, hour: 13 },
        goal: 'Yalnızca cam balkonda kullanılan kancalı plise montajı araştır: kanca tipleri ve cam balkon sistemleriyle uyum (katlanır/sürme), açılır kanatta 2 cm dar üretim kuralı, kanatlar katlanırken sıkışma, rüzgâr ve sabitleme sorunları. PVC pencereye kancalı yapılmadığını koru. Bulgular, iyileştirme ve 1 deney öner.' },
      { key: 'arge_yapistirma', title: 'Yapıştırma plise Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 3, hour: 13 },
        goal: 'Yapıştırma montajlı pliseyi araştır: hangi yüzeylerde uygun/uygun değil, bant ve yapıştırıcı dayanımı, sıcak-soğuk ve güneşte davranış, yüzey hazırlığı, söküldüğünde iz bırakma, müşteriye doğru beklenti nasıl verilir. Kesin teknik iddia yalnız onaylı veriyle; gerisini hipotez diye işaretle. Bulgular ve 1 deney öner.' },
      { key: 'arge_urun', title: 'Ürün geliştirme Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 4, hour: 13 },
        goal: 'Müşteri soruları, talepler ve rakip ürünlerden yola çıkarak yeni ürün ve hizmet fırsatlarını araştır: yeni kumaş/seri, çift kumaş (gece-gündüz), karartma, motorlu/akıllı sistem, çocuk güvenliği, yeni uygulama alanları (çatı penceresi, kış bahçesi, ofis). Her fikir için talep kanıtı, zorluk, öncelik puanı ve küçük bir test önerisi yaz.' },
      { key: 'arge_ogren', title: 'Marka Ar-Ge masası (öğrenme ve deney)', role: 'strategist', format: 'idea_list', cadence: { every: 'weekly', dow: 6, hour: 11 },
        goal: 'Bu hafta öğrenilecek tek bir pazarlama/markalaşma yöntemini seç (ör. hikâye anlatımı, sosyal kanıt, yerel SEO, UGC, kategori giriş noktaları), plise perde işine nasıl uyarlanacağını anlat ve gelecek hafta denenecek tek bir ölçülebilir deney öner. Marka hafızasına eklenecek kısa öğrenme notunu knowledge_suggestions alanında ver.' },
      { key: 'arge_fiyat', title: 'Fiyat ve tedarik Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 5, hour: 13 },
        goal: 'Fiyat ve tedarik tarafını araştır: pazaryerlerinde ve rakiplerde herkese açık fiyat konumumuz (yalnız gözlenen veriyle), maliyet kalemleri (kumaş, profil, aparat, kargo, işçilik) için izlenecek göstergeler, kur ve hammadde etkisi, alternatif tedarik ve stok riskleri. Fiyat değişikliğini yalnız öneri olarak, gerekçesiyle sun (KIRMIZI onay: Ferhat). Uydurma fiyat ya da maliyet yazma; veri yoksa hangi verinin gerektiğini söyle.' },
      { key: 'arge_musteri', title: 'Müşteri deneyimi ve itiraz Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 1, hour: 15 },
        goal: 'Son 14 günün müşteri sorularını, itirazlarını ve yarım kalan sohbetleri incele: en sık 5 soru/itiraz, satışın koptuğu an, Plisa asistanının ve sitenin nerede yetersiz kaldığı. SSS, bot yanıtı ve site metni için somut düzeltme öner.' },
      { key: 'arge_rakip_urun', title: 'Rakip ürün ve pazaryeri Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 3, hour: 15 },
        goal: 'Pazaryerlerinde ve rakiplerde öne çıkan plise ürünlerini araştır: ürün başlıkları, özellikler, görseller, müşteri yorumlarındaki şikâyetler ve övgüler. Bizim için fark yaratacak 5 fırsatı (kopyalamadan) ve ürün sayfası iyileştirmelerini öner.' },
      { key: 'arge_montaj_kalite', title: 'Montaj ve servis kalitesi Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'weekly', dow: 4, hour: 15 },
        goal: 'Ölçü ve montaj sürecini araştır: ölçü hatası nedenleri, kendin tak (demonte) müşterisinin zorlandığı adımlar, videolu kurulum desteği, Gaziantep montaj ekibinin süre ve kalite göstergeleri. Hata oranını düşürecek kontrol listesi ve 1 deney öner.' },
      { key: 'arge_trend', title: 'Kumaş, renk ve dekorasyon trend Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'monthly', dom: 10, hour: 10 },
        goal: 'Ev dekorasyonu ve perde trendlerini araştır (renkler, dokular, minimal/doğal stiller, mevsim etkisi). Hangi kumaş-renk kombinasyonlarını öne çıkarmalıyız, hangi içerikleri çekmeliyiz; kanıtı olmayanı hipotez diye işaretle.' },
      { key: 'arge_pazar', title: 'Yeni pazar ve kanal Ar-Ge masası', role: 'rnd_specialist', format: 'report_summary', cadence: { every: 'monthly', dom: 20, hour: 10 },
        goal: 'Yeni büyüme kanallarını araştır: Avrupa gönderimi, ofis/otel/klinik gibi B2B müşteriler, mimar ve iç mimar iş birlikleri, cam balkon firmalarıyla bayilik, yeni pazaryerleri. Her biri için potansiyel, gereksinim, risk ve ilk küçük adım.' },
    ],
  },
];

const ALL = new Map(DEPARTMENTS.flatMap((d) => d.routines.map((r) => [r.key, { ...r, dept: d.key }] as const)));

function istanbulNow() {
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  return { hour: d.getUTCHours(), dow: d.getUTCDay() === 0 ? 7 : d.getUTCDay(), dom: d.getUTCDate(), day: d.toISOString().slice(0, 10) };
}
function isDue(c: Cadence, now = istanbulNow()) {
  if (now.hour !== c.hour) return false;
  if (c.every === 'weekly' && now.dow !== c.dow) return false;
  if (c.every === 'monthly' && now.dom !== (c.dom ?? 1)) return false;
  return true;
}
const MIN_GAP_H: Record<Cadence['every'], number> = { daily: 20, weekly: 6 * 24, monthly: 25 * 24 };

async function startRoutine(ws: string, r: Routine & { dept: string }, userId: string | null, manual = false) {
  const owner = userId ?? (await one<any>(`SELECT user_id FROM memberships WHERE workspace_id=$1 AND role IN ('owner','admin') ORDER BY role='owner' DESC, created_at LIMIT 1`, [ws]))?.user_id ?? null;
  const t = await one<any>(`INSERT INTO tasks(workspace_id,created_by,agent_role,goal,input,stage) VALUES ($1,$2,$3,$4,$5,'Sırada') RETURNING id`, [
    ws, owner, r.role, r.goal, JSON.stringify({ format: r.format, department: r.dept, routine: r.key, channel: r.format === 'blog' ? 'web' : r.format === 'ad_copy' ? 'meta_ads' : 'instagram' }),
  ]);
  await enqueue('run_task', { taskId: t.id }, { workspaceId: ws, key: `task:${t.id}:0`, maxAttempts: 8 });
  await q(
    `INSERT INTO department_routines(workspace_id,routine_key,enabled,last_run_at,last_task_id) VALUES ($1,$2,true,now(),$3)
     ON CONFLICT (workspace_id,routine_key) DO UPDATE SET last_run_at=now(), last_task_id=EXCLUDED.last_task_id`,
    [ws, r.key, t.id],
  );
  await audit({ workspaceId: ws, userId: userId ?? undefined, action: manual ? 'department.run_manual' : 'department.run', targetId: t.id, meta: { routine: r.key } } as any);
  return t.id as string;
}

const DEFAULT_ON = new Set(['icerik_plan', 'analiz_hafta', 'satis_takip', 'marka_denetim']);
registerJob('dept_tick', async () => {
  if (!aiStatus().configured) return;
  const now = istanbulNow();
  const due = [...ALL.values()].filter((r) => isDue(r.cadence, now));
  if (!due.length) return;
  for (const w of await q<any>(`SELECT id FROM workspaces WHERE coalesce(is_test_data,false)=false AND NOT coalesce(ai_paused,false)`)) {
    const st = new Map((await q<any>(`SELECT routine_key, enabled, last_run_at FROM department_routines WHERE workspace_id=$1`, [w.id])).map((x) => [x.routine_key, x]));
    const backlog = Number((await one<any>(`SELECT count(*)::int n FROM approvals WHERE workspace_id=$1 AND status='pending'`, [w.id]).catch(() => ({ n: 0 })))?.n ?? 0);
    for (const r of due) {
      const s = st.get(r.key);
      // Varsayılan açık yalnız çekirdek rutinler; diğerleri Departmanlar sayfasından açıkça açılırsa çalışır
      if (s ? s.enabled === false : !DEFAULT_ON.has(r.key)) continue;
      if (backlog > 30) continue; // bekleyen onay yığını eritilmeden yeni taslak üretme
      if (s?.last_run_at && Date.now() - new Date(s.last_run_at).getTime() < MIN_GAP_H[r.cadence.every] * 3600 * 1000) continue;
      await startRoutine(w.id, r, null).catch((e) => console.error('[departman]', r.key, e?.message ?? e));
    }
  }
});

export async function registerDepartments(app: FastifyInstance) {
  app.get('/api/ws/departments', async (req) => {
    const ctx = await wsAuth(req, 'content.read');
    const st = await q<any>(
      `SELECT d.routine_key, d.enabled, d.last_run_at, t.status, t.content_item_id, t.error FROM department_routines d LEFT JOIN tasks t ON t.id=d.last_task_id WHERE d.workspace_id=$1`,
      [ctx.workspaceId],
    );
    const by = new Map(st.map((x) => [x.routine_key, x]));
    return DEPARTMENTS.map((d) => ({
      ...d,
      head: AGENTS[d.routines[0].role].name,
      routines: d.routines.map((r) => ({ key: r.key, title: r.title, role: r.role, role_name: AGENTS[r.role].name, format: r.format, goal: r.goal, cadence: r.cadence, state: by.get(r.key) ?? { enabled: true } })),
    }));
  });
  app.post('/api/ws/departments/routines/:key/run', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const ctx = await wsAuth(req, 'tasks.run');
    const r = ALL.get(String((req.params as any).key));
    if (!r) throw notFound();
    if (!aiStatus().configured) throw bad('Yapay zekâ bağlantısı yok.');
    return { task_id: await startRoutine(ctx.workspaceId, r, ctx.userId, true) };
  });
  app.post('/api/ws/departments/routines/:key/toggle', async (req) => {
    const ctx = await wsAuth(req, 'tasks.run');
    const key = String((req.params as any).key);
    if (!ALL.has(key)) throw notFound();
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    await q(`INSERT INTO department_routines(workspace_id,routine_key,enabled) VALUES ($1,$2,$3) ON CONFLICT (workspace_id,routine_key) DO UPDATE SET enabled=EXCLUDED.enabled`, [ctx.workspaceId, key, enabled]);
    return { ok: true };
  });
}
