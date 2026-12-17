import {sharedMigration,optionalMigration} from './ig-schema.js';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

// timestamptz'yi ISO string olarak döndür; tarih tutarlılığı için tüm saklama UTC.
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString());
pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD'
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric
pg.types.setTypeParser(20, (v) => Number(v)); // bigint

export let pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export function setPool(url: string) {
  pool = new pg.Pool({ connectionString: url, max: 10 });
  return pool;
}

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(text, params as any[]);
  return r.rows as T[];
}

export async function one<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export async function migrate(dir = path.resolve('migrations')) {
  if (!(await one("SELECT to_regclass('schema_migrations') AS name"))?.name)
    await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`);
  const done = new Set((await q<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name));
  const files = fs.readdirSync(dir).filter(sharedMigration).sort();
  let optionalFailed = false;
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    if (optionalMigration(f)) {
      if (optionalFailed) continue;
      try {
        await tx(async (c) => {
          await c.query("SET LOCAL lock_timeout='5s'");
          await c.query(sql);
          await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        });
        console.log(`[migrate] uygulandı: ${f}`);
      } catch (e: any) {
        optionalFailed = true;
        console.error(`[migrate] isteğe bağlı ${f} uygulanamadı; Instagram bölümü kapalı kalacak:`, String(e?.message ?? e));
      }
      continue;
    }
    await tx(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    });
    console.log(`[migrate] uygulandı: ${f}`);
  }
}
