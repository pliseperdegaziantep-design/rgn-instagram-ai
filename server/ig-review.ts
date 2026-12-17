import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {SCORE,DECISIONS} from '../shared/instagram.js';
import {brief,forbiddenPromise,checkGrade,makeGrade,restoreDraft,reviewUnits,Stop,type Brief,type Candidate} from './ig-method.js';

// Stable across jsonb key ordering. A revision is a concurrency check, not authorization.
export function digest(value:unknown){
  return createHash('sha256').update(JSON.stringify(value,(_k,v)=>
    v && typeof v==='object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v)).digest('hex');
}
export function repairPreview(i:any,b:Brief){
  const preview=restoreDraft(i.ig_plan,b);
  const {grade,...creative}=preview;
  return creative;
}
export const revision=z.string().regex(/^[0-9a-f]{64}$/);
export const conclusions=z.array(z.union([z.literal('none'),z.string().uuid()])).min(1).max(40);
export function adjudicate(d:Candidate,choices:unknown,proofs:any[]){
  const answers=conclusions.parse(choices);
  const units=reviewUnits(d);
  if(answers.length!==units.length)throw new Stop('CLAIM');
  return units.map(({text,flagged},n)=>{
    if(forbiddenPromise(text))throw new Stop('CLAIM');
    const id=answers[n];
    if(!flagged && id==='none')return {text,claim:false};
    const proof=proofs.find(e=>e.id===id && e.claim===text);
    if(!proof)throw new Stop('CLAIM');
    return {text,claim:true,proof};
  });
}
const detailed=z.object({
  model:z.string(),version:z.string(),dimensions:z.array(z.string()),max:z.array(z.number()),
  parts:z.array(z.number()),displayed:z.number(),calculated:z.number(),
  manual:z.boolean(),reason:z.string().nullable(),created:z.string().datetime(),updated:z.string().datetime()
}).strict();
export function gradeStatus(plan:any,score:number|null){
  const parsed=detailed.safeParse(plan?.grade);
  if(!parsed.success)return null;
  const g=parsed.data;
  const status=checkGrade(g,score);
  if(g.manual && (typeof plan.corrected?.by!=='string' || !plan.corrected.by || plan.corrected.at!==g.updated)){
    status.invalid.push('Düzeltme kaydı');status.ready=false;status.status='DÜZELTME KAYDI EKSİK';
  }
  if(!g.manual && !isDeepStrictEqual(plan.initialGrade,{parts:g.parts,total:g.displayed})){
    status.invalid.push('İlk kayıt değişmiş');
    status.ready=false;status.status='PUAN KAYDI FARKLI';
  }
  return status;
}
export const rescore=z.object({revision,parts:z.array(z.number().int().nonnegative()).length(6),
  reason:z.string().trim().min(5).max(180)}).strict();
export function reviewedGrade(body:unknown,at:string){
  const {parts,reason}=rescore.parse(body);
  const total=parts.reduce((a,v)=>a+v,0);
  const result={...makeGrade({parts,total},at),manual:true,reason};
  if(!checkGrade(result).ready)throw new Stop('SCORE');
  return result;
}
export function cardRevision(i:any){
  return digest([i.id,i.ig_plan,i.ig_input,i.score,i.ig_review_history]);
}
export function cardBrief(input:unknown,plan:any){
  const original=brief.parse(input);
  if(!plan?.reviewSource)return original;
  if(!original.policy||plan.reviewSource.id!==original.policy.id||
      plan.reviewSource.version<original.policy.version)throw new Stop('SOURCE');
  return brief.parse({...original,policy:plan.reviewSource});
}

export function inspect(i:any,b:Brief){
  const p=i.ig_plan;
  const d=restoreDraft(p,b);

  if(!gradeStatus(p,i.score)||p.status!=='HİPOTEZ'||typeof p.source?.type!=='string'||
     typeof p.verification!=='string'||typeof p.generation?.method!=='string'||
     typeof p.generation?.createdAt!=='string'||typeof p.intent!=='string'||typeof p.direction!=='string'||
     ![p.context?.editorDecisions,p.context?.priorIdeasChecked,p.context?.olderTitlesChecked].every(Number.isSafeInteger)
     ||(i.ig_decision&&!DECISIONS.includes(i.ig_decision.decision))||
     (p.policy && [p.policy.source?.title,p.policy.source?.updated_at,p.policy.verification?.status].some(v=>typeof v!=='string'))||
     (p.policy?.source?.id??null)!==(b.policy?.id??null)||(p.policy?.source?.version??null)!==(b.policy?.version??null))
    throw new Stop('SHAPE');
  return d;
}
export function reviewIdentity(i:any,choice:0|1,at:string,brand:any,policy:any,proofs:any[],reviewer:string){
  return digest({revision:cardRevision(i),choice,at,brand,policy:policy?.source??null,proofs,reviewer,score:SCORE.version});
}
