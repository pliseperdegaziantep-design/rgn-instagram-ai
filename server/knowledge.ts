import fs from 'node:fs/promises';
import path from 'node:path';
import { q, one, tx } from './db.js';
import {randomUUID} from 'node:crypto';
import { config } from './config.js';

export const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

export function extFromName(name: string) {
  const e = path.extname(name).toLowerCase().replace('.', '');
  return ['pdf', 'docx', 'csv', 'txt', 'md'].includes(e) ? e : null;
}

export async function extractText(buf: Buffer, ext: string): Promise<string> {
  if (ext === 'pdf') {
    const pdfParse = (await import('pdf-parse/lib/pdf-parse.js' as any)).default;
    const r = await pdfParse(buf);
    return r.text as string;
  }
  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const r = await mammoth.extractRawText({ buffer: buf });
    return r.value;
  }
  if (ext === 'csv') {
    // Her satırı başlıklarla eşleyerek okunur metne çevir: "Ürün: X | Fiyat: Y"
    const lines = buf.toString('utf8').split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return '';
    const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
    const head = lines[0].split(sep).map((h) => h.trim());
    return lines
      .slice(1)
      .map((l, i) => `Satır ${i + 1}: ` + l.split(sep).map((v, j) => `${head[j] ?? 'Alan' + (j + 1)}: ${v.trim()}`).join(' | '))
      .join('\n');
  }
  return buf.toString('utf8');
}

/** Metni başlık/paragraf sınırlarında ~900 karakterlik bölümlere ayırır; her bölüm bir başlık taşır. */
export function chunkText(text: string, max = 900) {
  const clean = text.replace(/\u0000/g, '').replace(/\r/g, '');
  const blocks = clean.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const chunks: { section: string; content: string }[] = [];
  let section = 'Genel';
  let buf = '';
  const flush = () => {
    if (buf.trim()) chunks.push({ section, content: buf.trim() });
    buf = '';
  };
  for (let b of blocks) {
    let firstLine = b.split('\n')[0];
    let stripped = false;
    if (/^#{1,6}\s/.test(firstLine) && b.includes('\n')) {
      flush();
      section = firstLine.replace(/^#+\s*/, '').slice(0, 120);
      b = b.slice(b.indexOf('\n') + 1).trim();
      firstLine = b.split('\n')[0];
      stripped = true;
    }
    const single = b.split('\n').length === 1;
    const isHeading =
      !stripped &&
      single &&
      (/^#{1,6}\s/.test(firstLine) || (firstLine.length < 70 && !/[.!?,;:]$/.test(firstLine) && !/:\s*\S/.test(firstLine)));
    if (isHeading) {
      flush();
      section = firstLine.replace(/^#+\s*/, '').slice(0, 120);
      continue;
    }
    if ((buf + '\n\n' + b).length > max) flush();
    if (b.length > max) {
      for (let i = 0; i < b.length; i += max) chunks.push({ section, content: b.slice(i, i + max) });
    } else buf += (buf ? '\n\n' : '') + b;
  }
  flush();
  return chunks;
}

// The source row serializes enqueue, claim and commit. No optional IG migration is needed.
export async function queueIndex(ws:string,id:string,expected?:number){
  return tx(async c=>{
    const source=(await c.query(`SELECT version FROM knowledge_sources
      WHERE workspace_id=$1 AND id=$2 FOR UPDATE`,[ws,id])).rows[0];
    if(!source||expected!==undefined&&source.version!==expected)return false;
    const operation=randomUUID();
    const payload={sourceId:id,workspace:ws,version:source.version,operation};
    await c.query("UPDATE knowledge_sources SET status='queued' WHERE workspace_id=$1 AND id=$2",[ws,id]);
    await c.query(`INSERT INTO jobs(type,workspace_id,payload,idempotency_key)
      VALUES('index_source',$1,$2,$3)`,[ws,payload,'index:'+id+':'+source.version+':'+operation]);
    return true;
  });
}

type IndexJob={id:number;workspace_id:string;attempts:number;idempotency_key:string};
type IndexInput={sourceId:string;workspace?:string;version?:number;operation?:string;worker:string};
export async function indexSource(p:IndexInput,job:IndexJob){
  const {sourceId,worker}=p,ws=job.workspace_id;
  const legacy=p.operation===undefined&&p.workspace===undefined&&p.version===undefined;
  const prefix='index:'+sourceId+':';
  const suffix=job.idempotency_key?.startsWith(prefix)?job.idempotency_key.slice(prefix.length):'';
  const version=legacy&&/^\d+(?::\d+)?$/.test(suffix)?Number(suffix.split(':')[0]):p.version;
  if(!ws||!worker||!sourceId||!version||!Number.isSafeInteger(version)||version<1||
    (!legacy&&(!p.operation||p.workspace!==ws||suffix!==version+':'+p.operation)))throw Error('INDEX_OWNER');
  // Always take a fresh snapshot after the source lock, including on failure.
  async function owns(c:import('pg').PoolClient){
    const src=(await c.query(`SELECT workspace_id,version,storage_key,file_name,raw_text,status
      FROM knowledge_sources WHERE id=$1 AND workspace_id=$2 AND version=$3 FOR UPDATE`,[sourceId,ws,version])).rows[0];
    if(!src)return null;
    const lock=await c.query(`SELECT 1 FROM jobs j WHERE j.id=$1 AND j.workspace_id=$2::uuid AND j.type='index_source'
      AND j.locked_at>clock_timestamp()-interval '20 minutes'
      AND j.attempts=$3 AND j.status='running' AND j.payload->>'worker'=$4 AND j.payload->>'sourceId'=$5
      AND (j.payload->>'operation') IS NOT DISTINCT FROM $6::text AND j.idempotency_key=$7
      AND ($6::text IS NULL OR (j.payload->>'workspace'=$2::uuid::text AND j.payload->>'version'=$8::text))
      AND NOT EXISTS(SELECT 1 FROM jobs newer WHERE newer.workspace_id=$2 AND newer.type='index_source'
        AND newer.payload->>'sourceId'=$5 AND newer.id>j.id) FOR SHARE`,
      [job.id,ws,job.attempts,worker,sourceId,p.operation??null,job.idempotency_key,version]);
    return lock.rowCount===1?src:null;
  }
  const src=await tx(async c=>{
    const row=await owns(c);
    if(!row||!['queued','processing','failed'].includes(row.status))return null;
    await c.query("UPDATE knowledge_sources SET status='processing',error=NULL WHERE id=$1 AND workspace_id=$2 AND version=$3",[sourceId,ws,version]);
    return row;
  });
  if(!src)return;
  try {
    let text = src.raw_text as string | null;
    if (src.storage_key) {
      const buf = await fs.readFile(path.join(config.storageDir, src.storage_key));
      text = await extractText(buf, extFromName(src.file_name) ?? 'txt');
    }
    if (!text || !text.trim()) throw new Error('Belgeden okunabilir metin çıkarılamadı (taranmış görüntü PDF olabilir).');
    const chunks = chunkText(text);
    if(!chunks.length)throw Error('Belgede indekslenebilir bölüm yok.');
    await tx(async (c) => {
      // Never relabel a completed extraction with the version of a later edit.
      const still=await owns(c);
      if(!still||still.status!=='processing'||still.storage_key!==src.storage_key||still.raw_text!==src.raw_text)return;
      await c.query('DELETE FROM knowledge_chunks WHERE source_id=$1 AND workspace_id=$2', [sourceId,ws]);
      for (let i = 0; i < chunks.length; i++) {
        await c.query(
          `INSERT INTO knowledge_chunks(workspace_id,source_id,source_version,idx,section,content,tsv)
           VALUES ($1,$2,$3,$4,$5,$6, to_tsvector('turkish', unaccent($5 || ' ' || $6)))`,
          [src.workspace_id, sourceId, version, i, chunks[i].section, chunks[i].content],
        );
      }
      await c.query(`UPDATE knowledge_sources SET status='ready', raw_text=CASE WHEN storage_key IS NULL THEN raw_text ELSE $2 END, updated_at=clock_timestamp() WHERE id=$1 AND workspace_id=$3 AND version=$4`, [sourceId, text.slice(0, 500000),ws,version]);
    });
  } catch (e: any) {
    await tx(async c=>{
      const still=await owns(c);
      if(still?.status==='processing'&&still.storage_key===src.storage_key&&still.raw_text===src.raw_text)
        await c.query("UPDATE knowledge_sources SET status='failed',error=$2 WHERE id=$1 AND workspace_id=$3 AND version=$4 AND status='processing'",
          [sourceId,String(e.message??e).slice(0,500),ws,version]);
    });
    throw e;
  }
}

export type RetrievedChunk = { ref: string; chunk_id: number; source_id: string; source_title: string; kind: string; section: string; content: string; version: number; valid_until: string | null };

/** Yalnızca verilen çalışma alanında, hazır ve süresi geçmemiş kaynaklarda arar. */
export async function searchKnowledge(workspaceId: string, query: string, limit = 6): Promise<RetrievedChunk[]> {
  const tokens = Array.from(new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])).slice(0, 20);
  if (!tokens.length) return [];
  const tsq = tokens.join(' | ');
  const rows = await q<any>(
    `SELECT c.id chunk_id, c.source_id, s.title source_title, s.kind, c.section, c.content, c.source_version version, s.valid_until,
            ts_rank(c.tsv, to_tsquery('turkish', unaccent($2))) + similarity(c.content, $3) * 0.5 AS score
       FROM knowledge_chunks c JOIN knowledge_sources s ON s.id=c.source_id AND s.workspace_id=c.workspace_id
      WHERE c.workspace_id=$1 AND s.status='ready'
        AND (s.valid_until IS NULL OR s.valid_until >= current_date)
        AND (c.tsv @@ to_tsquery('turkish', unaccent($2)) OR similarity(c.content, $3) > 0.08)
      ORDER BY score DESC LIMIT $4`,
    [workspaceId, tsq, query.slice(0, 300), limit],
  );
  return rows.map((r, i) => ({ ...r, ref: `K${i + 1}` }));
}

export async function knowledgeWarnings(workspaceId: string) {
  const warnings: { type: string; message: string; source_id?: string }[] = [];
  const expired = await q<any>(
    `SELECT id,title,valid_until FROM knowledge_sources WHERE workspace_id=$1 AND valid_until < current_date`,
    [workspaceId],
  );
  for (const e of expired) warnings.push({ type: 'expired', message: `"${e.title}" ${e.valid_until} tarihinde sona erdi; cevaplarda kullanılmıyor.`, source_id: e.id });
  const failed = await q<any>(`SELECT id,title,error FROM knowledge_sources WHERE workspace_id=$1 AND status='failed'`, [workspaceId]);
  for (const f of failed) warnings.push({ type: 'failed', message: `"${f.title}" işlenemedi: ${f.error}`, source_id: f.id });
  // Aynı etiket için farklı doğrulanmış değer = çelişki
  const conflicts = await q<any>(
    `SELECT lower(label) label, array_agg(DISTINCT value) vals FROM verified_facts
      WHERE workspace_id=$1 AND (valid_until IS NULL OR valid_until>=current_date)
      GROUP BY lower(label) HAVING count(DISTINCT value) > 1`,
    [workspaceId],
  );
  for (const c of conflicts) warnings.push({ type: 'conflict', message: `"${c.label}" için çelişkili değerler: ${c.vals.join(' / ')}` });
  const factsExpired = await q<any>(`SELECT label FROM verified_facts WHERE workspace_id=$1 AND valid_until < current_date`, [workspaceId]);
  for (const f of factsExpired) warnings.push({ type: 'fact_expired', message: `Doğrulanmış bilgi "${f.label}" süresi geçti; güncelleyin.` });
  return warnings;
}
