// KISA VE ÖZ kuralı (Ferhat, 15.12.2026): müşteriye giden tüm yanıt istemlerinde bulunmalı.
import { describe, it, expect } from 'vitest';
import { kisaOzKurali, REPLY_MAX_TOKENS } from '../server/ai/brevity.js';
import { systemPrompt, CUSTOMER_FACING_FORMATS } from '../server/ai/agents.js';
import { botSystemPrompt } from '../server/salesbot.js';

const brand = { name: 'Plise Perde Gaziantep', industry: 'perde' };
const widget = { bot_name: 'Plisa', pricing_base: null, whatsapp: '905340346683' };

describe('KISA VE ÖZ kuralı', () => {
  it('kural metni: cümle sınırı, yalnız sorulan, liste yok, tek soru', () => {
    const m = kisaOzKurali('mesaj');
    expect(m).toContain('en fazla 2-3 kısa cümle');
    expect(m).toMatch(/YALNIZCA sorduğu/);
    expect(m).toMatch(/serilerin hepsinin fiyatını sıralama/);
    expect(m).toMatch(/Kargo, yuvarlama/);
    expect(m).toMatch(/En fazla BİR soru/);
    expect(m).not.toMatch(/DM'e ya da WhatsApp'a davet/);
    const y = kisaOzKurali('yorum');
    expect(y).toContain('en fazla 1-2 kısa cümle');
    expect(y).toMatch(/DM'e ya da WhatsApp'a davet/);
    expect(REPLY_MAX_TOKENS).toBeLessThanOrEqual(2000);
  });

  it('görev taslakları: yanıt ve takip formatında var, içerik formatlarında yok', () => {
    for (const format of CUSTOMER_FACING_FORMATS) {
      const role = format === 'followup' ? 'sales_assistant' : 'customer_rep';
      expect(systemPrompt({ productName: 'RGN AI', role: role as any, brand, facts: [], format })).toContain('KISA VE ÖZ');
    }
    expect(systemPrompt({ productName: 'RGN AI', role: 'copywriter', brand, facts: [], format: 'caption' })).not.toContain('KISA VE ÖZ');
  });

  it('site botu / WhatsApp / Messenger ve yorum kanallarında var', () => {
    for (const ch of ['site', 'whatsapp', 'messenger'] as const) {
      const p = botSystemPrompt(widget, brand, [], widget, null, ch);
      expect(p).toContain('KISA VE ÖZ');
      expect(p).toContain('en fazla 2-3 kısa cümle');
    }
    for (const ch of ['fb_comment', 'yt_comment', 'th_comment'] as const) {
      const p = botSystemPrompt(widget, brand, [], widget, null, ch);
      expect(p).toContain('KISA VE ÖZ');
      expect(p).toContain('en fazla 1-2 kısa cümle');
    }
  });
});
