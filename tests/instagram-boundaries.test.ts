import {it,expect,vi,beforeEach} from 'vitest';
import {instagramReady,isLegacyRun,isLegacyIdea,sharedMigration} from '../server/ig-schema.js';
import {assertArm,checkMedia,compatibleDuration,linkMedia} from '../server/ig-media.js';
import {checkWindow} from '../server/ig-metrics.js';
import {indexSource,queueIndex} from '../server/knowledge.js';

const f=vi.hoisted(()=>({one:vi.fn(),q:vi.fn(),query:vi.fn(),read:vi.fn()}));
vi.mock('../server/db.js',()=>({one:f.one,q:f.q,tx:(fn:any)=>fn({query:f.query})}));
vi.mock('../server/config.js',()=>({config:{}}));
vi.mock('node:fs/promises',()=>({default:{readFile:f.read}}));
beforeEach(()=>{vi.resetAllMocks();});
it('paylaşılan başlangıç eksik veya hatalı Instagram şemasını çalıştırmaz',()=>{
  expect(['040_plisa_chat_sync.sql','041_instagram_method.sql','042_ig_review.sql','043_ig_recovery.sql','044_ig_control.sql','044_other.sql'].filter(sharedMigration))
    .toEqual(['040_plisa_chat_sync.sql','041_instagram_method.sql','042_ig_review.sql','043_ig_recovery.sql','044_ig_control.sql','044_other.sql']);
});
it('şema doğrulaması kayıp, kısmi veya sorgu hatalıysa açılmaz',async()=>{
  for(const answer of [null,{}, {ready:false},{ready:'true'}])
    expect(await instagramReady(async()=>answer)).toBe(false);
  expect(await instagramReady(async()=>{throw Error('missing function');})).toBe(false);
  expect(await instagramReady(async()=>({ready:true}))).toBe(true);
});
const payload={workspace:'w',sourceId:'id',operation:'op',version:4,worker:'worker'};
const job={workspace_id:'w',idempotency_key:'index:id:4:op',attempts:1,id:8};
it.each(['ok','version','newer','lateFailure','failure','worker'])('kaynak sahibi %s',async mode=>{
  let reads=0;
  f.query.mockImplementation(async(sql:string,args:any[])=>{
    if(sql.startsWith('SELECT workspace_id')){
      reads++;
      expect(args).toEqual(['id','w',4]);
      expect(sql).toContain('FOR UPDATE');
      const source={workspace_id:'w',storage_key:null,version:4,status:reads===1?'queued':'processing',
        raw_text:['failure','lateFailure'].includes(mode)?'':'Sentetik metin.'};
      return {rows:reads>1&&mode==='version'?[]:[source]};
    }
    if(sql.startsWith('SELECT 1 FROM jobs')){
      expect(sql).toContain('newer.id>j.id');
      expect(sql).toContain("j.payload->>'worker'=$4");
      expect(args).toEqual([8,'w',1,'worker','id','op',job.idempotency_key,4]);
      return {rowCount:reads>1&&['newer','lateFailure','worker'].includes(mode)?0:1};
    }
    if(sql.startsWith('UPDATE knowledge_sources')||sql.includes('knowledge_chunks'))return {rowCount:1};
    throw Error('Beklenmeyen sorgu');
  });
  const result=indexSource(payload,job);
  if(['failure','lateFailure'].includes(mode))await expect(result).rejects.toThrow('okunabilir metin');
  else await result;
  expect(reads).toBe(2);
  const hits=(part:string)=>f.query.mock.calls.filter(([sql])=>sql.includes(part));
  expect(hits("SET status='failed'")).toHaveLength(mode==='failure'?1:0);
  expect(hits('DELETE FROM knowledge_chunks')).toHaveLength(mode==='ok'?1:0);
  expect(hits("SET status='ready'")).toHaveLength(mode==='ok'?1:0);
  if(mode==='ok')expect(hits('INSERT INTO knowledge_chunks')[0][1].slice(0,3)).toEqual(['w','id',4]);
  expect(f.read).not.toHaveBeenCalled();
});
it('yanlış alan veya belirsiz eski anahtar sorgu başlatamaz',async()=>{
  await expect(indexSource(payload,{...job,workspace_id:'other'})).rejects.toThrow('INDEX_OWNER');
  await expect(indexSource({sourceId:'id',worker:'worker'},job)).rejects.toThrow('INDEX_OWNER');
  expect(f.query).not.toHaveBeenCalled();
});
it('aynı sürüme iki işlem ayrı sahiplik alır',async()=>{
  f.query.mockImplementation(async(sql:string)=>sql.startsWith('SELECT version')?{rows:[{version:4}]}:{rowCount:1});
  await queueIndex('w','id',4);await queueIndex('w','id',4);
  expect(await queueIndex('w','id',5)).toBe(false);
  const claims=f.query.mock.calls.filter(([s])=>s.startsWith('INSERT INTO jobs')).map(([,args])=>args[1]);
  expect(claims).toHaveLength(2);
  expect(claims[0].operation).not.toBe(claims[1].operation);
});
const published='2026-01-01T00:00:00.000Z';
const media={account_id:'account',product:'REELS',posted_at:published};
it('kol, hesap eşleşmesi, yayın zamanı ve biçim zorunlu',()=>{
  expect(()=>assertArm(0,'B')).toThrow();
  expect(()=>assertArm(1,'B')).not.toThrow();
  expect(checkMedia([media],'reels',published)).toBe('account');
  expect(()=>checkMedia([media,media],'reels',published)).toThrow();
  expect(()=>checkMedia([media],'story',published)).toThrow();
  expect(()=>checkMedia([media],'reels','2026-01-01T00:01:00.000Z')).toThrow();
});
it('aynı medya diğer kola bağlanamaz',async()=>{
  f.query.mockResolvedValueOnce({rows:[media]}).mockResolvedValueOnce({
    rows:[{account_id:'account',media_id:'123',variant:'A',duration:null}]});
  await expect(linkMedia({query:f.query} as any,'w','idea','user','123','reels',
    {published,arm:'B',duration:12} as any)).rejects.toThrow();
  expect(f.query).toHaveBeenCalledTimes(2);
});
it('bilinmeyen süre tamamlanır, bilinen süre değiştirilemez',()=>{
  expect(compatibleDuration(null,18)).toBe(18);
  expect(compatibleDuration(18,null)).toBe(18);
  expect(()=>compatibleDuration(18,17)).toThrow();
});
it('eski yol yeni fikir kimliğini veya üretim kaydını kabul etmez',()=>{
  const old={id:'old',workspace_id:'w',request:null};
  expect(isLegacyRun(old,'w','old')).toBe(true);
  expect(isLegacyRun({...old,request:'ig'},'w','old')).toBe(false);
  expect(isLegacyRun(old,'other','old')).toBe(false);
  expect(isLegacyIdea({source:'sss',status:'new'})).toBe(true);
  expect(isLegacyIdea({source:'ppg_ig11',status:'new'})).toBe(false);
  expect(isLegacyIdea({source:'ai',status:'new',ig_plan:{}})).toBe(false);
});
it('farklı kol farklı medya alabilir, saniye ve milisaniye yerel kayıttan gelir',async()=>{
  const at='2026-01-01T00:00:59.512Z';
  f.query.mockResolvedValueOnce({rows:[{...media,posted_at:at}]}).mockResolvedValueOnce({
    rows:[{account_id:'account',media_id:'123',variant:'A',duration:12}]}).mockResolvedValueOnce({rowCount:1});
  const m:any={published,arm:'B',age:168,duration:null,dataAt:'2026-01-08T00:00:00Z',measured:'2026-01-08T01:00:00Z'};
  await expect(linkMedia({query:f.query} as any,'w','idea','user','124','reels',m)).resolves.toBe('account');
  expect(m.published).toBe(at);
  expect(()=>checkWindow(m,'reels',Date.parse(m.measured))).toThrow('INPUT');
  m.dataAt='2026-01-08T00:00:59.512Z';
  expect(()=>checkWindow(m,'reels',Date.parse(m.measured))).not.toThrow();
});
it('yerel medya bulunmazsa başka alan veya eksik hikâye için bağ uydurmaz',async()=>{
  f.query.mockResolvedValue({rows:[]});
  await expect(linkMedia({query:f.query} as any,'other','idea','user','123','story',{published} as any)).rejects.toThrow('INPUT');
  expect(f.query.mock.calls[0][1][0]).toBe('other');
  expect(f.query).toHaveBeenCalledTimes(1);
});
