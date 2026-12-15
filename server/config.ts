import path from 'node:path';
import os from 'node:os';

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  databaseUrl: env.DATABASE_URL ?? 'postgres://rgn:rgn@localhost:5432/rgn',
  // Ürün adı varsayılanı; çalışma anında platform_settings.product_name önceliklidir.
  productName: env.PRODUCT_NAME ?? 'RGN AI',
  appUrl: env.APP_URL ?? 'http://localhost:3000',
  // Yüklenen dosyalar uygulama klasörünün DIŞINDA tutulur: her yeniden dağıtımda uygulama klasörü yenilenir ve
  // içindeki dosyalar silinir. Mutlak STORAGE_DIR verilmediyse üretimde ev dizinindeki kalıcı klasör kullanılır.
  storageDir: env.STORAGE_DIR && path.isAbsolute(env.STORAGE_DIR)
    ? env.STORAGE_DIR
    : env.NODE_ENV === 'production'
      ? path.join(os.homedir(), 'rgn-ai-storage')
      : path.resolve(env.STORAGE_DIR ?? './storage'),
  // false: tanıtım sitesi kapalı, kök adres doğrudan panel girişine gider
  siteEnabled: env.SITE_ENABLED !== 'false',
  // false: ilk kullanıcıdan sonra yalnızca davetle kayıt
  registrationOpen: env.REGISTRATION_OPEN !== 'false',
  authRateLimit: Number(env.AUTH_RATE_LIMIT ?? 20),
  sessionDays: Number(env.SESSION_DAYS ?? 14),
  cookieSecure: env.COOKIE_SECURE === 'true',
  // Barındırmadaki ters vekil (LiteSpeed) sayısı; istemci IP'si buna göre okunur. Doğrudan açık sunucuda 0 yapın.
  trustProxyHops: Number(env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === 'production' ? 1 : 0)),
  globalRateLimit: Number(env.GLOBAL_RATE_LIMIT ?? 600),
  loginLockAttempts: Number(env.LOGIN_LOCK_ATTEMPTS ?? 10),
  maxUploadMb: Number(env.MAX_UPLOAD_MB ?? 15),
  ai: {
    // anthropic | openai | mock | none  (boşsa anahtara göre otomatik)
    provider: env.AI_PROVIDER ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : env.OPENAI_API_KEY ? 'openai' : 'none'),
    anthropicKey: env.ANTHROPIC_API_KEY ?? '',
    anthropicModel: env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5',
    openaiKey: env.OPENAI_API_KEY ?? '',
    openaiModel: env.OPENAI_MODEL ?? 'gpt-5-mini',
    openaiBaseUrl: env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    // USD / 1M token. Sağlayıcının güncel fiyat sayfasından doğrulayıp .env'de güncelleyin.
    inputPricePerM: Number(env.AI_INPUT_PRICE_PER_M ?? 2),
    // Anthropic web araması: 1000 arama başına USD (resmî fiyat 10$)
    webSearchPricePerK: Number(env.AI_WEB_SEARCH_PRICE_PER_K ?? 10),
    outputPricePerM: Number(env.AI_OUTPUT_PRICE_PER_M ?? 10),
    maxOutputTokens: Number(env.AI_MAX_OUTPUT_TOKENS ?? 8000),
    maxTaskSteps: Number(env.AI_MAX_TASK_STEPS ?? 4),
    timeoutMs: Number(env.AI_TIMEOUT_MS ?? 180000),
  },
};
