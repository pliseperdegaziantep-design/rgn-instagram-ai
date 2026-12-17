// Yerel taslak. Uygulama, işçi, veritabanı ve sağlayıcı içe aktarılmaz.
import {describe,it,expect} from 'vitest';
import {BRAND,CLOSE,CTA,SCORE} from '../shared/instagram.js';
import {brief,parseDraft,parseCandidate,gradeEvidence,validate,storyboard,makeGrade,checkGrade,makePlan,restoreDraft,similar,approvals,reviewUnits} from '../server/ig-method.js';
import {adjudicate,gradeStatus,reviewedGrade,cardRevision} from '../server/ig-review.js';
import {compute,change,checkWindow,observation,reading} from '../server/ig-metrics.js';
import {extract,gaps} from '../server/ig-response.js';

const base={platform:'instagram',goal:'izlenme',format:'reels',materials:['Ferhat','Gerçek plise perde'],
  secondary:'yok',note:'',policy:null,direction:'auto'};
const b=brief.parse(base);
const line=(n:number)=>({shot:'Kare '+n,say:'Satır '+n,screen:'Alan '+n,focus:'Satır',camera:'orta',edit:'Kesme',seconds:4});
const raw={topic:'Almadan önce 3 şey · Part 5: Alan A',promise:'Alan B',problem:'Alan C',benefit:'Alan D',
  hypothesis:'Alan E',why:'Alan F',difference:'Alan G',risk:'Alan H',difficulty:'kolay',materials:base.materials,
  hooks:[{text:'Söz A',type:'soru'},{text:'Söz B',type:'sonuç'}],motion:'Açma hareketi',box:'Kısa yazı',cover:'Üst yazı',
  setup:line(1),proof:line(2),end:line(3),caption:'Alan J',cta:'kaydet',grade:{parts:[15,15,20,10,10,15],total:85}};
const d=parseDraft(raw);
const t='2026-12-17T12:00:00.000Z';
describe('Instagram girdisi ve marka sınırı',()=>{
  it('başka platform, ek yayın komutu veya eksik malzemeyle iş kurmaz',()=>{
    for(const patch of [{platform:'youtube'},{platform:'tiktok'},{publish:true},{materials:['Ferhat','Kanca']},{note:'https://example.invalid'}])
      expect(brief.safeParse({...base,...patch}).success).toBe(false);
  });
  it('yalnız yöntem üretir, serideki 3 sayısını korur',()=>{
    expect(d.topic).toBe('Almadan önce 3 şey · Alan A');
    expect(raw.topic).toContain('Part 5');
    expect(similar(raw.topic,'Almadan önce 3 şey · Part 2: Alan A')).toBe(true);
    expect(()=>validate(d,b)).not.toThrow();
    expect(makePlan(d,b,t).brand.verification.status).toBe('KULLANICI BEYANI');
  });
  it.each(['İki günde kapınızda','Odayı beş derece serinletir','Fiyat','2 gün','İndirim','Telefon','Garanti','Isı yalıtımı','Kargo','%70','Ödeme','Teslim'])('iddia kapısı %s',caption=>{
    const candidate={...d,caption};
    const answers=reviewUnits(candidate).map(()=>'none');
    expect(()=>adjudicate(candidate,answers,[])).toThrow('CLAIM');
  });
  it.each(['Kesin viral','Son şans','Takip et','Beğen','Logo','Evinize şimdiden hayırlı olsun.'])('ikinci çağrı veya marka ihlali %s',caption=>{
    expect(()=>validate({...d,caption},b)).toThrow('BRAND');
  });
  it('yanlış malzeme, uzun kapak, aynı kanca ve farklı sürüm engellenir',()=>{
    expect(()=>validate({...d,proof:{...d.proof,shot:'Metre'}},b)).toThrow('MATERIAL');
    expect(()=>validate({...d,cover:'bir iki üç dört beş'},b)).toThrow('BRAND');
    expect(()=>validate({...d,hooks:[d.hooks[0],d.hooks[0]]},b)).toThrow('BRAND');
    const p=makePlan(d,b,t);
    expect(()=>restoreDraft({...p,brand:{...BRAND,brand_memory_id:'eski'} as unknown as typeof BRAND},b)).toThrow();
    expect(approvals.safeParse([true,true,true,false]).success).toBe(false);
  });
  it('A ve B yalnız ilk söz ve o sözün altyazısında ayrılır',()=>{
    const a=storyboard(d,b,0),other=storyboard(d,b,1);
    const {say,subtitles,...first}=a.scenes[0], {say:s2,subtitles:subs2,...second}=other.scenes[0];
    expect(say).not.toBe(s2);expect(subtitles).not.toEqual(subs2);
    expect(first).toEqual(second);expect(a.scenes.slice(1)).toEqual(other.scenes.slice(1));
    expect(a.scenes.at(-1)?.say).toBe(CLOSE);
    expect(a.scenes.filter(s=>s.say===CTA.kaydet)).toHaveLength(1);
    expect(a.scenes.slice(0,-1).some(s=>s.screen.includes('logo'))).toBe(false);
    expect(a.scenes[1].subtitles.some(w=>w.gold)).toBe(true);
    expect(a.seconds).toBe(19);
  });
});
it.each(['2 gün içinde teslim','Yarın kapınızda','İki günde hazır','Isıyı %30 azaltır','Beş derece serinletir'])('kanıt bile mutlak marka yasağını kaldıramaz · %s',caption=>{
  const candidate={...d,caption},id='10000000-0000-4000-8000-000000000001';
  const choices=reviewUnits(candidate).map(u=>u.text===caption?id:'none');
  expect(()=>validate(candidate,b)).toThrow('BRAND');
  expect(()=>adjudicate(candidate,choices,[{id,claim:caption}])).toThrow('CLAIM');
});
describe('Sürüm ve kısmi kayıt',()=>{
  it('düz toplamı ve sınırları kontrol eder, eski sürümü reddeder',()=>{
    const g=makeGrade(d.grade,t);
    expect(checkGrade(g)).toMatchObject({ready:true,sum:85,diff:0});
    expect(checkGrade({...g,displayed:90})).toMatchObject({ready:false,diff:5});
    expect(checkGrade({...g,parts:[21,9,20,10,10,15]}).invalid).toContain(SCORE.dimensions[0]);
    for(const altered of [{max:[100]},{version:'legacy-unknown'},{displayed:101},{manual:true},{parts:[-1,15,20,10,10,15]}])
      expect(checkGrade({...g,...altered}).ready).toBe(false);
    expect(g.displayed).toBe(85);
  });
  it('kesik diziden yalnız kapanmış nesneyi alır, aynı yeri yeniden istemez',()=>{
    const first={field:'a } " b',nested:{x:1}};
    expect(extract('['+JSON.stringify(first)+',{"x":')).toEqual([first]);
    expect(gaps([3,1])).toEqual([2]);
    expect(gaps([2,1,3])).toEqual([]);
  });
});
describe('Ölçüm',()=>{
  const m=compute(observation.parse({arm:'A',age:24,distribution:'organic',published:'2026-12-10T12:00:00.000Z',
    dataAt:'2026-12-11T12:30:00.000Z',measured:t,views:10,reach:8,shares:null,saved:0,
    watchSeconds:110,initialViews:5,duration:20,nonFollowerReach:2,sameBody:true,attested:true}));
  it('24, 72 ve 168 saat ilk milisaniyeyi içerir, sonraki saati dışlar',()=>{
    const published='2020-01-01T00:00:58.762Z';
    for(const age of [24,72,168] as const){
      const check=(offset:number)=>()=>{
        const dataAt=new Date(Date.parse(published)+age*3600000+offset).toISOString();
        checkWindow({...m,published,dataAt,measured:dataAt,age},'reels',Date.parse(dataAt));
      };
      expect(check(-1)).toThrow('INPUT');expect(check(0)).not.toThrow();
      expect(check(3599999)).not.toThrow();expect(check(3600000)).toThrow('INPUT');
    }
  });
  it('tekrar nedeniyle süre oranını bire kırpmaz ve boş değeri sıfıra çevirmez',()=>{
    expect(()=>checkWindow(m,'reels',Date.parse(t))).not.toThrow();
    expect(reading(m)).toEqual({ratio:1.1,label:'ERKEN SİNYAL'});
    expect(reading({...m,avgSeconds:null}).ratio).toBeNull();
    expect(()=>checkWindow({...m,age:168},'reels',Date.parse(t))).toThrow();
    expect(()=>checkWindow(m,'carousel',Date.parse(t))).toThrow();
  });
  it('paydayı toplam görüntülemeden üretmez, eksik bileşen ve sıfır ayrıdır',()=>{
    expect(compute({...m,initialViews:0,watchSeconds:0}).avgSeconds).toBeNull();
    expect(compute({...m,initialViews:null}).avgSeconds).toBeNull();
    expect(compute({...m,watchSeconds:null}).avgSeconds).toBeNull();
    expect(compute({...m,watchSeconds:0}).avgSeconds).toBe(0);
    expect(()=>checkWindow({...m,initialViews:0},'reels',Date.parse(t))).toThrow();
    expect(()=>checkWindow(m,'story',Date.parse(t))).toThrow();
    expect(()=>checkWindow({...m,initialViews:null,watchSeconds:null,duration:null,saved:null},'story',Date.parse(t))).not.toThrow();
    expect(()=>checkWindow({...m,age:168,dataAt:t},'reels',Date.parse(t))).not.toThrow();
  });
  it('karışık kol, süre veya dağıtımı ve eksik 24 saat verisini kıyaslamaz',()=>{
    const h={...m,age:72 as const,views:13,dataAt:'2026-12-13T12:00:00.000Z'};
    expect(change(h,m)).toBe(3);
    expect(change(h,{...m,distribution:'paid'})).toBeNull();
    expect(change(h,{...m,arm:'B'})).toBeNull();
    expect(change(h,{...m,duration:30})).toBeNull();
    expect(change(h)).toBeNull();
  });
});

describe('Kullanım ve insan incelemesi',()=>{
  it('filtre sessiz kalsa da boş veya yarım incelemeyi reddeder',()=>{
    const units=reviewUnits(d);
    expect(()=>adjudicate(d,[],[])).toThrow();
    expect(()=>adjudicate(d,units.slice(1).map(()=>'none'),[])).toThrow();
  });
  it('yalnız tam ifade için bağımsız sorgunun döndürdüğü kanıtı kullanır',()=>{
    const candidate={...d,caption:'Garanti'};
    const id='10000000-0000-4000-8000-000000000001';
    const answers=reviewUnits(candidate).map(u=>u.text===candidate.caption?id:'none');
    expect(()=>adjudicate(candidate,answers,[])).toThrow('CLAIM');
    expect(()=>adjudicate(candidate,answers,[{id,claim:'Başka'}])).toThrow('CLAIM');
    expect(adjudicate(candidate,answers,[{id,claim:candidate.caption}]).some(a=>a.claim)).toBe(true);
  });
  it('akış satırı aynı kalırken yalnız kamera veya altyazı değişse de reddeder',()=>{
    const plan=makePlan(d,b,t);
    for(const mutate of [(s:any)=>s.camera='detay',(s:any)=>s.subtitles[0].word='Başka']){
      const changed=structuredClone(plan);
      mutate(changed.boards[1].scenes[1]);
      expect(()=>restoreDraft(changed,b)).toThrow('BRAND');
      expect(cardRevision({ig_plan:changed})).not.toBe(cardRevision({ig_plan:plan}));
    }
  });
  it('geçersiz puanı kendiliğinden kırpmaz, gerekçeli insan puanını doğrular',()=>{
    const correction={parts:d.grade.parts,revision:'a'.repeat(64),reason:'Alt alanları inceledim'};
    expect(gradeStatus({grade:{}},85)).toBeNull();
    expect(()=>reviewedGrade({...correction,parts:[21,0,0,0,0,0]},t)).toThrow('SCORE');
    expect(()=>reviewedGrade({...correction,reason:''},t)).toThrow();
    expect(reviewedGrade(correction,t)).toMatchObject({manual:true,displayed:85,calculated:85});
    expect(gradeStatus(makePlan(d,b,t),84)?.ready).toBe(false);
  });
});
it('geçersiz veya eksik puan güvenli gövdeyi değiştirmez ve kullanımı açmaz',()=>{
  for(const grade of [undefined,null,'x',{parts:[1,2]},{parts:[1,2,3,4,5,'x'],total:15},
    {parts:[21,0,0,0,0,0],total:21},{parts:[1,1,1,1,1,1],total:7}]){
    const candidate=parseCandidate({...raw,grade});
    validate(candidate,b);
    const plan=makePlan({...candidate,grade:gradeEvidence(candidate.grade)},b,t);
    expect(plan.scoreState.ready).toBe(false);
    expect(plan.boards).toEqual(makePlan(d,b,t).boards);
    expect(restoreDraft(plan,b).topic).toBe(d.topic);
    expect(()=>validate(parseCandidate({...raw,grade,caption:'https://example.invalid'}),b)).toThrow('CLAIM');
  }
});
