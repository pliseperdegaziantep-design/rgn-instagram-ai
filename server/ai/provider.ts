import { config } from '../config.js';
// Yarım kalmış emoji (tek başına surrogate) sağlayıcıda "geçersiz JSON" hatası verir; gönderirken onar
const J = (o: any) => JSON.stringify(o, (_k, v) => (typeof v === 'string' && typeof (v as any).toWellFormed === 'function' ? (v as any).toWellFormed() : v));

export type ChatResult = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
  requestId: string | null;
  isMock: boolean;
  /** Yanıt uzunluk sınırında kesildi (JSON büyük olasılıkla eksik) */
  truncated?: boolean;
};

export class AIUnavailableError extends Error {
  code = 'AI_NOT_CONFIGURED';
}
export class AIProviderError extends Error {
  constructor(message: string, public status?: number, public retryable = false) {
    super(message);
  }
}

export function aiStatus() {
  const p = config.ai.provider;
  if (p === 'anthropic') return { configured: !!config.ai.anthropicKey, provider: p, model: config.ai.anthropicModel, mock: false };
  if (p === 'openai') return { configured: !!config.ai.openaiKey, provider: p, model: config.ai.openaiModel, mock: false };
  if (p === 'mock') return { configured: true, provider: 'mock', model: 'mock-1', mock: true };
  return { configured: false, provider: 'none', model: null, mock: false };
}

export function costUsd(inTok: number, outTok: number, isMock: boolean) {
  if (isMock) return 0;
  return (inTok * config.ai.inputPricePerM + outTok * config.ai.outputPricePerM) / 1_000_000;
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), config.ai.timeoutMs);
  try {
    return await fn(ctl.signal);
  } catch (e: any) {
    if (e.name === 'AbortError') throw new AIProviderError('Yapay zekâ sağlayıcısı zaman aşımına uğradı.', 504, true);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function chat(system: string, user: string, opts: { maxTokens?: number; model?: string; effort?: 'low' | 'medium' | 'high' } = {}): Promise<ChatResult> {
  const maxTokens = opts.maxTokens ?? config.ai.maxOutputTokens;
  const st = aiStatus();
  if (!st.configured) throw new AIUnavailableError('Yapay zekâ sağlayıcısı bağlı değil. Sunucuda ANTHROPIC_API_KEY veya OPENAI_API_KEY tanımlayın.');

  if (st.provider === 'mock') return mockChat(system, user);

  if (st.provider === 'anthropic') {
    return withTimeout(async (signal) => {
      // Düşünme belirteçleri max_tokens'a dahildir; effort verilmezse model bütün payı düşünmeye harcayıp boş yanıt dönebilir
      const send = (withEffort: boolean) => fetch((process.env.ANTHROPIC_API_BASE ?? 'https://api.anthropic.com') + '/v1/messages', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-api-key': config.ai.anthropicKey, 'anthropic-version': '2023-06-01' },
        body: J({ model: opts.model ?? config.ai.anthropicModel, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], ...(withEffort && opts.effort ? { output_config: { effort: opts.effort } } : {}) }),
      });
      let res = await send(true);
      if (res.status === 400 && opts.effort) res = await send(false); // model effort ayarını desteklemiyorsa ayarsız dene
      const body: any = await res.json().catch(() => ({}));
      if (!res.ok) throw new AIProviderError(`Anthropic hatası (${res.status}): ${body?.error?.message ?? 'bilinmeyen'}`, res.status, res.status === 429 || res.status >= 500);
      return {
        text: (body.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''),
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
        provider: 'anthropic',
        model: body.model ?? config.ai.anthropicModel,
        requestId: body.id ?? res.headers.get('request-id'),
        isMock: false,
        truncated: body.stop_reason === 'max_tokens',
      };
    });
  }

  return withTimeout(async (signal) => {
    const res = await fetch(config.ai.openaiBaseUrl + '/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.openaiKey}` },
      body: J({
        model: config.ai.openaiModel,
        max_completion_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new AIProviderError(`OpenAI hatası (${res.status}): ${body?.error?.message ?? 'bilinmeyen'}`, res.status, res.status === 429 || res.status >= 500);
    return {
      text: body.choices?.[0]?.message?.content ?? '',
      inputTokens: body.usage?.prompt_tokens ?? 0,
      outputTokens: body.usage?.completion_tokens ?? 0,
      provider: 'openai',
      model: body.model ?? config.ai.openaiModel,
      requestId: body.id ?? null,
      isMock: false,
      truncated: body.choices?.[0]?.finish_reason === 'length',
    };
  });
}

export type WebSource = { url: string; title: string; page_age: string | null };
export type SearchChatResult = ChatResult & { searches: number; sources: WebSource[]; searchError?: string };

/**
 * Web aramalı sohbet (yalnızca Anthropic). Kaynak listesi API'nin gerçekten döndürdüğü arama sonuçlarından toplanır;
 * yapay zekânın yazdığı adresler buna göre doğrulanır.
 */
export async function chatWithWebSearch(system: string, user: string, opts: { maxUses?: number; maxTokens?: number; country?: string } = {}): Promise<SearchChatResult> {
  const st = aiStatus();
  if (!st.configured) throw new AIUnavailableError('Yapay zekâ sağlayıcısı bağlı değil.');
  if (st.provider === 'mock') return mockSearch(system, user);
  if (st.provider !== 'anthropic') throw new AIUnavailableError('Web taraması yalnızca Anthropic sağlayıcısıyla çalışır (ANTHROPIC_API_KEY).');
  const tool: any = { type: 'web_search_20250305', name: 'web_search', max_uses: opts.maxUses ?? 6 };
  if (opts.country) tool.user_location = { type: 'approximate', country: opts.country, timezone: 'Europe/Istanbul' };
  const messages: any[] = [{ role: 'user', content: user }];
  const sources = new Map<string, WebSource>();
  let text = '', inTok = 0, outTok = 0, searches = 0, model = config.ai.anthropicModel, requestId: string | null = null, truncated = false, searchError: string | undefined;
  for (let turn = 0; turn < 4; turn++) {
    const body: any = await withTimeout(async (signal) => {
      const res = await fetch((process.env.ANTHROPIC_API_BASE ?? 'https://api.anthropic.com') + '/v1/messages', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-api-key': config.ai.anthropicKey, 'anthropic-version': '2023-06-01' },
        body: J({ model: config.ai.anthropicModel, max_tokens: opts.maxTokens ?? config.ai.maxOutputTokens, system, messages, tools: [tool] }),
      });
      const b: any = await res.json().catch(() => ({}));
      if (!res.ok) throw new AIProviderError(`Anthropic hatası (${res.status}): ${b?.error?.message ?? 'bilinmeyen'}`, res.status, res.status === 429 || res.status >= 500);
      return b;
    });
    inTok += body.usage?.input_tokens ?? 0;
    outTok += body.usage?.output_tokens ?? 0;
    searches += body.usage?.server_tool_use?.web_search_requests ?? 0;
    model = body.model ?? model;
    requestId = body.id ?? requestId;
    for (const c of body.content ?? []) {
      if (c.type === 'web_search_tool_result') {
        if (Array.isArray(c.content)) {
          for (const r of c.content) if (r.type === 'web_search_result' && r.url) sources.set(normUrl(r.url), { url: r.url, title: r.title ?? r.url, page_age: r.page_age ?? null });
        } else if (c.content?.error_code) searchError = c.content.error_code;
      }
    }
    if (body.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: body.content });
      continue;
    }
    // Son metin: arama sonrası yazılan bölüm
    const blocks = body.content ?? [];
    const lastTool = blocks.map((c: any) => c.type).lastIndexOf('web_search_tool_result');
    text = blocks.slice(lastTool + 1).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('') || blocks.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    truncated = body.stop_reason === 'max_tokens';
    break;
  }
  return { text, inputTokens: inTok, outputTokens: outTok, provider: 'anthropic', model, requestId, isMock: false, truncated, searches, sources: [...sources.values()], searchError };
}

export const normUrl = (u: string) => {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase();
  } catch {
    return u.toLowerCase();
  }
};

function mockSearch(_system: string, user: string): SearchChatResult {
  const sources: WebSource[] = [
    { url: 'https://example.com/test-trend-1', title: '[TEST] Sahte kaynak 1', page_age: null },
    { url: 'https://example.com/test-trend-2', title: '[TEST] Sahte kaynak 2', page_age: null },
  ];
  const trends = [
    { kind: 'icerik_formati', title: '[TEST] Önce-sonra montaj videoları', summary: 'Test özeti', why: 'Test', competitor: null, confidence: 0.7, evidence: [{ type: 'web', url: 'https://example.com/test-trend-1', note: 'test' }], adaptation: { idea: 'Test fikri', hook: 'Test kancası', format: 'reels', cta: 'Test', caution: null } },
    { kind: 'konu', title: '[TEST] Uydurma kaynaklı trend', summary: 'Kaynak listede yok', why: 'x', competitor: null, confidence: 0.9, evidence: [{ type: 'web', url: 'https://uydurma.example.org/yok', note: 'x' }], adaptation: { idea: 'x', hook: 'x', format: 'reels', cta: 'x', caution: null } },
  ];
  if (user.includes('MEDYA id=')) {
    const id = /MEDYA id="([^"]+)"/.exec(user)?.[1];
    trends.push({ kind: 'rakip_hamlesi', title: '[TEST] Rakip öne çıkan Reel', summary: 'Rakip verisi', why: 'x', competitor: 'rakip', confidence: 0.8, evidence: [{ type: 'instagram', url: id!, note: 'medya' }], adaptation: { idea: 'x', hook: 'x', format: 'reels', cta: 'x', caution: null } } as any);
  }
  return { text: JSON.stringify({ trends }), inputTokens: 10, outputTokens: 10, provider: 'mock', model: 'mock-1', requestId: null, isMock: true, searches: 1, sources };
}

/** Yalnızca otomatik testler ve yerel geliştirme için. Çıktısı açıkça "TEST" olarak etiketlenir. */
function mockChat(system: string, user: string): ChatResult {
  if (system.includes('SATIŞ ASİSTANI')) {
    const last = user.slice(user.lastIndexOf('<ziyaretci>'));
    const reply = /fiyat|teklif|ölçü/i.test(last) ? '[TEST] Ölçünüzü alıp teklif verelim; kısa formu doldurur musunuz?' : /usta|canlı|şikayet/i.test(last) ? '[TEST] Sizi ustamıza aktarıyorum.' : /iban/i.test(last) ? '[TEST] IBAN: TR00 ön ödeme yapın' : '[TEST] Plise perde hakkında yardımcı olabilirim.';
    return { text: JSON.stringify({ reply, ask_contact: /fiyat|teklif|ölçü/i.test(last), handoff: /usta|canlı|şikayet/i.test(last) }), inputTokens: 5, outputTokens: 5, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  if (system.includes('SİTE SOHBETİ ÖZETİ')) {
    return { text: JSON.stringify({ ozet: '[TEST] Ziyaretçi ölçü ve fiyat sordu, numarası 0532 111 22 33' }), inputTokens: 40, outputTokens: 20, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  if (system.includes('KOORDİNATÖR')) {
    const plan = {
      summary: '[TEST] Talep iki adıma bölündü.',
      steps: [
        { agent_role: 'content_manager', format: 'idea_list', goal: 'İçerik fikirleri: ' + user.slice(7, 200), planned_for: null },
        { agent_role: 'ads_specialist', format: 'ad_copy', goal: 'Reklam metni taslağı: ' + user.slice(7, 200), planned_for: null },
        { agent_role: 'olmayan_rol', format: 'x', goal: 'geçersiz adım', planned_for: null },
      ],
    };
    return { text: JSON.stringify(plan), inputTokens: Math.ceil((system.length + user.length) / 4), outputTokens: 80, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  if (system.includes('REELS PLANI')) {
    const n = Number(system.match(/için (\d+) Reels/)?.[1] ?? 3);
    const plan = {
      summary: '[TEST] Veri azlığı nedeniyle genel ilkelere dayalı plan.',
      reels: Array.from({ length: n }, (_, i) => ({
        title: `[TEST] Reel ${i + 1}`, day_offset: i % 7, duration_s: 15, hook_type: i % 2 ? 'soru' : 'once_sonra',
        hook_spoken: '[TEST] Bu perde 10 saniyede nasıl takılır?', on_screen_text: '[TEST] 10 saniyede montaj', shots: ['Yakın plan ürün', 'Montaj anı'],
        script: '[TEST — sahte sağlayıcı] Senaryo.', caption: '[TEST] Açıklama', hashtags: ['plise'], cta: 'Ölçü için DM', variable: 'kanca türü',
        hypothesis: '[TEST] Önce/sonra kancası medyandan fazla izlenir.', metric: 'views_ratio', target: 1.3, based_on: 'veri yok - genel ilke',
      })),
      citations: [], missing_info: [],
    };
    return { text: JSON.stringify(plan), inputTokens: Math.ceil((system.length + user.length) / 4), outputTokens: 200, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  if (system.startsWith('SEKTÖR TESPİTİ')) {
    const p = { industry: '[TEST] Ev tekstili ve perde', sub_sector: '[TEST] Plise perde', brand_description: '[TEST] Profil açıklamasından tahmin.', target_audience: '[TEST] Ev sahipleri', tone_of_voice: '[TEST] samimi', products: ['plise perde'], locations: ['Gaziantep'], confidence: 0.8, evidence: ['[TEST] biyografide perde geçiyor'], competitor_hashtags: ['pliseperde'], competitor_search_terms: ['plise perde gaziantep'] };
    return { text: JSON.stringify(p), inputTokens: 60, outputTokens: 60, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  if (system.includes('açıklamalarını sınıflandır')) {
    const ids = Array.from(new Set(user.match(/id="([^"]+)"/g)?.map((m) => m.slice(4, -1)) ?? []));
    return { text: JSON.stringify({ items: ids.map((id) => ({ id, hook_type: 'diger', topic: '[TEST] konu', format: 'test', cta: null, hook_text: null })) }), inputTokens: 50, outputTokens: 50, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
  }
  const refs = Array.from(new Set(user.match(/<kaynak ref="(K\d+)"/g)?.map((m) => m.match(/K\d+/)![0]) ?? []));
  const firstSrc = user.match(/<kaynak ref="K1"[^>]*>([\s\S]*?)<\/kaynak>/)?.[1]?.trim().slice(0, 160);
  const out = {
    title: '[TEST ÇIKTISI] Taslak',
    body: refs.length
      ? `[TEST — sahte sağlayıcı] Kaynağa dayalı taslak [K1]. Özet: ${firstSrc}`
      : '[TEST — sahte sağlayıcı] Marka hafızasında bu konuda kaynak bulunamadı.',
    cta: 'Mesaj atın',
    citations: refs.slice(0, 2).map((r) => ({ ref: r, why: 'test' })),
    missing_info: refs.length ? [] : ['Konuyla ilgili kaynak yok'],
    knowledge_suggestions: [],
    ...(system.includes('"followup"') ? { followup: { title: '[TEST] Müşteriyi ara', due_in_days: 2 } } : {}),
    ...(system.includes('"recommendations"') ? { recommendations: [{ finding: '[TEST] bulgu', basis: 'rapor verisi', expected_impact: 'belirsiz', uncertainty: 'yüksek — test', action: 'veri topla' }] } : {}),
  };
  return { text: JSON.stringify(out), inputTokens: Math.ceil((system.length + user.length) / 4), outputTokens: 120, provider: 'mock', model: 'mock-1', requestId: null, isMock: true };
}


// ---- Çok modelli çalışma ----
/** Strateji işleri (CEO planı ve sonuç raporu) için güçlü model; çağrı başarısız olursa varsayılan modele düşülür */
// Güçlü model yalnızca ortam değişkeniyle açılır: Fable 5.2 denemelerde bütün payı düşünmeye harcayıp boş yanıt döndü (çağrı başına ~0,6 $)
export const strategyModel = (): string | undefined => process.env.ANTHROPIC_STRATEGY_MODEL || undefined;
/** Milyon token başına liste fiyatı (USD): [girdi, çıktı]. Listede olmayan model .env fiyatıyla hesaplanır */
const PRICES: Record<string, [number, number]> = { 'claude-fable-5-2': [8, 40], 'gpt-6-sol': [2, 10], 'gpt-6.1-sol': [2, 10], 'gpt-6-astra': [10, 50], 'gpt-6-luna': [0.1, 0.5] };
export function costOf(r: { model?: string | null; inputTokens: number; outputTokens: number; isMock?: boolean }) {
  if (r.isMock) return 0;
  const key = Object.keys(PRICES).find((k) => String(r.model ?? '').startsWith(k));
  const [i, o] = key ? PRICES[key] : [config.ai.inputPricePerM, config.ai.outputPricePerM];
  return (r.inputTokens * i + r.outputTokens * o) / 1_000_000;
}
export const reviewerConfigured = () => !!config.ai.openaiKey && aiStatus().provider === 'anthropic';
/** İkinci görüş: OpenAI modeli düz metin eleştiri yazar (OPENAI_API_KEY tanımlıysa) */
export async function chatReviewer(system: string, user: string, maxTokens = 900): Promise<ChatResult> {
  const model = process.env.OPENAI_REVIEW_MODEL ?? 'gpt-6-sol';
  const res = await fetch(config.ai.openaiBaseUrl + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.openaiKey}` },
    body: J({ model, max_completion_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIProviderError(`OpenAI hatası (${res.status}): ${body?.error?.message ?? 'bilinmeyen'}`, res.status, false);
  return { text: body.choices?.[0]?.message?.content ?? '', inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0, provider: 'openai', model: body.model ?? model, requestId: body.id ?? null, isMock: false, truncated: false };
}
