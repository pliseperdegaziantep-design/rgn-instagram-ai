// KISA VE ÖZ kuralı (Ferhat'ın kalıcı kuralı, 15.12.2026: "bu kadar detay vermesine gerek yok, kısa ve öz;
// müşteri sorduğuna cevap almalı"). Müşteriye giden her yanıt/taslak üreten prompt'a eklenir:
// Instagram/Facebook/YouTube/Threads yorum yanıtları, DM/gelen kutusu YZ taslağı, pazaryeri soru yanıtı,
// site botu (Plisa/salesbot), WhatsApp ve Messenger hattı.
// Kötü örnek: "Metrekare fiyatı nedir?" yorumuna 7 serinin montajlı + demonte m² fiyatı, kargo aralığı,
// ücretsiz kargo eşiği, 10 cm yuvarlama, 1 m² kuralı, üretim notu ve 3 soru yazmak.
// Fiyat doğruluğu kuralları (doğrulanmış bilgi / canlı fiyat / quote) aynen geçerlidir; bu kural yalnız uzunluğu sınırlar.

export type BrevityKind = 'yorum' | 'mesaj' | 'karma';

export const KISA_OZ_ORNEK =
  "Kötü: 'Metrekare fiyatı nedir?' sorusuna bütün serilerin montajlı ve demonte m² fiyatlarını, kargo ücretini, ücretsiz kargo sınırını, yuvarlama ve en az 1 m² kuralını, üretim notunu ve üç soru yazmak. " +
  "İyi: 'Fiyat seriye göre değişiyor, en çok tercih edilen Nova'nın m²'si X TL. Ölçünüzü DM'den yazarsanız net toplamı söyleyelim.' (X yerine doğrulanmış rakam)";

const YORUM_SATIRI = "\n- Herkese açık yorumda uzun fiyat listesi ve ayrıntı yok; detay için DM'e ya da WhatsApp'a davet et.";

/**
 * Müşteriye giden yanıtlar için KISA VE ÖZ kuralı.
 * yorum: herkese açık yorum/soru yanıtı; mesaj: DM, WhatsApp, site sohbeti; karma: kanal belli değil (görev taslakları).
 */
export function kisaOzKurali(kind: BrevityKind = 'mesaj') {
  const uzunluk = kind === 'yorum' ? 'en fazla 1-2 kısa cümle' : kind === 'karma' ? 'en fazla 2-3 kısa cümle (herkese açık yorum ya da soru yanıtında en fazla 1-2 cümle)' : 'en fazla 2-3 kısa cümle';
  return `KISA VE ÖZ (işletme sahibinin kalıcı kuralı, diğer biçim kurallarından önce gelir):
- Yanıt ${uzunluk}. Müşteri YALNIZCA sorduğu şeyin cevabını alır, fazlasını değil.
- Liste, madde, başlık yok; serilerin hepsinin fiyatını sıralama. Fiyat sorulursa (ve bu kanalda fiyat yazmak yasak değilse) yalnız sorulan serinin ya da en çok tercih edilen serinin fiyatını söyle.
- Kargo, yuvarlama, en az m², garanti, üretim süresi gibi ayrıntıları sorulmadıkça yazma.
- En fazla BİR soru ya da BİR yönlendirme.${kind === 'yorum' ? YORUM_SATIRI : kind === 'karma' ? YORUM_SATIRI + ' (Pazaryeri sorularında dış kanala yönlendirme yasak; orada talepteki kurala uy.)' : ''}
- SATIŞ YAKLAŞIMI (kısalık her zaman önce gelir): soruya dürüst ve açık cevap ver, uydurma; itirazda önce duyguyu kısa adlandır ("Bütçe önemli, anlıyorum"), sonra tek açık soru; ihtiyacı bilmiyorsan tek soru (nereye / ne için), biliyorsan tek net öneri + tek cümle neden; şikâyette önce kısa anlayış, sonra çözüm yolu (video iste, DM/WhatsApp'a al), herkese açık yerde tartışma yok; sosyal kanıt yalnız gerçek olan, sahte aciliyet yok; küçük bir sonraki adım öner, baskı yapma.
- ${KISA_OZ_ORNEK}`;
}

/** Yorum yanıtı taslağı için çıktı belirteci sınırı (JSON + kısa metin; kesilirse görev daha büyük payla yeniden dener). */
export const REPLY_MAX_TOKENS = 1500;
