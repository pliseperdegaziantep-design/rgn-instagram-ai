import { describe, it, expect } from 'vitest';
import { isCritical, sameTopic } from '../server/learning.js';

describe('kritik olanı sor süzgeci', () => {
  it('sahibinin karar vereceği konuları kritik sayar', () => {
    for (const t of ['Ücretsiz keşif kapsamındaki ilçelerin güncel listesi bilgi tabanına eklensin.', 'Avrupa teslim süresi kaç iş günü?', 'Garanti kumaş solmasını kapsıyor mu?', 'En fazla kaç cm genişlikte perde üretiliyor?'])
      expect(isCritical(t), t).toBe(true);
  });
  it('yanıt kalıbı, üslup ve içerik önerilerini sormaz', () => {
    for (const t of ['Dar ölçülü (30 cm gibi) siparişler için kısa bir pazaryeri yanıt kalıbı eklenmeli.', "Pazaryeri yanıtları için 'listede olmayan veya yarım santimli ölçü' kalıbı eklenmeli", 'Bu konuda bir Reels senaryosu yazılabilir.', 'Fiyat sorularına kısa bir yanıt kalıbı eklenebilir.', 'Trendyol ölçü seçeneklerinin nasıl çalıştığı bilgi tabanına doğrulanmış olarak eklenmeli.'])
      expect(isCritical(t), t).toBe(false);
  });
  it('aynı konuyu tek soruda birleştirir', () => {
    expect(sameTopic('Ücretsiz keşif kapsamındaki ilçelerin güncel listesi bilgi tabanına eklensin.', 'Ücretsiz keşif hangi ilçeleri kapsıyor?')).toBe(true);
    expect(sameTopic('Ücretsiz keşif hangi ilçeleri kapsıyor?', 'Garanti kumaş solmasını kapsıyor mu?')).toBe(false);
  });
});
