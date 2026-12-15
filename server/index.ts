import { buildApp } from './app.js';
import { migrate, pool } from './db.js';
import { startWorker, stopWorker } from './jobs.js';
import { startScanner, stopScanner } from './automations.js';
import { config } from './config.js';
import { aiStatus } from './ai/provider.js';
import { dbState } from './dbstate.js';

const app = await buildApp({ logger: true, serveWeb: true });
await app.listen({ port: config.port, host: '0.0.0.0' });

// Veritabanı hazır değilse sunucu yine açılır; API 503 + açıklama döner, 30 sn'de bir yeniden denenir.
async function connectDb() {
  try {
    await migrate();
    dbState.ready = true;
    dbState.error = null;
    startWorker();
    startScanner();
    import('./sitelead.js').then((m) => m.startSiteLeadTicker()).catch(() => {});
    import('./mailer.js').then((m) => m.flushNoProvider()).catch(() => {});
    const ai = aiStatus();
    console.log(`[rgn-ai] hazır — ${config.appUrl} — yapay zekâ: ${ai.configured ? `${ai.provider}/${ai.model}${ai.mock ? ' (TEST)' : ''}` : 'BAĞLI DEĞİL'}`);
  } catch (e: any) {
    dbState.error = String(e.message ?? e).replace(/postgres(ql)?:\/\/[^\s]+/g, 'postgres://***');
    console.error('[rgn-ai] veritabanına bağlanılamadı, 30 sn sonra tekrar denenecek:', dbState.error);
    setTimeout(connectDb, 30000);
  }
}
connectDb();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { stopWorker(); stopScanner(); import('./sitelead.js').then((m) => m.stopSiteLeadTicker()).catch(() => {}); await app.close(); await pool.end(); process.exit(0); });
