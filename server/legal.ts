// Herkese açık Gizlilik Politikası ve Kullanım Koşulları (TikTok, Google/YouTube ve Meta uygulama incelemeleri için gerekli).
// Metin taslaktır; yayından önce hukuk danışmanıyla gözden geçirilmelidir.
import type { FastifyInstance } from 'fastify';

const ORG = 'RGN AI (Plise Perde Gaziantep / Ferhat Ergan)';
const MAIL = 'pliseperdegaziantep@gmail.com';
const UPDATED = '18 Kasım 2026';

function page(title: string, body: string) {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · RGN AI</title>
<style>body{margin:0;background:#f6f5f2;color:#1d1d1d;font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:820px;margin:0 auto;padding:40px 20px 64px}h1{font-size:30px;margin:0 0 6px}h2{font-size:19px;margin:28px 0 8px}.muted{color:#666;font-size:14px}a{color:#c47f00}ul{padding-left:20px}footer{margin-top:40px;font-size:14px;color:#666}</style></head>
<body><main><h1>${title}</h1><p class="muted">Son güncelleme: ${UPDATED}</p>${body}<footer><a href="/gizlilik">Gizlilik Politikası</a> · <a href="/kosullar">Kullanım Koşulları</a> · <a href="/app/">RGN AI</a></footer></main></body></html>`;
}

const PRIVACY = page('Gizlilik Politikası', `
<p>Bu politika, ${ORG} tarafından işletilen RGN AI pazarlama ve müşteri iletişimi platformunun ("Hizmet") hangi verileri neden işlediğini açıklar. English summary: RGN AI is a marketing and customer-messaging tool. It accesses connected social accounts only with the account owner's permission, uses the data only to provide the features below, never sells data, and deletes tokens when an account is disconnected.</p>
<h2>1. Topladığımız veriler</h2>
<ul>
<li><b>Hesap verileri:</b> Hizmete giriş yapan kullanıcıların adı, e-posta adresi ve rolü.</li>
<li><b>Bağlı hesap erişim anahtarları:</b> Instagram, Facebook Sayfası, TikTok, YouTube, WhatsApp ve pazaryeri hesaplarını bağladığınızda ilgili platformun verdiği erişim anahtarları. Bu anahtarlar şifrelenerek (AES-256-GCM) saklanır.</li>
<li><b>İçerik verileri:</b> Paylaşım için yüklediğiniz videolar, açıklamalar ve planlanan gönderiler; bağlı hesapların gönderi ve video istatistikleri (izlenme, beğeni, yorum sayısı vb.).</li>
<li><b>Müşteri iletişimi:</b> Bağlı hesaplara gelen yorumlar ve mesajlar, site sohbet asistanına yazılan mesajlar ve müşterinin kendi isteğiyle bıraktığı iletişim bilgileri.</li>
<li><b>TikTok:</b> TikTok hesabınızı bağladığınızda temel profil bilgileri (kullanıcı adı, görünen ad, avatar), video listesi ve istatistikleri ile yalnızca sizin başlattığınız video paylaşımları için gerekli bilgiler.</li>
<li><b>YouTube / Google:</b> YouTube kanal bilgileri ve yalnızca sizin onayınızla yüklenen videolar; Google Analytics ve Google Ads için yalnızca okuma amaçlı raporlar.</li>
</ul>
<h2>2. Verileri nasıl kullanıyoruz</h2>
<ul>
<li>İçeriklerinizi seçtiğiniz zamanda bağlı hesaplarınıza paylaşmak,</li>
<li>Gelen yorum ve mesajlara yanıt taslağı hazırlamak veya ayarlarınıza göre otomatik yanıt vermek,</li>
<li>Performans raporları ve içerik önerileri üretmek.</li>
</ul>
<p>Veriler reklam amacıyla satılmaz, kiralanmaz ve üçüncü kişilerle paylaşılmaz. Yapay zekâ yanıtları için metinler yapay zekâ sağlayıcısına (Anthropic) yalnızca yanıt üretmek amacıyla iletilir ve model eğitimi için kullanılmaz. Google API'lerinden alınan veriler Google API Hizmetleri Kullanıcı Verileri Politikası'na (Sınırlı Kullanım şartları dahil) uygun kullanılır.</p>
<h2>3. Saklama ve silme</h2>
<p>Bir hesabın bağlantısını kaldırdığınızda o hesaba ait erişim anahtarları ve o hesaptan alınan görüşmeler silinir. Ayrıca istediğiniz zaman ${MAIL} adresine yazarak tüm verilerinizin silinmesini isteyebilirsiniz; talepler 30 gün içinde yerine getirilir. Platform izinlerini dilediğiniz zaman TikTok, Google veya Meta hesap ayarlarınızdan da geri alabilirsiniz.</p>
<h2>4. Güvenlik</h2>
<p>Bağlantılar HTTPS ile şifrelenir, erişim anahtarları veritabanında şifreli saklanır, yönetim işlemleri denetim kaydına yazılır ve erişim rol bazlı yetkilerle sınırlıdır.</p>
<h2>5. Haklarınız (KVKK)</h2>
<p>6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında verilerinize erişme, düzeltme, silme ve işlemeye itiraz etme haklarına sahipsiniz. Başvuru: ${MAIL}</p>
<h2>6. İletişim</h2>
<p>${ORG} · Akkent Mah. 134016 Nolu Cad. No: 2E/E, Şahinbey/Gaziantep, Türkiye · ${MAIL}</p>`);

const TERMS = page('Kullanım Koşulları', `
<p>RGN AI ("Hizmet"), ${ORG} tarafından sunulan; içerik planlama, sosyal medya paylaşımı ve müşteri mesajlarını yönetme platformudur. Hizmeti kullanarak bu koşulları kabul etmiş olursunuz. English summary: You may use RGN AI only with accounts you own or are authorized to manage, you remain responsible for content you publish, and you must follow the rules of each connected platform (TikTok, YouTube, Meta).</p>
<h2>1. Hesaplar ve yetki</h2>
<p>Hizmete yalnızca sahibi olduğunuz veya yönetme yetkiniz bulunan hesapları bağlayabilirsiniz. Bağlantılar ilgili platformun resmî giriş ekranları üzerinden yapılır; şifreniz Hizmet tarafından istenmez ve saklanmaz.</p>
<h2>2. İçerik sorumluluğu</h2>
<p>Hizmet aracılığıyla paylaştığınız tüm içeriklerden siz sorumlusunuz. İçerikleriniz TikTok Topluluk Kuralları, YouTube Hizmet Şartları, Meta Platform Koşulları ve yürürlükteki mevzuata uygun olmalıdır. Paylaşımlar yalnızca sizin oluşturduğunuz veya onayladığınız plan doğrultusunda yapılır.</p>
<h2>3. Yapay zekâ çıktıları</h2>
<p>Yapay zekâ tarafından üretilen metinler hata içerebilir. Fiyat, garanti ve teknik bilgiler yalnızca sizin doğruladığınız bilgilere dayanır; yayımlamadan önce kontrol etmeniz önerilir.</p>
<h2>4. Yasaklı kullanım</h2>
<p>Spam, sahte etkileşim, yanıltıcı içerik, başkalarının hesaplarına yetkisiz erişim ve platform kurallarını ihlal eden her türlü kullanım yasaktır.</p>
<h2>5. Hizmetin değişmesi ve sona ermesi</h2>
<p>Hizmet özellikleri zaman içinde değişebilir. Hesabınızın bağlantısını istediğiniz zaman kaldırabilir, verilerinizin silinmesini isteyebilirsiniz.</p>
<h2>6. Sorumluluğun sınırı</h2>
<p>Hizmet "olduğu gibi" sunulur; üçüncü taraf platformların kesintilerinden veya kural değişikliklerinden kaynaklanan aksaklıklardan ${ORG} sorumlu tutulamaz.</p>
<h2>7. İletişim</h2>
<p>${MAIL}</p>`);

// Alan adı doğrulama dosyaları (TikTok geliştirici portalı URL önek doğrulaması)
const VERIFY_FILES: Record<string, string> = {
  'tiktokT2LYhBTBKjOIRwF7Y9vuvno9qA8h72FS.txt': 'tiktok-developers-site-verification=T2LYhBTBKjOIRwF7Y9vuvno9qA8h72FS',
};

export async function registerLegal(app: FastifyInstance) {
  for (const [f, body] of Object.entries(VERIFY_FILES)) app.get('/' + f, async (_req, reply) => reply.type('text/plain; charset=utf-8').send(body));
  for (const p of ['/gizlilik', '/privacy', '/gizlilik-politikasi']) app.get(p, async (_req, reply) => reply.type('text/html; charset=utf-8').send(PRIVACY));
  for (const p of ['/kosullar', '/terms', '/kullanim-kosullari']) app.get(p, async (_req, reply) => reply.type('text/html; charset=utf-8').send(TERMS));
}
