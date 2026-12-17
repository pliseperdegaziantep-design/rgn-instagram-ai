// Direct handler drafts. No HTTP listener, application startup or PostgreSQL.
import {beforeEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({query:vi.fn(),q:vi.fn(),one:vi.fn(),identity:vi.fn()}));
vi.mock('../server/ig-worker.js',()=>({}));
vi.mock('../server/http.js',()=>({
  wsAuth:f.identity,idParam:()=> 'card',notFound:()=>Error('MISSING'),bad:(s:string)=>Error(s)
}));
vi.mock('../server/ppg-generate.js',()=>({ppgEnabled:async()=>true}));
vi.mock('../server/db.js',()=>({q:f.q,one:f.one,tx:(body:any)=>body({query:f.query})}));
import {registerInstagramMethod} from '../server/ig-api.js';
import {brief,makePlan,parseDraft,reviewUnits} from '../server/ig-method.js';
import {cardRevision} from '../server/ig-review.js';
import {listPolicies,windowsFor} from '../server/ig-sources.js';
import {experiment,readSaved,comparable} from '../server/ig-metrics.js';
import {DEFINITIONS,ERRORS} from '../shared/instagram.js';
const routes=new Map<string,(req:any)=>Promise<any>>();
registerInstagramMethod({post:(url:string,fn:any)=>routes.set(url,fn),get:(url:string,fn:any)=>routes.set(url,fn)} as any);
const invoke=(action:string,body:any,workspace='w')=>routes.get('/api/ws/ideas/instagram/:id/'+action)!({query:{workspace},body});
const input=brief.parse({platform:'instagram',format:'reels',goal:'izlenme',direction:'auto',
  policy:null,secondary:'yok',note:'',materials:['Ferhat','Gerçek plise perde']});
const scene=(n:number)=>({shot:'Açı '+n,say:'Satır '+n,screen:'Alan '+n,focus:'Satır',seconds:3,camera:'detay',edit:'Kesme'});
const draft=parseDraft({topic:'Deneme',promise:'Fark',problem:'Gerekçe',benefit:'Fayda',hypothesis:'Hipotez',why:'Neden',
  difference:'Ayrım',risk:'Belirsizlik',difficulty:'orta',materials:input.materials,
  hooks:[{type:'soru',text:'AA'},{type:'sonuç',text:'BB'}],motion:'Ürünü aç',box:'Alan',cover:'Alan',
  setup:scene(1),proof:scene(2),end:scene(3),caption:'Alan',cta:'kaydet',grade:{parts:[10,10,10,10,10,10],total:60}});
const fixture=()=>({id:'card',status:'ig_draft',ig_input:structuredClone(input),score:60,ig_review_history:[],
  ig_plan:{...makePlan(draft,input,'2026-01-01T00:00:00.000Z'),intent:'Test',direction:'Test',
    generation:{method:'ig-method/1.2',createdAt:'2026-01-01T00:00:00.000Z'},
    context:{editorDecisions:0,priorIdeasChecked:0,olderTitlesChecked:0}}});
let item:any;
let access:{admin:boolean,card:boolean,brand:'valid'|'missing'|'expired'|'revoked'};
const meeting=()=>({choice:1,revision:cardRevision(item),local:'2090-01-01T10:00',
  bothRead:true,checks:[true,true,true,true],answers:reviewUnits(draft).map(()=>'none')});
beforeEach(()=>{
  vi.resetAllMocks();
  item=fixture();
  access={admin:true,card:true,brand:'valid'};
  f.one.mockResolvedValue({ready:true});
  f.identity.mockResolvedValue({via:'session',workspaceId:'w',userId:'reviewer',role:'admin'});
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(args[0]!=='w')throw Error('workspace');
    if(sql.startsWith('SELECT role FROM memberships')||sql.startsWith('SELECT 1 FROM memberships'))
      return {rowCount:Number(access.admin),rows:access.admin?[{role:'admin'}]:[]};
    if(sql.includes('FROM public.ig_brand_binding'))return {rows:access.brand==='valid'?[{reviewed_by:'other'}]:[]};
    if(sql.startsWith('SELECT i.*'))return {rows:access.card?[structuredClone(item)]:[]};
    if(sql.startsWith("UPDATE content_ideas SET status='ig_planned'")){
      Object.assign(item,{status:'ig_planned',ig_meeting:args[2],ig_review:args[3],flow:args[4]});
      return {rowCount:1};
    }
    if(sql.startsWith('UPDATE content_ideas SET ig_plan=$3,score=')){
      Object.assign(item,{ig_plan:args[2],score:args[3]});return {rowCount:1};
    }
    if(sql.startsWith('UPDATE content_ideas SET ig_plan=$3,ig_review=NULL')){
      item.ig_review_history.push(args[3]);item.ig_review=null;item.ig_plan=args[2];return {rowCount:1};
    }
    if(sql.includes('FROM knowledge_sources'))return {rows:[{id:args[1],version:args[2],title:'Test',updated_at:'2020-01-01T00:00:00.000Z'}]};
    if(sql.includes('FROM public.ig_claim_evidence')||sql.startsWith('SELECT metrics'))return {rows:[]};
    throw Error('Unexpected SQL '+sql.slice(0,30));
  });
});
it('gerçek yerel zaman pencereyi belirler ve eski dakikadan ölçüm uydurulmaz',async()=>{
  await invoke('schedule',meeting());
  const fn=f.query.getMockImplementation()!;
  const actual='2020-01-01T12:00:55.123Z';
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('FROM ig_media'))return {rows:[{posted_at:actual,product:'REELS',account_id:'acc'}]};
    if(sql.startsWith('SELECT * FROM ig_arm_media'))return {rows:[]};
    if(sql.startsWith('INSERT INTO ig_'))return {rowCount:1};
    return fn(sql,args);
  });
  const m={arm:'B',age:168,distribution:'organic',published:'2020-01-01T12:00:00.000Z',
    dataAt:'2020-01-08T12:00:00.000Z',measured:'2020-01-08T12:02:00.000Z',views:1,reach:1,shares:null,
    saved:null,watchSeconds:null,initialViews:null,nonFollowerReach:null,duration:12,sameBody:true,attested:true};
  const send=()=>invoke('measure',{choice:1,identity:item.ig_review.identity,revision:cardRevision(item),media:'123',metrics:m});
  const saved=()=>f.query.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO ig_studio_observations'));
  await expect(send()).rejects.toThrow('gerçek ölçüm penceresi');
  expect(saved()).toHaveLength(0);
  m.dataAt='2020-01-08T12:00:55.123Z';
  await send();
  expect(saved()).toHaveLength(1);
  expect(saved()[0][1][7]).toBe(actual);
  expect(saved()[0][1].slice(11)).toEqual(['123',item.ig_review.identity,'acc',item.ig_review.experiment]);
});
it('üretim anahtarı aynı girdide mevcut kimliği döndürür, farklı girdiyi reddeder',async()=>{
  const generate=routes.get('/api/ws/ideas/instagram/generate')!;
  const body={request:'20000000-0000-4000-8000-000000000001',input,consent:true,seen:null};
  const send=(payload:any)=>generate({query:{workspace:'w'},body:payload});
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('pg_advisory_xact_lock'))return {};
    if(sql.startsWith('SELECT role FROM memberships'))return {rowCount:1,rows:[{role:'admin'}]};
    if(sql.includes('FROM public.ig_brand_binding'))return {rows:[{}]};
    if(sql.includes('ig_input=$3::jsonb'))return {rows:[{id:'existing',same:JSON.parse(args[2]).note===''}]};
    throw Error('Fazladan yazma girişimi');
  });
  await expect(send(body)).resolves.toEqual({id:'existing'});
  await expect(send({...body,input:{...input,note:'Farklı'}})).rejects.toThrow('başka bir girişe');
});
it('kayıtlı yanıtı olan denemede ücretli tekrar engellenir',async()=>{
  f.query.mockImplementation(async(sql:string)=>{
    if(sql.includes('pg_advisory_xact_lock'))return {};
    if(sql.startsWith('SELECT role FROM memberships'))return {rowCount:1,rows:[{role:'admin'}]};
    if(sql.includes('FROM public.ig_brand_binding'))return {rows:[{}]};
    if(sql.includes("state='pending'"))return {rowCount:0};
    if(sql.includes('ig_operator FROM content_idea_runs'))return {rows:[{ig_operator:'reviewer'}]};
    if(sql.includes('FROM jobs')||sql.includes("state='answered'"))return {rowCount:1};
    throw Error('Beklenmeyen sorgu');
  });
  await expect(invoke('retry',{attempt:1,consent:true})).rejects.toThrow('kayıtlı sonucu');
  expect(f.query.mock.calls.some(([sql])=>sql.includes('INSERT INTO jobs'))).toBe(false);
});
it('yanlış kol onaylı kartta bile medya sorgusuna ulaşamaz',async()=>{
  await invoke('schedule',meeting());
  const m={arm:'A',age:24,distribution:'organic',published:'2020-01-01T00:00:00Z',
    dataAt:'2020-01-02T00:00:00Z',measured:'2020-01-02T00:00:00Z',views:1,reach:1,shares:null,
    saved:null,watchSeconds:null,initialViews:null,nonFollowerReach:null,duration:null,sameBody:true,attested:true};
  await expect(invoke('measure',{choice:1,identity:item.ig_review.identity,revision:cardRevision(item),
    media:'123',metrics:m})).rejects.toThrow('Ölçüm kolu');
  expect(f.query.mock.calls.some(([sql])=>sql.includes('FROM ig_media'))).toBe(false);
});
it('eski sekme başka çalışma alanına gönderemez',async()=>{
  await expect(invoke('schedule',meeting(),'stale')).rejects.toThrow('MISSING');
  expect(f.query).not.toHaveBeenCalled();
});
it('insan kararı, iki açılışın kontrolü veya sürüm eksikse planlama kapalı',async()=>{
  for(const patch of [{answers:[]},{bothRead:false},{revision:'0'.repeat(64)},{checks:[true,false,true,true]}]){
    await expect(invoke('schedule',{...meeting(),...patch})).rejects.toThrow();
    expect(item.status).toBe('ig_draft');
  }
});
it('yalnız onaylı B kopyalanır, sonradan değişen sahne ve eski inceleme reddedilir',async()=>{
  const request=meeting();
  const copy=()=>({revision:cardRevision(item),choice:1,identity:item.ig_review?.identity});
  await expect(invoke('copy',copy())).rejects.toThrow();
  await invoke('schedule',request);
  expect(item.flow).toEqual(item.ig_plan.boards[1].flow);
  expect((await invoke('copy',copy())).text).toContain('BB');
  await expect(invoke('copy',{...copy(),choice:0})).rejects.toThrow();
  item.ig_plan.boards[1].scenes[2].edit='Değişiklik';
  await expect(invoke('copy',copy())).rejects.toThrow();
});
it('liste sorgusu 51. kaynağı atmaz',async()=>{
  f.q.mockResolvedValue(Array.from({length:51},(_,i)=>({id:i})));
  expect(await listPolicies('w')).toHaveLength(51);
  expect(f.q.mock.calls[0][0]).not.toMatch(/limit\s+50/i);
});
it('168 saati veri anına göre 7 ve 30 güne alır, bozuk ölçümü dışarıda tutar',()=>{
  const published='2020-01-01T00:00:00.000Z', dataAt='2020-01-08T00:00:00.000Z';
  const plan=fixture().ig_plan;
  const identity='a'.repeat(64),body=experiment('w','card',plan);
  const row={workspace_id:'w',idea_id:'card',account_id:'acc',measured_account:'acc',media_ref:'1',known_duration:15,
    ig_plan:plan,ig_review:{identity,experiment:body,choice:0,bothRead:true},review_digest:identity,
    exact_publication:true,actual:published,experiment_digest:body,kind:'reels',format:'Reels',variant:'A',age_hours:168,distribution:'organic',
    published_at:published,data_at:dataAt,measured_at:dataAt,definition:{...DEFINITIONS,format:'reels'},
    metrics:{arm:'A',age:168,distribution:'organic',published,dataAt,measured:dataAt,
      watchSeconds:80,initialViews:4,avgSeconds:20,views:7,duration:15,shares:0,saved:null,
      reach:null,nonFollowerReach:null,sameBody:true,attested:true}};
  const B={...row,variant:'B',metrics:{...row.metrics,arm:'B'},media_ref:'2',review_digest:'b'.repeat(64),
    ig_review:{...row.ig_review,choice:1,identity:'b'.repeat(64)},ig_review_history:[{prior:row.ig_review}]};
  const A={...row,ig_review:B.ig_review,ig_review_history:B.ig_review_history};
  const read=(v:any)=>readSaved(v,'reels')!;
  expect(read(A).origin).toBe('history');
  expect(comparable(read(A),read(B))).toBe(true);
  const renewed={...A,ig_review:{...row.ig_review,identity:'c'.repeat(64)}};
  expect(read(renewed)).toMatchObject({origin:'history',eligible:false});
  for(const patch of [{review_digest:null},{actual:null},{experiment_digest:'x'},{measured_account:'else'},{exact_publication:null}]){
    expect(read({...row,...patch}).origin).toBe('unverified');
    expect(windowsFor([{...row,...patch}],Date.parse(dataAt))).toEqual([]);
  }
  for(const patch of [{media_ref:'1'},{workspace_id:'other'},{known_duration:16,metrics:{...B.metrics,duration:16}},
    {distribution:'paid',metrics:{...B.metrics,distribution:'paid'}}])
    expect(comparable(read(A),read({...B,...patch}))).toBe(false);
  const edge=Date.parse(dataAt)+7*86400000;
  const result=windowsFor([row,{...row,metrics:{...row.metrics,avgSeconds:10}}],edge);
  expect(windowsFor([row],edge+1).map(g=>g.days)).toEqual([30]);
  expect(windowsFor([row],Date.parse(dataAt)-1)).toEqual([]);
  expect(windowsFor([row],Date.parse(dataAt)+30*86400000+1)).toEqual([]);
  expect(windowsFor([{...row,data_at:published}],edge)).toEqual([]);
  expect(result.map(g=>[g.days,g.samples,g.watch])).toEqual([[7,1,20],[30,1,20]]);
});
it('şema hazırlanmamışsa yalnız modül isteğini reddeder',async()=>{
  f.one.mockResolvedValueOnce(null);
  await expect(invoke('schedule',meeting())).rejects.toThrow('şeması');
  expect(f.query).not.toHaveBeenCalled();
});
it.each(['missing','expired','revoked'] as const)('kart mevcut, yönetici geçerli, marka %s',async state=>{
  access.brand=state;
  await expect(invoke('schedule',meeting())).rejects.toThrow(ERRORS.SOURCE);
  const calls=f.query.mock.calls.map(([sql])=>sql);
  expect(calls.some(sql=>sql.startsWith('SELECT i.*'))).toBe(true);
  const brand=calls.find(sql=>sql.includes('FROM public.ig_brand_binding'));
  expect(brand).not.toContain('pg_has_role');
  expect(brand).toContain('b.revoked_at IS NULL');
  expect(brand).toContain('b.valid_until>');
  expect(calls.some(sql=>sql.startsWith('UPDATE'))).toBe(false);
  expect(item.status).toBe('ig_draft');
});
it.each(['admin','card'] as const)('eksik %s marka reddi sanılmaz',async key=>{
  access[key]=false;
  await expect(invoke('schedule',meeting())).rejects.toThrow('MISSING');
  expect(f.query.mock.calls.some(([s])=>s.includes('FROM public.ig_brand_binding'))).toBe(false);
});
it('onay iptalinden sonra eski sekme işlem yapamaz, GET ayrıntı sızdırmaz',async()=>{
  await invoke('schedule',meeting());
  expect(item.status).toBe('ig_planned');
  access.brand='revoked';
  for(const action of ['copy','measure','reopen','cancel'])
    await expect(invoke(action,{})).rejects.toThrow(ERRORS.SOURCE);
  f.q.mockResolvedValue([]);
  await expect(routes.get('/api/ws/ideas/instagram')!({query:{workspace:'w'}})).resolves.toEqual({trusted:false,reason:'brand'});
  expect(f.q).toHaveBeenCalledTimes(1);
});
it('bozuk iki puanı da onarır, ilk kayıt ve sahneler kalır',async()=>{
  item.ig_plan.initialGrade=null;item.ig_plan.grade={broken:true};
  const boards=structuredClone(item.ig_plan.boards);
  const body={revision:cardRevision(item),parts:[10,10,10,10,10,10],reason:'Tekrar puanlandı'};
  await expect(invoke('score',{...body,parts:[21,0,0,0,0,0]})).rejects.toThrow();
  await invoke('score',body);
  expect(item.ig_plan.previousGrade).toEqual({broken:true});
  expect(item.ig_plan.initialGrade).toBeNull();
  expect(item.ig_plan.scoreHistory[0].grade).toEqual({broken:true});
  expect(item.ig_plan.corrected.by).toBe('reviewer');
  expect(item.ig_plan.boards).toEqual(boards);
  await invoke('schedule',meeting());
  expect(item.status).toBe('ig_planned');
});
it('ölçümlü planın yeniden incelemesi eski kopyayı kapatır ve kaynağı aynı belgeyle sınırlar',async()=>{
  const policy={id:'10000000-0000-4000-8000-000000000001',version:2};
  item.ig_input.policy=policy;
  item.ig_plan.policy={source:{...policy,title:'Test',updated_at:'2020-01-01T00:00:00.000Z'},verification:{status:'test'}};
  await invoke('schedule',meeting());
  const at=item.ig_meeting,old={revision:cardRevision(item),identity:item.ig_review.identity};
  await expect(invoke('reopen',{...old,version:1})).rejects.toThrow();
  await invoke('reopen',{...old,version:3});
  expect(item.ig_review_history[0].prior.identity).toBe(old.identity);
  expect(item.ig_input.policy.version).toBe(2);
  expect(item.ig_plan.policy.source).toMatchObject({...policy,version:3});
  await expect(invoke('copy',{...old,choice:1})).rejects.toThrow();
  await expect(invoke('schedule',{...meeting(),local:undefined,bothRead:false})).rejects.toThrow();
  await invoke('schedule',{...meeting(),local:undefined,choice:0});
  expect(item.ig_meeting).toBe(at);
  expect(item.ig_review.identity).not.toBe(old.identity);
  expect(f.query.mock.calls.some(([sql])=>/UPDATE ig_studio_observations|DELETE FROM|SET ig_decision/.test(sql))).toBe(false);
});
it('tarayıcı beyanı ve bağımsız kanıtsız sonlanmış iş ücret kilidini açamaz',async()=>{
  await expect(invoke('reconcile',{attempt:1,workerStopped:true,providerChecked:true})).rejects.toThrow();
  expect(f.query).not.toHaveBeenCalled();
  f.query.mockImplementation(async(sql:string)=>{
    if(sql.includes('ig_guard.settle'))return {rowCount:1,rows:[{settled:false}]};
    if(sql.includes('SELECT state,receipt'))return {rowCount:1,rows:[{state:'pending'}]};
    return {rowCount:1,rows:[{ig_operator:'writer',ig_attempt:1,status:'running'}]};
  });
  await expect(invoke('reconcile',{attempt:1})).rejects.toThrow('doğrulanamadı');
  expect(f.query.mock.calls.some(([sql])=>sql.includes('INSERT INTO jobs'))).toBe(false);
});
it('hiç gönderilmemiş eski işi geçersiz kaynakla da ücretsiz kapatır',async()=>{
  f.query.mockImplementation(async(sql:string)=>{
    if(sql.includes('SELECT state,receipt'))return {rowCount:0,rows:[]};
    if(sql.includes('knowledge_sources')||sql.includes('INSERT INTO jobs'))throw Error('Beklenmeyen yol');
    return {rowCount:1,rows:[{ig_operator:'writer',ig_attempt:1,status:'running'}]};
  });
  await expect(invoke('reconcile',{attempt:1})).resolves.toEqual({ok:true});
  expect(f.query.mock.calls.at(-1)?.[0]).toContain("status='failed'");
});
it('GET bozuk puanlı kart yanında geçerli kartı ve denetim önizlemesini korur',async()=>{
  f.one.mockImplementation(async(sql:string)=>sql.includes('ig_guard.ready')?{ready:true}:sql.includes('FROM memberships')?{role:'admin'}:null);
  const broken=fixture();(broken.ig_plan as any).grade=null;
  f.q.mockImplementation(async(sql:string)=>{
    if(sql.includes('FROM public.ig_brand_binding'))return [{}];
    if(sql.includes('FROM content_idea_runs WHERE'))return [{id:'run',ig_input:input,ig_events:[]}];
    if(sql.startsWith('SELECT id,status,ig_plan'))return [broken,{...fixture(),id:'good'}];
    return [];
  });
  const result=await routes.get('/api/ws/ideas/instagram')!({query:{workspace:'w'}});
  expect(result.cards[0]).toMatchObject({repair:true,preview:{topic:draft.topic}});
  expect(result.cards[1].status.ready).toBe(true);
});
it.each(['settled_no_replay','not_processed'])('doğrudan ve eşzamanlı tekrar izni %s',async outcome=>{
  let generation=1;
  const jobs:any[]=[];
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('pg_advisory_xact_lock'))return {};
    if(sql.startsWith('SELECT role FROM memberships'))return {rowCount:1,rows:[{role:'admin'}]};
    if(sql.includes('FROM public.ig_brand_binding'))return {rows:[{}]};
    if(sql.includes('FROM ig_dispatch'))return {rowCount:0};
    if(sql.includes('ig_operator FROM content_idea_runs'))return {rows:[{ig_operator:'reviewer',ig_input:input}]};
    if(sql.includes('FROM jobs'))return {rowCount:1};
    if(sql.includes('ig_guard.can_pay'))return {rows:[{allowed:outcome==='not_processed'}]};
    if(sql.includes("AND status='running'"))return {rows:[]};
    if(sql.startsWith('SELECT count'))return {rows:[{n:1}]};
    if(sql.startsWith('UPDATE content_idea_runs SET ig_operator')){
      if(generation!==args[2])return {rowCount:0};
      return {rowCount:1,rows:[{ig_attempt:++generation}]};
    }
    if(sql.startsWith('INSERT INTO jobs')){jobs.push(args[2]);return {};}
    throw Error('Beklenmeyen SQL');
  });
  await expect(invoke('retry',{attempt:1})).rejects.toThrow();
  expect(f.query).not.toHaveBeenCalled();
  const result=await Promise.allSettled([1,2].map(()=>invoke('retry',{attempt:1,consent:true})));
  if(outcome==='settled_no_replay'){
    for(const v of result)expect(v.status==='rejected'&&v.reason.message).toContain('ücretli çağrı yasak');
    expect(jobs).toEqual([]);
  }else{
    expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(jobs).toEqual([{ws:'w',run:'card',attempt:2,consentFor:1}]);
  }
});
