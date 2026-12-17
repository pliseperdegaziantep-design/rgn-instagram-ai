// Taslak. Tüm dış bağımlılıklar taklit edilir. Sunucu ve test DB yardımcısı yoktur.
import {beforeEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({
  db:vi.fn(),one:vi.fn(),query:vi.fn(),chat:vi.fn(),status:vi.fn(),guard:vi.fn(),
  budget:vi.fn(),run:null as null|((p:unknown,j:unknown)=>Promise<void>)
}));
vi.mock('../server/jobs.js',()=>({registerJob:(name:string,fn:typeof f.run)=>{if(name==='ig_method_11')f.run=fn;}}));
vi.mock('../server/db.js',()=>({one:f.one,q:f.db,tx:(fn:any)=>fn({query:f.query})}));
vi.mock('../server/ai/provider.js',()=>({chat:f.chat,aiStatus:f.status,costUsd:()=>0}));
vi.mock('../server/aigate.js',()=>({assertAiAllowed:f.guard}));
vi.mock('../server/salesbot.js',()=>({monthlyBudgetOk:f.budget}));

import '../server/ig-worker.js';
import {consume} from '../server/ig-receipt.js';

const input={platform:'instagram',format:'reels',goal:'izlenme',direction:'auto',policy:null,secondary:'yok',
  note:'',materials:['Ferhat','Gerçek plise perde']};
const response={provider:'anthropic',model:'m',requestId:'synthetic',isMock:false,inputTokens:5,outputTokens:4};
const job={ws:'w',run:'r',attempt:2};
const run=(attempts=1,workspace_id='w')=>f.run!(job,{id:11,payload:{worker:'instance'},workspace_id,attempts,idempotency_key:'ig11:w:r:2'});
const scene=(id:number)=>({shot:'Açı '+id,say:'Söz '+id,screen:'Ekran '+id,focus:'Söz',seconds:3,camera:'detay',edit:'Kesme'});
const raw={topic:'Deneme',promise:'Fark',problem:'Gerekçe',benefit:'Fayda',hypothesis:'Hipotez',why:'Neden',
  difference:'Ayrım',risk:'Belirsizlik',difficulty:'orta',materials:input.materials,
  hooks:[{type:'soru',text:'AA'},{type:'sonuç',text:'BB'}],motion:'Ürünü aç',box:'Alan',cover:'Alan',
  setup:scene(1),proof:scene(2),end:scene(3),caption:'Alan',cta:'kaydet',grade:{parts:[10,10,10,10,10,10],total:60}};
const writes=()=>f.query.mock.calls.filter(([sql])=>sql.startsWith('INSERT INTO content_ideas'));
let packet:any,activeInput:any,policyVersion:number;
let permit:boolean,late:boolean,blocked:boolean;
let failBeforeSlots=false;
const end=()=>{
  const terminal=f.query.mock.calls.find(([sql])=>sql.startsWith('UPDATE content_idea_runs SET status='));
  return terminal?terminal[1].slice(3,5):f.one.mock.calls.at(-1)?.[1]?.slice(5,7);
};
beforeEach(()=>{
  vi.resetAllMocks();packet=null;failBeforeSlots=false;
  const slots=new Map<number,{ig_slot:number;run_id:string;topic:string;shot:string}>([1,3].map(n=>[n,{ig_slot:n,run_id:'r',topic:'Önceki '+n,shot:'Önceki kare '+n}] as const));
  let claimed=false;
  f.status.mockReturnValue({configured:true,mock:false,provider:'anthropic',model:'synthetic'});
  activeInput=structuredClone(input);policyVersion=4;permit=true;late=false;blocked=false;
  f.budget.mockResolvedValue(true);
  f.one.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('ig_guard.ready'))return {ready:true};
    if(sql.startsWith('SELECT ig_input'))return {ig_input:activeInput};
    if(sql.startsWith('UPDATE content_idea_runs'))return {id:'r'};
    if(sql.includes('ig_guard.answer')){
      if(args[3]!=='instance'||args[4]!==1||args[5]!=='token')throw Error('bad owner');
      packet=JSON.parse(args[6]);
      return {state:late?'late':'answered'};
    }
    throw Error('unexpected one');
  });
  f.db.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('FROM knowledge_sources'))return args[2]===policyVersion?[{id:args[1],version:policyVersion,title:'Sentetik'}]:[];
    if(sql.includes('FROM public.ig_brand_binding'))return [{reviewed_by:'admin'}];
    if(sql.startsWith('SELECT topic,ig_slot'))return Array.from(slots.values(),row=>({...row}));
    if(sql.startsWith('SELECT ig_slot'))return Array.from(slots.keys(),ig_slot=>({ig_slot}));
    if(sql.startsWith('SELECT topic FROM')||sql.startsWith('SELECT DISTINCT type')||sql.startsWith('INSERT INTO usage_events'))return [];
    throw Error('Kapsam dışında');
  });
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('ig_guard.ready'))return {rows:[{ready:true}]};
    if(sql.includes('FROM knowledge_sources'))return {rows:await f.db(sql,args)};
    if(sql.includes('ig_guard.begin_call')){
      const owned=!blocked&&!claimed;
      claimed=true;
      return {rows:[{owned}]};
    }else if(sql.includes('ig_guard.permit')){
      return {rows:[{token:permit?'token':null}]};
    }else if(sql.startsWith('SELECT r.ig_input,d.receipt')){
      if(failBeforeSlots)throw Error('Synthetic interruption');
      return {rows:packet&&!late?[{receipt:structuredClone(packet),ig_input:activeInput,hash:'c'.repeat(64)}]:[]};
    }else if(sql.includes('ig_guard.consume')){
      if(!packet||args[3]!=='c'.repeat(64))throw Error('invalid packet');
      packet=null;return {rows:[{consumed:true}]};
    }else if(sql.startsWith('UPDATE content_idea_runs SET status=')){
      return {rowCount:1,rows:[]};
    }else if(sql.startsWith('SELECT topic,ig_slot')||sql.startsWith('SELECT topic FROM')){
      return {rows:await f.db(sql,args)};
    }else if(sql.startsWith('INSERT INTO content_ideas')){
      const [ws,run,source,slot]=args;
      if(ws!=='w'||run!=='r'||source!=='ppg_ig11'||slots.has(slot))throw Error('Yanlış veya çift yazım');
      slots.set(slot,{ig_slot:slot,run_id:'r',topic:args[5],shot:'Yeni kare'});
    }else if(!sql.includes('FROM public.ig_brand_binding')&&!sql.startsWith('SELECT pg_advisory')&&!sql.startsWith('SELECT id FROM content_idea_runs')){
      throw Error('Beklenmeyen sorgu');
    }
    return {rowCount:1,rows:[{id:'r'}]};
  });
  f.chat.mockResolvedValue({...response,text:JSON.stringify([raw,raw])});
});
it('iki başarılı slotu korur, yalnız 2 numarayı ister ve bir kez yazar',async()=>{
  await run();
  expect(f.chat).toHaveBeenCalledTimes(1);
  expect(JSON.parse(f.chat.mock.calls[0][1]).adet).toBe(1);
  expect(writes()).toHaveLength(1);
  expect(writes()[0][1].slice(0,4)).toEqual(['w','r','ppg_ig11',2]);
  expect(end()).toEqual(['done',null]);
  expect(f.query.mock.calls.some(([s])=>/social_publish_jobs|content_items/.test(s))).toBe(false);
});
it('yanlış çalışma alanında sağlayıcıya veya kayda gitmez',async()=>{
  await run(1,'other');
  expect(f.chat).not.toHaveBeenCalled();
  expect(f.one).not.toHaveBeenCalled();
});
it('yeniden sahiplenilen işte ikinci model çağrısı yapmaz',async()=>{
  await run(2);
  expect(f.chat).not.toHaveBeenCalled();
  expect(f.query).not.toHaveBeenCalled();
  expect(f.one.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});
it('bütçe reddinde çağrı yapmaz',async()=>{
  f.budget.mockResolvedValueOnce(false);
  await run();
  expect(end()).toEqual(['partial','BUDGET']);
  expect(f.chat).not.toHaveBeenCalled();
});
it('kesik yanıtı hazır içerikle tamamlamaz',async()=>{
  f.chat.mockResolvedValueOnce({...response,text:'[{"topic":'});
  await run();
  expect(end()).toEqual(['partial','SHAPE']);
});
it('iletişim bilgisi içeren çıktıyı saklamaz',async()=>{
  f.chat.mockResolvedValueOnce({...response,text:JSON.stringify([{...raw,caption:'https://example.invalid'}])});
  await run();
  expect(end()).toEqual(['partial','CLAIM']);
  expect(writes()).toHaveLength(0);
});
it('politika sürümü bulunmazsa metin üretmez',async()=>{
  activeInput.policy={id:'10000000-0000-4000-8000-000000000001',version:3};
  await run();
  expect(end()).toEqual(['partial','SOURCE']);
  expect(f.chat).not.toHaveBeenCalled();
});
it('sağlayıcı hata ayrıntısını olaylara taşımaz',async()=>{
  f.chat.mockRejectedValueOnce(Object.assign(Error('UNSAFE_DETAIL'),{name:'TimeoutError'}));
  await run();
  expect(end()).toEqual(['partial','TIMEOUT']);
  expect(JSON.stringify(f.one.mock.calls)).not.toContain('UNSAFE_DETAIL');
});

it('eşzamanlı teslimlerde sahte tekil hak ikinci çağrıyı keser',async()=>{
  await Promise.all([run(),run()]);
  expect(f.chat).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(1);
});
it('belirsiz çağrıdan sonra aynı deneme tekrar ücretli çağrıya gidemez',async()=>{
  f.chat.mockRejectedValueOnce(Error('Bağlantı kesildi'));
  await run();
  await run();
  expect(f.chat).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(0);
  expect(f.query.mock.calls.some(([sql])=>sql.startsWith('UPDATE ig_dispatch'))).toBe(false);
});
it('onaysız çalışma alanında çağrıya ve kayda gitmez',async()=>{
  f.db.mockResolvedValueOnce([]);
  await run();
  expect(end()).toEqual(['partial','SOURCE']);
  expect(f.chat).not.toHaveBeenCalled();
  expect(writes()).toHaveLength(0);
});
it('kalıcı yanıt sonrası kesinti ikinci modele veya ikinci kullanım kaydına gitmez',async()=>{
  failBeforeSlots=true;
  await run();
  expect(packet.drafts).toHaveLength(1);
  expect(writes()).toHaveLength(0);
  failBeforeSlots=false;
  await consume({query:f.query} as any,job,{actor:'admin'});
  expect(writes()).toHaveLength(1);
  expect(packet).toBeNull();
  await expect(consume({query:f.query} as any,job,{actor:'admin'})).rejects.toThrow('SAVE');
  expect(f.chat).toHaveBeenCalledTimes(1);
  expect(f.one.mock.calls.filter(([sql])=>sql.includes('ig_guard.answer'))).toHaveLength(1);
});
it('yanıtın girdi özeti değiştiğinde kurtarma kayıt yazmaz',async()=>{
  failBeforeSlots=true;await run();failBeforeSlots=false;
  packet.input='mismatch';
  await expect(consume({query:f.query} as any,job,{actor:'admin'})).rejects.toThrow('INPUT');
  expect(writes()).toHaveLength(0);
});
it('elendiği bilinen kişisel metni kurtarma paketine eklemez',async()=>{
  f.chat.mockResolvedValueOnce({...response,text:JSON.stringify([{...raw,caption:'https://example.invalid'}])});
  await run();
  const checkpoint=f.one.mock.calls.find(([sql])=>sql.includes('ig_guard.answer'));
  expect(checkpoint).toBeDefined();
  expect(checkpoint![1][6]).not.toContain('example.invalid');
});
it('kimliği eksik yanıtı sonuçlanmış saymaz',async()=>{
  f.chat.mockResolvedValueOnce({...response,text:JSON.stringify([raw]),requestId:null});
  await run();
  expect(end()).toEqual(['partial','UNKNOWN']);
  expect(f.one.mock.calls.some(([sql])=>sql.includes('ig_guard.answer'))).toBe(false);
});
it.each(['provider','permit','blocked','schema'])('çağrı öncesi ret %s',async gate=>{
  if(gate==='provider')f.status.mockReturnValue({configured:false});
  if(gate==='permit')permit=false;
  if(gate==='blocked')blocked=true;
  if(gate==='schema')f.one.mockResolvedValueOnce({ready:false});
  await run();
  expect(f.chat).not.toHaveBeenCalled();
  expect(f.query.mock.calls.some(([s])=>s.includes('ig_guard.begin_call'))).toBe(['permit','blocked'].includes(gate));
  expect(f.query.mock.calls.some(([s])=>s.includes('ig_guard.permit'))).toBe(gate==='permit');
});
it('geç dönen yanıt doğrudan tüketilmez, yeni model çağrısı yok',async()=>{
  late=true;await run();await run(2);
  expect(packet.drafts).toHaveLength(1);
  expect(f.chat).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(0);
  expect(f.query.mock.calls.some(([s])=>s.includes('ig_guard.consume'))).toBe(false);
});
it('v4 yanıtını yalnız aynı belgenin güncel v5 sürümüyle yeniden incelemeye alır',async()=>{
  const id='10000000-0000-4000-8000-000000000001';
  activeInput.policy={id,version:4};
  failBeforeSlots=true;await run();failBeforeSlots=false;policyVersion=5;
  const restore=(replacement?:{id:string,version:number,reason:string})=>
    consume({query:f.query} as any,job,{actor:'admin',replacement});
  await expect(restore()).rejects.toThrow('SOURCE');
  await expect(restore({id:'different',version:5,reason:'version_changed'})).rejects.toThrow('SOURCE');
  expect(writes()).toHaveLength(0);
  const before=packet.input;
  await restore({id,version:5,reason:'version_changed'});
  const plan=JSON.parse(writes()[0][1][4]);
  expect(plan.restoration).toMatchObject({original:{id,version:4},input:before,by:'admin',replacement:{id,version:5}});
  expect(plan.reviewSource).toEqual({id,version:5});
  expect(plan.ig_review).toBeUndefined();
  expect(activeInput.policy.version).toBe(4);
  expect(f.chat).toHaveBeenCalledTimes(1);
});
it('bozuk puanlı güvenli içerik taslağı korunur, metin puan alanından sızmaz',async()=>{
  f.chat.mockResolvedValueOnce({...response,text:JSON.stringify([{...raw,grade:{parts:['UNSAFE_DETAIL']}}])});
  await run();
  const plan=JSON.parse(writes()[0][1][4]);
  expect(plan.grade).toBeNull();
  expect(plan.initialGrade.malformed).toBe(true);
  expect(plan.scoreState.ready).toBe(false);
  expect(JSON.stringify(plan)).not.toContain('UNSAFE_DETAIL');
  expect(end()).toEqual(['done','SCORE']);
});
it('bekleyen ilk işçi ikinci sahiplenmeden sonra izin alamaz',async()=>{
  const query=f.query.getMockImplementation()!;
  let resume!:()=>void, reached!:()=>void;
  const waiting=new Promise<void>(resolve=>{reached=resolve;});
  const hold=new Promise<void>(resolve=>{resume=resolve;});
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.includes('ig_guard.permit')){reached();await hold;}
    return query(sql,args);
  });
  const first=run();
  await Promise.race([waiting,first.then(()=>{throw Error('izin kontrolü atlandı');})]);
  try{
    await run(2);
    permit=false;
  }finally{resume();}
  await first;
  expect(f.chat).not.toHaveBeenCalled();
  expect(writes()).toHaveLength(0);
  expect(f.query.mock.calls.some(([s])=>s.includes('ig_guard.settle'))).toBe(false);
});
