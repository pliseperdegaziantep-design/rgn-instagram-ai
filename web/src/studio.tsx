// İçerik stüdyosu (21.11.2026): önerilen videolar tablosu (kanıtlanmış / denenecek) + renkli takvim görünümü.
// Yorum yanıtları burada gösterilmez; öneriler kullanıcı seçip tarih verince takvime girer.
import React, { useMemo, useState } from 'react';
import { api, useApi, usePoll, go, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox, Status } from './ui';
import { InstagramMethod, InstagramDates, useInstagram } from './ig-studio';
import { PpgDirector } from './ppg-director';
import { HookLibrary, ScoreDot } from './hooklib';

const TZ = 'Europe/Istanbul';
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TZ });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
const hm = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const KIND: Record<string, [string, string]> = { kanitli: ['Kanıtlı', 'k'], deney: ['Deney', 'd'], sss: ['En çok sorulan', 's'] };
const TYPE_LABEL: Record<string, string> = { merak: 'Merak', sonuc: 'Sonuç', problem: 'Problem', beklenti_kirma: 'Ters köşe', hikaye_otorite: 'Hikâye', meydan_okuma: 'Meydan okuma', sayi: 'Sayı' };
function kindOf(title: string) {
  if (/^Deney/i.test(title)) return 'deney';
  if (/^En çok sorulan/i.test(title)) return 'sss';
  if (/^(Kanıtlı|Tutmuş|Referanslı)/i.test(title)) return 'kanitli';
  return 'diger';
}
const cleanTitle = (t: string) => t.replace(/^(Kanıtlı|Tutmuş|Referanslı|Deney|En çok sorulan)\s*·\s*(Hafta \d+\s*·\s*)?(\d+\s*·\s*)?/i, '');

function nextSlot(taken: Set<string>) {
  // Takvimde boş olan ilk gün, 19:00 (yarından başlayarak)
  for (let d = 1; d < 30; d++) {
    const t = new Date(Date.now() + d * 864e5);
    const k = t.toLocaleDateString('sv-SE', { timeZone: TZ });
    if (!taken.has(k)) return `${k}T19:00`;
  }
  return new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: TZ }) + 'T19:00';
}

export function ContentStudio() {
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const { can } = useApp();
  const { data: list, error, loading, reload } = useApi<any[]>(`/api/ws/content?studio=1`, []);
  const ideas = useApi<any>(`/api/ws/ideas`, []);
  const [open, setOpen] = useState<string | null>(null);
  const [when, setWhen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [filter, setFilter] = useState<'hepsi' | 'sss'>('hepsi');
  const [showHooks, setShowHooks] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const faq = useApi<any>(`/api/ws/ideas/faq`, []);
  const running = ideas.data?.run?.status === 'running';
  const faqRunning = faq.data?.run?.status === 'running';
  usePoll(() => ideas.reload(), running || faqRunning, 5000);
  usePoll(() => faq.reload(), faqRunning, 5000);

  const now = Date.now();
  const items = list ?? [];
  const upcoming = items.filter((c) => c.scheduled_at && new Date(c.scheduled_at).getTime() > now - 3600e3 && c.status !== 'published').sort((a, b) => (a.scheduled_at < b.scheduled_at ? -1 : 1));
  const old = items.filter((c) => !upcoming.includes(c));
  const taken = useMemo(() => new Set(upcoming.map((c) => dayKey(c.scheduled_at))), [list]);
  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const c of upcoming) {
      const k = dayKey(c.scheduled_at);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(c);
    }
    return [...m.entries()];
  }, [list]);
  const week = upcoming.filter((c) => new Date(c.scheduled_at).getTime() < now + 7 * 864e5).length;
  const needVideo = upcoming.filter((c) => !c.has_media).length;
  const pub30 = items.filter((c) => c.status === 'published' && now - new Date(c.updated_at).getTime() < 30 * 864e5).length;
  const ppg = ideas.data?.ppg === true;
  const ig = useInstagram(ppg);
  const pending = (ideas.data?.items ?? []).filter((i: any) => i.status === 'new');
  const plans = pending.filter((i: any) => i.source === 'ppg_v1');
  const allNew = pending.filter((i: any) => i.source !== 'ppg_v1');
  const sssCount = allNew.filter((i: any) => i.kind === 'sss').length;
  const newIdeas = filter === 'sss' ? allNew.filter((i: any) => i.kind === 'sss') : allNew;
  const doneIdeas = (ideas.data?.items ?? []).filter((i: any) => i.status === 'scheduled');

  async function generate() {
    setBusy('gen');
    try {
      await api('/api/ws/ideas/generate', { method: 'POST', body: { count: 10, ...(note.trim() ? { note: note.trim() } : {}) } });
      toast('Öneriler hazırlanıyor (süre değişebilir)');
      await ideas.reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  }
  async function schedule(i: any, opening?: number) {
    const local = when[i.id] || nextSlot(taken);
    setBusy(i.id);
    try {
      await api(`/api/ws/ideas/${i.id}/schedule`, { method: 'POST', body: { local, timezone: TZ, opening } });
      toast('Takvime alındı');
      await Promise.all([ideas.reload(), reload()]);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  }
  async function refreshFaq() {
    setBusy('faq');
    try {
      await api('/api/ws/ideas/faq/refresh', { method: 'POST', body: {} });
      toast('En çok sorulan sorular taranıyor');
      setFilter('sss');
      await faq.reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  }
  async function dismiss(i: any) {
    try { await api(`/api/ws/ideas/${i.id}/dismiss`, { method: 'POST', body: {} }); await ideas.reload(); } catch (e: any) { toast(e.message, 'err'); }
  }

  return (
    <div className="studio">
      <PageHead title="İçerik stüdyosu" desc={ppg && ig.data ? "Plise Perde Gaziantep · Fikirden çekim planına" : "Kanıtlanmış ve denenecek video önerileri, çekim takvimi ve paylaşım durumu tek yerde."}>
        {!ppg && !!ideas.data && can('content.write') && <button className="btn primary" disabled={busy === 'gen' || running} onClick={() => generate()}>{running ? 'Öneriler hazırlanıyor…' : '✦ Yeni öneri üret'}</button>}
      </PageHead>

      <div className="st-stats">
        <div className="st-stat c1"><b>{week}</b><span>Bu hafta planlı video</span></div>
        <div className="st-stat c2"><b>{needVideo}</b><span>Çekim / video bekleyen</span></div>
        <div className="st-stat c3"><b>{newIdeas.length + (ppg ? plans.length : 0)}</b><span>{ppg?'Bekleyen eski öneri':'Yeni öneri'}</span></div>
        <div className="st-stat c4"><b>{pub30}</b><span>Son 30 günde yayımlanan</span></div>
      </div>

      {ppg && <InstagramMethod ig={ig} />}
      {ppg && plans.length>0 && <PpgDirector plans={plans} edit={can('content.write')} approve={can('content.approve')}
        busy={busy}
        at={id => when[id] || nextSlot(taken)} setAt={(id,date) => setWhen(prev => ({ ...prev, [id]: date }))}
        schedule={schedule} dismiss={dismiss} />}
      {ideas.error && <div className="st-alert">Fikirler yüklenemedi. Hesap bağlantısını kontrol edin.</div>}
      <section className="card st-card">
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h2>{ppg ? 'Önceki fikirler ve sık sorulanlar' : 'Önerilen videolar'}</h2>
            {ppg ? <p className="faint">Eski puan sürümü legacy-unknown. Önceki etiketler güncel doğrulama sayılmaz.</p> : <p className="faint">Hesabının gerçek izlenme verisine ve marka hafızasına göre. <span className="st-pill k">Kanıtlı</span> tutmuş bir videonun geliştirilmiş tekrarı, <span className="st-pill d">Deney</span> tek bir şeyin test edildiği yeni deneme, <span className="st-pill s">En çok sorulan</span> müşterilerin en sık sorduğu sorunun videoyla cevabı.</p>}
            <div className="hk-chips" style={{ marginTop: 6 }}>
              <button className={`hk-chip ${filter === 'hepsi' ? 'on' : ''}`} onClick={() => setFilter('hepsi')}>Tümü ({allNew.length})</button>
              <button className={`hk-chip ${filter === 'sss' ? 'on' : ''}`} onClick={() => setFilter('sss')}>En çok sorulan ({sssCount})</button>
            </div>
          </div>
          {can('content.write') && (
            <div className="row" style={{ gap: 6 }}>
              {!ppg && <input className="input" style={{ minWidth: 220 }} placeholder="İsteğe bağlı not (ör. kış, kiracı, Honeycomp)" value={note} onChange={(e) => setNote(e.target.value)} />}
              <button className="btn sm" disabled={busy === 'faq' || faqRunning} onClick={refreshFaq} title="Son 30/90 günde en çok sorulan sorulardan (fiyat soruları hariç) öneri üretir. Haftada bir kendiliğinden yenilenir.">{faqRunning ? 'Sorular taranıyor…' : '↻ En çok sorulan · Yenile'}</button>
            </div>
          )}
        </div>
        {ideas.data?.run?.status === 'failed' && <div className="st-alert">Son öneri üretimi başarısız oldu: {ideas.data.run.error}</div>}
      {ideas.data?.run?.status === `done` && ideas.data?.run?.error && <div className={`st-alert`}>Son üretim kısmen tamamlandı; bazı öneriler eksik olabilir.</div>}

        {running && <div className="st-alert info">Öneriler hazırlanıyor… Reels verisi ve marka hafızası okunuyor, süre değişebilir.</div>}
        {faqRunning && <div className="st-alert info">En çok sorulan sorular kümeleniyor ve öneri kartları hazırlanıyor…</div>}
        {faq.data?.run?.status === 'failed' && <div className="st-alert">En çok sorulan taraması başarısız oldu: {faq.data.run.error}</div>}
        {ideas.loading && !ideas.data ? <Loading rows={3} /> : !newIdeas.length ? (
          <div className="st-empty">{filter === 'sss' ? <>“En çok sorulan” öneri yok. <b>↻ En çok sorulan · Yenile</b>'ye basın; en az iki kez sorulmuş sorular kart olur.</> : ppg ? 'Bekleyen eski öneri yok.' : <>Bekleyen öneri yok. <b>✦ Yeni öneri üret</b>'e basın; 10 video önerisi tablo olarak gelir.</>}</div>
        ) : (
          <div className="st-table-wrap">
            <table className="t st-table">
              <thead><tr><th>Tür</th><th>Puan</th><th>Konu ve kanca</th><th>Kanıt / test</th><th>Format</th><th style={{ minWidth: 230 }}>Takvime al</th></tr></thead>
              <tbody>
                {newIdeas.map((i: any) => (
                  <React.Fragment key={i.id}>
                    <tr className={`st-row ${i.kind}`}>
                      <td><span className={`st-pill ${(KIND[i.kind] ?? KIND.kanitli)[1]}`}>{(KIND[i.kind] ?? KIND.kanitli)[0]}</span></td>
                      <td><span className="st-score" style={{ ['--p' as any]: `${i.score ?? 50}%` }}>{i.score ?? '–'}</span></td>
                      <td>
                        <div className="st-topic">{i.topic}</div>{ppg && <small className="faint">{i.score_version} · Önceki kayıt</small>}
                        {i.kind === 'sss' && i.faq?.question && <div className="st-faq-q">Soru: “{i.faq.question}”</div>}
                        <div className="faint">“{i.hook_a}”{Array.isArray(i.hooks) && i.hooks[0] ? <> <ScoreDot v={i.hooks[0].score} /></> : null}</div>
                        <button className="btn ghost sm" style={{ paddingLeft: 0 }} onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Detayı gizle ▲' : 'Senaryoyu gör ▼'}</button>
                      </td>
                      <td className="st-ev">{i.kind === 'deney' && i.test_variable ? <><b>Test:</b> {i.test_variable}<br /></> : null}{i.evidence}</td>
                      <td className="faint">{i.format}{i.duration_s ? ` · ~${i.duration_s} sn` : ''}</td>
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <input type="datetime-local" className="input" style={{ width: 175 }} value={when[i.id] ?? nextSlot(taken)} onChange={(e) => setWhen({ ...when, [i.id]: e.target.value })} />
                          <button className="btn primary sm" disabled={busy === i.id || !can('content.approve')} onClick={() => schedule(i)}>Takvime al</button>
                          <button className="btn ghost sm" onClick={() => dismiss(i)} title="Bu öneriyi gizle">Geç</button>
                        </div>
                      </td>
                    </tr>
                    {open === i.id && (
                      <tr className="st-detail"><td colSpan={6}>
                        <div className="st-grid">
                          {Array.isArray(i.hooks) && i.hooks.length ? (
                            <div className="wide"><h4>3 alternatif kanca (5×20 puan)</h4>
                              {i.hooks.map((h: any, n: number) => (
                                <div key={n} className="st-hook"><ScoreDot v={h.score} /><span className="st-hook-t">{TYPE_LABEL[h.type] ?? h.type}</span><span>{h.text}</span>{h.rewritten && <span className="faint" title="İlk yazılan kanca 60 altıydı">· yeniden yazıldı</span>}
                                  {h.parts && <span className="faint st-hook-p">netlik {h.parts.netlik} · duygu {h.parts.duygu} · kırılma {h.parts.kirilma} · önem {h.parts.onem} · vaat {h.parts.vaat}</span>}
                                </div>
                              ))}
                            </div>
                          ) : <div><h4>Kanca</h4><p><b>A:</b> {i.hook_a}</p><p><b>B:</b> {i.hook_b}</p></div>}
                          {i.dopamin && (
                            <div className="wide"><h4>Dopamin döngüsü</h4>
                              <ol className="st-dop"><li><b>Risk:</b> {i.dopamin.risk}</li><li><b>Büyük soru:</b> {i.dopamin.soru}</li><li><b>Ters köşe:</b> {i.dopamin.ters_kose}</li><li><b>Yeni kanca:</b> {i.dopamin.yeni_kanca}</li></ol>
                            </div>
                          )}
                          {i.kind === 'sss' && i.faq && (
                            <div className="wide"><h4>Müşteri sorusu</h4><p>“{i.faq.question}” — son 30 günde <b>{i.faq.count30}</b>, son 90 günde <b>{i.faq.count90}</b> kez soruldu.</p>{i.faq.samples?.length > 1 && <p className="faint">Benzer sorular: {i.faq.samples.slice(1).map((x: string) => `“${x}”`).join(' · ')}</p>}</div>
                          )}
                          <div><h4>Sarı kutu</h4><p><span className="st-box">{i.box_a}</span></p><p><span className="st-box">{i.box_b}</span></p></div>
                          <div className="wide"><h4>Konuşma / akış</h4><p style={{ whiteSpace: 'pre-wrap' }}>{i.flow}</p></div>
                          <div><h4>Neden tutar</h4><p>{i.why}</p>{i.question && <p><b>Yorum sorusu:</b> {i.question}</p>}</div>
                          <div className="wide"><h4>Paylaşım açıklaması</h4><p style={{ whiteSpace: 'pre-wrap' }} className="faint">{i.caption}</p></div>
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {doneIdeas.length > 0 && <p className="faint" style={{ marginTop: 8 }}>Son 14 günde takvime alınan öneri: {doneIdeas.length}</p>}
        <button className="btn ghost sm" style={{ paddingLeft: 0, marginTop: 6 }} onClick={() => setShowFaq(!showFaq)}>{showFaq ? '▲' : '▼'} En çok sorulan sorular ({faq.data?.clusters?.length ?? 0})</button>
        {showFaq && (
          !faq.data?.clusters?.length ? <div className="st-empty">Son 90 günde en az iki kez sorulmuş soru yok. Yorum, WhatsApp, DM ve site sohbeti soruları geldikçe burada toplanır (fiyat soruları alınmaz).</div> : (
            <div className="st-table-wrap">
              <table className="t st-table">
                <thead><tr><th>Soru</th><th>Son 30 gün</th><th>Son 90 gün</th><th>Kanallar</th></tr></thead>
                <tbody>
                  {faq.data.clusters.map((c: any) => (
                    <tr key={c.key}><td>{c.question}</td><td><b>{c.count30}</b></td><td>{c.count90}</td><td className="faint">{Object.entries(c.channel_labels ?? {}).map(([k, n]) => `${k} ${n}`).join(' · ')}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="faint" style={{ marginTop: 6 }}>Sıralama son {faq.data.window} güne göre. Fiyat sorusu olduğu için alınmayan: {faq.data.skippedPrice}.</p>
            </div>
          )
        )}
      </section>

      <section className="card st-card">
        <button className="btn ghost" style={{ paddingLeft: 0 }} onClick={() => setShowHooks(!showHooks)}>{showHooks ? '▲' : '▼'} Kanca Kütüphanesi</button>
        {showHooks && <HookLibrary />}
      </section>

      <section className="card st-card">
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0 }}>İçerik takvimi</h2>
          <button className="btn sm primary" onClick={() => setAdding(!adding)}>{adding ? 'Vazgeç' : '＋ Takvime ekle'}</button>
        </div>
        {ppg && <InstagramDates ig={ig} />}
        {ppg && <h4>Mevcut çok platformlu video planları</h4>}
        <p className="faint">Videoyu karta yükleyin: planlanan saatte <b>TikTok, YouTube ve Threads</b>'e RGN AI gönderir; <b>Instagram'ı siz paylaşırsınız</b> (saati gelince bildirim ve açıklama metni gelir, Facebook'a Instagram kendisi aktarır). Günde en fazla 1 video. Her videonun ilk karesi <b>ürün hareketi</b> olsun; sonuçlar <a href="#/karne">Karne</a> sayfasında.</p>
        {adding && <AddForm taken={taken} done={() => { setAdding(false); reload(); }} />}
        {loading && !list ? <Loading rows={4} /> : error ? <ErrorBox error={error} retry={reload} /> : !groups.length ? (
          <div className="st-empty">Takvimde ileri tarihli video yok. Yukarıdaki önerilerden seçip takvime alın.</div>
        ) : (
          <div className="st-days">
            {groups.map(([k, cs]) => (
              <div key={k} className="st-day">
                <div className="st-dayhead">{dayLabel(cs[0].scheduled_at)}</div>
                {cs.map((c) => <CalItem key={c.id} c={c} onChange={reload} />)}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card st-card">
        <button className="btn ghost" style={{ paddingLeft: 0 }} onClick={() => setShowOld(!showOld)}>{showOld ? '▲' : '▼'} Geçmiş ve taslak içerikler ({old.length})</button>
        {showOld && (
          <table className="t responsive" style={{ marginTop: 8 }}>
            <thead><tr><th>Başlık</th><th>Durum</th><th>Tarih</th></tr></thead>
            <tbody>
              {old.map((c) => (
                <tr key={c.id} className="click" onClick={() => go(`/icerik/${c.id}`)}>
                  <td>{c.title}</td><td><Status s={c.status} /></td><td className="faint">{fmtDate(c.scheduled_at ?? c.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

const toLocal = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  const z = new Date(d.toLocaleString('en-US', { timeZone: TZ }));
  return `${z.getFullYear()}-${p(z.getMonth() + 1)}-${p(z.getDate())}T${p(z.getHours())}:${p(z.getMinutes())}`;
};

// Takvim kartı: paylaşım günü/saati düzenlenir, video doğrudan buradan yüklenir
function CalItem({ c, onChange }: { c: any; onChange: () => void }) {
  const toast = useToast();
  const kd = kindOf(c.title);
  const [t, setT] = useState(toLocal(c.scheduled_at));
  const [busy, setBusy] = useState<'' | 'time' | 'video' | 'b' | 'rm'>('');
  const changed = t !== toLocal(c.scheduled_at);
  const b = c.b;
  const [seoOpen, setSeoOpen] = useState(false);
  async function remove() {
    if (!confirm(`"${cleanTitle(c.title)}" takvimden çıkarılsın mı? Sıradaki paylaşımı iptal edilir; içerik silinmez, taslaklara geçer.`)) return;
    setBusy('rm');
    try { await api(`/api/ws/content/${c.id}/unschedule`, { body: {} }); toast('Takvimden çıkarıldı (taslaklarda duruyor)'); onChange(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function uploadB(f: File | undefined) {
    if (!f) return;
    if (changed) await saveTime();
    setBusy('b');
    const fd = new FormData();
    fd.append('file', f);
    try {
      const r = await api(`/api/ws/content/${c.id}/video?slot=b`, { form: fd });
      toast('B videosu yedeğe alındı; A tutmazsa deneme olarak paylaşılacak');
      onChange();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function saveTime() {
    setBusy('time');
    try { await api(`/api/ws/content/${c.id}/schedule`, { method: 'POST', body: { local: t, timezone: TZ } }); toast('Paylaşım saati güncellendi'); onChange(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function upload(f: File | undefined) {
    if (!f) return;
    if (changed) await saveTime();
    setBusy('video');
    const fd = new FormData();
    fd.append('video', f);
    try {
      const r = await api(`/api/ws/content/${c.id}/video`, { form: fd });
      toast(r?.auto_published ? `A videosu yüklendi; ${fmtDate(r.publish_at)} için tüm platformlarda paylaşım sırasında` : 'A videosu yüklendi');
      onChange();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  return (
    <div className={`st-item ${kd}`}>
      <span className="st-time">{hm(c.scheduled_at)}</span>
      <a className="st-it-title" href={`#/icerik/${c.id}`}>{cleanTitle(c.title)}<span className="faint" style={{ fontWeight: 400 }}> · senaryoyu aç →</span></a>
      <span className="st-tags">
        <span className={`st-pill ${KIND[kd]?.[1] ?? 'o'}`}>{/^Referanslı/.test(c.title) ? 'Referanslı' : KIND[kd]?.[0] ?? 'İçerik'}</span>
        <span className={`st-pill ${c.has_media ? 'a' : 'wait'}`} title="TikTok, YouTube ve Threads'e RGN AI gönderir; Instagram'ı siz paylaşırsınız">{c.has_media ? 'Video ✓' : 'Video bekliyor'}</span>
        {c.has_seo && <span className="st-pill seo">SEO hazır</span>}
        {c.trial && c.trial_status && <span className={`st-pill ${TRIAL[c.trial_status]?.[1] ?? 'tr'}`} title={trialTip(c)}>{TRIAL[c.trial_status]?.[0] ?? 'Deneme'}</span>}
      </span>
      <div className="st-actions">
        <label className="faint" style={{ fontSize: 12 }}>Paylaşım</label>
        <input type="datetime-local" value={t} onChange={(e) => setT(e.target.value)} style={{ width: 185 }} />
        {changed && <button className="btn sm" disabled={busy !== ''} onClick={saveTime}>{busy === 'time' ? 'Kaydediliyor…' : 'Saati kaydet'}</button>}
        <label className={`btn sm ${c.has_media ? '' : 'primary'}`} style={{ cursor: 'pointer' }}>
          {busy === 'video' ? 'Yükleniyor…' : c.has_media ? 'Videoyu değiştir' : '⬆ Video yükle'}
          <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" style={{ display: 'none' }} disabled={busy !== ''} onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button className={`btn sm ${seoOpen ? 'primary' : ''}`} disabled={busy !== ''} onClick={() => setSeoOpen(!seoOpen)}>{c.has_seo ? '✍️ SEO metni ✓' : '✍️ SEO metni ekle'}</button>
        <button className="btn sm ghost" disabled={busy !== ''} onClick={remove} title="Takvimden çıkar (içerik silinmez)">{busy === 'rm' ? '…' : '✕ Çıkar'}</button>
      </div>
      {seoOpen && <SeoPanel c={c} onSaved={() => { onChange(); }} />}
    </div>
  );
}

const TRIAL: Record<string, [string, string]> = {
  testing: ['B deneme: takipte', 'tr'], tuttu: ['Deneme tuttu ✓ · her yerde', 'ok'], bekliyor: ['B yedekte · A ölçülecek', 'b'], gerek_yok: ['A tuttu · B gerekmedi', 'ok'], tutmadi: ['Tutmadı · yeniden derleniyor', 'wait'],
  yeniden: ['Tutmadı · yeniden denendi', 'wait'], bitti: ['Denemeler tutmadı', 'bad'], elle: ['Tutmadı · elle düzenle', 'bad'],
};
function trialTip(c: any) {
  const r = c.trial_result;
  if (!r) return 'Yayından 24 ve 48 saat sonra hesap ortalamasıyla kıyaslanır.';
  return `${r.views ?? '?'} izlenme · hesap medyanı ${r.median_views ?? '?'} · ${r.ratio ?? '?'} kat${r.skip_rate != null ? ` · geçme %${r.skip_rate}` : ''}`;
}

function AddForm({ taken, done }: { taken: Set<string>; done: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: '', local: nextSlot(taken), hook_a: '', hook_b: '', speech: '', caption: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function save() {
    if (f.title.trim().length < 2) return toast('Başlık yazın.', 'err');
    setBusy(true);
    try { await api('/api/ws/content/calendar-add', { body: { ...f, timezone: TZ } }); toast('Takvime eklendi'); done(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="st-add">
      <label className="stack" style={{ gap: 4 }}><span className="faint">Başlık / konu</span><input value={f.title} onChange={set('title')} placeholder="Örn. Cam balkonda 10 saniyede montaj" /></label>
      <label className="stack" style={{ gap: 4 }}><span className="faint">Paylaşım günü ve saati</span><input type="datetime-local" value={f.local} onChange={set('local')} /></label>
      <label className="stack" style={{ gap: 4 }}><span className="faint" style={{ color: '#ff9a3c' }}>Kanca A (tüm platformlar)</span><input value={f.hook_a} onChange={set('hook_a')} placeholder="Örn. Delmeden takılan perde" /></label>
      <label className="stack" style={{ gap: 4 }}><span className="faint" style={{ color: '#b48cff' }}>Kanca B (Instagram deneme)</span><input value={f.hook_b} onChange={set('hook_b')} placeholder="Örn. Ev sahibin kızmayacak" /></label>
      <label className="stack" style={{ gridColumn: '1 / -1', gap: 4 }}><span className="faint">Konuşma / akış (adımları → ile ayırın, söyleyeceklerinizi "tırnak" içine yazın)</span><textarea rows={2} value={f.speech} onChange={set('speech')} /></label>
      <label className="stack" style={{ gridColumn: '1 / -1', gap: 4 }}><span className="faint">Paylaşım açıklaması (boş bırakabilirsiniz)</span><textarea rows={3} value={f.caption} onChange={set('caption')} /></label>
      <div className="row"><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Ekleniyor…' : 'Takvime ekle'}</button></div>
    </div>
  );
}

const CAP_MARK = '═══ AÇIKLAMA (paylaşılır) ═══';
// Takvim kartında paylaşım açıklaması (SEO metni): yaz, geliştir, elle düzelt, kaydet
function SeoPanel({ c, onSaved }: { c: any; onSaved: () => void }) {
  const toast = useToast();
  const [cap, setCap] = useState<string | null>(null);
  const [script, setScript] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'ai' | 'save'>('');
  React.useEffect(() => {
    api<any>(`/api/ws/content/${c.id}`).then((d) => {
      const s = String(d.body ?? '');
      const i = s.indexOf(CAP_MARK);
      setScript(i >= 0 ? s.slice(0, i) : s);
      setCap(i >= 0 ? s.slice(i + CAP_MARK.length).trim() : '');
    }).catch((e) => toast(e.message, 'err'));
  }, [c.id]);
  async function write(improve: boolean) {
    setBusy('ai');
    try {
      const { key } = await api<{ key: string }>('/api/ws/videohub/seo-draft', {
        body: { title: cleanTitle(c.title).slice(0, 200), ref: script.slice(0, 3800), ...(improve && cap ? { current: cap.slice(0, 3800) } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
      });
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const d = await api<any>(`/api/ws/videohub/seo-draft/${key}`);
        if (!d.done) continue;
        if (d.error) throw new Error(d.error);
        setCap(d.result.body); setNote('');
        toast('SEO metni hazır. Kontrol edip "Kaydet"e basın.');
        return;
      }
      throw new Error('Yazım çok uzun sürdü; tekrar deneyin.');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function save() {
    if (!cap?.trim()) return toast('Açıklama boş olamaz.', 'err');
    setBusy('save');
    try { await api(`/api/ws/content/${c.id}/caption`, { body: { caption: cap.trim() } }); toast('SEO metni kaydedildi; platform metinleri buna göre yeniden yazılıyor.'); onSaved(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  if (cap == null) return <div className="st-seo faint">Yükleniyor…</div>;
  return (
    <div className="st-seo">
      <div className="row between" style={{ flexWrap: 'wrap', gap: 6 }}>
        <b>✍️ Paylaşım açıklaması (SEO metni)</b>
        <span className="faint">{cap.length}/2200 · Instagram, Facebook, YouTube, TikTok ve Threads metinleri bundan türetilir</span>
      </div>
      <textarea rows={9} value={cap} maxLength={2200} onChange={(e) => setCap(e.target.value)} placeholder="Açıklama boş. Yapay zekâya yazdırabilir ya da kendiniz yazabilirsiniz." />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input style={{ flex: '1 1 240px' }} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="İsteğe bağlı not: daha kısa olsun, kiracılara hitap etsin…" />
        <button className="btn sm" disabled={busy !== ''} onClick={() => write(false)}>{busy === 'ai' ? 'Yazılıyor… (30-60 sn)' : '✨ Yapay zekâ ile yaz'}</button>
        {cap && <button className="btn sm" disabled={busy !== ''} onClick={() => write(true)}>✨ Geliştir</button>}
        <button className="btn sm primary" disabled={busy !== ''} onClick={save}>{busy === 'save' ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </div>
    </div>
  );
}
