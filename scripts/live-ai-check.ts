// Gerçek sağlayıcı doğrulaması (mock DEĞİL). Anahtar tanımlıyken çalıştırın: npx tsx scripts/live-ai-check.ts
import { chat, aiStatus } from '../server/ai/provider.js';
const st = aiStatus();
if (!st.configured || st.mock) {
  console.error('Gerçek sağlayıcı yapılandırılmamış (ANTHROPIC_API_KEY veya OPENAI_API_KEY). Durum:', st);
  process.exit(2);
}
const t0 = Date.now();
const r = await chat('Yalnızca JSON döndür.', 'Şu JSON nesnesini döndür: {"ok": true, "dil": "tr"}');
console.log({ provider: r.provider, model: r.model, requestId: r.requestId, inputTokens: r.inputTokens, outputTokens: r.outputTokens, ms: Date.now() - t0, text: r.text.slice(0, 200) });
console.log(r.requestId ? 'CANLI DOĞRULANDI' : 'Yanıt alındı ancak istek kimliği yok');
