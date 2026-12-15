// Pilot markaları oluşturur. Fiyat, telefon, adres, kampanya GİRİLMEZ — bunlar arayüzden doğrulanmış bilgi olarak eklenmeli.
// Kullanım: OWNER_EMAIL=ornek@eposta.com npm run seed
import { q, one, tx, pool, migrate } from '../server/db.js';

const email = process.env.OWNER_EMAIL?.toLowerCase();
if (!email) {
  console.error('OWNER_EMAIL gerekli. Önce arayüzden kayıt olun, sonra: OWNER_EMAIL=... npm run seed');
  process.exit(1);
}
await migrate();
const user = await one<{ id: string }>('SELECT id FROM users WHERE email=$1', [email]);
if (!user) {
  console.error(`${email} ile kayıtlı kullanıcı yok. Önce kayıt olun.`);
  process.exit(1);
}

const BRANDS = [
  {
    name: 'Plise Perde Gaziantep',
    industry: 'Perde — perakende',
    brand_description: "Gaziantep'te kendi atölyesinde üretilen plise perde. Gaziantep içinde ölçü ve montaj hizmeti; Türkiye geneline demonte (kendin tak) kargo satışı.",
    tone_of_voice: 'Samimi, net, abartısız. Önce müşterinin sorununu çözen bilgi; reklam dili yok.',
    target_audience: "Gaziantep'te ev sahipleri ve kiracılar; Türkiye genelinde delmeden/kolay montajla perde arayanlar.",
    note: `# Satış süreçleri
Bu markada iki ayrı süreç vardır ve karıştırılmamalıdır.

# Gaziantep ölçü ve montaj
Gaziantep içindeki müşteriler için ölçü randevusu alınır, ölçü yerinde yapılır, üretim sonrası montaj yapılır. Talep türü: ölçü/montaj talebi.

# Türkiye geneli demonte sipariş
Gaziantep dışındaki müşteriler ölçüyü kendileri alır ve ürünü kendileri takar. Talep türü: demonte sipariş. Ölçü alma ve montaj rehberi gerekir.`,
  },
  {
    name: 'RGN Plise Perde',
    industry: 'Plise perde — toptan ve üretim',
    brand_description: 'Plise perde üreticileri ve bayiler için toptan ürün, kumaş, profil, aksesuar ve makine tedariki; plise üretimine başlamak isteyenlere destek.',
    tone_of_voice: 'Profesyonel, teknik, güven veren. Rakam ve şart verilecekse yalnızca doğrulanmış bilgiden.',
    target_audience: 'Perde mağazaları, bayiler, üretime başlamak isteyen girişimciler.',
    note: `# Talep sınıfları
Gelen talepler şu sınıflardan birine ayrılır: bayi talebi, toptan ürün, kumaş, profil, aksesuar, makine, üretime başlama.

# Yönlendirme
Her sınıf ayrı takip edilir. Fiyat ve stok bilgisi doğrulanmış alanlardan verilir; belirsiz taleplerde insan temsilciye devredilir.`,
  },
  {
    name: 'Elexus Ofis Perdeleri',
    industry: 'Kurumsal ofis perdeleri',
    brand_description: 'Ofisler ve kurumlar için proje bazlı perde çözümleri: keşif, teklif, revizyon ve uygulama.',
    tone_of_voice: 'Kurumsal, çözüm odaklı, kısa ve açık.',
    target_audience: 'Kurumsal firmalar, ofis yöneticileri, mimarlar ve satın alma birimleri.',
    note: `# Proje süreci
Talep → keşif → teklif → revizyon → onay → uygulama. Her proje kurumsal müşteri kartıyla takip edilir.

# Teklif kuralı
Teklif tutarı yapay zekâ tarafından hesaplanmaz; sürümlü iş kurallarıyla ve yetkili kişi onayıyla hazırlanır.`,
  },
];

for (const b of BRANDS) {
  const exists = await one(`SELECT w.id FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.user_id=$1 AND w.name=$2`, [user.id, b.name]);
  if (exists) {
    console.log(`= ${b.name} zaten var, atlandı`);
    continue;
  }
  await tx(async (c) => {
    const org =
      (await c.query(`SELECT w.organization_id id FROM memberships m JOIN workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.role='owner' LIMIT 1`, [user.id])).rows[0] ??
      (await c.query(`INSERT INTO organizations(name) VALUES ('Ferhat Ergan markaları') RETURNING id`)).rows[0];
    const ws = (
      await c.query(
        `INSERT INTO workspaces(organization_id,name,industry,brand_description,tone_of_voice,target_audience,onboarding_step) VALUES ($1,$2,$3,$4,$5,$6,4) RETURNING id`,
        [org.id, b.name, b.industry, b.brand_description, b.tone_of_voice, b.target_audience],
      )
    ).rows[0];
    await c.query(`INSERT INTO memberships(workspace_id,user_id,role) VALUES ($1,$2,'owner')`, [ws.id, user.id]);
    const s = (await c.query(`INSERT INTO knowledge_sources(workspace_id,title,kind,raw_text,created_by,mime_type) VALUES ($1,'Satış süreçleri','policy',$2,$3,'text/plain') RETURNING id`, [ws.id, b.note, user.id])).rows[0];
    await c.query(`INSERT INTO jobs(type,payload,workspace_id,idempotency_key) VALUES ('index_source',$1,$2,$3)`, [{ sourceId: s.id }, ws.id, `index:${s.id}:1`]);
  });
  console.log(`+ ${b.name} oluşturuldu`);
}
await q('SELECT 1');
await pool.end();
console.log('Bitti. Fiyat, telefon, adres ve kampanyaları arayüzde Marka hafızası → Doğrulanmış bilgiler bölümünden girin.');
