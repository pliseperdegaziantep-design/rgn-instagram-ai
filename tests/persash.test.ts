import { describe, it, expect } from 'vitest';
import { needsPerSashMeasure, perSashAsk } from '../server/salesbot.js';

const base = { series: 'NOVA', qty: 1, service: 'demonte' as const };
describe('kanat kanat ölçü kuralı', () => {
  it('tüm açıklığa benzeyen ölçüde fiyat verdirmez', () => {
    expect(needsPerSashMeasure([{ ...base, width_cm: 245, height_cm: 245 }])).not.toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 70, height_cm: 150, qty: 6 }, { ...base, width_cm: 300, height_cm: 150 }])).not.toBeNull();
  });
  it('tek kanat ölçüsünde ve müşteri tek cam dediğinde fiyata izin verir', () => {
    expect(needsPerSashMeasure([{ ...base, width_cm: 70, height_cm: 150, qty: 6 }])).toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 150, height_cm: 240 }])).toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 200, height_cm: 120, single_confirmed: true }])).toBeNull();
  });
  it('cam balkonda sınır 100 cm, pencerede 150 cm', () => {
    expect(needsPerSashMeasure([{ ...base, width_cm: 120, height_cm: 150, area: 'cam_balkon' }])).not.toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 120, height_cm: 150, mount: 'kancali' }])).not.toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 90, height_cm: 150, area: 'cam_balkon', qty: 5 }])).toBeNull();
    expect(needsPerSashMeasure([{ ...base, width_cm: 120, height_cm: 150, area: 'pencere' }])).toBeNull();
  });
  it('soru metni fiyat içermez', () => {
    const t = perSashAsk({ width_cm: 245, height_cm: 245 }, 'https://pliseperdegaziantep.com');
    expect(t).toContain('245x245');
    expect(/TL|₺/.test(t)).toBe(false);
  });
});
