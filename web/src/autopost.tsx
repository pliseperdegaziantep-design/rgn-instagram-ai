// Otomatik paylaşım: medya kütüphanesi + haftalık hedef → Reels, gönderi ve hikâye kendiliğinden planlanır,
// yapay zekâ açıklamasını yazar ve planlanan saatte Instagram'da yayımlanır.
import React, { useRef, useState } from 'react';
import { api, useApi, useToast } from './lib';
import { useApp } from './main';
import { PageHead, Empty, Loading, ErrorBox, Btn } from './ui';

const KIND: Record<string, string> = { reels: 'Reels', image: 'Gönderi', story: 'Hikâye', carousel: 'Kaydırmalı' };
const ST: Record<string, [string, string]> = {
  approved: ['Planlandı', 'info'], scheduled: ['Planlandı', 'info'], published: ['Yayımlandı', 'ok'], failed: ['Hata', 'err'], draft: ['İptal edildi', ''],
};
const when = (d: string) =>
  new Date(d).toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });

// Görseli tarayıcıda JPG'ye çevirir. feed: Instagram akışı 4:5 ile 1.91:1 arasını kabul eder; dışındaysa ortadan kırpılır.
async function toJpeg(file: File, mode: 'feed' | 'story'): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} açılamadı. HEIC ise telefonda "En Uyumlu" biçimde ya da JPG olarak kaydedin.`);
  });
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (mode === 'feed') {
    const r = sw / sh;
    if (r < 0.8) { const nh = Math.round(sw / 0.8); sy = Math.round((sh - nh) / 2); sh = nh; }
    else if (r > 1.91) { const nw = Math.round(sh * 1.91); sx = Math.round((sw - nw) / 2); sw = nw; }
  }
  const max = mode === 'feed' ? 1440 : 1920;
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Görsel dönüştürülemedi.'))), 'image/jpeg', 0.9));
}

function send(fd: FormData, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/ws/autopost/media');
    xhr.setRequestHeader('x-rgn', '1');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = 'Yüklenemedi.';
      try { msg = JSON.parse(xhr.responseText).error ?? msg; } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Bağlantı koptu; tekrar deneyin.'));
    xhr.send(fd);
  });
}

function Uploader({ reload }: { reload: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  async function upload(files: FileList | File[] | null) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    let ok = 0;
    for (const [i, f] of list.entries()) {
      try {
        const fd = new FormData();
        fd.append('name', f.name);
        fd.append('note', note.trim());
        if (/\.(mp4|mov)$/i.test(f.name) || f.type.startsWith('video/')) {
          fd.append('video', f, f.name);
        } else {
          setBusy(`${i + 1}/${list.length} hazırlanıyor…`);
          fd.append('image', await toJpeg(f, 'feed'), 'feed.jpg');
          fd.append('story', await toJpeg(f, 'story'), 'story.jpg');
        }
        await send(fd, (p) => setBusy(`${i + 1}/${list.length} yükleniyor %${p}`));
        ok++;
      } catch (e: any) {
        toast(e.message, 'err');
      }
    }
    setBusy(null);
    if (ok) { toast(`${ok} dosya kütüphaneye eklendi.`); setNote(''); reload(); }
  }
  return (
    <div
      className={`card stack ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
      style={drag ? { outline: '2px dashed var(--accent)' } : undefined}
    >
      <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>Medya kütüphanesi</h3>
          <p className="faint" style={{ margin: '4px 0 0' }}>Fotoğraf ve videoları buraya bırakın. Videolar Reels olarak bağlı tüm platformlarda (Instagram, Facebook, YouTube Shorts, TikTok, Threads, Pinterest, X) aynı saatte; fotoğraflar Instagram gönderisi ve hikâyesi, ayrıca Threads, Pinterest ve X'te paylaşılır. Videodaki ses olduğu gibi kullanılır.</p>
        </div>
        <Btn className="btn primary" loading={!!busy} onClick={() => input.current?.click()}>{busy ?? 'Fotoğraf / video ekle'}</Btn>
      </div>
      <input
        className="input"
        placeholder="Kısa not (isteğe bağlı): örn. salon penceresi, kancalı montaj, gri renk"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
      />
      <span className="faint" style={{ fontSize: 12.5 }}>Not, yapay zekânın açıklamayı doğru yazması için kullanılır. Birden fazla dosya seçerseniz not hepsine eklenir.</span>
      <input ref={input} type="file" multiple hidden accept="image/*,video/mp4,video/quicktime,.mov,.mp4" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

function Settings({ s, can, reload, ig }: { s: any; can: boolean; reload: () => void; ig: boolean }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({ ...s, post_times: s.post_times.join(', '), story_times: s.story_times.join(', '), caption_note: s.caption_note ?? '' }));
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((o: any) => ({ ...o, [k]: v }));
  const times = (v: string) => v.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean).map((t) => (/^\d:\d\d$/.test(t) ? '0' + t : t));
  async function save(enabled = f.enabled) {
    setBusy(true);
    try {
      const r = await api<any>('/api/ws/autopost/settings', {
        method: 'PUT',
        body: {
          enabled, reels_per_week: Number(f.reels_per_week), posts_per_week: Number(f.posts_per_week), stories_per_day: Number(f.stories_per_day),
          post_times: times(f.post_times), story_times: times(f.story_times), story_after_post: !!f.story_after_post, reuse_media: !!f.reuse_media,
          caption_note: f.caption_note.trim() || null,
        },
      });
      set('enabled', enabled);
      toast(enabled ? `Kaydedildi. ${r.plan?.created ? `${r.plan.created} paylaşım planlandı.` : 'Uygun saat geldiğinde planlanacak.'}` : 'Otomatik paylaşım durduruldu.');
      if (r.plan?.errors?.length) toast(r.plan.errors[0], 'err');
      reload();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  }
  const num = (k: string, label: string, max: number) => (
    <label className="f">
      {label}
      <input className="input" type="number" min={0} max={max} value={f[k]} disabled={!can} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  return (
    <div className="card stack">
      <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>Otomatik paylaşım {f.enabled ? <span className="badge ok">Açık</span> : <span className="badge">Kapalı</span>}</h3>
          <p className="faint" style={{ margin: '4px 0 0' }}>Sistem önümüzdeki saatleri kütüphanedeki medyayla doldurur, açıklamayı ve hashtag'leri yazar, saati gelince Instagram'da yayımlar.</p>
        </div>
        {can && (
          <div className="row" style={{ gap: 6 }}>
            <Btn className="btn" loading={busy} onClick={() => save()}>Kaydet</Btn>
            <Btn className={`btn ${f.enabled ? '' : 'primary'}`} loading={busy} disabled={!ig && !f.enabled} onClick={() => save(!f.enabled)}>{f.enabled ? 'Durdur' : 'Başlat'}</Btn>
          </div>
        )}
      </div>
      {!ig && <div className="alert warn">Bu markanın Instagram hesabı bağlı değil. Bağlanınca otomatik paylaşım başlar.</div>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
        {num('reels_per_week', 'Haftalık Reels', 21)}
        {num('posts_per_week', 'Haftalık gönderi', 21)}
        {num('stories_per_day', 'Günlük hikâye', 6)}
        <label className="f">Gönderi / Reels saatleri<input className="input" value={f.post_times} disabled={!can} onChange={(e) => set('post_times', e.target.value)} placeholder="12:30, 20:00" /></label>
        <label className="f">Hikâye saatleri<input className="input" value={f.story_times} disabled={!can} onChange={(e) => set('story_times', e.target.value)} placeholder="10:30, 15:30, 21:30" /></label>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}><input type="checkbox" style={{ width: 16, height: 16, margin: 0, flex: 'none' }} checked={!!f.story_after_post} disabled={!can} onChange={(e) => set('story_after_post', e.target.checked)} /> Yeni gönderiyi 30 dakika sonra hikâyede de paylaş</label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}><input type="checkbox" style={{ width: 16, height: 16, margin: 0, flex: 'none' }} checked={!!f.reuse_media} disabled={!can} onChange={(e) => set('reuse_media', e.target.checked)} /> Yeni medya bitince en eski kullanılanı tekrar kullan</label>
      <label className="f">
        Açıklama yazım notu (isteğe bağlı)
        <textarea className="input" rows={2} maxLength={600} value={f.caption_note} disabled={!can} onChange={(e) => set('caption_note', e.target.value)} placeholder="örn. Her açıklamada ücretsiz kargo ve WhatsApp hattını belirt; samimi dil kullan." />
      </label>
    </div>
  );
}

function ItemCard({ i, can, reload }: { i: any; can: boolean; reload: () => void }) {
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(i.caption ?? '');
  const [busy, setBusy] = useState(false);
  const live = ['approved', 'scheduled'].includes(i.status) && (!i.job || ['queued', 'failed'].includes(i.job.status));
  const st = i.job?.status === 'processing' || i.job?.status === 'publishing' ? ['Gönderiliyor', 'info'] : ST[i.status] ?? [i.status, ''];
  async function run(fn: () => Promise<any>, msg: string) {
    setBusy(true);
    try { await fn(); toast(msg); reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  const isVid = i.media_kind === 'reels' || /\.(mp4|mov)/i.test(i.preview ?? '');
  return (
    <div className="card stack" style={{ gap: 8, opacity: i.status === 'draft' ? 0.55 : 1 }}>
      <div style={{ aspectRatio: i.media_kind === 'story' || i.media_kind === 'reels' ? '9/16' : '4/5', maxHeight: 260, background: '#000', borderRadius: 10, overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
        {i.preview ? (isVid ? <video src={i.preview} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <img src={i.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />) : <span className="faint">Önizleme yok</span>}
      </div>
      <div className="row between">
        <span className="badge">{KIND[i.media_kind] ?? i.media_kind}</span>
        <span className={`badge ${st[1]}`}>{st[0]}</span>
      </div>
      <div className="faint" style={{ fontSize: 13 }}>{when(i.scheduled_at)}</div>
      {i.job?.error && i.status === 'failed' && <div className="alert err" style={{ fontSize: 12.5 }}>{i.job.error}</div>}
      {i.media_kind !== 'story' && (edit ? (
        <textarea className="input" rows={8} value={text} maxLength={2200} onChange={(e) => setText(e.target.value)} />
      ) : (
        <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', maxHeight: 120, overflow: 'auto' }}>{i.caption || <span className="faint">Açıklama yok</span>}</div>
      ))}
      {can && live && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {i.media_kind !== 'story' && (edit ? (
            <Btn className="btn sm primary" loading={busy} onClick={() => run(() => api(`/api/ws/autopost/item/${i.id}`, { method: 'PATCH', body: { caption: text } }), 'Açıklama güncellendi.').then(() => setEdit(false))}>Kaydet</Btn>
          ) : (
            <>
              <button className="btn sm" onClick={() => setEdit(true)}>Düzenle</button>
              <Btn className="btn sm" loading={busy} onClick={() => run(async () => setText((await api<any>(`/api/ws/autopost/item/${i.id}/rewrite`, { body: {} })).caption), 'Açıklama yeniden yazıldı.')}>Yeniden yaz</Btn>
            </>
          ))}
          <Btn className="btn sm ghost" loading={busy} onClick={() => confirm('Bu paylaşım iptal edilsin mi?') && run(() => api(`/api/ws/autopost/item/${i.id}`, { method: 'DELETE' }), 'Paylaşım iptal edildi.')}>İptal</Btn>
        </div>
      )}
    </div>
  );
}

function Library({ items, can, reload }: { items: any[]; can: boolean; reload: () => void }) {
  const toast = useToast();
  if (!items.length) return <Empty title="Kütüphane boş">Fotoğraf ve videoları yukarıdan ekleyin; otomatik paylaşım bunlardan beslenir.</Empty>;
  async function del(id: string) {
    if (!confirm('Bu medya kütüphaneden silinsin mi?')) return;
    try { await api(`/api/ws/autopost/media/${id}`, { method: 'DELETE' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function note(m: any) {
    const v = prompt('Bu medya için not (açıklama yazarken kullanılır):', m.note ?? '');
    if (v === null) return;
    try { await api(`/api/ws/autopost/media/${m.id}`, { method: 'PATCH', body: { note: v } }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
      {items.map((m) => (
        <div key={m.id} className="card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ aspectRatio: '4/5', background: '#000', borderRadius: 8, overflow: 'hidden' }}>
            {m.preview ? (m.kind === 'video' ? <video src={m.preview} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <img src={m.preview} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />) : null}
          </div>
          <div className="row between" style={{ fontSize: 12 }}>
            <span className="badge">{m.kind === 'video' ? 'Video' : 'Foto'}</span>
            <span className="faint">{m.used_count + m.story_used_count} kez</span>
          </div>
          <div style={{ fontSize: 12, minHeight: 16 }} className="faint">{m.note || m.name || ''}</div>
          {can && (
            <div className="row" style={{ gap: 4 }}>
              <button className="btn sm ghost" onClick={() => note(m)}>Not</button>
              <button className="btn sm ghost" onClick={() => del(m.id)}>Sil</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function Autopost() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/autopost');
  const [tab, setTab] = useState<'plan' | 'lib'>('plan');
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  const items: any[] = data.items ?? [];
  const upcoming = items.filter((i) => i.status !== 'published' && i.status !== 'draft');
  const done = items.filter((i) => i.status === 'published' || i.status === 'draft').reverse();
  async function planNow() {
    setBusy(true);
    try {
      const r = await api<any>('/api/ws/autopost/run', { body: {} });
      toast(r.created ? `${r.created} yeni paylaşım planlandı.` : r.reason ?? 'Doldurulacak boş saat ya da uygun medya yok.');
      if (r.errors?.length) toast(r.errors[0], 'err');
      reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      <PageHead title="Otomatik paylaşım" desc="Reels, gönderi ve hikâyeler kütüphanedeki medyadan kendiliğinden hazırlanır; yapay zekâ açıklama ve hashtag yazar, planlanan saatte Instagram'da yayımlanır.">
        {can('content.approve') && <Btn className="btn" loading={busy} disabled={!data.instagram} onClick={planNow}>Şimdi planla</Btn>}
      </PageHead>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="badge">Son 7 gün: {data.week.reels} Reels</span>
        <span className="badge">{data.week.posts} gönderi</span>
        <span className="badge">{data.week.stories} hikâye</span>
        <span className="badge">{data.library.length} medya</span>
      </div>
      <Settings s={data.settings} can={can('content.approve')} reload={reload} ig={data.instagram} />
      {can('content.write') && <Uploader reload={reload} />}
      <div className="row" style={{ gap: 6 }}>
        <button className={`btn sm ${tab === 'plan' ? 'primary' : ''}`} onClick={() => setTab('plan')}>Planlı paylaşımlar ({upcoming.length})</button>
        <button className={`btn sm ${tab === 'lib' ? 'primary' : ''}`} onClick={() => setTab('lib')}>Kütüphane ({data.library.length})</button>
        <button className="btn sm ghost" onClick={reload}>Yenile</button>
      </div>
      {tab === 'lib' ? (
        <Library items={data.library} can={can('content.write')} reload={reload} />
      ) : (
        <>
          {!upcoming.length ? (
            <Empty title="Planlı paylaşım yok">Kütüphaneye medya ekleyip otomatik paylaşımı başlatın; sistem önümüzdeki saatleri doldurur.</Empty>
          ) : (
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
              {upcoming.map((i) => <ItemCard key={i.id} i={i} can={can('content.approve')} reload={reload} />)}
            </div>
          )}
          {done.length > 0 && (
            <>
              <h3 style={{ margin: '8px 0 0' }}>Son paylaşımlar</h3>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
                {done.slice(0, 12).map((i) => <ItemCard key={i.id} i={i} can={false} reload={reload} />)}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
