import {isDeepStrictEqual} from 'node:util';
import {digest} from './ig-review.js';
import {z} from 'zod';
import type {Brief} from './ig-method.js';
import {DEFINITIONS} from '../shared/instagram.js';
import {Stop} from './ig-method.js';

const n=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();
const rawShape=z.object({
  arm:z.enum(['A','B']),age:z.union([z.literal(24),z.literal(72),z.literal(168)]),
  distribution:z.enum(['organic','paid','unknown']),
  published:z.string().datetime(),dataAt:z.string().datetime(),measured:z.string().datetime(),
  views:n,reach:n,shares:n,saved:n,watchSeconds:z.number().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),initialViews:n,
  duration:z.number().positive().nullable(), nonFollowerReach:n,
  sameBody:z.literal(true), attested:z.literal(true)
}).strict();
export const observation=rawShape.refine(o=>[o.views,o.reach,o.shares,o.saved,o.watchSeconds,o.initialViews,o.nonFollowerReach].some(v=>v!==null),'En az bir ölçüm gir.');
type Raw=z.infer<typeof observation>;
export function compute(raw:Raw){
  const avgSeconds=raw.watchSeconds!==null && raw.initialViews!==null && raw.initialViews>0
    ?raw.watchSeconds/raw.initialViews:null;
  return {...raw,avgSeconds};
}
export type Observation=ReturnType<typeof compute>;
export function checkWindow(o:Raw,format:Brief['format'],now:number){
  const age=(Date.parse(o.dataAt)-Date.parse(o.published))/3600000;
  if(![age,Date.parse(o.measured),now].every(Number.isFinite))throw new Stop('INPUT');
  if(Math.floor(age)!==o.age || Date.parse(o.measured)<Date.parse(o.dataAt)||Date.parse(o.measured)>now ||
     (format!=='reels'&&(o.watchSeconds!==null||o.initialViews!==null||o.duration!==null))||
     (format==='story'&&o.saved!==null)||
     (o.initialViews!==null && o.views!==null && o.initialViews>o.views)||
     (o.initialViews===0 && (o.watchSeconds??0)>0)||
     (o.nonFollowerReach!==null&&o.reach!==null&&o.nonFollowerReach>o.reach))throw new Stop('INPUT');
}
export function reading(o:Observation){
  return {ratio:o.duration && o.avgSeconds!=null && Number.isFinite(o.avgSeconds/o.duration)?o.avgSeconds/o.duration:null,
    label:o.distribution==='unknown'?'KARŞILAŞTIRILAMAZ':o.age===24?'ERKEN SİNYAL':'VERİ YETERSİZ'};
}
export function change(o:Observation,first?:Observation){
  if(!first || first.age!==24 || o.age!==72 || o.arm!==first.arm || o.distribution==='unknown' ||
    first.distribution!==o.distribution || o.published!==first.published || o.duration!==first.duration ||
    first.views===null||o.views===null)return null;
  return o.views-first.views;
}

const storedDefinition=z.object({
  version:z.string(),source:z.string(),avgSeconds:z.string(),documentDate:z.string().optional(),
  format:z.enum(['reels','carousel','story']).optional()
});
export const experiment=(ws:string,id:string,plan:any)=>digest([ws,id,plan.format,plan.creative,plan.boards,plan.brand,plan.policy?.source??null]);
export function readSaved(row:any,format:Brief['format']){
  const definition=storedDefinition.safeParse(row?.definition);
  if(!definition.success)return null;
  const current=definition.data.version===DEFINITIONS.version;
  if(current ? definition.data.format!==format : definition.data.version!=='ig-doc-1.1')return null;
  const m=row?.metrics;
  if(!m||!z.number().nonnegative().nullable().safeParse(m.avgSeconds).success)return null;
  const {avgSeconds,...raw}=m;
  const parsed=current?observation.safeParse(raw):rawShape.safeParse({...raw,watchSeconds:null,initialViews:null});
  if(!parsed.success)return null;
  if(row.variant!==m.arm||row.age_hours!==m.age||row.distribution!==m.distribution||
     Date.parse(row.published_at)!==Date.parse(m.published)||Date.parse(row.data_at)!==Date.parse(m.dataAt)||
     Date.parse(row.measured_at)!==Date.parse(m.measured))return null;
  if(current){
    if(compute(parsed.data).avgSeconds!==avgSeconds)return null;
    try{checkWindow(parsed.data,format,Date.now());}catch{return null;}
  }
  // The original observation stays immutable. Only an explicitly linked arm may fill a blank.
  const known=row.known_duration;
  if(known!=null&&(!row.media_ref||format!=='reels'||!Number.isFinite(known)||known<=0||
    (m.duration!==null&&m.duration!==known)))return null;
  const metrics={...m,duration:m.duration??null} as Observation;
  const arm=m.arm==='A'?0:1;
  const prior=Array.isArray(row.ig_review_history)?row.ig_review_history.map((v:any)=>v?.prior??v):[];
  const reviews=[row.ig_review,...prior.reverse()];
  const approval=reviews.find(v=>v?.choice===arm);
  const matched=reviews.find(v=>v?.choice===arm&&v.identity===row.review_digest);
  const exact=current&&isDeepStrictEqual(row.definition,{...DEFINITIONS,format})&&row.exact_publication===true&&
    row.actual!=null&&new Date(row.actual).getTime()===Date.parse(m.published)&&
    !!row.workspace_id&&!!row.idea_id&&!!row.measured_account&&row.measured_account===row.account_id&&
    !!row.media_ref&&/^[a-f0-9]{64}$/.test(row.review_digest)&&matched?.bothRead===true&&
    row.ig_plan?.format===format&&!!row.ig_plan.creative&&Array.isArray(row.ig_plan.boards)&&
    matched.experiment===row.experiment_digest&&row.experiment_digest===experiment(row.workspace_id,row.idea_id,row.ig_plan);
  const origin=!exact?'unverified':matched===row.ig_review?'current':'history';
  if(exact&&metrics.duration===null)metrics.duration=known??null;
  const eligible=!!exact&&approval===matched&&row.ig_review?.experiment===matched.experiment&&
    m.distribution!=='unknown'&&(format!=='reels'||known!=null);
  return {metrics,definition:definition.data,origin,eligible,media:row.media_ref,review:row.review_digest,
    group:eligible?digest([row.workspace_id,row.idea_id,row.account_id,row.experiment_digest,
      format,m.distribution,metrics.duration,definition.data.version]):null};
}
export function comparable(a:NonNullable<ReturnType<typeof readSaved>>,b:NonNullable<ReturnType<typeof readSaved>>){
  return !!a.group&&a.group===b.group&&a.metrics.age===b.metrics.age&&a.metrics.arm!==b.metrics.arm&&
    a.media!==b.media&&a.review!==b.review;
}
