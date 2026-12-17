// Hem kartın hem sunucunun kullandığı sürümlü sözlük. Gizli yapılandırma içermez.
export const SOURCE = 'ppg_ig11';
export const MISSING = 'DOĞRULANMASI GEREKEN BİLGİ';
export const GOALS_IG = {
  izlenme:'İlk saniyede durdurma', sure:'Ortalama izleme', son:'Sonuna kadar izleme',
  tekrar:'Tekrar izleme', paylasim:'Paylaşılabilir bilgi', kaydetme:'Kaydedilebilir rehber',
  format:'Yeni biçim deneyi', kanca:'Aynı gövdeye iki açılış', guven:'Marka güveni', reklam:'Meta kreatif adayı'
} as const;
export const FORMATS = { reels:'Reels', story:'Hikâye', carousel:'Kaydırmalı gönderi' } as const;
export const MATERIALS = ['Ferhat','Gerçek plise perde','Kanca','Kumaş numunesi','Profil','Metre','Cam balkon',
  'Pencere veya kapı','Atölye','Showroom'] as const;
export const CTA = {
  kaydet:'Sonra bakmak için kaydet.', paylas:'Birlikte karar vereceğin kişiye gönder.',
  yorum:'Kendi tercihini yoruma yaz.'
} as const;
export const CHECKS = ['Gerçek ürün, izinler ve malzemeler tamam', 'Vaat görüntüde karşılanıyor, iki açılış aynı faydayı anlatıyor',
  'Tek eylem, kapanış ve marka zamanı doğru', 'Kaynaksız teknik veya ticari iddia ve kişisel veri yok'] as const;
export const DECISIONS = ['Yapıyı koru','Aynı gövdeyle yeni kanca dene','Gövdeyi kısalt','Görsel kanıtı öne al','Biçimi değiştir','Veri bekle','Arşivle'] as const;
export const SCORE = {
  version:'ig-v2.1', model:'RGN İzleme Kalitesi • editoryal varsayım',
  dimensions:['İlk iki saniye','Görsel kanıt','Vaat uyumu','Akış','Fayda','Marka güvenliği'],
  max:[20,15,20,15,15,15]
} as const;
export const CLOSE = 'Evinize şimdiden hayırlı olsun.';
export const BRAND = {
  brand_memory_id:'ppg/instagram/production/v1', version:'v1', title:'Plise Perde Gaziantep çekim dili',
  category:'üretim', source:{type:'KULLANICI BEYANI',document:'RGNfix Instagram v1.1',section:'§7, §13 ve son kullanıcı düzeltmesi',
    owner:'Çalışma alanı kullanıcısı',date:'2026-12-17',access:'Belge sağlandı',note:'Yalnız yaratıcı yönlendirme'},
  verification:{status:'KULLANICI BEYANI',at:null,by:null,method:null,matchedSection:null},
  validFrom:'2026-12-17',lastReview:null,lastReviewer:null,nextReview:null,previous:null,
  rules:['Yalnız Ferhat, rol ve skeç yok. Gerçek çekim. İlk karede yüz, ürün hareketi ve somut fayda birlikte.',
    'İlk kelimeden sözcük sözcük altyazı. Vurgu #F5B800. Tek çağrı. Logo ve marka yalnız kapanışta.',
    'Selam, korku, kayıp, kıtlık ve rakip kötüleme yok. Kapak en fazla dört kelime.',
    'Almadan önce 3 şey numarasız kalır. İzolasyon rakamı ve süre vaadi yok.'],
  close:CLOSE, commercial:MISSING
} as const;
export const DEFINITIONS = {
  version:'ig-manual-1.2', document:'RGNfix Instagram v1.1 §15',documentDate:'2026-12-17', source:'https://www.facebook.com/help/instagram/202865988324236',
  sourceDate:'2026-12-17',verifiedAt:'2026-12-17', access:'17.12.2026 tarihinde Instagram Yardım Merkezi sayfası açılıp okundu; ortalama izleme tanımı eşleşti.',
  verification:'DOĞRULANMIŞ', section:'Available insights for reels • v1.1 §15',
  views:'Başlatmalar ve geçerli tekrarlar. Tekil kişi sayısı değildir.',
  reach:'En az bir kez gören tahmini tekil hesap sayısı.',
  avgSeconds:'Tekrarlar dahil izleme saniyesi / ilk görüntüleme sayısı. Yalnız Reels için yerel hesap. Toplam görüntüleme payda olamaz.',
  saved:'Kaydetme sayısı', shares:'Paylaşım sayısı', duration:'Gerçek video süresi, saniye'
} as const;
export const STAGES = {
  input:'Girdi doğrulama', brand:'Marka hafızası', source:'Kaynaklar', context:'Fikir bağlamı',
  prompt:'İstek hazırlığı', response:'Yanıt alma', schema:'Yanıt biçimi', safety:'Marka ve malzeme',
  score:'Puan tutarlılığı', save:'Taslağı kaydetme'
} as const;
export const ERRORS = {
  PROVIDER:'Gerçek sağlayıcı hazır değil. Bu ön kontrolde dış çağrı başlatılmadı.',
  INPUT:'Ferhat ve gerçek ürünü seç. Kullanmayacağın malzemeyi listeden çıkar.',
  SOURCE:'Kaynak yüklenemedi. Bağlantı ve yetkiyi kontrol et.', BUDGET:'Üretim iznini ve bütçeyi kontrol et.',
  TIMEOUT:'Yanıt zamanında alınamadı.', CONNECTION:'Üretim hizmetine ulaşılamadı.',
  SHAPE:'Yanıtta gereken sahneler veya alanlar eksik.', BRAND:'Marka, açılış veya tek çağrı kuralına uymayan metin elendi.',
  CLAIM:'İnceleme veya eşleşen geçerli kanıt eksik. Kullanım kapalı.',
  MATERIAL:'Seçilmeyen malzeme gerekiyor. Yalnız mevcut ürünü gösteren bir çekim dene.',
  REPEAT:'Konu, kanıt veya kanca tekrarlandı. Başka bir izleyici ihtiyacı seç.',
  SCORE:'Puan ayrıntılarını kontrol et.', SAVE:'Kayıt tamamlanamadı. Önce listeyi yenile.',
  PARTIAL:'Bazı fikirler eksik kaldı.', UNKNOWN:'Aşama tamamlanamadı. İş kodunu sakla.'
} as const;

export const DIRECTIONS={
  auto:'Üç ayrı anlatım yaklaşımı dene.',
  proof:'Önce sonucu göster. İzleyicinin bu sonuca nasıl ulaşıldığını kendi gözüyle kontrol edebileceği bir hareket kur.',
  compare:'Kadrajı ve ışığı sabit tut. Karşılaştırmada tek bir görsel özelliği değiştir. Farkın neden önemli olduğunu göster.',
  question:'İlk karede gözle cevaplanabilecek tek bir soru kur. Cevabı yazıyla açıklamadan önce gerçek ürün üzerinde görünür kıl.'
} as const;
export const INTENT={
  izlenme:'İlk görüntü ve ilk söz aynı somut faydayı anlatsın. Açılışta neyin fark edileceğini yaz.',
  sure:'Her kesmede önceki görüntüyü anlamlandıran bir bilgi ver. Ortalama izlemeyi gerçek süreyle birlikte incele.',
  son:'Vaat edilen sonucu kapanıştan önce kanıtla. Bitişe erişim bilinmiyorsa tamamlanma çıkarımı yapma.',
  tekrar:'Hareketi başlangıç karesine doğal biçimde bağla. Tekrar verisi yoksa tekrar izlendiğini söyleme.',
  paylasim:'İki kişinin ortak kararına yardımcı olacak bir fark göster. Erişim ve paylaşımı ayrı incele.',
  kaydetme:'Sonradan gözle kontrol edilebilecek kısa bir ayrım göster. Kaydetme ve erişimi ayrı incele.',
  format:'Aynı faydayı farklı görsel yapılarda araştır. Farklı biçimler arasında doğrudan kazanan seçme.',
  kanca:'Yeni gövdeyi sabit tutarak iki açılış tasarla. Eski görüntüyle eşleşme varsayma.',
  guven:'İzleyicinin kendi gözlemiyle sınayabileceği bir gösterim kur. Ürün üstünlüğü iddiası kullanma.',
  reklam:'Yalnız kreatif hipotez oluştur. Bütçe, yayın veya reklam performansı önerme.'
} as const;
