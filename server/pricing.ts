// Deterministik, sürümlü teklif hesabı. Yapay zekâ bu hesabın kaynağı DEĞİLDİR.
// Tüm para hesapları kuruş (tamsayı) ile yapılır.
import { z } from 'zod';

export const RuleSetSchema = z.object({
  currency: z.string().length(3).default('TRY'),
  products: z
    .array(
      z.object({
        code: z.string().min(1).max(40),
        name: z.string().min(1).max(120),
        unit: z.enum(['m2', 'mt', 'adet']),
        unit_price: z.number().nonnegative(),
        min_area_m2: z.number().nonnegative().optional(), // m2 ürünlerde parça başı asgari alan
      }),
    )
    .min(1),
  extras: z
    .array(z.object({ code: z.string().min(1).max(40), name: z.string().min(1).max(120), type: z.enum(['fixed', 'per_item', 'percent']), amount: z.number() }))
    .default([]),
  vat_percent: z.number().min(0).max(100).default(0),
  prices_include_vat: z.boolean().default(true),
});
export type RuleSet = z.infer<typeof RuleSetSchema>;

export const QuoteInputSchema = z.object({
  items: z
    .array(z.object({ product: z.string(), width_cm: z.number().positive().max(2000).optional(), height_cm: z.number().positive().max(2000).optional(), length_cm: z.number().positive().max(10000).optional(), qty: z.number().int().positive().max(500).default(1) }))
    .min(1)
    .max(100),
  extras: z.array(z.string()).default([]),
});
export type QuoteInput = z.infer<typeof QuoteInputSchema>;

const kurus = (tl: number) => Math.round(tl * 100);

export function calculateQuote(rules: RuleSet, input: QuoteInput) {
  const lines: { label: string; detail: string; qty: number; amount: number }[] = [];
  let itemCount = 0;
  let subtotal = 0;
  for (const it of input.items) {
    const p = rules.products.find((x) => x.code === it.product);
    if (!p) throw new Error(`Kural setinde "${it.product}" ürün kodu yok.`);
    let unitQty: number;
    let detail: string;
    if (p.unit === 'm2') {
      if (!it.width_cm || !it.height_cm) throw new Error(`${p.name}: en ve boy gerekli.`);
      const raw = (it.width_cm * it.height_cm) / 10000;
      const area = Math.max(raw, p.min_area_m2 ?? 0);
      unitQty = Math.round(area * 10000) / 10000;
      detail = `${it.width_cm}×${it.height_cm} cm = ${raw.toFixed(4)} m²${area > raw ? ` (asgari ${p.min_area_m2} m² uygulandı)` : ''}`;
    } else if (p.unit === 'mt') {
      if (!it.length_cm) throw new Error(`${p.name}: uzunluk gerekli.`);
      unitQty = it.length_cm / 100;
      detail = `${it.length_cm} cm`;
    } else {
      unitQty = 1;
      detail = 'adet';
    }
    const amount = Math.round(unitQty * kurus(p.unit_price)) * it.qty;
    lines.push({ label: p.name, detail: `${detail} × ${it.qty} × ${p.unit_price} ${rules.currency}/${p.unit}`, qty: it.qty, amount });
    subtotal += amount;
    itemCount += it.qty;
  }
  for (const code of input.extras) {
    const e = rules.extras.find((x) => x.code === code);
    if (!e) throw new Error(`Kural setinde "${code}" ek kalemi yok.`);
    const amount = e.type === 'fixed' ? kurus(e.amount) : e.type === 'per_item' ? kurus(e.amount) * itemCount : Math.round((subtotal * e.amount) / 100);
    lines.push({ label: e.name, detail: e.type === 'percent' ? `%${e.amount}` : e.type === 'per_item' ? `${itemCount} parça × ${e.amount}` : 'sabit', qty: 1, amount });
  }
  const total = lines.reduce((s, l) => s + l.amount, 0);
  const vat = rules.vat_percent ? (rules.prices_include_vat ? Math.round(total - total / (1 + rules.vat_percent / 100)) : Math.round((total * rules.vat_percent) / 100)) : 0;
  const grand = rules.prices_include_vat ? total : total + vat;
  return {
    currency: rules.currency,
    lines: lines.map((l) => ({ ...l, amount: l.amount / 100 })),
    subtotal: total / 100,
    vat: vat / 100,
    vat_note: rules.vat_percent ? (rules.prices_include_vat ? `Fiyatlara %${rules.vat_percent} KDV dahil` : `%${rules.vat_percent} KDV eklendi`) : 'KDV kuralı tanımlanmamış',
    total: grand / 100,
  };
}
