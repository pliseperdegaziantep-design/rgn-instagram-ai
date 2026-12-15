// Planlı videolar: telefondan da rahat bakılacak tek liste (yaklaşan paylaşımlar + son 3 gün)
import React, { useState } from 'react';
import { useApi, go, api, useToast } from './lib';
import { PageHead, Loading, ErrorBox } from './ui';

const TZ = 'Europe/Istanbul';
const P: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', tiktok: 'TikTok', threads: 'Threads', pinterest: 'Pinterest', x: 'X' };
const S: Record<string, [string, string]> = {
  queued: ['sırada', 'wait'], processing: ['gönderiliyor', 'wait'], container_created: ['işleniyor', 'wait'], publishing: ['gönderiliyor', 'wait'],
  needs_check: ['kontrol ediliyor', 'wait'], awaiting_user: ['taslak (uygulamadan paylaş)', 'wait'], manual: ['zamanı geldi, sen paylaş', 'wait'], ig_self: ['sen paylaşacaksın', 'wait'], published: ['yayında ✓', 'ok'], failed: ['hata', 'bad'],
};
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TZ });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const hm = (iso: string) => new Date(iso).toLocaleTimeString('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const clean = (t: string) => String(t ?? '').replace(/^(Kanıtlı|Deney|İçerik|Tutmuş)\s*·\s*(\d+\s*·\s*)?/i, '');

const toLocal = (iso: string) => {
  const z = new Date(new Date(iso).toLocaleString('en-US', { timeZone: TZ }));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${z.getFullYear()}-${p(z.getMonth() + 1)}-${p(z.getDate())}T${p(z.getHours())}:${p(z.getMinutes())}`;
};

function Item({ c, reload, igToday }: { c: any; reload: () => void; igToday: boolean }) {
  const toast = useToast();
  const [play, setPlay] = useState(false);
  const [edit, setEdit] = useState(false);
  const [t, setT] = useState(toLocal(c.scheduled_at));
  const [busy, setBusy] = useState('');
  const sent = c.status === 'published' || ['processing', 'container_created', 'publishing', 'needs_check', 'published', 'manual'].includes(c.ig?.status);
  async function move(local: string, msg: string) {
    const r = await api<any>(`/api/ws/content/${c.id}/schedule`, { body: { local, timezone: TZ } });
    // Video yüklü ama sıraya alınmamışsa (ör. onay sonrası) paylaşım sırasına al
    if (c.has_media && !c.ig) await api(`/api/ws/content/${c.id}/publish-instagram`, { body: {} }).catch(() => {});
    toast(msg); reload(); return r;
  }
  async function saveTime() {
    setBusy('time');
    try { await move(t, `Yeni paylaşım zamanı: ${new Date(t).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}`); setEdit(false); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function shareNow() {
    if (!c.has_media) return toast('Önce A videosunu yükleyin.', 'err');
    if (!confirm(`"${clean(c.title)}" şimdi TikTok, YouTube, Pinterest ve Threads'te paylaşılsın mı? (Instagram'ı sen paylaşırsın.)${igToday ? '\n\nDİKKAT: Bugün zaten bir video paylaşıldı; günde 1 video kuralı aşılacak.' : ''}`)) return;
    setBusy('now');
    try { await move(toLocal(new Date(Date.now() + 2 * 60e3).toISOString()), 'Paylaşım başladı; 2 dakika içinde gider.'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  const [cands, setCands] = useState<any[] | null>(null);
  async function openLink() {
    setBusy('link');
    try { setCands(await api<any[]>('/api/ws/planned/ig-candidates')); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function linkReel(mid: string) {
    setBusy('link');
    try { await api(`/api/ws/content/${c.id}/ig-shared`, { body: { ig_media_id: mid } }); toast('Reel bağlandı; sonuçları Karne sayfasında ölçülecek'); setCands(null); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function unplan() {
    if (!confirm(`"${clean(c.title)}" takvimden çıkarılsın mı? Sıradaki paylaşımı iptal edilir, içerik silinmez.`)) return;
    setBusy('rm');
    try { await api(`/api/ws/content/${c.id}/unschedule`, { body: {} }); toast('Takvimden çıkarıldı'); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function upload(f?: File) {
    if (!f) return;
    setBusy('up');
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api<any>(`/api/ws/content/${c.id}/video`, { form: fd }); toast(r?.auto_published ? 'Video yüklendi; planlanan saatte paylaşılacak' : 'Video yüklendi'); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  const jobs = [...(c.ig ? [{ platform: 'instagram', status: c.ig.status === 'queued' ? 'ig_self' : c.ig.status, error: c.ig.error }] : []), ...(c.social ?? []).filter((j: any) => j.platform !== 'facebook')];
  const link = c.format === 'video_post' ? '/videolar' : `/icerik/${c.id}`;
  const past = c.status === 'published' || (c.ig && c.ig.status === 'published');
  return (
    <div className={`pv-item ${past ? 'done' : ''}`}>
      <div className="pv-media" onClick={() => c.preview && setPlay(true)}>
        {c.preview ? (play ? <video src={c.preview} controls autoPlay playsInline /> : <><video src={c.preview + '#t=0.8'} preload="metadata" muted playsInline /><span className="pv-play">▶</span></>)
          : <span className="pv-novideo">Video<br />bekliyor</span>}
      </div>
      <div className="pv-body">
        <div className="pv-top"><b className="pv-time">{hm(c.scheduled_at)}</b><span className="pv-src">{c.format === 'video_post' ? 'Video merkezi' : c.format === 'autopost' ? 'Otomatik paylaşım' : 'İçerik stüdyosu'}</span></div>
        <a className="pv-title" onClick={() => go(link)}>{clean(c.title)}</a>
        <div className="pv-chips">
          {!c.has_media && <span className="pv-chip bad">A videosu yok</span>}
          {jobs.length ? jobs.map((j: any) => {
            const [l, k] = j.platform === 'tiktok' && String(j.external_id ?? '').startsWith('taslak:') ? ['taslak (uygulamadan paylaş)', 'wait'] : (S[j.status] ?? [j.status, '']);
            return <span key={j.platform} className={`pv-chip ${k}`} title={j.error ?? ''}>{P[j.platform] ?? j.platform}: {l}</span>;
          }) : c.has_media && <span className="pv-chip wait">TikTok · YouTube · Pinterest · Threads planlandı</span>}
          {c.b?.has_media && <span className="pv-chip b">B: {c.b.status === 'published' ? (c.b.trial_status === 'tuttu' ? 'tuttu ✓' : 'deneme yayında') : c.b.trial_status === 'gerek_yok' ? 'gerekmedi' : 'yedekte'}</span>}
        </div>
        {c.ig?.status === 'manual' && (
          cands ? (
            <div className="stack" style={{ gap: 4 }}>
              <div className="faint" style={{ fontSize: 12 }}>{cands.length ? "Instagram'da paylaştığın videoyu seç:" : "Bağlanmamış yeni Reel bulunamadı. Paylaştıktan birkaç dakika sonra tekrar dene."}</div>
              {cands.map((m) => (
                <button key={m.ig_media_id} className="btn sm" style={{ textAlign: 'left' }} disabled={busy !== ''} onClick={() => linkReel(m.ig_media_id)}>
                  {new Date(m.posted_at).toLocaleString('tr-TR', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {String(m.caption ?? '').split('\n')[0].slice(0, 50) || '(açıklamasız)'}
                </button>
              ))}
              <button className="btn sm ghost" onClick={() => setCands(null)}>Vazgeç</button>
            </div>
          ) : (
            <div className="pv-actions"><button className="btn sm primary" disabled={busy !== ''} onClick={openLink}>{busy === 'link' ? '…' : "✓ Instagram'da paylaştım · Reel'i bağla"}</button></div>
          )
        )}
        {!sent && c.format !== 'autopost' && (
          edit ? (
            <div className="pv-edit">
              <input type="datetime-local" value={t} onChange={(e) => setT(e.target.value)} />
              <button className="btn sm primary" disabled={busy !== ''} onClick={saveTime}>{busy === 'time' ? '…' : 'Kaydet'}</button>
              <button className="btn sm ghost" onClick={() => { setEdit(false); setT(toLocal(c.scheduled_at)); }}>Vazgeç</button>
            </div>
          ) : (
            <div className="pv-actions">
              <button className="btn sm" disabled={busy !== ''} onClick={() => setEdit(true)}>🗓 Tarih değiştir</button>
              {c.has_media ? <button className="btn sm primary" disabled={busy !== ''} onClick={shareNow}>{busy === 'now' ? '…' : '🚀 Şimdi paylaş'}</button>
                : <label className="btn sm primary" style={{ cursor: 'pointer' }}>{busy === 'up' ? 'Yükleniyor…' : '⬆ Video yükle'}<input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" style={{ display: 'none' }} onChange={(e) => upload(e.target.files?.[0])} /></label>}
              <button className="btn sm ghost" disabled={busy !== ''} onClick={unplan}>✕ Plandan çıkar</button>
            </div>
          )
        )}
      </div>
    </div>
  );
}

export function PlannedVideos() {
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/planned');
  const [tab, setTab] = useState<'up' | 'past'>('up');
  if (error) return <ErrorBox error={error} retry={reload} />;
  const now = Date.now();
  const all = data ?? [];
  const up = all.filter((c) => new Date(c.scheduled_at).getTime() > now - 3600e3 && c.status !== 'published');
  const past = all.filter((c) => !up.includes(c)).reverse();
  const list = tab === 'up' ? up : past;
  const groups: [string, any[]][] = [];
  for (const c of list) {
    const k = dayKey(c.scheduled_at);
    const g = groups.find((x) => x[0] === k);
    g ? g[1].push(c) : groups.push([k, [c]]);
  }
  const noVideo = up.filter((c) => !c.has_media).length;
  const today = dayKey(new Date().toISOString());
  const igToday = all.some((c) => ['published', 'manual'].includes(c.ig?.status) && dayKey(c.ig.publish_at ?? c.scheduled_at) === today);
  return (
    <div className="stack pv">
      <PageHead title="Planlı videolar" desc="RGN AI'ın paylaşacağı bütün videolar tek yerde: gün, saat, video ve her platformun durumu. Instagram'a günde en fazla 1 video gider." />
      <div className="pv-stats">
        <div><b>{up.length}</b><span>yaklaşan</span></div>
        <div className={noVideo ? 'warn' : ''}><b>{noVideo}</b><span>videosu eksik</span></div>
        <div><b>{past.length}</b><span>son 3 günde</span></div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button className={`btn sm ${tab === 'up' ? 'primary' : ''}`} onClick={() => setTab('up')}>Yaklaşan ({up.length})</button>
        <button className={`btn sm ${tab === 'past' ? 'primary' : ''}`} onClick={() => setTab('past')}>Paylaşılanlar ({past.length})</button>
        <button className="btn sm ghost" onClick={reload}>Yenile</button>
      </div>
      {loading && !data ? <Loading rows={4} /> : !groups.length ? (
        <div className="card faint">{tab === 'up' ? 'Planlı video yok. İçerik stüdyosundan takvime video ekleyin.' : 'Son 3 günde paylaşılan video yok.'}</div>
      ) : groups.map(([k, cs]) => (
        <div key={k} className="pv-day">
          <div className="pv-dayhead">{dayLabel(cs[0].scheduled_at)}</div>
          {cs.map((c) => <Item key={c.id} c={c} reload={reload} igToday={igToday} />)}
        </div>
      ))}
    </div>
  );
}
