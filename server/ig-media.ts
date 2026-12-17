import type {PoolClient} from 'pg';
import {z} from 'zod';
import {Stop,type Brief} from './ig-method.js';
import {PPG_HANDLE} from './ppg-studio.js';
import type {Observation} from './ig-metrics.js';

export const mediaId=z.string().regex(/^[1-9][0-9]{0,39}$/);
export function assertArm(choice:unknown,arm:string){
  if(!((choice===0&&arm==='A')||(choice===1&&arm==='B')))throw new Stop('INPUT');
}
export function compatibleDuration(known:number|null,incoming:number|null){
  if(known!==null&&incoming!==null&&known!==incoming)throw new Stop('INPUT');
  return known??incoming;
}
export function checkMedia(rows:any[],format:Brief['format'],published:string){
  const row=rows[0];
  const minute=(at:string)=>Math.floor(Date.parse(at)/60000);
  if(rows.length!==1||!row.account_id||!row.posted_at||minute(row.posted_at)!==minute(published))throw new Stop('INPUT');
  if(format==='reels'?row.product!=='REELS':format==='story'?!['STORY','STORIES'].includes(row.product):
    row.kind!=='CAROUSEL_ALBUM'||row.product!=='FEED')throw new Stop('INPUT');
  return row.account_id as string;
}
// No external sync here. Require one locally known publication from the target account.
export async function linkMedia(c:PoolClient,ws:string,id:string,userId:string,media:string,
    format:Brief['format'],m:Observation){
  const matches=await c.query(`SELECT a.id AS account_id,p.posted_at,p.media_product_type AS product,p.media_type AS kind
    FROM ig_media p JOIN ig_accounts a ON a.workspace_id=p.workspace_id AND a.id=p.ig_account_id
    JOIN connections conn ON conn.workspace_id=a.workspace_id AND conn.id=a.connection_id
    WHERE p.workspace_id=$1 AND p.ig_media_id=$2 AND conn.status='connected'
      AND lower(regexp_replace(btrim(a.username),'^@',''))=$3 FOR SHARE OF p,a,conn`,[ws,media,PPG_HANDLE]);
  const account=checkMedia(matches.rows,format,m.published);
  m.published=new Date(matches.rows[0].posted_at).toISOString();
  const all=await c.query('SELECT * FROM ig_arm_media WHERE workspace_id=$1 AND idea_id=$2 FOR UPDATE',[ws,id]);
  for(const old of all.rows){
    if(old.account_id!==account||(old.variant===m.arm)!==(old.media_id===media))throw new Stop('INPUT');
    compatibleDuration(old.duration,m.duration);
    if(old.variant===m.arm)m.duration=old.duration??m.duration;
  }
  const bound=await c.query(`INSERT INTO ig_arm_media(workspace_id,idea_id,variant,account_id,media_id,duration,bound_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(workspace_id,idea_id,variant) DO UPDATE
    SET duration=coalesce(ig_arm_media.duration,excluded.duration)
    WHERE ig_arm_media.account_id=excluded.account_id AND ig_arm_media.media_id=excluded.media_id
    AND (ig_arm_media.duration IS NULL OR ig_arm_media.duration=excluded.duration)`,
    [ws,id,m.arm,account,media,m.duration,userId]);
  if(bound.rowCount!==1)throw new Stop('INPUT');
  return account;
}
