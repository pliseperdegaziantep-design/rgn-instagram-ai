-- Kanca kütüphanesi (Ferhat, 15.12.2026): içerik üretiminde kullanılan, çalışma alanına özel, düzenlenebilir kanca kalıpları.
-- Markalar karışmaz: her satır tek bir çalışma alanına aittir. Hazır plise seti koddan (server/hooklib.ts) yüklenir.
CREATE TABLE IF NOT EXISTS hook_library (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,                       -- merak | sonuc | problem | beklenti_kirma | hikaye_otorite | meydan_okuma | sayi
  template text NOT NULL,                   -- kalıp: "{konu} hakkında kimsenin söylemediği tek detay"
  example text,                             -- nişe uyarlanmış örnek cümle
  rules text,                               -- bu kancada uyulacak kurallar (ilk kare, yazı, yasaklar)
  score_criteria text,                      -- bu türde 20 puanlık kanca neye benzer
  tags text[] NOT NULL DEFAULT '{}',        -- cam_balkon, delmesiz, olcu, kargo_avrupa, atolye, gaziantep ...
  score int,                                -- 5×20 kanca puanı (0-100)
  is_active boolean NOT NULL DEFAULT true,
  uses int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hook_library_ws ON hook_library(workspace_id, type);
-- Hazır set bir kez yüklenir; sahibi silerse geri gelmez
CREATE TABLE IF NOT EXISTS hook_library_seeded (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  preset text NOT NULL,
  seeded_at timestamptz NOT NULL DEFAULT now()
);

-- Öneri kartları: 3 alternatif kanca (puanlı), dopamin döngüsü iskeleti ve "En çok sorulan" kaynağı
ALTER TABLE content_ideas ADD COLUMN IF NOT EXISTS hooks jsonb NOT NULL DEFAULT '[]';
ALTER TABLE content_ideas ADD COLUMN IF NOT EXISTS dopamin jsonb;
ALTER TABLE content_ideas ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'ai';   -- ai | sss
ALTER TABLE content_ideas ADD COLUMN IF NOT EXISTS faq jsonb;                           -- {key, question, count30, count90, channels, samples}
CREATE INDEX IF NOT EXISTS content_ideas_faq ON content_ideas(workspace_id, source, status);
