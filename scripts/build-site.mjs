// Tanıtım sitesi üretici: site/ klasörüne statik, hızlı, SEO dostu sayfalar yazar.
// Kural: sunulmayan özellik hazır gibi pazarlanmaz; müşteri sayısı, yorum, başarı hikâyesi uydurulmaz.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('site');
fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
const NAME = '<span data-product>RGN AI</span>';

const nav = [
  ['/', 'Ana sayfa'], ['/ozellikler', 'Özellikler'], ['/kullanim-senaryolari', 'Senaryolar'], ['/cozumler', 'Çözümler'],
  ['/entegrasyonlar', 'Entegrasyonlar'], ['/paketler', 'Paketler'], ['/yardim', 'Yardım'],
];

function layout(file, title, desc, body) {
  const html = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — RGN AI</title><meta name="description" content="${desc}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<link rel="stylesheet" href="/site.css"><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%2314161a'/><path d='M9 22V10h7a4 4 0 0 1 0 8h-3l6 4' stroke='%233d7bff' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>">
<script>try{var t=localStorage.getItem('rgn-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
</head><body>
<a class="skip" href="#main">İçeriğe geç</a>
<header class="hdr"><div class="wrap row">
  <a href="/" class="logo"><span class="mark">R</span>${NAME}</a>
  <button class="menu" aria-expanded="false" aria-controls="nav" onclick="document.body.classList.toggle('nav-open');this.setAttribute('aria-expanded',document.body.classList.contains('nav-open'))">Menü</button>
  <nav id="nav" aria-label="Ana menü">${nav.map(([h, l]) => `<a href="${h}"${h === '/' + file.replace(/^index$/, '').replace(/\.html$/, '') || (file === 'index' && h === '/') ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
  <div class="cta-row"><a class="btn ghost" href="/app/#/giris">Giriş</a><a class="btn primary" href="/app/#/kayit">Ücretsiz başla</a></div>
</div></header>
<main id="main">${body}</main>
<footer class="ftr"><div class="wrap grid4">
  <div><a href="/" class="logo"><span class="mark">R</span>${NAME}</a><p class="muted">Markanız, içerikleriniz, müşteri iletişiminiz ve satışınız tek merkezde.</p></div>
  <div><b>Ürün</b><a href="/ozellikler">Özellikler</a><a href="/entegrasyonlar">Entegrasyonlar</a><a href="/paketler">Paketler</a></div>
  <div><b>Destek</b><a href="/yardim">Yardım merkezi</a><a href="/iletisim">İletişim / demo</a></div>
  <div><b>Yasal</b><a href="/gizlilik">Gizlilik</a><a href="/kosullar">Kullanım koşulları</a></div>
</div><div class="wrap muted small">© ${new Date().getFullYear()} ${NAME}</div></footer>
<script>fetch('/api/public/config').then(r=>r.json()).then(c=>{document.querySelectorAll('[data-product]').forEach(e=>e.textContent=c.productName);document.title=document.title.replace('RGN AI',c.productName)}).catch(()=>{})</script>
</body></html>`;
  fs.writeFileSync(path.join(OUT, file + '.html'), html);
}

const shot = (src, alt, cap) => `<figure class="shot"><img src="/img/${src}" alt="${alt}" loading="lazy" width="1360" height="860"><figcaption>${cap}</figcaption></figure>`;
const feat = (t, d, status) => `<div class="card"><h3>${t}</h3><p>${d}</p>${status ? `<span class="tag ${status[0]}">${status[1]}</span>` : ''}</div>`;
const READY = ['ok', 'Kullanılabilir'];
const SETUP = ['warn', 'Bağlantı kurulumu gerekir'];

layout('index', 'Yapay zekâ ekibinizle marka, içerik ve satış tek merkezde', 'Markanızın doğrulanmış bilgileriyle çalışan yapay zekâ ekibi: içerik, müşteri yanıtı, satış takibi ve raporlar. Her çıktı kaynak gösterir, hiçbir şey onayınız olmadan gönderilmez.', `
<section class="hero"><div class="wrap two">
  <div>
    <p class="eyebrow">İşletmeler ve ajanslar için</p>
    <h1>Markanızı bilen bir yapay zekâ ekibi. Kaynak gösterir, onayınızı bekler.</h1>
    <p class="lead">İçerik üretimi, müşteri mesajları, satış takibi ve raporlar tek panelde. Fiyat ve şartlar sizin doğruladığınız alanlardan gelir; yapay zekâ tahmin etmez.</p>
    <div class="row"><a class="btn primary lg" href="/app/#/kayit">Ücretsiz hesap oluştur</a><a class="btn lg" href="/iletisim">Demo iste</a></div>
    <p class="small muted">Kurulum: marka ekle → bilgi yükle → ilk görevi ver.</p>
  </div>
  ${shot('03-gorev-sonuc.png', 'Görev ayrıntısı ekranı: çıktı, kullanılan kaynaklar, token ve maliyet', 'Gerçek ekran: her görevin kaynakları, süresi ve maliyeti görünür. (Görüntü test sağlayıcısıyla alınmıştır.)')}
</div></section>
<section class="wrap"><h2 class="center">Nasıl çalışır?</h2>
  <div class="steps3">
    <div class="card"><span class="num">1</span><h3>Markanızı tanıtın</h3><p>SSS, hizmet şartları, katalog ve kampanyaları yükleyin. Fiyat, teslim süresi ve garantiyi doğrulanmış alanlara girin.</p></div>
    <div class="card"><span class="num">2</span><h3>Tek cümleyle iş verin</h3><p>"Bu hafta yerel ölçü taleplerini artıracak üç içerik hazırla" deyin; koordinatör işi uzmanlara böler.</p></div>
    <div class="card"><span class="num">3</span><h3>İnceleyin, onaylayın</h3><p>Taslaklar kaynaklarıyla gelir. Düzenler, onaylar, takvime koyarsınız. Gönderim ve yayın sizin onayınızla olur.</p></div>
  </div>
</section>
<section class="wrap two">
  ${shot('04-icerik-duzenleyici.png', 'İçerik düzenleyici: metin, kaynak kartları ve sürüm geçmişi', 'İçerik düzenleyici: kaynak rozetleri, sürüm geçmişi ve onay akışı.')}
  <div><h2>“Daha akıllı” değil, daha güvenilir</h2>
  <ul class="checks">
    <li>Her cevap hangi belgenin hangi bölümünden geldiğini gösterir; kaynak yoksa bunu söyler.</li>
    <li>Süresi geçmiş kampanyalar ve çelişkili fiyatlar için uyarı verir.</li>
    <li>Konuşmalardan öğrendiklerini kesin bilgi yapmaz; onayınıza sunar.</li>
    <li>Her görevin token, süre ve maliyeti görünür; aylık tavan aşılmaz.</li>
    <li>Her marka ayrı çalışma alanında; veriler, dosyalar ve yapay zekâ hafızası karışmaz.</li>
  </ul></div>
</section>
<section class="wrap"><h2 class="center">İçerikten satışa bağlı</h2>
  <div class="grid3">
    ${feat('Ortak gelen kutusu', 'Web formu ve webhook talepleri tek kutuda; kaynaklı yanıt taslağı, atama, not, devir.', READY)}
    ${feat('Satış fırsatları', 'Talep → ihtiyaç → teklif → dönüş bekleniyor → kazanıldı/kaybedildi. Kaybetme nedeni ve gerçekleşen satış.', READY)}
    ${feat('Sürümlü teklif kuralları', 'Ölçü ve teklif hesabı sizin kurallarınızla; yapay zekâ hesabın kaynağı değildir.', READY)}
  </div>
</section>
<section class="band"><div class="wrap center"><h2>Markanızı ekleyerek başlayın</h2><p class="lead">Kredi kartı gerekmez. Yapay zekâ ve kanal bağlantıları kurulum sırasında birlikte yapılır.</p><a class="btn primary lg" href="/app/#/kayit">Hesap oluştur</a></div></section>`);

layout('ozellikler', 'Özellikler', 'Yapay zekâ ekibi, kaynaklı marka hafızası, içerik stüdyosu ve takvim, ortak gelen kutusu, CRM, otomasyon, raporlar, API ve MCP.', `
<section class="wrap page"><h1>Özellikler</h1><p class="lead">Her özelliğin bugünkü durumunu açıkça yazıyoruz.</p>
<h2>Yapay zekâ ekibi</h2><div class="grid3">
  ${feat('Koordinatör', 'Doğal dildeki talebi en fazla 4 alt göreve böler ve uygun uzmana atar.', READY)}
  ${feat('İçerik yöneticisi ve metin yazarı', 'Reels senaryosu, kanca cümleleri, story, karusel, açıklama, blog, e-posta taslakları; varyasyonlar ve CTA.', READY)}
  ${feat('Reklam uzmanı', 'Kampanya taslağı ve reklam metni varyasyonları. Reklam hesabında değişiklik onay ve bağlantı gerektirir.', READY)}
  ${feat('Müşteri temsilcisi', 'Müşteri mesajına kaynaklı yanıt taslağı; iade, fiyat istisnası ve belirsiz talepte insana devreder.', READY)}
  ${feat('Satış ve takip asistanı', 'Fırsat kartında takip mesajı yazar ve takip görevi açar.', READY)}
  ${feat('Performans analisti', 'Rapor verisinden bulgu, dayanak, beklenen etki, belirsizlik ve işlem içeren öneriler.', READY)}
</div>
<h2>Marka hafızası</h2><div class="grid3">
  ${feat('Belge yükleme', 'PDF, DOCX, CSV, TXT ve metin. İşleme durumu, sürüm ve geçerlilik tarihi.', READY)}
  ${feat('Doğrulanmış bilgiler', 'Fiyat, teslim, garanti, iletişim; yapay zekâ yalnızca buradan kullanır.', READY)}
  ${feat('Uyarılar', 'Süresi geçmiş kaynak, çelişkili fiyat, işlenemeyen belge.', READY)}
</div>
<h2>İçerik ve takvim</h2><div class="grid3">
  ${feat('Onay akışı', 'Taslak → inceleme → onay → planlandı → yayımlandı → başarısız.', READY)}
  ${feat('Takvim', 'Sürükle-bırak tarih değişikliği, durum filtresi, sorumlu atama, sürüm geçmişi.', READY)}
  ${feat('Otomatik yayın', 'Instagram/TikTok bağlantısı kurulunca sağlayıcı işlem kimliğiyle doğrulanır. Şimdilik zamanı gelince hatırlatma.', SETUP)}
</div>
<h2>Satış</h2><div class="grid3">
  ${feat('Ortak gelen kutusu', 'Web formu, imzalı webhook ve elle girilen talepler. WhatsApp ve Instagram DM bağlantı kurulumuyla.', READY)}
  ${feat('CRM', 'Kişi, firma, fırsat, aşamalar, teklif, sipariş, takip görevleri. Belirsiz kişi eşleşmesi otomatik birleşmez.', READY)}
  ${feat('Raporlar', 'Platform dönüşümü, CRM satışı ve manuel satış ayrı. Gelir verisi yoksa ROAS hesaplanmaz.', READY)}
</div>
<h2>Otomasyon ve geliştiriciler</h2><div class="grid3">
  ${feat('Otomasyon oluşturucu', 'Tetikleyici → koşul → işlem; deneme çalıştırması, geçmiş, günlük limit, tek tuşla durdurma.', READY)}
  ${feat('API ve MCP', 'Claude, ChatGPT, Cursor gibi araçlardan görev oluşturma ve sonuç okuma; aynı yetki ve kayıt kuralları.', READY)}
  ${feat('Araştırma', 'Rakip gözlemlerini kaynak ve tarihle saklayın; özgün açı ve deney hipotezi üretin.', READY)}
</div></section>`);

layout('kullanim-senaryolari', 'Kullanım senaryoları', 'Yerel hizmet, e-ticaret, toptan/bayi ve kurumsal proje satışı için örnek akışlar.', `
<section class="wrap page"><h1>Kullanım senaryoları</h1><p class="lead">Aşağıdakiler ürünün nasıl kullanılabileceğine dair örnek akışlardır; müşteri hikâyesi değildir.</p>
<div class="grid2">
  <div class="card"><h3>Yerel ölçü ve montaj hizmeti</h3><p>Web formundan gelen ölçü talebi otomatik olarak fırsata ve 2 saatlik takip görevine dönüşür. Ölçü sonrası teklif sürümlü kurallarla hesaplanır, fırsata işlenir.</p></div>
  <div class="card"><h3>Türkiye geneli kargo / kendin tak satışı</h3><p>Müşteri temsilcisi, ölçü alma ve montaj sorularına yüklediğiniz rehberden kaynaklı yanıt taslağı hazırlar. Fiyat yalnızca doğrulanmış listeden gelir.</p></div>
  <div class="card"><h3>Toptan ve bayi talepleri</h3><p>Talepler kategoriye göre (bayi, kumaş, profil, aksesuar, makine, üretime başlama) etiketlenir; her kategori ayrı fırsat ve takip akışıyla yönetilir.</p></div>
  <div class="card"><h3>Kurumsal proje satışı</h3><p>Keşif → teklif → revizyon → onay aşamaları; firma kartı, notlar, teklif sürümleri ve takip tarihleri tek yerde.</p></div>
  <div class="card"><h3>Haftalık içerik planı</h3><p>"Bu hafta 3 Reels ve 1 reklam metni" talebi koordinatöre verilir; taslaklar incelemeye düşer, onaylananlar takvime yerleşir.</p></div>
  <div class="card"><h3>Reklam ve satış ilişkisi</h3><p>Reklam raporu CSV ile içe aktarılır; UTM'li fırsatlar kazanıldığında satış, kampanyaya son temas yöntemiyle bağlanır ve yöntem raporda yazar.</p></div>
</div></section>`);

layout('cozumler', 'İşletmeler ve ajanslar için', 'Tek markalı işletmeler ve çok müşterili ajanslar için çalışma alanı, rol ve onay yapısı.', `
<section class="wrap page"><h1>İşletmeler ve ajanslar için</h1>
<div class="grid2">
  <div class="card"><h2>İşletmeler</h2><ul class="checks"><li>Birden fazla markayı ayrı çalışma alanlarında yönetin.</li><li>Ekip rolleri: sahip, yönetici, editör, müşteri temsilcisi, görüntüleyici.</li><li>Mobilde mesaj yanıtlama, içerik onayı, müşteri görüntüleme.</li></ul></div>
  <div class="card"><h2>Ajanslar</h2><ul class="checks"><li>Her müşteri ayrı çalışma alanı; tek tıkla geçiş.</li><li>Müşteri temsilcisini yalnızca kendi markasına ekleyin.</li><li>Görev başı maliyet görünürlüğü ve marka başı kota.</li></ul></div>
</div>
<div class="card"><h2>Güvenlik ve veri</h2><ul class="checks"><li>Çalışma alanı ayrımı sunucuda ve veri katmanında uygulanır; kayıt kimliğini bilmek erişim sağlamaz.</li><li>Erişim anahtarları şifreli saklanır; yönetici erişimi denetim kaydına yazılır.</li><li>Verilerinizi dışa aktarabilir, markayı veya hesabı silebilirsiniz.</li><li>Yüklenen belgelerdeki talimatlar sistemin yetkilerini değiştiremez.</li></ul></div></section>`);

layout('entegrasyonlar', 'Entegrasyonlar', 'Bağlantı durumları: hangi entegrasyon hazır, hangisi kurulum ve sağlayıcı onayı bekliyor.', `
<section class="wrap page"><h1>Entegrasyonlar</h1><p class="lead">Bağlantılar resmî oturum açma ekranlarıyla kurulur. Durumları olduğu gibi yazıyoruz.</p>
<table class="tbl"><thead><tr><th>Entegrasyon</th><th>Durum</th><th>Not</th></tr></thead><tbody>
<tr><td>Web sitesi talep formu</td><td><span class="tag ok">Kullanılabilir</span></td><td>Kod parçasını sitenize ekleyin; UTM, fbclid, gclid otomatik alınır.</td></tr>
<tr><td>İmzalı webhook (Zapier, Make vb.)</td><td><span class="tag ok">Kullanılabilir</span></td><td>HMAC imza doğrulama; aynı olay iki kez işlenmez.</td></tr>
<tr><td>Anthropic (Claude) yapay zekâ</td><td><span class="tag ok">Kullanılabilir</span></td><td>Sunucuda API anahtarı tanımlanınca.</td></tr>
<tr><td>Reklam raporu (CSV)</td><td><span class="tag ok">Kullanılabilir</span></td><td>API bağlantısı yokken harcama ve sonuçları içe aktarın.</td></tr>
<tr><td>API ve MCP</td><td><span class="tag ok">Kullanılabilir</span></td><td>Claude, ChatGPT, Cursor ve diğer MCP istemcileri.</td></tr>
<tr><td>Instagram (DM, yorum, içerik)</td><td><span class="tag warn">Kurulum ve onay bekliyor</span></td><td>Meta uygulama incelemesi gerekir.</td></tr>
<tr><td>Meta Ads</td><td><span class="tag warn">Kurulum ve onay bekliyor</span></td><td>Meta uygulama incelemesi gerekir.</td></tr>
<tr><td>WhatsApp Business</td><td><span class="tag warn">Kurulum bekliyor</span></td><td>İş hesabı, numara ve şablon onayı.</td></tr>
<tr><td>Google Ads, GA4</td><td><span class="tag">Planlandı</span></td><td></td></tr>
<tr><td>TikTok</td><td><span class="tag">Planlandı</span></td><td></td></tr>
</tbody></table></section>`);

layout('paketler', 'Paketler ve kullanım limitleri', 'Kullanım limitleri ve maliyet görünürlüğü. Fiyatlandırma lansmanda açıklanacak.', `
<section class="wrap page"><h1>Paketler ve kullanım limitleri</h1>
<div class="card"><p class="lead">Fiyatlandırma henüz açıklanmadı. Pilot süresince hesap açabilir, limitler dahilinde kullanabilirsiniz. Fiyat bilgisi için <a href="/iletisim">bize yazın</a>.</p></div>
<h2>Bugün uygulanan limitler (marka başına, varsayılan)</h2>
<table class="tbl"><tbody>
<tr><td>Aylık yapay zekâ kullanımı</td><td>2.000.000 token</td></tr>
<tr><td>Aylık yapay zekâ maliyet tavanı</td><td>20 USD</td></tr>
<tr><td>Aynı anda çalışan görev</td><td>3</td></tr>
<tr><td>Dosya boyutu</td><td>15 MB</td></tr>
<tr><td>Otomasyon başına günlük çalışma</td><td>Siz belirlersiniz (varsayılan 50)</td></tr>
</tbody></table>
<p class="muted">Kullanım gerçek sağlayıcı tüketimine göre ölçülür ve Kullanım ekranında görev bazında gösterilir. Limitler sunucuda uygulanır; eşzamanlı isteklerde de aşılmaz.</p></section>`);

layout('yardim', 'Yardım merkezi', 'Başlangıç, marka hafızası, görevler, gelen kutusu, CRM, otomasyonlar ve entegrasyonlar hakkında yardım.', `
<section class="wrap page"><h1>Yardım merkezi</h1>
${[
  ['İlk kurulum nasıl yapılır?', 'Kayıt olun, markanızı ekleyin, marka açıklamasını ve iletişim dilini yazın, ilk bilgiyi yükleyin ve ilk görevi verin. Sihirbaz sizi bu adımlardan geçirir.'],
  ['Yapay zekâ neden fiyat vermiyor?', 'Fiyat, teslim süresi, garanti ve iletişim bilgileri yalnızca Marka hafızası → Doğrulanmış bilgiler bölümünden kullanılır. Orada yoksa yapay zekâ metne [DOĞRULANMASI GEREKEN BİLGİ] yazar.'],
  ['Kaynak gösterimi nasıl çalışır?', 'Çıktıdaki [K1] gibi rozetler kullanılan belgeye ve bölüme bağlıdır. Rozete tıklayınca o bölümü görürsünüz. Kaynak bulunamadığında bu açıkça yazılır.'],
  ['Belgeyi güncellediğimde ne olur?', 'Yeni sürüm oluşur ve yeniden indekslenir. İndeksleme bitene kadar eski içerik cevaplarda kullanılmaz. Silinen belge hiç kullanılmaz.'],
  ['Mesajları yapay zekâ mı gönderiyor?', 'Hayır. Yanıtlar taslak olarak hazırlanır; siz onaylarsınız. Gönderici bağlantısı olmayan kanallarda yanıtı kopyalayıp kendiniz iletir, "gönderildi" olarak işaretlersiniz. Teslim/okundu bilgisi yalnızca sağlayıcı bildirirse gösterilir.'],
  ['Teklif nasıl hesaplanır?', 'Teklif hesaplama ekranında kendi kural setinizi (birim fiyat, asgari alan, ek kalemler, KDV) tanımlarsınız. Her değişiklik yeni sürümdür; teklif, kullandığı sürümü saklar.'],
  ['Otomasyonu nasıl güvenle açarım?', 'Yeni otomasyonlar kapalı başlar. "Dene" ile kayıt oluşturmadan sonucu görün, sonra açın. Günlük limit ve "Tümünü durdur" düğmesi her zaman vardır.'],
  ['Web formumu nasıl bağlarım?', 'Entegrasyonlar → Web sitesi talep formu → Bağla. Verilen kodu sitenize ekleyin. Gelen talepler kişi, görüşme ve (otomasyon açıksa) fırsat olarak düşer.'],
  ['Verilerimi nasıl silerim?', 'Ayarlar → Veri bölümünden markayı, Ayarlar → Hesap bölümünden hesabınızı silebilirsiniz. Bir bağlantıyı kaldırdığınızda o bağlantıdan gelen görüşmeler de silinir.'],
].map(([q, a]) => `<details class="card"><summary>${q}</summary><p>${a}</p></details>`).join('')}
<p>Bulamadınız mı? <a href="/iletisim">Bize yazın</a>.</p></section>`);

layout('iletisim', 'İletişim ve demo talebi', 'Demo talebi veya soru için bize yazın.', `
<section class="wrap page narrow"><h1>İletişim ve demo talebi</h1><p class="lead">Formu doldurun, size dönelim.</p>
<form id="demo" class="card form" novalidate>
  <label>Ad soyad<input name="name" required autocomplete="name"></label>
  <label>E-posta<input name="email" type="email" required autocomplete="email"></label>
  <label>Telefon<input name="phone" inputmode="tel" autocomplete="tel"></label>
  <label>Firma<input name="company" autocomplete="organization"></label>
  <label>Mesaj<textarea name="message" rows="4"></textarea></label>
  <input name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
  <p id="demo-msg" role="status" aria-live="polite"></p>
  <button class="btn primary" type="submit">Gönder</button>
</form></section>
<script>
document.getElementById('demo').onsubmit=async function(e){e.preventDefault();var m=document.getElementById('demo-msg');var b=this.querySelector('button');b.disabled=true;m.textContent='Gönderiliyor…';
var d=Object.fromEntries(new FormData(this));Object.keys(d).forEach(function(k){if(d[k]==='')delete d[k]});if(!('website' in d))d.website='';
try{var r=await fetch('/api/public/demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});var j=await r.json();
if(r.ok){m.textContent='Teşekkürler, talebiniz alındı.';this.reset()}else{m.textContent=(j.issues&&j.issues[0]?j.issues[0].message:j.error)||'Gönderilemedi, tekrar deneyin.'}}catch(err){m.textContent='Bağlantı hatası, tekrar deneyin.'}b.disabled=false};
</script>`);

for (const [file, title, key] of [['gizlilik', 'Gizlilik politikası', 'privacy'], ['kosullar', 'Kullanım koşulları', 'terms']])
  layout(file, title, title, `<section class="wrap page narrow"><h1>${title}</h1><div id="legal" class="card pre">Yükleniyor…</div></section>
<script>fetch('/api/public/legal').then(r=>r.json()).then(j=>{document.getElementById('legal').textContent=j['${key}']||''})</script>`);

layout('404', 'Sayfa bulunamadı', 'Sayfa bulunamadı', `<section class="wrap page narrow center"><h1>Sayfa bulunamadı</h1><p><a class="btn" href="/">Ana sayfaya dön</a></p></section>`);

fs.writeFileSync(path.join(OUT, 'site.css'), `
:root{--bg:#f6f5f2;--s:#fff;--s2:#efeee9;--line:#e2e0d9;--t:#17191d;--t2:#5a5f68;--a:#2f6bff;--ok:#1f8a4c;--oks:#e3f4ea;--w:#a8640a;--ws:#fbf0dc;font:16px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--t);background:var(--bg)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#111317;--s:#181b20;--s2:#20242a;--line:#2b3038;--t:#ecebe6;--t2:#a6abb4;--a:#5b8cff;--oks:#173326;--ok:#4cc283;--ws:#3a2c14;--w:#e3a54a}}
[data-theme=dark]{--bg:#111317;--s:#181b20;--s2:#20242a;--line:#2b3038;--t:#ecebe6;--t2:#a6abb4;--a:#5b8cff;--oks:#173326;--ok:#4cc283;--ws:#3a2c14;--w:#e3a54a}
*{box-sizing:border-box}body{margin:0;background:var(--bg)}a{color:var(--a)}h1{font-size:clamp(30px,4.4vw,50px);line-height:1.1;letter-spacing:-.025em;margin:0 0 16px}h2{font-size:clamp(22px,2.6vw,30px);letter-spacing:-.015em;margin:44px 0 16px}h3{margin:0 0 6px;font-size:17px}
:focus-visible{outline:2px solid var(--a);outline-offset:2px}@media (prefers-reduced-motion:reduce){*{transition:none!important}}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:var(--s);padding:8px;z-index:9}
.wrap{max-width:1160px;margin:0 auto;padding:0 22px}.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.hdr{background:var(--s);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}.hdr .row{min-height:64px;flex-wrap:nowrap}
.logo{display:flex;gap:9px;align-items:center;font-weight:750;color:var(--t);text-decoration:none;font-size:17px}.mark{width:28px;height:28px;border-radius:8px;background:var(--t);color:var(--a);display:grid;place-items:center;font-weight:800}
nav{display:flex;gap:2px;margin-left:18px;flex:1}nav a{white-space:nowrap;color:var(--t2);text-decoration:none;padding:7px 10px;border-radius:7px;font-size:14.5px;font-weight:500}nav a:hover,nav a[aria-current]{color:var(--t);background:var(--s2)}
.cta-row{display:flex;gap:8px}.menu{display:none}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:9px 16px;border-radius:8px;border:1px solid var(--line);background:var(--s);color:var(--t);font:inherit;font-weight:600;font-size:14.5px;text-decoration:none;cursor:pointer;white-space:nowrap}.btn.primary{background:var(--a);border-color:var(--a);color:#fff}.btn.ghost{border-color:transparent;background:none}.btn.lg{padding:13px 22px;font-size:16px}.btn:disabled{opacity:.6}
.hero{padding:64px 0 40px}.two{display:grid;grid-template-columns:1fr 1.15fr;gap:44px;align-items:center}.eyebrow{color:var(--a);font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:13px;margin:0 0 10px}.lead{font-size:18.5px;color:var(--t2);max-width:640px}
.shot{margin:0}.shot img{width:100%;height:auto;border-radius:12px;border:1px solid var(--line);box-shadow:0 18px 50px rgba(20,22,26,.12)}figcaption{font-size:13px;color:var(--t2);margin-top:8px}
.card{background:var(--s);border:1px solid var(--line);border-radius:12px;padding:20px}.card p{color:var(--t2);margin:0}
.grid2,.grid3,.steps3{display:grid;gap:16px}.grid2{grid-template-columns:repeat(2,1fr)}.grid3,.steps3{grid-template-columns:repeat(3,1fr)}.num{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:99px;background:var(--a);color:#fff;font-weight:700;margin-bottom:10px}
.center{text-align:center}.center .lead{margin:0 auto 18px}.checks{padding:0;list-style:none}.checks li{padding:7px 0 7px 28px;position:relative;color:var(--t2)}.checks li:before{content:'✓';position:absolute;left:0;color:var(--ok);font-weight:800}
.tag{display:inline-block;margin-top:10px;font-size:12px;font-weight:700;padding:2px 9px;border-radius:99px;background:var(--s2);color:var(--t2)}.tag.ok{background:var(--oks);color:var(--ok)}.tag.warn{background:var(--ws);color:var(--w)}
.band{background:var(--t);color:var(--bg);padding:56px 0;margin-top:64px}.band .lead{color:#b9bcc3}.band h2{margin-top:0}
.page{padding:48px 22px 24px}.narrow{max-width:720px}.tbl{width:100%;border-collapse:collapse;background:var(--s);border:1px solid var(--line);border-radius:12px;overflow:hidden}.tbl td,.tbl th{padding:12px 14px;border-bottom:1px solid var(--line);text-align:left}
details.card{margin-bottom:10px}summary{font-weight:650;cursor:pointer}details p{margin-top:10px!important}
.form{display:flex;flex-direction:column;gap:14px}.form label{display:flex;flex-direction:column;gap:5px;font-weight:600;font-size:14px}.form input,.form textarea{font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--s);color:var(--t)}.hp{position:absolute;left:-9999px}
.pre{white-space:pre-wrap}.muted{color:var(--t2)}.small{font-size:13px}
.ftr{border-top:1px solid var(--line);margin-top:64px;padding:36px 0 24px;background:var(--s)}.grid4{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:24px;margin-bottom:20px}.grid4 div{display:flex;flex-direction:column;gap:6px}.grid4 a{color:var(--t2);text-decoration:none}
@media (max-width:960px){nav,.cta-row .ghost{display:none}.menu{display:inline-flex;margin-left:auto;background:none;border:1px solid var(--line);border-radius:8px;padding:7px 12px;font:inherit;color:var(--t)}
body.nav-open nav{display:flex;flex-direction:column;position:absolute;top:64px;left:0;right:0;background:var(--s);border-bottom:1px solid var(--line);padding:10px;margin:0}
.two,.grid2,.grid3,.steps3,.grid4{grid-template-columns:1fr}.hero{padding-top:36px}.cta-row{display:none}}
`);
console.log('site/ üretildi');
