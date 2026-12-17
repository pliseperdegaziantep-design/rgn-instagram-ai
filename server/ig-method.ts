import {createHash} from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { BRAND, CHECKS, CLOSE, CTA, DIRECTIONS, FORMATS, GOALS_IG, MATERIALS, SCORE, type ERRORS } from '../shared/instagram.js';
import { seriesTopic, unnumberedIdea } from './ppg-series.js';

export type Code = keyof typeof ERRORS;
export class Stop extends Error { constructor(public code: Code){ super(code); } }
const keys = <T extends Record<string,string>>(o:T)=>Object.keys(o) as [keyof T & string,...(keyof T & string)[]];
const line = (max:number) => z.string().trim().min(2).max(max).regex(/^[^\r\n═<>]+$/u);
const personal = /https?:|www\.|@|(?:\d[\s().+-]*){7}|(?:tel|adres|müşteri adı)\s*:/iu;
export const brief = z.object({
  platform:z.literal('instagram'), goal:z.enum(keys(GOALS_IG)), format:z.enum(keys(FORMATS)),
  materials:z.array(z.enum(MATERIALS)).min(2).max(MATERIALS.length),
  direction:z.enum(keys(DIRECTIONS)),policy:z.object({id:z.string().uuid(),version:z.number().int().positive()}).strict().nullable(),
  note:z.string().trim().max(400).refine(s=>!personal.test(s),'Kişisel bilgi, adres, bağlantı veya iletişim bilgisi ekleme.'),
  secondary:z.enum(['yok','talep','satış'])
}).strict().refine(b=>b.materials.includes('Ferhat') && b.materials.includes('Gerçek plise perde')
  && new Set(b.materials).size===b.materials.length,'Ferhat ve gerçek plise perde gerekli.');
export type Brief = z.infer<typeof brief>;
const hook=z.object({text:line(95),type:z.enum(['sorun','hareket','soru','karşılaştırma','cevap','düzeltme','usta','sonuç'])}).strict();
const scene=z.object({shot:line(160),say:line(155),screen:line(62),focus:line(32),seconds:z.number().int().min(2).max(30),
  camera:z.enum(['yakın','orta','detay']),edit:line(105)}).strict();
const grade=z.object({parts:z.array(z.number().finite()).length(6),total:z.number().finite()}).strict();
export const gradeInputValid=(value:unknown)=>grade.safeParse(value).success;
const shape=z.object({
  topic:line(120),promise:line(130),problem:line(150),benefit:line(140),hypothesis:line(220),why:line(200),
  difference:line(170),risk:line(125),difficulty:z.enum(['kolay','orta','ileri']),
  materials:z.array(z.enum(MATERIALS)).min(2).max(MATERIALS.length),
  hooks:z.tuple([hook,hook]),motion:line(110),box:line(75),cover:line(60),
  setup:scene,proof:scene,end:scene,caption:line(600),cta:z.enum(keys(CTA)),grade
}).strict();
export type Draft=z.infer<typeof shape>;
export type Candidate=Omit<Draft,'grade'>&{grade:unknown};
const creativeShape=shape.omit({grade:true}).strict();
export function parseCandidate(raw:unknown):Candidate{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Stop('SHAPE');
  const {grade:given,...fields}=raw as Record<string,unknown>;
  const parsed=creativeShape.safeParse(unnumberedIdea(fields));
  if(!parsed.success)throw new Stop('SHAPE');
  return {...parsed.data,grade:given};
}
// Do not echo arbitrary text from a malformed numeric field into stored plans.
export function gradeEvidence(value:unknown){
  if(value===undefined)return {missing:true};
  if(value===null||gradeInputValid(value))return value;
  const safe=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)?x:null;
  const g=value as {parts?:unknown;total?:unknown};
  return {malformed:true,sha256:createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    numericParts:Array.isArray(g.parts)?g.parts.slice(0,32).map(safe):null,numericTotal:safe(g.total)};
}
export type Grade = {version:string; model:string; dimensions:readonly string[]; max:readonly number[];
  parts:number[]; displayed:number; calculated:number; created:string; updated:string; manual:boolean; reason:string|null};
const total = (ns:readonly number[])=>ns.reduce((a,b)=>a+b,0);
export function makeGrade(d:Draft['grade'],at:string):Grade {
  return {...SCORE,parts:d.parts,displayed:d.total,calculated:total(d.parts),created:at,updated:at,manual:false,reason:null};
}
export function checkGrade(g:Grade,displayed:number|null=g.displayed){
  const invalid:string[]=[];
  if(g.version!==SCORE.version || g.model!==SCORE.model || !isDeepStrictEqual(g.dimensions,SCORE.dimensions))invalid.push('Sürüm');
  if(g.max.length!==6 || total(g.max)!==100 || g.max.some((m,i)=>m!==SCORE.max[i]))invalid.push('Üst sınırlar');
  if(g.parts.length!==6)invalid.push('Alan sayısı');
  g.parts.forEach((n,i)=>{if(!Number.isInteger(n)||n<0||n>SCORE.max[i])invalid.push(SCORE.dimensions[i]||'Fazla alan');});
  if([g.displayed,displayed,g.calculated].some(n=>n===null||!Number.isInteger(n)||n<0||n>100))invalid.push('Toplam');
  if(g.manual && !g.reason?.trim())invalid.push('Düzeltme nedeni');
  const sum=total(g.parts);
  const mismatch=sum!==g.calculated||sum!==g.displayed||displayed!==g.displayed;
  return {invalid,mismatch,sum,stored:displayed,diff:g.displayed-sum,ready:!invalid.length&&!mismatch,
    status:invalid.length?'GEÇERSİZ PUAN KAYDI':mismatch?'PUAN TUTARSIZLIĞI — toplam yeniden hesaplanmalı':'Tutarlı'};
}

const key=(s:string)=>s.normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[^\p{L}\d]+/gu,' ').trim();
const count=(s:string)=>s.trim().split(/\s+/).length;
const commercial=/₺|[$€%]|türk lirası|lira\b|\btl\b|bedava|kapınızda|günde|derece|serinlet|kapıda|tutarı|havale|eft\b|ödey|ödeyin|ön sipariş|iletişime|numaram|bizi ara|kredi kart|ömrü|ömrün|hazır olur|teslimat|haftaya|ertesi gün|yarın|kırılmaz|solmaz|su itici|ısı kayb|serin tut|sıcak tut|ses geçir|su geçir|\d\s*(?:tl|lira|derece|°|gün|saat|ay\b|yıl)|fiyat|kampanya|indirim|ücret|taksit|teslim|kargo|garanti|havale|ödeme|kapora|kartla|peşin|whats?app|iletişim|telefon|yalıt|izolasyon|ısıyı|tasarruf|geçirmez|engeller|karartır|ömür boyu|dayanıkl|temizle|yıka|silin|silinebilir|deterjan|makineye|ölçü al|delme|vidala|montaj yap/iu;
const unsafe=/merhaba|selam|hoş gel|logo|marka adı|gaziantep|rgnfix|pliseperde\.|oyuncu|skeç|rol yap|başka biri|kork|tehdit|kaybet|kaçır|son şans|son stok|rakip|pişman|müşteri|gerçek soru|kesin|viral|milyon|algoritma|dopamin|yapay zek|sahte|stoklar|part\s*#?\d|bölüm\s*#?\d|\d+\.?\s*bölüm/iu;
const call=/kaydet|paylaş|takip et|takibe|abone|yorum (?:yap|bırak|yaz)|yorumlar|yoruma|gönder|beğen|mesaj at|tıkla|satın al|sipariş ver|bize yaz|hemen ara|dm at|prof[iı]le|arkadaşını etiketle|bağlantıya|bana yaz/iu;
const gear: [typeof MATERIALS[number],RegExp][]=[
  ['Kanca',/kanca/iu],['Kumaş numunesi',/numune|kartela/iu],['Profil',/profil/iu],
  ['Metre',/mezura|metre/iu],['Cam balkon',/balkon/iu],['Pencere veya kapı',/pencere|kapı/iu],
  ['Atölye',/atölye/iu],['Showroom',/showroom|mağaza/iu]
];
export function parseDraft(raw:unknown):Draft {
  const r=shape.safeParse(unnumberedIdea(raw));
  if(!r.success)throw new Stop('SHAPE');
  return r.data;
}
// Heuristic triage only. Every distinct free-text unit requires a human decision.
export function reviewUnits(d:Candidate){
  const {grade,materials,cta,difficulty,hooks,setup,proof,end,...copy}=d;
  const texts=[...Object.values(copy),...hooks.map(h=>h.text),
    ...[setup,proof,end].flatMap(s=>[s.shot,s.say,s.screen,s.edit,s.focus])];
  return [...new Set(texts)].map(text=>({text,flagged:commercial.test(text.normalize('NFC').toLocaleLowerCase('tr-TR'))}));
}
// Hard brand exclusions precede evidence. Heuristics cannot understand every paraphrase.
export function forbiddenPromise(value:string){
  const s=value.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[\p{Cf}]/gu,'').replace(/\s+/gu,' ');
  const time=/(?:\d+|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yarım|birkaç)\s*(?:dakika|saat|gün|hafta|ay\b|yıl)|bugün|yarın|ertesi|aynı gün|haftaya|anında|ömür boyu|gün içinde|iş günü/u;
  return time.test(s) || (/izolasyon|yalıt|ısı|ses|serin|sıcak|derece|tasarruf|°|desibel/u.test(s)
    && /\d|%|yüzde|bir |iki |üç |dört |beş |altı |yedi |sekiz |dokuz |on /u.test(s));
}
export function validate(d:Candidate,b:Brief){
  const {grade:_,materials,hooks,cta, ...copy}=d;
  const text=JSON.stringify([Object.values(copy),hooks.map(h=>h.text)]).normalize('NFC').toLocaleLowerCase('tr-TR');
  if(personal.test(text))throw new Stop('CLAIM');
  const shown=[d.topic,d.cover,d.caption,d.motion,d.box,d.benefit,...hooks.map(h=>h.text),
    ...[d.setup,d.proof,d.end].flatMap(s=>[s.shot,s.say,s.screen,s.edit])].join('\n').toLocaleLowerCase('tr-TR');
  if(reviewUnits(d).some(u=>forbiddenPromise(u.text))||unsafe.test(text)||call.test(shown)||/(?:^|\s)#\d+(?!\d)/u.test(d.topic)||shown.includes('evinize şimdiden')||count(d.cover)>4
    ||hooks.some(h=>count(h.text)>6||!key(h.text))||hooks[0].type===hooks[1].type||key(hooks[0].text)===key(hooks[1].text)
    ||new Set([d.motion,d.setup.shot,d.proof.shot,d.end.shot].map(key)).size!==4
    ||!/(aç|kapa|kaydır|kaldır|indir|çek|itiyor|hareket|çevir|katla|uzat|göster)/iu.test(d.motion)
    ||[d.setup,d.proof,d.end].some(s=>!s.say.split(/\s+/).some(w=>key(w)===key(s.focus))||!key(s.focus)||count(s.say)>s.seconds*3))
    throw new Stop('BRAND');
  if(!materials.includes('Ferhat')||!materials.includes('Gerçek plise perde')||new Set(materials).size!==materials.length||materials.some(m=>!b.materials.includes(m))
    ||gear.some(([m,re])=>re.test(shown)&&!materials.includes(m))||/lamba|fener|matkap|makas|tornavida|cetvel|bardak/iu.test(shown))
    throw new Stop('MATERIAL');
}
export function similar(a:string,b:string) {
  const words=(s:string)=>new Set(key(seriesTopic(s).replace(/^Almadan önce 3 şey · /u,'')).split(' ').filter(w=>w.length>1));
  const x=words(a), y=words(b);
  // Yalnız tekrar eleme sezgisidir. Performans tahmini yapılmaz.
  return key(seriesTopic(a))===key(seriesTopic(b)) || (x.size>=3 && y.size>=3 && [...x].filter(w=>y.has(w)).length/Math.max(x.size,y.size)>=0.8);
}

export function storyboard(d:Candidate,b:Brief,choice:0|1){
  let cursor=0;
  function row(seconds:number,purpose:string,say:string,shot:string,screen:string,camera:string,edit:string,focus=''){
    const start=cursor;
    cursor+=seconds;
    return {start,end:cursor,purpose,say,shot,screen,camera,edit,focus,
      subtitles:say.split(/\s+/).map(word=>({word,gold:!!focus && key(word)===key(focus)}))};
  }
  const body=(purpose:string,s:Draft['setup'])=>row(s.seconds,purpose,s.say,s.shot,s.screen,s.camera,s.edit,s.focus);
  const scenes=[
    row(2,'Açılış',d.hooks[choice].text,'Ferhat’ın yüzü ve gerçek plise perde aynı karede. '+d.motion+' • Fayda: '+d.benefit,d.box,'orta','Doğal ürün sesi'),
    body('Sorun',d.setup),body('Gösterim',d.proof),body('Fayda',d.end),
    row(3,'Tek çağrı',CTA[d.cta],'Ferhat ve ürün', '', 'orta','Sabit kadraj'),
    row(2,'Kapanış',CLOSE,'Ferhat ve ürün','Plise Perde Gaziantep • logo','orta','Temiz kapanış')
  ];
  return {scenes,seconds:cursor,format:FORMATS[b.format],carousel:b.format==='carousel',
    flow:scenes.map(s=>s.start+'–'+s.end+' sn · '+s.shot+' · “'+s.say+'” · Ekran — '+s.screen).join('\n')};
}
export const fixed = ['Vaat','İlk kare ve hareket','Ekran metni','Gövde','Kurgu','CTA','Kapanış'];
export const approvals = z.tuple([z.literal(true),z.literal(true),z.literal(true),z.literal(true)]);
const gradeSchema=(v:unknown)=>grade.safeParse(v);
export function makePlan(d:Candidate,b:Brief,at:string){
  const parsed=gradeSchema(d.grade);
  const grade=parsed.success?makeGrade(parsed.data,at):null;
  const {grade:inputGrade,...creative}=d;
  return {creative,grade,initialGrade:inputGrade,scoreState:grade?checkGrade(grade):{ready:false,status:'PUAN İNCELEMESİ GEREKLİ'},brand:BRAND,format:b.format,
    boards:[storyboard(d,b,0),storyboard(d,b,1)],
    status:'HİPOTEZ',source:{type:'KULLANICI BEYANI',materials:b.materials,goal:b.goal},
    verification:'KAYNAĞI DOĞRULANMAMIŞ FİKİR',variable:'Yalnız ilk sözlü cümle',fixed,checks:CHECKS};
}
export function restoreDraft(plan:ReturnType<typeof makePlan>,b:Brief){
  if(plan.brand.brand_memory_id!==BRAND.brand_memory_id || plan.format!==b.format)throw new Stop('BRAND');
  const d=parseCandidate(plan.creative);
  validate(d,b);
  // JSONB object key order is irrelevant. Compare the entire storyboard including edits.
  if(!isDeepStrictEqual(plan.brand,BRAND) || !isDeepStrictEqual(plan.checks,CHECKS) ||
     !isDeepStrictEqual(plan.creative,makePlan(d,b,'').creative) ||
     !isDeepStrictEqual(plan.fixed,fixed) || plan.variable!=='Yalnız ilk sözlü cümle' ||
     !isDeepStrictEqual(plan.boards,[storyboard(d,b,0),storyboard(d,b,1)]))throw new Stop('BRAND');
  return d;
}
