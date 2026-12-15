// Barındırma (Hostinger/LiteSpeed vb.) için giriş dosyası: TypeScript sunucuyu tsx ile başlatır.
// LiteSpeed bu dosyayı require() ile yüklediği için burada üst düzey await kullanılmaz.
import { register } from 'tsx/esm/api';
register();
import('./server/index.ts').catch((e) => {
  console.error('[rgn-ai] başlatılamadı:', e);
  process.exit(1);
});
