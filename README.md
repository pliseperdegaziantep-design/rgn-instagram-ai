# RGN AI

İşletmelerin ve ajansların markalarını, içeriklerini, müşteri iletişimini ve satış süreçlerini tek merkezden yönettiği yapay zekâ platformu. Ürün adı yönetim panelinden değiştirilebilir (geçici ad: RGN AI).

**Durum:** Aşama 1–6'nın harici hesap gerektirmeyen kısmı tamam: tanıtım sitesi (`/`), kullanıcı uygulaması (`/app/`), yönetim paneli, CRM, gelen kutusu, otomasyon, raporlar, API/MCP. Yapay zekâ anahtarı, e-posta, Meta/WhatsApp/Google bağlantıları kurulum bekliyor. Ayrıntı: `docs/02-mimari-ve-durum.md`.

## Gereksinimler
- Node.js 22+
- PostgreSQL 14+ (`pg_trgm` ve `unaccent` eklentileri; çoğu kurulumda hazırdır)

## Kurulum (macOS)
```bash
brew install node postgresql@16 && brew services start postgresql@16
createuser rgn -P            # şifre belirleyin
createdb rgn -O rgn
cp .env.example .env         # DATABASE_URL'deki şifreyi düzenleyin; ANTHROPIC_API_KEY'i buraya ekleyin
npm install
npm run build                # arayüzü derler
npm start                    # migration'ları uygular; site http://localhost:3000 , uygulama http://localhost:3000/app/
```
İlk kayıt olan kullanıcı platform yöneticisidir.

Pilot markaları (Plise Perde Gaziantep, RGN Plise Perde, Elexus Ofis Perdeleri) eklemek için önce arayüzden kayıt olun, sonra:
```bash
OWNER_EMAIL=sizin@epostaniz.com npm run seed
```
Fiyat, telefon, adres ve kampanyalar bilerek boş bırakılır; Marka hafızası → Doğrulanmış bilgiler bölümünden girin.

## Geliştirme
```bash
npm run dev        # sunucu (tsx watch)
npm run dev:web    # arayüz (Vite, /api → :3000)
node scripts/build-site.mjs   # tanıtım sitesini site/ altına üretir
npm test           # kabul testleri (ayrı rgn_test veritabanı, SAHTE YZ sağlayıcı)
npm run typecheck
```
Testler için: `createdb rgn_test -O rgn` (veya `TEST_DATABASE_URL`).

## Yapay zekâ sağlayıcısı
`.env` içinde `ANTHROPIC_API_KEY` (veya `OPENAI_API_KEY`) yoksa uygulama çalışır ama görevler "Yapay zekâ bağlı değil" durumunda engellenir ve bu arayüzde açıkça gösterilir. Gerçek bağlantıyı doğrulamak için: `npx tsx scripts/live-ai-check.ts`. `AI_PROVIDER=mock` yalnızca geliştirme/test içindir; çıktılar "TEST" etiketlidir.

## Yedekleme ve geri yükleme
```bash
npm run backup                                    # backups/ altına db-<TS>.dump + files-<TS>.tar.gz + SHA256
TARGET_DATABASE_URL=postgres://.../bos_db npm run restore -- <TS>
```
Geri yükleme yalnızca **boş** veritabanına yapılır (mevcut veriyi ezmemek için). Önerilen: günlük cron ile yedek + haftalık geri yükleme denemesi.

## Klasörler
```
server/        API, kimlik, yetki, marka hafızası, kuyruk, YZ görevleri, CRM, gelen kutusu, otomasyon, raporlar, API/MCP
web/src/       React uygulaması (/app/)
site/          Üretilmiş tanıtım sitesi (/)
migrations/    SQL şema
scripts/       seed, yedekleme, canlı YZ kontrolü
tests/         kabul testleri
docs/          referans matrisi, mimari/durum, entegrasyon listesi, ekran görüntüleri
```

## API ve MCP
Uygulamada Entegrasyonlar → API ve MCP bölümünden anahtar oluşturun (yalnızca bir kez gösterilir).
```bash
curl -X POST $APP_URL/api/v1/tasks -H "Authorization: Bearer rgn_..." -H "content-type: application/json" \
  -d '{"agent_role":"copywriter","goal":"Yeni sezon gönderi açıklaması","format":"caption"}'
```
MCP adresi: `$APP_URL/mcp` (Streamable HTTP, JSON-RPC). Araçlar: `create_task`, `get_task`, `search_knowledge`, `list_content`.
