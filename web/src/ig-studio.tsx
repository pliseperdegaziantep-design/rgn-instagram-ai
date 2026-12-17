import React,{useCallback,useEffect,useRef,useState} from 'react';
import {api,useToast} from './lib';
import {useApp} from './main';
import {CHECKS,DECISIONS,DEFINITIONS,DIRECTIONS,ERRORS,FORMATS,GOALS_IG,INTENT,MATERIALS,STAGES} from '../../shared/instagram';
import './ig-studio.css';

const root='/api/ws/ideas/instagram';
const tr=(s:string)=>new Date(s).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'});
const dict=(map:Record<string,string>,key:string)=>map[key]??key;
const statuses={done:'Fikirler kaydedildi · onay ayrı',failed:'Üretim durdu',partial:'Kısmi sonuç',running:'Hazırlanıyor'};
export function useInstagram(enabled:boolean){
  const {me}=useApp();
  const scope='?workspace='+encodeURIComponent(me.activeWorkspaceId??'');
  const [loaded,setData]=useState<any>(null);
  const value=enabled&&loaded?.scope===scope?loaded.value:null;
  const data=value?.trusted===true?value:null;
  const unavailable=value?.trusted===false?(value.reason==='schema'?'Instagram şeması henüz kurulmadı.':'Marka beyanı henüz onaylanmadı ya da süresi doldu.'):null;
  const [error,fail]=useState('');
  const [busy,setBusy]=useState(false);
  const [pick,choose]=useState('');
  const [focus,select]=useState('');
  const seq=useRef(0);
  const lock=useRef(false);
  const toast=useToast();
  const load=useCallback(async(id:string)=>{
    const ticket=++seq.current;
    if(document.hidden){setData(null);return;}
    try{
      const value=await api(root+scope+(id?'&run='+encodeURIComponent(id):''));
      if(seq.current===ticket&&!document.hidden){setData({scope,value});fail('');}
    }catch(e:any){if(seq.current===ticket){setData(null);fail(e.message);}}
  },[scope]);
  const running=!!data?.runs.some((r:any)=>r.status==='running');
  useEffect(()=>{
    choose('');select('');
    if(enabled)void load('');
    else {setData(null);choose('');select('');}
    return ()=>{seq.current++;};
  },[enabled,load]);
  useEffect(()=>{
    if(!enabled||!running||busy||error)return;
    const timer=window.setTimeout(()=>void load(pick),5000);
    return ()=>window.clearTimeout(timer);
  },[data,pick,running,busy,enabled,error,load]);
  useEffect(()=>{
    if(!enabled)return;
    function refresh(){
      if(document.hidden){seq.current++;setData(null);return;}
      if(!lock.current)void load(pick);
    }
    const timer=window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);};
  },[enabled,pick,load]);
  async function view(id:string,idea=''){
    choose(id);select(idea);
    await load(id);
  }
  async function act(path:string,body:object,success:string){
    if(lock.current)return false;
    lock.current=true;setBusy(true);seq.current++;
    try{
      const result=await api(root+'/'+path+scope,{body});
      if(result.id)await view(result.id);
      else await load(pick);
      toast(success);
      return true;
    }catch(e:any){
      toast(e.issues?.[0]?.message??e.message,'err');
      await load(pick);
      return false;
    }finally{setBusy(false);lock.current=false;}
  }
  return {data,unavailable,needsBrand:value?.trusted===false&&value.reason==='brand',scope,error,busy,running,view,act,focus,select,reload:()=>load(pick)};
}
type State=ReturnType<typeof useInstagram>;
const options=(d:Record<string,string>)=>Object.entries(d).map(([k,v])=><option key={k} value={k}>{v}</option>);
function BriefForm({ig}:{ig:State}){
  const [goal,setGoal]=useState('izlenme');
  const [format,setFormat]=useState('reels');
  const [materials,setMaterials]=useState<string[]>([]);
  const [direction,setDirection]=useState('auto');
  const [source,setSource]=useState('');
  const policy=ig.data.policies.find((s:any)=>s.id+'/'+s.version===source);
  const [note,setNote]=useState('');
  const [secondary,setSecondary]=useState('yok');
  const request=useRef({key:'',id:''});
  const missing=MATERIALS.slice(0,2).filter(m=>!materials.includes(m));
  const current=ig.data?.selected;
  function restore(){
    const b=current.ig_input;
    setSource(b.policy?b.policy.id+'/'+b.policy.version:'');setDirection(b.direction);
    setGoal(b.goal);setFormat(b.format);setMaterials(b.materials);setNote(b.note);setSecondary(b.secondary);
  }
  async function generate(){
    const input={platform:'instagram',goal,format,materials,note,secondary,direction,policy:policy?{id:policy.id,version:policy.version}:null};
    if(!confirm('Yeni üretim ücretli olabilir. Son üretimleri kontrol ettim. Seçili notun YZ sağlayıcısına gönderilmesini onaylıyorum.'))return;
    const key=JSON.stringify(input);
    if(request.current.key!==key)request.current={key,id:crypto.randomUUID()};
    if(await ig.act('generate',{request:request.current.id,input,seen:ig.data.runs[0]?.id??null,consent:true},'Üretim kaydı açıldı.')){
      request.current={key:'',id:''};
    }
  }
  return <fieldset className="ig-form" disabled={ig.busy||!!ig.error}>
    <legend>Çekimi nasıl kuralım?</legend>
    <div className="ig-fields">
      <label>İzleyici hedefi<select value={goal} onChange={e=>setGoal(e.target.value)}>{options(GOALS_IG)}</select></label>
      <label>Instagram biçimi<select value={format} onChange={e=>setFormat(e.target.value)}>{options(FORMATS)}</select></label>
      <label>İkincil iş hedefi<select value={secondary} onChange={e=>setSecondary(e.target.value)}>{options({yok:'Seçilmedi',talep:'Talep',satış:'Satış'})}</select></label>
    </div>
    <p>{dict(INTENT,goal)}</p>
    <div className="ig-fields">
      <label>Anlatım yöntemi<select value={direction} onChange={e=>setDirection(e.target.value)}>{options({auto:'Çeşitlendir',proof:'Sonuçtan başla',compare:'Tek farkı göster',question:'Görsel soruyla aç'})}</select></label>
      <label>Marka hafızası · isteğe bağlı<select value={source} onChange={e=>setSource(e.target.value)}>
        <option value="">Yalnız üretim kuralları</option>
        {source&&!policy&&<option value={source}>Önceki sürüm erişilemiyor</option>}
        {ig.data.policies.map((s:any)=><option key={s.id} value={s.id+'/'+s.version}>{s.title} · v{s.version}</option>)}
      </select></label>
      <small>Yönteme kaynak bağlayabilirsin. Belge metni modele gitmez. Ticari iddia için seçilen belgenin güncel bölümünde ayrıca doğrulanmış kanıt gerekir. <a href="#/hafiza">Marka hafızası</a></small>
    </div>
    <p className="faint">{dict(DIRECTIONS,direction)} {policy&&'Kaynak güncellemesi '+tr(policy.updated_at)}</p>
    <h4>Çekimde gerçekten neler var?</h4>
    <div className="ig-materials">{MATERIALS.map(m=><label key={m}><input type="checkbox" checked={materials.includes(m)}
      onChange={e=>setMaterials(e.target.checked?[...materials,m]:materials.filter(x=>x!==m))}/>{m}</label>)}</div>
    {!!missing.length && <p className="faint">Gerekli olanlar · {missing.join(', ')}. En sade çekimde bu ikisi yeterli.</p>}
    <p><b>Not doğrudan YZ sağlayıcısına iletilir.</b> Yetkili inceleyenler notu görebilir. Filtre her kişisel bilgiyi yakalayamaz. Özel veya müşteri bilgisi yazma.</p>
    <label>Göstermek istediğin fark veya çekim sınırı
      <textarea value={note} placeholder="Yalnız yöntem ve eldeki nesneleri belirt. Kişi, sipariş veya iletişim bilgisi ekleme." maxLength={400} onChange={e=>setNote(e.target.value)}/>
    </label>
    <div className="ig-tools">
      <button className="btn primary" disabled={!!missing.length||ig.running||!!ig.data.pending||!!source&&!policy} onClick={generate}>{ig.running?'Üretim sürüyor…':'3 fikir geliştir'}</button>
      {current?.canRestore&&<button className="btn" onClick={restore}>Seçili üretimin girdilerini getir</button>}
      <small>Taslak oluşturur. Reklam açmaz, paylaşım yapmaz.</small>
    </div>
  </fieldset>;
}

function Runs({ig,edit}:{ig:State;edit:boolean}){
  const toast=useToast();
  const {can}=useApp();
  const {runs,selected:r,cards}=ig.data;
  if(!r)return <p>Henüz Instagram deneyi yok. {edit?'Amaç ve eldeki malzemeyle başla.':'İçerik editörünün oluşturduğu deneyler burada görünür.'}</p>;
  const original=r.ig_input?.policy;
  const newer=original&&ig.data.policies.find((p:any)=>p.id===original.id&&p.version>original.version);
  const last=runs.find((v:any)=>v.status==='done'&&v.created_at<r.created_at);
  const issue=[...r.ig_events].reverse().find(v=>v.code&&v.attempt===r.ig_attempt);
  return <div className="ig-runs">
    <div className="ig-tools"><label>Üretimler · son 30
      <select value={r.id} disabled={ig.busy} onChange={e=>void ig.view(e.target.value)}>
        {(!runs.some((v:any)=>v.id===r.id)?[r,...runs]:runs).map((v:any)=><option key={v.id} value={v.id}>{tr(v.created_at)} · {dict(statuses,v.status)} · {v.id.slice(0,6)}</option>)}
      </select></label>
      {last&&<button className="btn sm" disabled={ig.busy} onClick={()=>void ig.view(last.id)}>Önceki tamamlanan üretimi aç</button>}
    </div>
    {r.settlements?.map((s:any)=><p key={s.attempt}>Deneme {s.attempt} · {s.outcome??(s.late?'Geç yanıt incelemede':'Bağımsız uzlaştırma yok')}
      {s.verified_by&&<> · Doğrulayan {s.verified_by} · {tr(s.verified_at)}</>}
      {s.finance==='needs_review'?' · Maliyet belirsiz, mali inceleme gerekli':s.finance==='recorded'?(s.outcome?' · Uzlaştırılmış kullanım kayıtlı':' · Tarife tahmini kayıtlı'):s.finance==='no_charge'?' · İşlenmedi':''}</p>)}
    {r.payable!==true&&<p>Bu üretim için yeni ücretli çağrı kapalı.</p>}
    {r.legacy_buffer&&<p>Eski yanıtın bağımsız bütünlük kaydı eksik. Otomatik kurtarma ve ücretli tekrar kapalı.</p>}
    {!r.legacy_buffer&&r.buffered&&original&&can('content.approve')&&<p>İlk kaynak v{original.version}. {newer?
      <button className="btn sm" disabled={ig.busy||!!ig.error||!!ig.data.pending} onClick={()=>{
        if(confirm('Yeni sürümle yalnız taslakları kurtar. İddialar ve kullanım yeniden incelenecek.'))void ig.act(r.id+'/reconcile',
          {attempt:r.ig_attempt,replacement:{id:newer.id,version:newer.version,reason:'version_changed'}},'Kayıtlı yanıt yeni sürümle incelemeye alındı.');
      }}>{newer.title} v{newer.version} · Sürüm değiştiği için ücretsiz kurtar</button>:
      'Daha yeni geçerli sürüm bulunamadı. İlk sürüm geçersizse kayıt incelemede kalır.'}</p>}
    {ig.running&&r.status!=='running'&&<button className="btn sm" onClick={()=>ig.view('')}>Devam eden üretimi izle</button>}
    {r.ig_input?<p>{dict(GOALS_IG,r.ig_input.goal)} · {dict(FORMATS,r.ig_input.format)} · {r.ig_input.materials.join(', ')} · {cards.length}/3 fikir</p>:<p>Girdi okunamadı. Bu kayıt için yeniden deneme kapalı.</p>}
    <div role="status">{r.status==='running'&&<b>{dict(STAGES,r.ig_stage)}…</b>}
      {(r.unsettled||r.error&&!(r.error==='SCORE'&&cards.length===3&&cards.every((v:any)=>v.status?.ready)))&&<div className="st-alert">
        <b>{dict(STAGES,issue?.stage??r.ig_stage)} · {r.error??'SAVE'}</b> {dict(ERRORS,r.error??'SAVE')}
        <p>Tamamlanan fikirler korunur. Kurtarma yeni bir YZ isteği başlatmaz. Ücretli yeniden deneme ayrı onay gerektirir.</p>
        {!r.legacy_buffer&&(r.interrupted||r.unsettled)&&!ig.data.pending&&can('content.approve')&&<>
          <button className="btn sm" disabled={ig.busy||!!ig.error} onClick={()=>void ig.act(r.id+'/reconcile',{attempt:r.ig_attempt},'Kayıt kontrol edildi. Yeni çağrı yapılmadı.')}>
            {r.buffered?'Saklanan yanıtı işle':r.unsettled?'Bağımsız sonucu denetle':'Yarım işi kapat'} · yeni çağrı yok</button>
          {r.interrupted&&r.buffered&&<button className="btn sm" disabled={ig.busy||!!ig.error}
            onClick={()=>void ig.act(r.id+'/reconcile',{attempt:r.ig_attempt,park:true},'Yanıt saklandı. Bu denemede ücretli tekrar kapalı.')}>Yanıtı koru ve işi durdur</button>}
        </>}
        {edit&&!r.interrupted&&!r.unsettled&&r.status!=='done'&&r.canRestore&&cards.length===3&&ig.data.trusted&&<button className="btn sm" disabled={ig.running||ig.busy||!!ig.error||!!ig.data.pending}
          onClick={()=>void ig.act(r.id+'/retry',{attempt:r.ig_attempt,consent:true,closeOnly:true},'Üç kayıt korundu.')}>Üç kayıtlı fikirle tamamla · yeni çağrı yok</button>}
        {edit&&!r.interrupted&&!r.unsettled&&r.status!=='done'&&r.canRestore&&cards.length<3&&r.payable===true&&ig.data.trusted&&<button className="btn sm" disabled={ig.running||ig.busy||!!ig.error||!!ig.data.pending}
          onClick={()=>{if(confirm('Önceki not da yeniden modele gider. Yeni ücret oluşabilir. Eksikler için tekrar çağrı istiyor musun?'))void ig.act(r.id+'/retry',{attempt:r.ig_attempt,consent:true},'Eksik fikirler sıraya alındı.');}}>
          {r.ig_attempt>=2?'Eksikleri sade yöntemle dene':'Yalnız eksik fikirleri yeniden dene'}</button>}
      </div>}
    </div>
    <details><summary>Üretim kaydı ve aşamalar</summary>
      <p>İş kodu <code>{r.id}</code> · Deneme {r.ig_attempt}</p>
      <button className="btn sm" onClick={async()=>{try{await navigator.clipboard.writeText([r.id,r.ig_stage,r.error].filter(Boolean).join(' · '));}catch{toast('Kodu seçerek kopyalayabilirsin.','err');return;}toast('Teknik kod kopyalandı.');}}>Teknik kodu kopyala</button>
      {r.ig_events.map((e:any,n:number)=><div key={n}><small>{tr(e.at)} · {e.attempt} · {dict(STAGES,e.stage)} {e.code&&' · '+e.code}</small></div>)}
    </details>
  </div>;
}

export function InstagramMethod({ig}:{ig:State}){
  const {can}=useApp();
  const data=ig.data;
  const card=data?.cards.find((v:any)=>v.id===ig.focus)??data?.cards[0];
  return <section id="ig-method" className="card ppg-director ig-method">
    <div className="ppg-tag">Instagram</div>
    <h2>İzleyiciye hangi farkı göstereceğiz?</h2>
    {ig.error&&<div role="alert" className="st-alert">{ig.error} Instagram verileri gösterilemiyor. <button className="btn sm" onClick={()=>void ig.view('')}>Listeyi yenile</button></div>}
    {ig.unavailable&&<p role="alert">{ig.unavailable} Yeni üretim ve kullanım kapalı. Mevcut eski öneriler ve takvim kendi bölümlerinde korunur.</p>}
    {ig.needsBrand&&can('content.approve')&&<div className="st-alert"><p>Marka çekim dili beyanını (v1) onaylayınca Instagram stüdyosu açılır. Onay 180 gün geçerlidir ve ticari bilgi izni vermez.</p>
      <button className="btn primary" disabled={ig.busy} onClick={()=>void ig.act('brand',{consent:true},'Marka beyanı onaylandı.')}>Marka beyanını onayla ve stüdyoyu aç</button></div>}
    {!data&&!ig.unavailable&&!ig.error&&<p role="status">Çekim kayıtları yükleniyor…</p>}
    {data&&<>
      {can('content.approve')&&<details><summary>Eski üretimler ve açık incelemeler</summary>
        <form onSubmit={e=>{e.preventDefault();void ig.view(String(new FormData(e.currentTarget).get('run')).trim());}}>
          <label>Üretim kimliği<input name="run" required pattern="[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}"/></label><button disabled={ig.busy}>Aç</button></form>
        {data.recovery.map((x:any)=><button className="btn sm" disabled={ig.busy} key={x.id} onClick={()=>void ig.view(x.id)}>{x.id} · Deneme {x.ig_attempt}</button>)}
      </details>}
      {data.pending&&<div className="st-alert" role="alert">Sağlayıcı çağrısı açık veya sonucu belirsiz. Otomatik tekrar kapalı. Bir ücret oluşmuş olabilir. Tek ücret garantisi yok.
        <p>Üretim {data.pending.run_id} · Deneme {data.pending.attempt} · {tr(data.pending.started_at)}</p>
        {data.trusted&&!ig.running&&can('content.approve')&&<button disabled={ig.busy||!!ig.error} className="btn" onClick={()=>{
          void ig.act(data.pending.run_id+'/reconcile',{attempt:data.pending.attempt},'Bağımsız kayıt kontrol edildi. Yeni istek yapılmadı.');
        }}>Çağrı durumunu denetle</button>}
        {data.trusted&&!ig.running&&can('content.approve')&&<button disabled={ig.busy||!!ig.error} className="btn" onClick={()=>{
          if(window.confirm('İş sonlandıysa ve bu denemeden yanıt alınmadıysa çağrıyı kapatabilirsiniz. Ücret oluşup oluşmadığını sağlayıcı panelinden ayrıca kontrol edin. Kapatılsın mı?'))
            void ig.act(data.pending.run_id+'/reconcile',{attempt:data.pending.attempt,ownerClear:true},'Çağrı sahip onayıyla kapatıldı. Yeni istek yapılmadı.');
        }}>Sahip onayıyla kapat</button>}
      </div>}
      <div className="ig-summary"><b>{data.summary.drafts} taslak</b><span>{data.calendar.length} ileri çekim</span><span>{data.summary.waiting} ölçüm bekliyor</span><span>{data.summary.pending} ham 168 saat kaydı karar bekliyor</span></div>
      <p className="faint">Bu değerlendirme, içerikleri tutarlı biçimde karşılaştırmaya yardımcı olan RGNfix çalışma modelidir. Instagram’ın sıralama formülü değildir ve izlenme garantisi vermez.</p>
      <details><summary>Marka hafızası {data.brand.version} · {data.brand.source.date} · Puan {data.rubric.version}</summary>
        <p>{data.brand.source.document} · {data.brand.source.section} · {data.brand.verification.status}. Ticari bilgiler · {data.brand.commercial}</p>
        <ul>{data.brand.rules.map((r:string)=><li key={r}>{r}</li>)}</ul>
        <p>Gösterim, izleme ve fayda önceliklidir. Satış ikincil bağlamdır.</p>
        <p>Fikir puanı, sahne süreleri ve konuşma hızı taslak varsayımlarıdır. Eski ölçümler otomatik kanıt sayılmaz. Yalnız plan oluşturulur.</p>
        <a href="#/karne">Mevcut hesap karnesine git</a>
      </details>
      <details><summary>Son 7 ve 30 gün · Instagram izleme gözlemleri</summary>
        <p>Pencere, verinin ait olduğu ana göre hesaplanır. Yalnız elle girilen kayıtlar. Aynı biçim, süre, dağıtım, tanım sürümü ve yayın yaşı birlikte özetlenir. Medyan tek başına başarı göstermez.</p>
        {!data.windows.length&&<p>Bu dönemde karşılaştırmaya uygun güncel ölçüm yok. Yayın sonrasında planı açıp Insights ölçümünü ekle.</p>}
        {data.windows.map((w:any,n:number)=><p key={n}>{w.days} gün · {w.format} · {val(w.duration)} sn · {w.age_hours} sa · {dict(dist,w.distribution)} · {w.version}<br/>
          <small>{w.samples} gözlem · Görüntüleme medyanı {val(w.views)} · Ortalama izleme medyanı {val(w.watch)} sn ({w.measured} ölçüm)</small></p>)}
      </details>
      {data.trusted&&(can('content.write')?<BriefForm ig={ig}/>:<small>Bu rol fikir oluşturamaz.</small>)}
      <Runs ig={ig} edit={can('content.write')}/>
      {card&&<>
        <div className="ppg-rail">{data.cards.map((c:any,i:number)=><button key={c.id} aria-pressed={card.id===c.id} onClick={()=>ig.select(c.id)}>
          {!c.plan?<b>Fikir {i+1} · {c.broken?'Kullanım kapalı':'Yetkili incelemesi'}</b>:<><small>Fikir {i+1} · {c.plan.status} · {c.plan.creative.difficulty}</small>
          <b>{c.plan.creative.topic}</b><span>{c.plan.creative.promise}</span>
          <small>{c.status.ready?c.plan.grade.displayed+'/100':c.status.status} · {c.plan.grade.version}</small></>}
        </button>)}</div>
        {card.broken?<div role="alert">Kayıt eksik, eski veya doğrulanamıyor. Diğer kartlar korunuyor.
          {card.preview&&<ScorePreview draft={card.preview}/>} 
          {card.at&&card.preview&&<Reopen card={card} ig={ig}/>}
          {card.repair&&can('content.approve')&&<Repair key={card.revision} card={card} ig={ig}/>}</div>:
          card.restricted?<div>Yalnız insan incelemesi tamamlanmış planın kullanımına izin verilir.
            <Copy card={card} ig={ig}/>{card.at&&<Measures key={card.id} card={card} ig={ig}/>}</div>:
          <Plan key={card.id+card.revision+card.at+card.identity} card={card} ig={ig}/>}
      </>}
    </>}
  </section>;
}

export function InstagramDates({ig}:{ig:State}){
  return <div className="ig-method ig-dates">
    <h4>Instagram çekimleri · İstanbul saati</h4>
    <small>Yalnız çekim planı. Otomatik gönderim yok.</small>
    {ig.error?<p>Çekim listesi güncel olmayabilir.</p>:ig.unavailable?<p>{ig.unavailable}</p>:!ig.data?<p>Yükleniyor…</p>:!ig.data.calendar.length?<p>Gelecek çekim yok. Bir fikrin kontrol listesini tamamlayarak saat seç.</p>:
      ig.data.calendar.map((i:any)=><div className="ig-tools" key={i.id}>
        <b>{tr(i.ig_meeting)}</b><span>{i.format} · İnceleme kaydı</span>
        <button className="btn sm" onClick={async()=>{await ig.view(i.run_id,i.id);document.getElementById('ig-method')?.scrollIntoView();}}>Planı aç</button>
      </div>)}
  </div>;
}

type Props={card:any;ig:State};
function Copy({card,ig}:Props){
  const [message,setMessage]=useState('');
  if(!card.at||!card.identity)return <p>Kopyalama kapalı. Kullanım için güncel insan onayı gerekir.</p>;
  async function copy(){
    setMessage('');
    try{
      const result=await api(root+'/'+card.id+'/copy'+ig.scope,{body:{
        revision:card.revision,identity:card.identity,choice:card.choice}});
      if(!result.text)throw Error('Kullanım kapalı.');
      await navigator.clipboard.writeText(result.text);
      setMessage('Onaylı çekim notu kopyalandı.');
    }catch{void ig.reload();setMessage('Kopyalanamadı. Planı, kaynak geçerliliğini ve pano iznini kontrol et.');}
  }
  return <p><button className="btn sm" disabled={ig.busy||!!ig.error} onClick={copy}>Onayı kontrol et ve {'AB'[card.choice]} planını kopyala</button> <small role="status">{message}</small></p>;
}

function Reopen({card,ig}:Props){
  const {can}=useApp();
  const policy=ig.data.policies.find((p:any)=>p.id===card.source?.id);
  if(!can('content.approve'))return null;
  if(card.source&&!policy)return <p>Geçerli kaynak bulunamadı. Onay kapalı.</p>;
  return <button className="btn sm" disabled={ig.busy||!!ig.error} onClick={()=>{
    if(confirm('Mevcut onay geçmişte korunur. Yeniden inceleyene kadar kullanım kapanır. Çekim saati, karar ve ölçümler korunur.'))
      void ig.act(card.id+'/reopen',{revision:card.revision,identity:card.identity??null,version:policy?.version??null},'Yeniden inceleme açıldı.');
  }}>Yeniden insan incelemesine al {policy?'· '+policy.title+' v'+policy.version:''}</button>;
}

function ScorePreview({draft:d}:{draft:any}){
  return <section>
    <h4>Puan incelemesi · kullanım kapalı</h4>
    <b>{d.topic}</b><p>{d.problem} · {d.promise} · {d.benefit}</p>
    <p>{d.cover} · {d.box} · {d.motion}</p>
    <p>{d.materials.join(', ')} · {d.difficulty}</p>
    {d.hooks.map((h:any,i:number)=><p key={i}>{'AB'[i]} · {h.text}</p>)}
    {[d.setup,d.proof,d.end].map((v:any,i:number)=><p key={i}>{v.seconds} sn · {v.shot} · {v.camera} · {v.edit}<br/>
      “{v.say}” · {v.screen} · {v.focus}</p>)}
    <p>{d.caption} · {d.cta}</p>
    <small>{d.hypothesis} · {d.why} · {d.difference} · {d.risk}</small>
  </section>;
}

function Repair({card,ig}:Props){
  const rubric=ig.data.rubric;
  function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const parts=rubric.dimensions.map((_:string,i:number)=>Number(f.get('p'+i)));
    void ig.act(card.id+'/score',{revision:card.revision,parts,reason:f.get('reason')},'Puan kaydedildi. Önceki puan korundu.');
  }
  return <form onSubmit={submit}><fieldset className="ig-form" disabled={ig.busy||!!ig.error}>
    <legend>Alt puanları insan incelemesiyle düzelt · {rubric.version}</legend>
    <div className="ig-fields">{rubric.dimensions.map((k:string,i:number)=>
      <label key={k}>{k} / {rubric.max[i]}<input type="number" min={0} max={rubric.max[i]} step={1} required
        name={'p'+i} defaultValue={card.plan?.grade?.version===rubric.version?card.plan.grade.parts[i]:undefined}/></label>)}</div>
    <label>Gerekçe · özel bilgi yazma<input name="reason" required minLength={5} maxLength={180}/></label>
    <button className="btn">İncelediğim puanları topla ve kaydet</button>
  </fieldset></form>;
}

function Grade({card,ig}:Props){
  const {can}=useApp();
  const {grade:g}=card.plan;
  const s=card.status;
  return <details open={!s.ready||undefined}>
    <summary>{g.model} · {g.version} · {s.status}</summary>
    <div className="ig-fields">{g.dimensions.map((name:string,i:number)=><div className="ig-score" key={i}>{name} <b>{g.parts[i]} / {g.max[i]}</b></div>)}</div>
    <p>Kart {g.displayed} · Alt puan toplamı {s.sum} · Kart farkı {s.diff} · Veritabanı {val(s.stored)} · Kayıt farkı {s.stored==null?'—':s.stored-s.sum}. Alt puanlar doğrudan toplanır.</p>
    {!!s.invalid.length&&<p role="alert">Sınır veya sürüm hatası · {s.invalid.join(', ')}.</p>}
    {!s.ready&&!card.at&&can('content.approve')&&<Repair card={card} ig={ig}/>}
    {g.manual&&<small>İlk toplam {typeof card.plan.initialGrade?.total==='number'?card.plan.initialGrade.total:'okunamadı'} · {g.reason} · {tr(g.updated)}</small>}
  </details>;
}
function Plan({card,ig}:Props){
  const {can}=useApp();
  const [selected,pick]=useState<0|1>(0);
  const choice=card.at?card.choice:selected;
  const [seen,visit]=useState([false,false]);
  const [answers,answer]=useState<string[]>(()=>card.units.map(()=>''));
  const [bothRead,confirmRead]=useState(false);
  const [checks,setChecks]=useState(CHECKS.map(()=>false));
  const [local,setLocal]=useState('');
  const p=card.plan,d=p.creative,board=card.boards?.[choice];
  const blocked=ig.busy||!!ig.error;
  const confirmed=checks.every(Boolean)&&bothRead&&seen.every(Boolean)&&answers.every(Boolean);
  return <article>
    <p role="status"><b>İnceleme önizlemesi.</b> Kullanımdan önce iki açılışı ve bütün metinleri denetle. Filtre bir iddiayı kaçırabilir. Onay kapsamı dışındaki metni kullanma.</p>
    <div className="ppg-slate">
      <small>{board?.format} · {board?.carousel?'6 kart':board?.seconds+' sn tahmini'} · {p.status}</small>
      <h3>{d.topic}</h3><p>{d.problem} · {d.benefit}</p>
      <span className="ppg-cover">{d.cover}</span>
    </div>
    <div className="ig-fields ig-why">
      <div><b>Hipotez</b><p>{d.hypothesis}</p><small>{d.why}</small></div>
      <div><b>Çekim ihtiyacı</b><p>{d.materials.join(', ')}</p><small>Fark · {d.difference}</small></div>
      <div><b>Marka kontrolü</b><p>{d.risk}</p><small>{p.verification} · {p.source.type} · {p.brand.version}</small></div>
    </div>
    <details><summary>Kaynak ve üretim yöntemi</summary>
      <p>{p.intent} {p.direction}</p>
      <small>{p.generation.method} · {tr(p.generation.createdAt)} · Benzerlik için {p.context.olderTitlesChecked} eski başlık ve {p.context.priorIdeasChecked} yeni fikir tarandı. {p.context.editorDecisions} editoryal karar bağlama girdi.</small>
      <p>{p.brand.source.document} · {p.brand.source.section} · {p.brand.source.date} · {p.brand.verification.status}</p>
      {p.policy&&<p>{p.policy.source.title} · v{p.policy.source.version} · {tr(p.policy.source.updated_at)} · {p.policy.verification.status}</p>}
    </details>
    <Grade card={card} ig={ig}/>
    {!card.available&&<p role="alert">Kaynak sürümü güncel listede yok. Geçerli sürümle yeniden inceleme gerekiyor.</p>}
    {(card.at||!card.available)&&<Reopen card={card} ig={ig}/>}
    {!card.current&&<p role="alert">Eski kural sürümü. Kayıtlı plan korunuyor, yeniden onay kapalı.</p>}
    {!board?<p role="alert">Bu plan güncel kuralla açılamadı. Kaydı koruduk. Onaylamadan önce kaynak sürümünü incele.</p>:<>
      <h4>Kanca A/B · {p.variable}</h4>
      <p className="faint">Ortak kalanlar · {p.fixed.join(', ')}. Yalnız ilk söz değişir. İlk sözün altyazısı da değiştiği için izleyici etkisini yalnız sese bağlayamayız. İki açılışın ikisini de seçip incele. Vaat aynı kalmalı.</p>
      <div className="ppg-options ig-pair">{d.hooks.map((h:any,i:number)=>
        <button key={i} aria-pressed={choice===i} disabled={blocked||!!card.at} onClick={()=>{pick(i as 0|1);visit(seen.map((v,n)=>v||n===i));setChecks(CHECKS.map(()=>false));confirmRead(false);}}>
          <small>{'AB'[i]} · {h.type}</small><b>{h.text}</b>
        </button>)}</div>
      <h4>{board.carousel?'Kaydırmalı gönderi · kart ve seslendirme notu':'Dikey çekim · konuşma ve kurgu'}</h4>
      <small>{board.carousel?'Kart süreleri okuma taslağıdır. ':''}Ferhat tek konuşmacı. İlk kelimeden itibaren altyazı, vurgular #F5B800. İlk ekran için 4–7 kelime denenebilir.</small>
      {board.scenes.map((s:any,i:number)=><div className="ppg-shot" key={s.start}>
        <strong>{board.carousel?'Kart '+(i+1):s.start+'–'+s.end+' sn'}</strong>
        <div><small>{s.purpose} · {s.camera} · {s.edit}</small>{s.shot}
          <b className="ig-spoken">{s.subtitles.map((t:any,k:number)=><React.Fragment key={k}>{t.gold?<mark>{t.word}</mark>:t.word}{' '}</React.Fragment>)}</b>
          {s.screen&&<small>Ekran · {s.screen}</small>}
        </div>
      </div>)}
      <details><summary>Kapak, açıklama ve çağrı</summary>
        <b>{d.cover}</b><p>{d.caption}</p><small>Tek çağrı çekimde · {board.scenes[4].say}</small>
      </details>
      <Copy card={card} ig={ig}/>
      {card.at?<div className="ig-tools"><b>Çekim · {tr(card.at)} · {'AB'[card.choice]}</b>
        {can('content.approve')&&!card.badMetrics&&!card.metrics.length&&!card.decision&&<button className="btn sm" disabled={blocked} onClick={()=>void ig.act(card.id+'/cancel',{revision:card.revision,at:card.at},'Fikir korundu, çekim saati kaldırıldı.')}>Taslağa dön</button>}</div>:
        can('content.approve')?<fieldset className="ig-form" disabled={blocked}>
          <legend>İnsan incelemesi · seçili açılış {'AB'[choice]}</legend>
          <p>Her ifadeyi bağlamıyla incele. Ticari veya teknik iddia varsa ilgili doğrulanmış bölümü seç. Kanıt yoksa alanı boş bırak ve kullanma. Filtre uyarısı olan ifade kanıtsız geçemez.</p>
          {card.units.map((u:any,n:number)=><label key={n}>{u.text}
            <select value={answers[n]} onChange={e=>{answer(answers.map((v,i)=>i===n?e.target.value:v));confirmRead(false);}}>
              <option value="">İncelenmedi / kanıt yetersiz</option>
              {!u.flagged&&<option value="none">İnceledim, ticari veya teknik iddia yok</option>}
              {u.options.map((o:any)=><option key={o.id} value={o.id}>{o.section} · v{o.version} · {tr(o.until)} tarihine kadar</option>)}
            </select>{u.flagged&&!u.options.length&&<small>Doğrulanmış bölüm bulunamadı. Kullanım kapalı.</small>}</label>)}
          <label className="ig-check"><input type="checkbox" checked={bothRead} disabled={!seen.every(Boolean)||!answers.every(Boolean)}
            onChange={e=>confirmRead(e.target.checked)}/>A ve B'yi, sahneleri, açıklamayı ve tüm iddiaları kaynaklarıyla inceledim. Yalnız {'AB'[choice]} seçeneğini onaylıyorum.</label>
          {CHECKS.map((s,i)=><label className="ig-check" key={s}><input type="checkbox" checked={checks[i]}
            onChange={e=>setChecks(checks.map((v,n)=>i===n?e.target.checked:v))}/>{s}</label>)}
          <div className="ig-tools">
            {card.renewAt?<p>Korunan çekim saati · {tr(card.renewAt)}</p>:<label>İstanbul saati<input type="datetime-local" value={local} onChange={e=>setLocal(e.target.value)}/></label>}
            <button className="btn primary" disabled={(!card.renewAt&&!local)||!confirmed||!card.status.ready||!card.current||!card.available}
              onClick={()=>void ig.act(card.id+'/schedule',{choice,local:card.renewAt?undefined:local,checks,revision:card.revision,answers,bothRead},'İnceleme ve çekim saati kaydedildi.')}>{card.renewAt?'Yeniden onayla':'Çekimi planla'} · {'AB'[choice]}</button>
          </div>
        </fieldset>:<p>Çekim saati için içerik onayı yetkisi gerekir.</p>}
    </>}
    {card.at&&<Measures card={card} ig={ig}/>}
  </article>;
}

const dist={organic:'Organik',paid:'Ücretli',unknown:'Dağıtım bilinmiyor'};
const fields={views:'Görüntüleme',reach:'Erişim',nonFollowerReach:'Takipçi olmayan erişim',shares:'Paylaşım',saved:'Kaydetme',duration:'Video süresi (sn)',watchSeconds:'Tekrarlar dahil toplam izleme (sn)',initialViews:'İlk görüntüleme sayısı'};
const val=(x:unknown)=>x==null?'—':String(x);
function Measures({card,ig}:Props){
  const {can}=useApp();
  const [decision,setDecision]=useState(card.decision??DECISIONS[5]);
  const [error,setError]=useState('');
  const format=card.plan?.format??card.format;
  const disabled=ig.busy||!!ig.error||!card.identity;
  const proof={revision:card.revision,identity:card.identity,choice:card.choice};
  const arm='AB'[card.choice];
  const linked=card.metrics.find((x:any)=>x.m.arm===arm&&x.media);
  async function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();setError('');
    const form=e.currentTarget;
    const f=new FormData(form);
    const at=(k:string)=>new Date(String(f.get(k))+'+03:00').toISOString();
    const metrics=Object.fromEntries(Object.keys(fields).map(k=>[k,f.get(k)?Number(f.get(k)):null]));
    if(!Object.keys(metrics).some(k=>k!=='duration'&&metrics[k]!=null)){setError('En az bir ölçüm gir.');return;}
    const ok=await ig.act(card.id+'/measure',{...proof,media:f.get('media'),metrics:{...metrics,arm,age:Number(f.get('age')),distribution:f.get('distribution'),
      published:at('published'),dataAt:at('dataAt'),measured:at('measured'),sameBody:f.has('sameBody'),attested:f.has('attested')}},'Ölçüm kaydedildi.');
    if(ok)form.reset();
  }
  return <section>
    <h4>Ölçüm ve öğrenim · 24 saat, 72 saat, 7 gün</h4>
    <p>Yalnız gerçek yayından sonra gir. Her kol ve zaman için tek kayıt tutulur. Eksik değerleri boş bırak. Zaman ve destek farkları sonucu etkileyebilir. Küçük örneklemde kazanan belirlenmez.</p>
    <details><summary>Ölçüm sözlüğü · {DEFINITIONS.version}</summary>
      <p>{DEFINITIONS.views} {DEFINITIONS.reach} {DEFINITIONS.avgSeconds}</p>
      <small>{DEFINITIONS.document} · {DEFINITIONS.documentDate}. Meta referansı {DEFINITIONS.source} · Kaynak tarihi bilinmiyor. {DEFINITIONS.access}</small>
    </details>
    {!!card.badMetrics&&<p role="alert">{card.badMetrics} ölçüm doğrulanamadı. Kayıtlar korundu ve karşılaştırmadan çıkarıldı.</p>}
    {!card.metrics.length&&<p>Henüz ölçüm girilmedi. Yayın saatinden itibaren ilk pencere 24. saattir.</p>}
    {Object.entries(dist).map(([type,title])=>{
      const rows=card.metrics.filter((x:any)=>x.m.distribution===type);
      return rows.length?<div key={type}><h4>{title} · Kullanıcı beyanı</h4>
        {rows.map(({m,media,definition,ratio,label,delta,origin,paired}:any)=><details key={m.arm+m.age}>
          <summary>{m.arm} · {m.age} sa · {origin==='current'?'Güncel onay':origin==='history'?'Önceki onay':'Bağı doğrulanmamış geçmiş'} · {paired?'A/B koşulları eşleşiyor':'A/B karşılaştırması kapalı'} · {label} · {val(m.views)} görüntüleme · {val(m.reach)} erişim</summary>
          {m.watchSeconds!==undefined&&format==='reels'&&<p>Toplam izleme {val(m.watchSeconds)} sn · İlk görüntüleme {val(m.initialViews)}. Payda sıfırsa veya bileşen eksikse ortalama hesaplanmaz.</p>}
          <p>Ortalama {val(m.avgSeconds)} sn · Süre {val(m.duration)} sn · İzleme/süre {ratio==null?'—':ratio.toFixed(2)} (tamamlanma oranı değildir) · Paylaşım {val(m.shares)} · Kayıt {val(m.saved)} · Takipçi dışı erişim {val(m.nonFollowerReach)}</p>
          {delta!=null&&<p>İlk 24 saate göre görüntüleme farkı {delta}</p>}
          <small>{media?'Medya '+media:'Eski gözlem · medya doğrulanmadı'} · {origin==='unverified'?'Kayıtlı yayın':'Doğrulanmış yayın'} {m.published} · Veri {tr(m.dataAt)} · Ölçüm {tr(m.measured)} · {definition.version} · {definition.documentDate??'Eski kayıt, kaynak tarihi doğrulanmadı'} · {definition.avgSeconds} · {definition.source}</small>
        </details>)}
      </div>:null;
    })}
    {format==='reels'&&can('content.approve')&&linked&&linked.origin!=='unverified'&&linked.m.duration==null&&<form onSubmit={e=>{
      e.preventDefault();
      const duration=Number(new FormData(e.currentTarget).get('seconds'));
      void ig.act(card.id+'/duration',{...proof,media:linked.media,duration},'Eksik süre eklendi. İlk gözlem korundu.');
    }}><label>{arm} · {linked.media} için eksik süre (sn)<input name="seconds" required type="number" step="any" min="0.01"/></label>
      <button disabled={disabled} className="btn sm">Süreyi tamamla</button></form>}
    {can('content.write')&&<details><summary>Insights ölçümü ekle</summary>
      <form onSubmit={save}><fieldset disabled={disabled} className="ig-form">
        <legend>İstanbul saati · kullanıcı beyanı</legend>
        <div className="ig-fields">
          <label>Onaylı kol {arm} · Instagram medya kimliği
            <input name="media" required pattern="[1-9][0-9]{0,39}" inputMode="numeric" defaultValue={linked?.media??''} readOnly={!!linked}/>
          </label><small>Yerel Instagram kaydı gerekli. Hikâye yerel kayıtlarda yoksa ölçüm eklenemez. Diğer kol için ayrı insan onayı ve farklı yayın gerekir.</small>
          <label>Yayın yaşı<select name="age"><option value="24">24 saat</option><option value="72">72 saat</option><option value="168">7 gün</option></select></label>
          <label>Dağıtım<select name="distribution" defaultValue="unknown">{options(dist)}</select></label>
          {Object.entries({published:'Yayın zamanı',dataAt:'Verinin ait olduğu an',measured:'Ölçüm anı'}).map(([k,v])=>
            <label key={k}>{v}<input name={k} type="datetime-local" step="0.001" required/></label>)}
          {Object.entries(fields).map(([k,v])=>(format!=='reels'&&['watchSeconds','initialViews','duration'].includes(k))||(format==='story'&&k==='saved')?null:
            <label key={k}>{v}<input name={k} min={k==='duration'?0.01:0} step={['watchSeconds','duration'].includes(k)?'any':1} type="number"/></label>)}
        </div>
        <small>Veri anı seçtiğin yayın yaşının ilk 60 dakikasına düşmeli. Bu bir çalışma varsayımıdır. İzleme/süre oranı tamamlanma oranı değildir.</small>
        <label className="ig-check"><input required name="sameBody" type="checkbox"/>Aynı gövdeyi, süreyi ve tek değişkeni kontrol ettim.</label>
        <label className="ig-check"><input required name="attested" type="checkbox"/>Veriyi ilgili Instagram içeriğinden ve tanımlardan kontrol ettim.</label>
        {error&&<p role="alert">{error}</p>}<button className="btn">Ölçümü kaydet</button>
      </fieldset></form>
    </details>}
    {!card.restricted&&<p>Son editoryal karar · {card.decision??'Bekliyor'}</p>}
    {can('content.approve')&&<div className="ig-tools"><label>Sonraki denemede<select value={decision} onChange={e=>setDecision(e.target.value)}>{DECISIONS.map(k=><option key={k}>{k}</option>)}</select></label>
      <button className="btn" disabled={disabled||decision===card.decision} onClick={()=>void ig.act(card.id+'/decision',{...proof,decision},'Karar öğrenim notu olarak saklandı.')}>Kararı kaydet</button>
      <small>Sonraki üretimlerde bağlam olarak kullanılır. Marka kuralı veya kesin sonuç sayılmaz.</small></div>}
  </section>;
}
