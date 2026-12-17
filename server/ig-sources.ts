import type {PoolClient} from 'pg';
import {q} from './db.js';
import type {Brief} from './ig-method.js';
import {readSaved} from './ig-metrics.js';
import {BRAND} from '../shared/instagram.js';
import {Stop} from './ig-method.js';

// Belge içeriği, kişi bilgileri ve fiyat listesi bu sorguya girmez.
// Belgeyi yalnız kullanıcının seçtiği anlatım yaklaşımına kaynak olarak ilişkilendir.
const policies=`SELECT id,title,version,valid_from::text,valid_until::text,updated_at
  FROM knowledge_sources WHERE workspace_id=$1 AND kind='policy' AND status='ready'
  AND (valid_from IS NULL OR valid_from<=(clock_timestamp() AT TIME ZONE 'Europe/Istanbul')::date)
  AND (valid_until IS NULL OR valid_until>=(clock_timestamp() AT TIME ZONE 'Europe/Istanbul')::date)`;
export const listPolicies=(ws:string)=>q(policies+' ORDER BY updated_at DESC,id',[ws]);
export async function resolvePolicy(ws:string,b:Brief,client?:PoolClient,until?:string){
  if(!b.policy)return null;
  const sql=policies+' AND id=$2 AND version=$3';
  const args=[ws,b.policy.id,b.policy.version];
  const rows=client?(await client.query(sql+' FOR SHARE',args)).rows:await q(sql,args);
  if(rows.length!==1)throw new Stop('SOURCE');
  if(until && rows[0].valid_until && rows[0].valid_until < new Date(Date.parse(until)+10800000).toISOString().slice(0,10))throw new Stop('SOURCE');
  return {source:rows[0],recordedAt:new Date().toISOString(),direction:b.direction,
    verification:{status:'DOĞRULANMASI GEREKEN BİLGİ',method:null,reviewer:null,date:null,matchedSection:null}};
}

// Marka beyanı kaydı: çalışma alanı sahibi/yöneticisi uygulama içinden onaylar (tek rollü kurulum).
export async function binding(ws:string,c?:PoolClient,until?:string){
  const sql=`SELECT b.reviewed_at,b.valid_until,b.reviewed_by FROM public.ig_brand_binding b
    JOIN memberships m ON m.workspace_id=b.workspace_id AND m.user_id=b.reviewed_by
    WHERE b.workspace_id=$1 AND b.brand_id=$2 AND b.brand_snapshot=$3::jsonb
    AND m.role IN ('owner','admin') AND b.revoked_at IS NULL
    AND b.reviewed_at<=clock_timestamp() AND b.reviewed_at>=($4::date::timestamp AT TIME ZONE 'Europe/Istanbul')
    AND b.valid_until>greatest(clock_timestamp(),$5::timestamptz)`;
  const args=[ws,BRAND.brand_memory_id,JSON.stringify(BRAND),BRAND.validFrom,until??null];
  const rows=c?(await c.query(sql+' FOR SHARE OF b,m',args)).rows:await q(sql,args);
  if(rows.length!==1)throw new Stop('SOURCE');
  return rows[0];
}

export async function evidence(ws:string,b:Brief,reviewer:string,c?:PoolClient,until?:string){
  if(!b.policy)return [];
  const sql=`SELECT e.id,e.claim,e.section,e.source_id,e.source_version,e.chunk_sha256,
       e.verified_by,e.verified_at,e.valid_until
    FROM public.ig_claim_evidence e
    JOIN memberships m ON m.workspace_id=e.workspace_id AND m.user_id=e.verified_by
    JOIN knowledge_sources s ON s.workspace_id=e.workspace_id AND s.id=e.source_id AND s.version=e.source_version
    JOIN knowledge_chunks k ON k.workspace_id=e.workspace_id AND k.source_id=e.source_id
      AND k.source_version=e.source_version AND k.id=e.chunk_id AND k.section=e.section
    WHERE e.workspace_id=$1 AND e.source_id=$2 AND e.source_version=$3
      AND m.role IN ('admin','owner') AND ($4::uuid IS NOT NULL) AND e.revoked_at IS NULL
      AND e.verified_at BETWEEN s.updated_at AND clock_timestamp()
      AND e.valid_until>greatest(clock_timestamp(),$5::timestamptz)
      AND s.kind='policy' AND s.status='ready'
      AND (s.valid_from IS NULL OR s.valid_from<=(clock_timestamp() AT TIME ZONE 'Europe/Istanbul')::date)
      AND (s.valid_until IS NULL OR s.valid_until>=(greatest(clock_timestamp(),$5::timestamptz) AT TIME ZONE 'Europe/Istanbul')::date)
      AND encode(sha256(convert_to(k.content,'UTF8')),'hex')=e.chunk_sha256
      AND strpos(k.content,e.claim)>0 ORDER BY e.id`;
  const args=[ws,b.policy.id,b.policy.version,reviewer,until??null];
  return c?(await c.query(sql+' FOR SHARE OF e,s,k,m',args)).rows:await q(sql,args);
}

// Manuel ölçümleri aynı biçim, süre, tanım, dağıtım ve yayın yaşı içinde özetle.
// Aynı yayın farklı yaşlarda ayrı satırlarda kalır. Bilinmeyen dağıtıma medyan verme.
export const measuredRows=`SELECT i.format,i.ig_plan->>'format' AS kind,i.ig_plan,i.ig_review,i.ig_review_history,
    m.workspace_id,m.idea_id,m.definition,m.metrics,m.review_digest,m.experiment_digest,m.measured_account,m.exact_publication,
    m.variant,m.age_hours,m.distribution,m.data_at,m.published_at,m.measured_at,m.media_ref,a.duration AS known_duration,
    a.account_id,p.posted_at AS actual
    FROM ig_studio_observations m JOIN content_ideas i ON i.id=m.idea_id AND i.workspace_id=m.workspace_id
    LEFT JOIN ig_arm_media a ON a.workspace_id=m.workspace_id AND a.idea_id=m.idea_id
      AND a.variant=m.variant AND a.media_id=m.media_ref
    LEFT JOIN ig_media p ON p.workspace_id=m.workspace_id AND p.ig_account_id=a.account_id AND p.ig_media_id=m.media_ref`;
export async function summaries(ws:string){
  const now=Date.now();
  const rows=await q(measuredRows+` WHERE m.workspace_id=$1 AND i.source='ppg_ig11' AND m.data_at BETWEEN $2 AND $3`,
    [ws,new Date(now-30*86400000),new Date(now)]);
  return windowsFor(rows,now);
}
function median(values:number[]){
  if(!values.length)return null;
  values.sort((a,b)=>a-b);
  const i=Math.floor(values.length/2);
  return values.length%2?values[i]:(values[i-1]+values[i])/2;
}
export function windowsFor(rows:any[],now=Date.now()){
  type Group={days:number,format:string,age_hours:number,distribution:string,version:string,
    duration:number|null,samples:number,watch:number[],views:number[]};
  const groups=new Map<string,Group>();
  for(const row of rows){
    if(!['reels','story','carousel'].includes(row.kind))continue;
    const record=readSaved(row,row.kind);
    if(!record?.eligible||record.origin!=='current')continue;
    const {metrics:m,definition}=record;
    const elapsed=now-Date.parse(row.data_at);
    if(!Number.isFinite(elapsed)||elapsed<0||elapsed>30*86400000)continue;
    for(const days of elapsed<=7*86400000?[7,30]:[30]){
      const key=JSON.stringify([days,row.account_id,row.kind,m.age,m.distribution,definition.version,m.duration]);
      const g:Group=groups.get(key)??{days,format:row.format,age_hours:m.age,distribution:m.distribution,
        version:definition.version,duration:m.duration,samples:0,watch:[],views:[]};
      g.samples++;
      if(m.avgSeconds!==null)g.watch.push(m.avgSeconds);
      if(m.views!==null)g.views.push(m.views);
      groups.set(key,g);
    }
  }
  return [...groups.values()].map(g=>({...g,measured:g.watch.length,
    watch:g.distribution==='unknown'?null:median(g.watch),
    views:g.distribution==='unknown'?null:median(g.views)})).sort((a,b)=>a.days-b.days||a.age_hours-b.age_hours);
}
