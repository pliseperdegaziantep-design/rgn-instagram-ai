import type {FastifyInstance, FastifyRequest} from 'fastify';
import {z} from 'zod';
import {one,q,tx} from './db.js';
import {bad,notFound,wsAuth,idParam} from './http.js';
import {instagramReady} from './ig-schema.js';
import {zonedToUtc} from './time.js';
import {assertArm,compatibleDuration,linkMedia,mediaId} from './ig-media.js';
import {repairPreview,adjudicate,cardBrief,cardRevision,conclusions,gradeStatus,inspect,reviewedGrade,reviewIdentity,revision} from './ig-review.js';
import {gradeInputValid,approvals,brief,checkGrade,reviewUnits,storyboard,Stop} from './ig-method.js';
import {experiment,comparable,change,compute,readSaved,checkWindow,observation,reading,type Observation} from './ig-metrics.js';
import {BRAND,CHECKS,DECISIONS,DEFINITIONS,ERRORS,SCORE,SOURCE} from '../shared/instagram.js';
import {measuredRows,binding,evidence,resolvePolicy,listPolicies,summaries} from './ig-sources.js';
import {consume} from './ig-receipt.js';
import {ppgName} from './ppg-studio.js';
import './ig-worker.js';

const root='/api/ws/ideas/instagram';
// Only a terminal job permits manual recovery. A pending dispatch still blocks enqueue.
const runFields=`id,created_at,status,ig_input,ig_operator,ig_stage,ig_attempt,ig_events,error,finished_at,
  ig_guard.can_pay(workspace_id,id) AS payable,
  (SELECT jsonb_agg(jsonb_build_object('attempt',d.attempt,'outcome',d.outcome,'finance',d.finance,
    'verified_by',v.verified_by,'verified_at',v.verified_at,'late',d.late_packet IS NOT NULL) ORDER BY d.attempt)
    FROM public.ig_dispatch d LEFT JOIN public.ig_clearance v USING(workspace_id,run_id,attempt)
    WHERE d.workspace_id=content_idea_runs.workspace_id AND d.run_id=content_idea_runs.id) AS settlements,
  EXISTS(SELECT 1 FROM ig_dispatch d WHERE d.workspace_id=content_idea_runs.workspace_id AND d.run_id=content_idea_runs.id
    AND d.attempt=content_idea_runs.ig_attempt AND d.state='answered' AND d.processed_at IS NULL) AS unsettled,
  EXISTS(SELECT 1 FROM ig_dispatch d WHERE d.workspace_id=content_idea_runs.workspace_id AND d.run_id=content_idea_runs.id
    AND d.attempt=content_idea_runs.ig_attempt AND d.receipt IS NOT NULL AND d.processed_at IS NULL) AS buffered,
  EXISTS(SELECT 1 FROM ig_dispatch d WHERE d.workspace_id=content_idea_runs.workspace_id AND d.run_id=content_idea_runs.id
    AND d.attempt=content_idea_runs.ig_attempt AND d.receipt IS NOT NULL AND d.packet_hash IS NULL) AS legacy_buffer,
  (status='running' AND EXISTS (SELECT 1 FROM jobs j WHERE j.workspace_id=content_idea_runs.workspace_id
    AND j.type='ig_method_11' AND j.status IN ('failed','done')
    AND j.idempotency_key='ig11:'||content_idea_runs.workspace_id::text||':'||content_idea_runs.id::text||':'||content_idea_runs.ig_attempt::text)) AS interrupted`;
async function scope(req:FastifyRequest,role:'content.read'|'content.write'|'content.approve'){
  const ctx=await wsAuth(req,role);
  const query=req.query as {workspace?:unknown};
  if(query.workspace!==ctx.workspaceId || ctx.via!=='session')throw notFound();
  return ctx;
}
const request=z.object({request:z.string().uuid(),input:brief,seen:z.string().uuid().nullable(),consent:z.literal(true)}).strict();
const retry=z.object({attempt:z.number().int().positive(),consent:z.literal(true),closeOnly:z.literal(true).optional()}).strict();
const meeting=z.object({revision,answers:conclusions,bothRead:z.literal(true),choice:z.union([z.literal(0),z.literal(1)]),local:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).optional(),checks:approvals}).strict();

async function enqueue(req:FastifyRequest,again:boolean){
  const actor=await scope(req,'content.write');
  const {workspaceId:ws,userId}=actor;
  if(!await instagramReady(one))throw bad('Instagram şeması hazır değil.');
  const fresh=again?null:request.parse(req.body);
  const previous=again?retry.parse(req.body):null;
  return tx(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ideas:'+ws]);
    const member=await c.query("SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND role IN ('owner','admin','editor') FOR SHARE",[ws,userId]);
    if(!member.rowCount)throw notFound();
    await binding(ws,c);
    if(fresh){
      const existing=(await c.query('SELECT id,ig_input=$3::jsonb AS same FROM content_idea_runs WHERE workspace_id=$1 AND ig_request=$2',[ws,fresh.request,JSON.stringify(fresh.input)])).rows[0];
      if(existing){
        if(!existing.same)throw bad('Bu istek kodu başka bir girişe ait.');
        return {id:existing.id};
      }
    }
    const pending=await c.query("SELECT 1 FROM ig_dispatch WHERE workspace_id=$1 AND (state='pending' OR (state='reconciled' AND outcome IS NULL))",[ws]);
    if(pending.rowCount)throw bad('Önce belirsiz sağlayıcı çağrısını inceleyin.');
    if(fresh){
      const latest=await c.query("SELECT id FROM content_idea_runs WHERE workspace_id=$1 AND ig_request IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 1",[ws]);
      if((latest.rows[0]?.id??null)!==fresh.seen)throw bad('Yeni bir üretim var. Son kaydı inceleyin.');
      await resolvePolicy(ws,fresh.input,c);
    }
    if(previous){
      const target=idParam(req);
      const row=(await c.query("SELECT ig_input,ig_operator FROM content_idea_runs WHERE workspace_id=$1 AND id=$2 AND ig_request IS NOT NULL FOR UPDATE",[ws,target])).rows[0];
      if(!row || (row.ig_operator!==userId && !['owner','admin'].includes(member.rows[0].role)))throw notFound();
      const terminal=await c.query(`SELECT 1 FROM jobs WHERE workspace_id=$1 AND type='ig_method_11'
        AND idempotency_key=$2 AND status IN ('failed','done') FOR SHARE`,[ws,'ig11:'+ws+':'+target+':'+previous.attempt]);
      if(!terminal.rowCount)throw bad('İş sonlanmadı. Tekrar kapalı.');
      const saved=await c.query(`SELECT 1 FROM ig_dispatch WHERE workspace_id=$1 AND run_id=$2
        AND attempt=$3 AND state='answered' AND processed_at IS NULL`,[ws,target,previous.attempt]);
      if(saved.rowCount)throw bad('Önce kayıtlı sonucu ücret ödemeden kurtarın veya eski kaydı bağımsız inceleyin.');
      if(!previous.closeOnly){
        const pay=await c.query('SELECT ig_guard.can_pay($1,$2) AS allowed',[ws,target]);
        if(pay.rows[0]?.allowed!==true)throw bad('Bu üretimde yeni ücretli çağrı yasak.');
      }
      if(!previous.closeOnly)await resolvePolicy(ws,brief.parse(row.ig_input),c);
    }
    const busy=(await c.query("SELECT id FROM content_idea_runs WHERE workspace_id=$1 AND ig_request IS NOT NULL AND status='running'",[ws])).rows[0];
    if(busy)throw bad('Devam eden üretimi listeden izleyin. Yeni bir istek başlatılmadı.');
    let id:string,attempt:number;
    if(fresh){
      id=(await c.query("INSERT INTO content_idea_runs(workspace_id,ig_request,ig_input,ig_attempt,ig_stage,ig_events,ig_operator) VALUES($1,$2,$3,1,'input','[]',$4) RETURNING id",
        [ws,fresh.request,JSON.stringify(fresh.input),userId])).rows[0].id;
      attempt=1;
    }else{
      id=idParam(req);
      const complete=await c.query("SELECT count(DISTINCT ig_slot)::int AS n FROM content_ideas WHERE workspace_id=$1 AND run_id=$2 AND source=$3",[ws,id,SOURCE]);
      if(complete.rows[0].n===3){
        const closed=await c.query("UPDATE content_idea_runs SET status='done',error=NULL,finished_at=now() WHERE workspace_id=$1 AND id=$2 AND ig_request IS NOT NULL AND ig_attempt=$3 AND status IN ('partial','failed')",[ws,id,previous!.attempt]);
        if(!closed.rowCount)throw bad('Deneme güncel değil.');
        return {id};
      }
      if(previous?.closeOnly)throw bad('Üç kayıt doğrulanamadı. Yeni çağrı yapılmadı.');
      const result=await c.query("UPDATE content_idea_runs SET ig_operator=$4,status='running',error=NULL,finished_at=NULL,ig_stage='input',ig_attempt=ig_attempt+1 WHERE workspace_id=$1 AND id=$2 AND ig_request IS NOT NULL AND ig_attempt=$3 AND status IN ('partial','failed') RETURNING ig_attempt",[ws,id,previous!.attempt,userId]);
      if(!result.rowCount)throw bad('Deneme güncel değil. Önce listeyi yenileyin.');
      attempt=result.rows[0].ig_attempt;
    }
    await c.query('INSERT INTO jobs(type,workspace_id,payload,idempotency_key,max_attempts) VALUES ($1,$2,$3,$4,1)',
      ['ig_method_11',ws,{ws,run:id,attempt,consentFor:previous?.attempt??null},'ig11:'+ws+':'+id+':'+attempt]);
    return {id};
  }).catch(e=>{if(e instanceof Stop)throw bad(ERRORS[e.code]);throw e;});
}

async function reconcile(req:FastifyRequest){
  const {workspaceId:ws,userId}=await scope(req,'content.approve');
  const id=idParam(req);
  if(!await instagramReady(one))throw bad('Instagram şeması hazır değil.');
  const {attempt,park,replacement,ownerClear}=z.object({attempt:z.number().int().positive(),park:z.literal(true).optional(),ownerClear:z.literal(true).optional(),
    replacement:z.object({id:z.string().uuid(),version:z.number().int().positive(),
      reason:z.enum(['version_changed','validity_renewed'])}).strict().optional()}).strict().parse(req.body);
  return tx(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ideas:'+ws]);
    await binding(ws,c);
    const allowed=await c.query("SELECT 1 FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND role IN ('owner','admin') FOR SHARE",[ws,userId]);
    if(!allowed.rowCount)throw notFound();
    const key='ig11:'+ws+':'+id+':'+attempt;
    const job=await c.query(`SELECT 1 FROM jobs WHERE workspace_id=$1 AND type='ig_method_11'
      AND idempotency_key=$2 AND status IN ('done','failed') FOR SHARE`,[ws,key]);
    if(!job.rowCount)throw bad('İş henüz sonlanmadı.');
    const run=await c.query(`SELECT ig_operator,ig_attempt,status FROM content_idea_runs WHERE workspace_id=$1 AND id=$2
      AND ig_request IS NOT NULL AND ig_attempt>=$3 FOR UPDATE`,[ws,id,attempt]);
    if(!run.rowCount)throw bad('Deneme güncel değil.');
    const dispatch=(await c.query(`SELECT state,receipt IS NOT NULL AS buffered,processed_at
      FROM public.ig_dispatch WHERE workspace_id=$1 AND run_id=$2 AND attempt=$3`,[ws,id,attempt])).rows[0];
    if((run.rows[0].ig_attempt!==attempt||run.rows[0].status==='done')&&
        !(dispatch?.state==='reconciled'&&!dispatch.processed_at))throw bad('Deneme güncel değil.');
    if(park&&replacement)throw bad('Tek bir kurtarma işlemi seçin.');
    if(replacement&&!dispatch?.buffered)throw bad('Kaynak değişimi için kayıtlı yanıt gerekli.');
    if(dispatch?.buffered){
      if(park){
        const closed=await c.query(`UPDATE content_idea_runs SET status='failed',finished_at=now(),error='SOURCE'
          WHERE workspace_id=$1 AND id=$2 AND ig_attempt=$3 AND status='running'`,[ws,id,attempt]);
        if(!closed.rowCount)throw bad('Zaten durdurulmuş.');
      }else await consume(c,{ws,run:id,attempt},{actor:userId,replacement});
      return {ok:true};
    }
    if(park)throw bad('Saklanan yanıt bulunamadı.');
    if(dispatch && !dispatch.processed_at){
      // Never accept browser flags as proof of termination or settlement.
      let hit=await c.query('SELECT ig_guard.settle($1,$2,$3,$4) AS settled',[ws,id,attempt,userId]);
      if(hit.rows[0]?.settled!==true&&ownerClear){
        // Sahip beyanı: iş sonlandı ve bu denemeden kullanılabilir yanıt alınmadı. Ücret oluşup oluşmadığı
        // sağlayıcı panelinden ayrıca kontrol edilir; burada ücret kaydı yazılmaz.
        const made=await c.query(`INSERT INTO public.ig_clearance(workspace_id,run_id,attempt,started_at,stopped_at,provider_terminal_at,
            outcome,evidence_digest,verified_by,verified_at,worker,generation)
          SELECT d.workspace_id,d.run_id,d.attempt,d.started_at,clock_timestamp(),clock_timestamp(),'not_processed',
            encode(sha256(convert_to('owner-declared:'||d.workspace_id||':'||d.run_id||':'||d.attempt||':'||$4::text,'UTF8')),'hex'),
            $4,clock_timestamp(),d.worker,d.generation
          FROM public.ig_dispatch d WHERE d.workspace_id=$1 AND d.run_id=$2 AND d.attempt=$3 AND d.state='pending'
            AND d.late_packet IS NULL AND d.worker IS NOT NULL
          ON CONFLICT DO NOTHING`,[ws,id,attempt,userId]);
        if(made.rowCount)hit=await c.query('SELECT ig_guard.settle($1,$2,$3,$4) AS settled',[ws,id,attempt,userId]);
      }
      if(hit.rows[0]?.settled!==true)throw bad('Çağrının sonucu doğrulanamadı. İş sonlanmadıysa bekleyin; sonlandıysa sahip onayıyla kapatın.');
    }
    // No dispatch: holding the same advisory lock as the claim fences a delayed worker.
    await c.query(`UPDATE content_idea_runs SET status='failed',finished_at=now(),error='SAVE'
      WHERE workspace_id=$1 AND id=$2 AND ig_attempt=$3 AND status='running'`,[ws,id,attempt]);
    return {ok:true};
  }).catch(e=>{if(e instanceof Stop)throw bad(ERRORS[e.code]);throw e;});
}

async function edit(req:FastifyRequest,action:'score'|'reopen'|'duration'|'schedule'|'cancel'|'measure'|'decision'|'copy'){
  const {workspaceId:ws,userId}=await scope(req,action==='copy'?'content.read':action==='measure'?'content.write':'content.approve');
  const id=idParam(req);
  if(!await instagramReady(one))throw bad('Instagram şeması hazır değil.');
  return tx(async c=>{
    const membership=await c.query("SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2 FOR SHARE",[ws,userId]);
    const liveRole=membership.rows[0]?.role;
    if(!liveRole || (action!=='copy'&&!['owner','admin'].includes(liveRole)&&!(action==='measure'&&liveRole==='editor')))throw notFound();
    const item=(await c.query('SELECT i.*,r.ig_input FROM content_ideas i JOIN content_idea_runs r ON r.workspace_id=i.workspace_id AND r.id=i.run_id WHERE i.workspace_id=$1 AND i.id=$2 AND i.source=$3 FOR UPDATE OF i',[ws,id,SOURCE])).rows[0];
    if(!item)throw notFound();
    const plan=item.ig_plan;
    await binding(ws,c);
    const stamp={by:userId,at:new Date().toISOString()};
    const rev=cardRevision(item);
    const check=gradeStatus(plan,item.score);
    const reviewing=item.status==='ig_planned' && item.ig_review===null && !!item.ig_meeting;
    if(action==='reopen'){
      const request=z.object({revision,identity:revision.nullable(),version:z.number().int().positive().nullable()}).strict().parse(req.body);
      if(rev!==request.revision || (item.ig_review?.identity??null)!==request.identity ||
        !['ig_draft','ig_planned'].includes(item.status))throw bad('Kayıt değişti.');
      const b=cardBrief(item.ig_input,plan);
      if(b.policy){
        if(request.version===null||request.version<b.policy.version)throw bad('Kaynak sürümü geriye alınamaz.');
        b.policy={id:b.policy.id,version:request.version};
      }else if(request.version!==null)throw bad('Kaynak eşleşmedi.');
      const policy=await resolvePolicy(ws,b,c);
      const next={...plan,reviewSource:b.policy,policy};
      const history={...stamp,prior:item.ig_review,atMeeting:item.ig_meeting,source:plan.policy,flow:item.flow};
      await c.query(`UPDATE content_ideas SET ig_plan=$3,ig_review=NULL,
        ig_review_history=ig_review_history||jsonb_build_array($4::jsonb)
        WHERE workspace_id=$1 AND id=$2`,[ws,id,next,history]);
    }else if(action==='score'){
      if((item.status!=='ig_draft'&&!reviewing)||check?.ready||rev!==(req.body as any)?.revision)throw bad('Kart değişmiş veya puan geçerli.');
      const grade=reviewedGrade(req.body,stamp.at);
      const scoreHistory=[...(Array.isArray(plan.scoreHistory)?plan.scoreHistory:[]),
        {grade:plan.grade??null,corrected:plan.corrected??null,stored:item.score,previous:plan.previousGrade??null}];
      const revised={...plan,grade,previousGrade:plan.grade,scoreHistory,corrected:stamp,scoreState:checkGrade(grade)};
      inspect({...item,ig_plan:revised,score:grade.displayed},cardBrief(item.ig_input,plan));
      await c.query('UPDATE content_ideas SET ig_plan=$3,score=$4 WHERE workspace_id=$1 AND id=$2',[ws,id,revised,grade.displayed]);
    }else if(action==='schedule'){
      const selected=meeting.parse(req.body);
      if(rev!==selected.revision || !check?.ready || (item.status!=='ig_draft'&&!reviewing))throw bad('Puanı veya güncel kayıt durumunu kontrol et.');
      const b=cardBrief(item.ig_input,plan);
      const d=inspect(item,b);
      let at:string;
      if(reviewing){
        if(selected.local!==undefined)throw bad('Mevcut çekim saati korunmalı.');
        at=item.ig_meeting;
      }else try{
        if(!selected.local)throw Error();
        const utc=new Date(selected.local+':00Z');
        if(utc.toISOString().slice(0,16)!==selected.local)throw Error();
        at=zonedToUtc(selected.local,'Europe/Istanbul');
      }catch{throw bad('Geçerli bir gün ve saat seç.');}
      if(!reviewing&&Date.parse(at)<=Date.now())throw bad('İleri bir saat seç.');
      const brand=await binding(ws,c,at);
      const policy=await resolvePolicy(ws,b,c,at);
      const proofs=adjudicate(d,selected.answers,await evidence(ws,b,userId,c,at));
      const board=storyboard(d,b,selected.choice);
      const review={...stamp,checks:CHECKS,choice:selected.choice,brand,score:SCORE.version,
        experiment:experiment(ws,id,plan),bothRead:true,answers:selected.answers,proofs,
        identity:reviewIdentity(item,selected.choice,at,brand,policy,proofs,userId)};
      await c.query("UPDATE content_ideas SET status='ig_planned',ig_meeting=$3,ig_review=$4,flow=$5 WHERE workspace_id=$1 AND id=$2",[ws,id,at,review,board.flow]);
    }else{
      if(item.status!=='ig_planned')throw bad('Önce çekim saatini doğrula.');
      if(action!=='cancel'){
        const review=item.ig_review;
        const request=z.object({revision,identity:revision,choice:z.union([z.literal(0),z.literal(1)])}).parse(req.body);
        if(!check?.ready || rev!==request.revision || review?.bothRead!==true || review.identity!==request.identity ||
           review.choice!==request.choice || !approvals.safeParse(review.checks?.map((v:string,n:number)=>v===CHECKS[n])).success)
          throw bad('İnceleme eksik veya kart değişmiş.');
        const member=await c.query("SELECT 1 FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND role IN ('owner','admin') FOR SHARE",[ws,review.by]);
        if(!member.rowCount)throw bad('İnceleme yetkisi güncel değil.');
        const b=cardBrief(item.ig_input,plan);
        const d=inspect(item,b);
        const brand=await binding(ws,c,item.ig_meeting);
        const policy=await resolvePolicy(ws,b,c,item.ig_meeting);
        const proofs=adjudicate(d,review.answers,await evidence(ws,b,review.by,c,item.ig_meeting));
        const board=storyboard(d,b,review.choice);
        if(board.flow!==item.flow || reviewIdentity(item,review.choice,item.ig_meeting,brand,policy,proofs,review.by)!==review.identity)
          throw bad('Kaynak veya plan değişti. Kullanım kapalı.');
        if(action==='copy')return {text:[d.topic,d.materials.join(', '),board.flow,...board.scenes.map(s=>s.camera+' · '+s.edit+' · '+s.focus),d.caption].join('\n')};
      }
      const saved=await c.query('SELECT metrics,media_ref FROM ig_studio_observations WHERE workspace_id=$1 AND idea_id=$2',[ws,id]);
      if(action==='cancel'){
        const previous=z.object({revision,at:z.string().datetime()}).strict().parse(req.body);
        if(previous.revision!==rev || previous.at!==item.ig_meeting)throw bad('Çekim değişmiş. Listeyi yenile.');
        if(saved.rowCount||item.ig_decision)throw bad('Ölçümlü veya karar verilmiş plan korunur.');
        await c.query("UPDATE content_ideas SET status='ig_draft',ig_meeting=NULL,ig_review_history=ig_review_history||jsonb_build_array(ig_review),ig_review=NULL,flow=$3 WHERE workspace_id=$1 AND id=$2",[ws,id,plan.boards[0].flow]);
      }else if(action==='duration'){
        const input=z.object({media:mediaId,duration:z.number().positive().finite()}).parse(req.body);
        if(plan.format!=='reels')throw bad('Süre yalnız Reels için girilir.');
        for(const row of saved.rows)compatibleDuration(row.metrics.duration,input.duration);
        const updated=await c.query(`UPDATE ig_arm_media a SET duration=$5
          WHERE a.workspace_id=$1 AND a.idea_id=$2 AND a.variant=$3 AND a.media_id=$4 AND a.duration IS NULL
            AND NOT EXISTS (SELECT 1 FROM ig_arm_media b WHERE b.workspace_id=$1 AND b.idea_id=$2 AND b.duration<>$5)`,
          [ws,id,'AB'[item.ig_review.choice],input.media,input.duration]);
        if(updated.rowCount!==1)throw bad('Süre zaten dolu veya medya uyuşmuyor.');
      }else if(action==='decision'){
        const {decision}=z.object({decision:z.enum(DECISIONS),revision,identity:revision,choice:z.union([z.literal(0),z.literal(1)])}).strict().parse(req.body);
        const previous=item.ig_decision;
        if(previous?.decision===decision&&previous.identity===item.ig_review.identity)return {ok:true};
        const history=previous?[...(previous.history??[]),{decision:previous.decision,at:previous.at,by:previous.by,choice:previous.choice,identity:previous.identity}]:[];
        await c.query('UPDATE content_ideas SET ig_decision=$3 WHERE workspace_id=$1 AND id=$2',
          [ws,id,{...stamp,decision,history,choice:item.ig_review.choice,identity:item.ig_review.identity}]);
      }else{
        const {media,metrics}=z.object({media:mediaId,metrics:observation}).parse(req.body);
        const m=compute(metrics);
        try{assertArm(item.ig_review.choice,m.arm);}
        catch{throw bad('Ölçüm kolu onaylı açılışla eşleşmiyor.');}
        try{
          const format=cardBrief(item.ig_input,plan).format;
          if(plan.format!==format)throw new Stop('SHAPE');
          if(item.ig_review.experiment!==experiment(ws,id,plan))throw bad('Ölçüm için güncel deney onayı gerekli.');
        }
        catch{throw bad('Ölçüm için deney gövdesini ve biçimini yeniden onayla.');}
        let account:string;
        try{account=await linkMedia(c,ws,id,userId,media,plan.format,m);
          checkWindow(m,plan.format,Date.now());}
        catch(e){
          if(e instanceof Stop)throw bad('Yerel Instagram hesabı, medya kimliği, biçim, yayın dakikası, gerçek ölçüm penceresi veya süre eşleşmedi.');
          throw e;
        }
        for(const {metrics:old} of saved.rows){
          compatibleDuration(old.duration,m.duration);
          if(old.arm!==m.arm && (old.distribution!==m.distribution))
            throw bad('İki kolun süre veya dağıtımı farklı. Kontrollü karşılaştırma yapılamaz.');
          if(old.arm===m.arm &&
          (Date.parse(old.published)!==Date.parse(m.published) || old.distribution!==m.distribution))
          throw bad('Bu kolun yayın zamanı, süresi ve dağıtım türü önceki ölçümle uyuşmalı.');
        }
        await c.query('INSERT INTO ig_studio_observations(workspace_id,idea_id,variant,age_hours,distribution,measured_at,data_at,published_at,definition,metrics,entered_by,media_ref,review_digest,measured_account,experiment_digest,exact_publication) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,true)',
          [ws,id,m.arm,m.age,m.distribution,m.measured,m.dataAt,m.published,{...DEFINITIONS,format:plan.format},m,userId,media,item.ig_review.identity,account,item.ig_review.experiment]);
      }
    }
    return {ok:true};
  }).catch(e=>{
    if(e instanceof Stop)throw bad(ERRORS[e.code]);
    if(e?.code==='23505')throw bad('Bu çekim saati, medya veya ölçüm zaten kayıtlı. Listeyi yenile.');
    throw e;
  });
}

// Tek rollü kurulum: marka beyanını çalışma alanı sahibi ya da yöneticisi uygulama içinden onaylar.
// Kayıt yalnız yaratıcı yönlendirme beyanıdır; ticari bilgi izni vermez.
async function approveBrand(req:FastifyRequest){
  const {workspaceId:ws,userId}=await scope(req,'content.approve');
  if(!await instagramReady(one))throw bad('Instagram şeması hazır değil.');
  z.object({consent:z.literal(true)}).strict().parse(req.body);
  return tx(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ideas:'+ws]);
    const member=await c.query("SELECT 1 FROM memberships WHERE workspace_id=$1 AND user_id=$2 AND role IN ('owner','admin') FOR SHARE",[ws,userId]);
    if(!member.rowCount)throw notFound();
    const space=await c.query('SELECT name FROM workspaces WHERE id=$1 FOR SHARE',[ws]);
    if(!ppgName(space.rows[0]?.name))throw bad('Bu marka beyanı yalnız Plise Perde Gaziantep çalışma alanında onaylanabilir.');
    await c.query(`INSERT INTO public.ig_brand_binding(workspace_id,brand_id,brand_snapshot,reviewed_by,reviewed_at,valid_until)
      VALUES($1,$2,$3::jsonb,$4,clock_timestamp(),clock_timestamp()+interval '180 days')
      ON CONFLICT (workspace_id) DO UPDATE SET brand_id=EXCLUDED.brand_id,brand_snapshot=EXCLUDED.brand_snapshot,
        reviewed_by=EXCLUDED.reviewed_by,reviewed_at=EXCLUDED.reviewed_at,valid_until=EXCLUDED.valid_until,revoked_at=NULL`,
      [ws,BRAND.brand_memory_id,JSON.stringify(BRAND),userId]);
    return {ok:true};
  });
}

export function registerInstagramMethod(app:FastifyInstance){
  app.post(root+'/brand',req=>approveBrand(req));
  app.post(root+'/generate',req=>enqueue(req,false));
  app.post(root+'/:id/retry',req=>enqueue(req,true));
  app.post(root+'/:id/reconcile',req=>reconcile(req));
  for(const action of ['copy','score','reopen','duration','schedule','cancel','measure','decision'] as const){
    app.post(root+'/:id/'+action,req=>edit(req,action));
  }
  app.get(root,async req=>{
    const {workspaceId:ws,userId,role}=await scope(req,'content.read');
    const reviewer=role==='owner'||role==='admin';
    if(!await instagramReady(one))return {trusted:false,reason:'schema'};
    const trusted=await binding(ws).then(()=>true).catch(()=>false);
    if(!trusted)return {trusted:false,reason:'brand'};
    const pending=await one("SELECT run_id,attempt,started_at FROM ig_dispatch WHERE workspace_id=$1 AND (state='pending' OR (state='reconciled' AND outcome IS NULL)) ORDER BY started_at LIMIT 1",[ws]);
    const recovery=reviewer?await q(`SELECT id,ig_attempt FROM content_idea_runs r WHERE workspace_id=$1 AND ig_request IS NOT NULL AND
      (status='running' OR EXISTS(SELECT 1 FROM public.ig_dispatch d WHERE d.workspace_id=$1 AND d.run_id=r.id
        AND (d.receipt IS NOT NULL OR d.state='pending' OR d.finance='needs_review' OR (d.state='reconciled' AND d.outcome IS NULL)))) ORDER BY created_at DESC`,[ws]):[];
    const {run}=z.object({run:z.string().uuid().optional()}).parse(req.query);
    const runs=await q("SELECT "+runFields+" FROM content_idea_runs WHERE workspace_id=$1 AND ig_request IS NOT NULL ORDER BY (status='running') DESC,created_at DESC,id DESC LIMIT 30",[ws]);
    const selected=run?await one<any>('SELECT '+runFields+' FROM content_idea_runs WHERE workspace_id=$1 AND id=$2 AND ig_request IS NOT NULL',[ws,run]):runs[0];
    if(run&&!selected)throw notFound();
    const cards=selected?await q("SELECT id,status,ig_plan,ig_meeting,ig_review,ig_review_history,ig_decision,score FROM content_ideas WHERE workspace_id=$1 AND run_id=$2 AND source=$3 ORDER BY ig_slot",[ws,selected.id,SOURCE]):[];
    const measurements=selected?await q(measuredRows+' WHERE m.workspace_id=$1 AND i.run_id=$2 AND i.source=$3 ORDER BY m.variant,m.age_hours',[ws,selected.id,SOURCE]):[];
    const calendar=await q("SELECT id,run_id,ig_meeting,format FROM content_ideas WHERE workspace_id=$1 AND source=$2 AND status='ig_planned' AND ig_meeting>=now() ORDER BY ig_meeting LIMIT 200",[ws,SOURCE]);
    const summary=await q("SELECT count(*) FILTER (WHERE i.status='ig_draft')::int AS drafts,count(*) FILTER (WHERE i.ig_meeting<now() AND i.ig_decision IS NULL AND NOT EXISTS(SELECT 1 FROM ig_studio_observations m WHERE m.workspace_id=$1 AND m.idea_id=i.id))::int AS waiting,count(*) FILTER (WHERE i.ig_decision IS NULL AND EXISTS(SELECT 1 FROM ig_studio_observations m WHERE m.workspace_id=$1 AND m.idea_id=i.id AND age_hours=168))::int AS pending FROM content_ideas i WHERE workspace_id=$1 AND i.source=$2",[ws,SOURCE]);
    const policies=trusted?await listPolicies(ws):[];
    const windows=await summaries(ws);
    const input=brief.safeParse(selected?.ig_input);

    function clean(r:any){
      if(!r)return null;
      const parsed=brief.safeParse(r.ig_input);
      const safe=parsed.success?{...parsed.data,note:reviewer||r.ig_operator===userId?parsed.data.note:''}:null;
      return {...r,settlements:reviewer?r.settlements:undefined,ig_operator:undefined,ig_input:safe,canRestore:!!safe&&(reviewer||r.ig_operator===userId),
        ig_events:Array.isArray(r.ig_events)?r.ig_events.filter((e:any)=>typeof e?.stage==='string'&&typeof e.at==='string'&&typeof e.attempt==='number'&&(!e.code||typeof e.code==='string')):[],
        ...(r.interrupted?{status:'failed',error:'SAVE'}:{})};
    }
    const result={recovery,runs:runs.map(clean),selected:clean(selected),trusted,pending,calendar,windows,policies,summary:summary[0],brand:BRAND,rubric:SCORE,
      cards:await Promise.all(cards.map(async i=>{
        const renewing=i.status==='ig_planned'&&i.ig_review===null;
        const base={id:i.id,at:renewing?null:i.ig_meeting,renewAt:renewing?i.ig_meeting:null,choice:i.ig_review?.choice,identity:i.ig_review?.identity};
        if(!trusted || !input.success)return {id:i.id,broken:true};
        const item={...i,ig_input:selected.ig_input};
        try{
          const rev=cardRevision(item);
          if(base.at && base.choice!==0 && base.choice!==1)throw new Stop('SHAPE');
          if(base.identity!=null&&!revision.safeParse(base.identity).success)throw new Stop('SHAPE');
          const rows=measurements.filter(x=>x.idea_id===i.id);
          const history=rows.map(x=>readSaved(x,input.data.format)).filter(x=>x!==null);
          const measures={metrics:history.map(x=>{
            const m:Observation=x.metrics;
            const first=history.find(t=>x.group&&t.group===x.group&&t.review===x.review&&t.media===x.media&&t.metrics.age===24);
            return {m,media:x.media,origin:x.origin,paired:history.some(t=>comparable(x,t)),
              definition:x.definition,...reading(m),delta:change(m,first?.metrics)};
          }),badMetrics:rows.length-history.length};
          if(!reviewer)return {...base,...measures,restricted:true,revision:rev,format:input.data.format};
          const plan=i.ig_plan;
          const b=cardBrief(selected.ig_input,plan);
          const status=gradeStatus(plan,i.score);
          if(!status || !gradeInputValid(plan.grade.manual?
             {parts:plan.grade.parts,total:plan.grade.displayed}:plan.initialGrade)){
            const preview=repairPreview(item,b);
            return {...base,broken:true,repair:!base.at,revision:rev,preview,source:b.policy};
          }
          const d=inspect(item,b);
          const proofList=await evidence(ws,b,userId);
          const units=reviewUnits(d).map(unit=>({...unit,options:proofList.filter(p=>p.claim===unit.text)
            .map(p=>({id:p.id,section:p.section,version:p.source_version,until:p.valid_until}))}));
          const available=!b.policy||policies.some(s=>s.id===b.policy?.id && s.version===b.policy?.version);
          return {...base,...measures,source:b.policy,plan,status,current:true,available,boards:plan.boards,decision:i.ig_decision?.decision,
            revision:rev,units};
        }catch{return {id:i.id,broken:true};}
      }))};
    // Do not return an in-flight snapshot after a role change or a revoked binding.
    const current=await one('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2',[ws,userId]);
    if(current?.role!==role||!await binding(ws).then(()=>true).catch(()=>false))return {trusted:false,reason:'brand'};
    return result;
  });
}
