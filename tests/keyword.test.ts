import { describe, it, expect } from 'vitest';
import { matchKeywordRule } from '../server/meta/keywordrules.js';

const U = 'pliseperde.gaziantep';
describe('anahtar kelime yorum kuralı', () => {
  it('kısa ÖLÇÜ yorumlarını yakalar', () => {
    for (const t of ['ÖLÇÜ', 'ölçü', 'Olcu', 'ÖLÇÜ 👇', 'ölçü lütfen', 'Ölçü linki alabilir miyim', 'ölçü!!']) expect(matchKeywordRule(U, t)?.key, t).toBe('olcu');
  });
  it('uzun, rakamlı, şikâyetli veya ilgisiz yorumları normal akışa bırakır', () => {
    for (const t of ['ölçü 120x150 fiyat nedir', 'ölçü yanlış geldi', 'Bu perdeler çok güzel olmuş elinize sağlık harika', 'fiyat', '🔥🔥', 'ölçüsü ne kadar oluyor en büyük kanat için acaba', ''])
      expect(matchKeywordRule(U, t), t).toBeNull();
  });
  it('başka hesapta çalışmaz', () => {
    expect(matchKeywordRule('pliseperdeoutlet', 'ÖLÇÜ')).toBeNull();
    expect(matchKeywordRule(null, 'ÖLÇÜ')).toBeNull();
  });
});
