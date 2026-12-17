import type {PoolClient} from 'pg';
import type {ChatResult} from './ai/provider.js';
import {extract,gaps} from './ig-response.js';
import {brief,makePlan,parseCandidate,gradeEvidence,similar,Stop,validate,type Brief,type Code,type Candidate} from './ig-method.js';
import {binding,resolvePolicy} from './ig-sources.js';
import {DIRECTIONS,INTENT,SOURCE} from '../shared/instagram.js';
import {digest} from './ig-review.js';

export type Run={ws:string;run:string;attempt:number};

// The checkpoint contains only screened candidates. Never persist the raw provider body.
export function screen(reply:ChatResult,b:Brief,limit:number,context:Record<string,number>){
  const drafts:Candidate[]=[];
  let reason:Code|undefined;
  if(reply.isMock)throw new Stop('SHAPE');
  for(const raw of extract(reply.text).slice(0,limit)){
    try{
      const draft=parseCandidate(raw);
      validate(draft,b);
      drafts.push({...draft,grade:gradeEvidence(draft.grade)});
    }catch(e){if(!(e instanceof Stop))throw e;reason=e.code;}
  }
  return {input:digest(b),drafts,reason:reason??(drafts.length?null:'SHAPE'),context,
    provider:reply.provider,model:reply.model,createdAt:new Date().toISOString()};
}

// Caller holds the workspace lock. No job creation, model, network, or billing dependency.
// All slots, receipt consumption and final run state commit or roll back together.
type Recovery={actor:string;replacement?:{id:string;version:number;reason:string}}|{worker:string;generation:number};
export async function consume(c:PoolClient,{ws,run,attempt}:Run,auth:Recovery){
  const args=[ws,run,attempt];
  const row=(await c.query(`SELECT r.ig_input,d.receipt,encode(d.packet_hash,'hex') AS hash FROM content_idea_runs r
    JOIN ig_dispatch d ON d.workspace_id=r.workspace_id AND d.run_id=r.id AND d.attempt=r.ig_attempt
    WHERE r.workspace_id=$1 AND r.id=$2 AND r.ig_attempt=$3 AND r.ig_request IS NOT NULL
      AND r.status IN ('running','partial','failed') AND d.state='answered'
      AND d.receipt IS NOT NULL AND d.processed_at IS NULL FOR UPDATE OF r`,args)).rows[0];
  if(!row||!row.hash)throw new Stop('SAVE');
  const b=brief.parse(row.ig_input);
  const packet=row.receipt;
  if(packet.input!==digest(b)||!Array.isArray(packet.drafts)||packet.drafts.length>3)throw new Stop('INPUT');
  const verifiedBrand=await binding(ws,c);
  const replacement='actor' in auth?auth.replacement:undefined;
  if(replacement&&(!b.policy||replacement.id!==b.policy.id||replacement.version<=b.policy.version))throw new Stop('SOURCE');
  const reviewSource=replacement?{id:replacement.id,version:replacement.version}:b.policy;
  const policy=await resolvePolicy(ws,{...b,policy:reviewSource},c);
  const restoration='actor' in auth?{by:auth.actor,at:new Date().toISOString(),original:b.policy,
    input:packet.input,packet:row.hash,replacement:replacement??null}:null;
  const prior=(await c.query(`SELECT topic,ig_slot,run_id,hook_a,hook_b,
    ig_plan->'creative'->'proof'->>'shot' AS shot FROM content_ideas
    WHERE workspace_id=$1 AND source=$2 ORDER BY (run_id=$3) DESC,created_at DESC LIMIT 80`,[ws,SOURCE,run])).rows;
  const old=(await c.query("SELECT topic FROM content_ideas WHERE workspace_id=$1 AND source IN ('ai','ppg_v1') ORDER BY created_at DESC LIMIT 120",[ws])).rows;
  const slots=gaps(prior.filter(x=>x.run_id===run).map(x=>x.ig_slot));
  let reason:Code=packet.reason??'PARTIAL';
  let needsScore=false;
  for(const raw of packet.drafts){
    if(!slots.length)break;
    const d=parseCandidate(raw);
    validate(d,b);
    if(old.some(x=>similar(d.topic,x.topic))||prior.some(x=>similar(d.topic,x.topic)||similar(d.proof.shot,x.shot||'')||
      d.hooks.some(h=>[x.hook_a,x.hook_b].some(t=>t&&similar(h.text,t))))){reason='REPEAT';continue;}
    const plan={...makePlan(d,b,packet.createdAt),policy,verifiedBrand,reviewSource,restoration,
      generation:{method:'ig-method/1.3',run,attempt,model:packet.model,provider:packet.provider,source:'Instagram',createdAt:packet.createdAt},
      context:packet.context,direction:DIRECTIONS[b.direction],intent:INTENT[b.goal]};
    needsScore ||= !plan.scoreState.ready;
    const board=plan.boards[0];
    await c.query("INSERT INTO content_ideas(workspace_id,run_id,source,status,ig_slot,ig_plan,topic,kind,hook_a,hook_b,box_a,flow,why,evidence,test_variable,format,duration_s,caption,score,hooks) VALUES($1,$2,$3,'ig_draft',$4,$5,$6,'deney',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)",
      [ws,run,SOURCE,slots.shift(),JSON.stringify(plan),d.topic,d.hooks[0].text,d.hooks[1].text,d.cover,board.flow,d.why,plan.verification,plan.variable,board.format,board.carousel?null:board.seconds,d.caption,
       plan.scoreState.ready?plan.grade?.displayed??null:null,JSON.stringify(d.hooks)]);
    prior.push({topic:d.topic,shot:d.proof.shot,hook_a:d.hooks[0].text,hook_b:d.hooks[1].text});
  }
  const code=slots.length?reason:needsScore?'SCORE':null;
  const status=slots.length===3?'failed':slots.length?'partial':'done';
  const event={attempt,stage:'save',code,at:new Date().toISOString()};
  const done=await c.query(`UPDATE content_idea_runs SET status=$4,error=$5,ig_stage='save',finished_at=now(),
    ig_events=ig_events || $6::jsonb WHERE workspace_id=$1 AND id=$2 AND ig_attempt=$3`,
    [...args,status,code,JSON.stringify([event])]);
  const mark=await c.query('SELECT ig_guard.consume($1,$2,$3,$4,$5,$6,$7,$8) AS consumed',
    [...args,row.hash,restoration,'worker' in auth?auth.worker:null,'generation' in auth?auth.generation:null,'actor' in auth?auth.actor:null]);
  if(done.rowCount!==1||mark.rows[0]?.consumed!==true)throw new Stop('SAVE');
}
