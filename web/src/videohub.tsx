// Video merkezi: ekip videoları yükler; onay yetkisi olan kişi seçtiği platformlarda paylaşır
import React, { useRef, useState } from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Empty, Loading, ErrorBox, Field, Btn } from './ui';

const P_NAME: Record<string, string> = { instagram: 'Instagram Reels', facebook: 'Facebook', youtube: 'YouTube Shorts', tiktok: 'TikTok', threads: 'Threads', pinterest: 'Pinterest', x: 'X' };
const ST: Record<string, [string, string]> = {
  queued: ['Sırada', 'info'], processing: ['Gönderiliyor', 'info'], published: ['Yayımlandı', 'ok'], failed: ['Hata', 'err'],
  container_created: ['İşleniyor', 'info'], publishing: ['Gönderiliyor', 'info'],
};
const ITEM_ST: Record<string, [string, string]> = { draft: ['Paylaşılmadı', ''], approved: ['Onaylandı', 'info'], scheduled: ['Planlandı', 'info'], published: ['Yayımlandı', 'ok'], failed: ['Hata', 'err'] };

function uploadVideo(id: string, file: File, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/ws/content/${id}/video`);
    xhr.setRequestHeader('x-rgn', '1');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = 'Video yüklenemedi.';
      try { msg = JSON.parse(xhr.responseText).error ?? msg; } catch {}
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Bağlantı koptu; videoyu tekrar yükleyin.'));
    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}

function nextSlotLocal() {
  // Bir sonraki 19:00 (Türkiye saati); 18:30'u geçtiyse ertesi gün
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
  const d = new Date(now);
  d.setHours(19, 0, 0, 0);
  if (now.getHours() * 60 + now.getMinutes() > 18 * 60 + 30) d.setDate(d.getDate() + 1);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T19:00`;
}

function UploadBox({ reload, targets }: { reload: () => void; targets: string[] }) {
  const { can } = useApp();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [ref, setRef] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  // Yüklemeden önce yazılan SEO metni
  const [seoTitle, setSeoTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [seo, setSeo] = useState<any>(null);
  const [note, setNote] = useState('');
  const [writing, setWriting] = useState(false);
  // Yükleme / planlama
  const [sel, setSel] = useState<string[] | null>(null);
  const platforms = sel ?? targets;
  const [trial, setTrial] = useState(false);
  const [plan, setPlan] = useState(false);
  const [local, setLocal] = useState('');
  const canApprove = can('content.approve');

  function pick(f?: File | null) {
    if (!f) return;
    if (!/\.(mp4|mov)$/i.test(f.name)) return toast('MP4 veya MOV video seçin.', 'err');
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.(mp4|mov)$/i, '').replace(/[_-]+/g, ' ').slice(0, 200));
  }
  function reset() {
    setFile(null); setTitle(''); setRef(''); setSeoTitle(''); setCaption(''); setSeo(null); setNote(''); setPlan(false); setLocal(''); setSel(null); setTrial(false);
  }
  async function write(improve: boolean) {
    if (title.trim().length < 2) return toast('Önce videoya kısa bir iç başlık verin.', 'err');
    setWriting(true);
    try {
      const { key } = await api<{ key: string }>('/api/ws/videohub/seo-draft', {
        body: { title: title.trim(), ref: ref.trim(), ...(improve ? { current: `${seoTitle}\n\n${caption}`.trim(), note: note.trim() || undefined } : note.trim() ? { note: note.trim() } : {}) },
      });
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const d = await api<any>(`/api/ws/videohub/seo-draft/${key}`);
        if (!d.done) continue;
        if (d.error) throw new Error(d.error);
        setSeoTitle(d.result.title); setCaption(d.result.body); setSeo(d.result.seo); setNote('');
        toast(improve ? 'Metin geliştirildi. Kontrol edip dilediğiniz yeri elle de değiştirebilirsiniz.' : 'SEO metni hazır. Kontrol edin, isterseniz geliştirin.');
        return;
      }
      throw new Error('Yazım çok uzun sürdü; tekrar deneyin.');
    } catch (e: any) { toast(e.message, 'err'); } finally { setWriting(false); }
  }
  async function send(mode: 'draft' | 'plan') {
    if (!file) return toast('Önce bir video seçin.', 'err');
    if (title.trim().length < 2) return toast('Videoya kısa bir iç başlık verin.', 'err');
    if (mode === 'plan') {
      if (!caption.trim()) return toast('Planlamadan önce SEO metnini yazın.', 'err');
      if (!local) return toast('Paylaşım gününü ve saatini seçin.', 'err');
      if (!platforms.length) return toast('En az bir platform seçin.', 'err');
    }
    setPct(0);
    let id: string | null = null;
    let uploaded = false;
    const hasText = !!caption.trim();
    try {
      id = (await api<{ id: string }>('/api/ws/videohub', {
        body: hasText ? { title: (seoTitle || title).trim().slice(0, 200), caption: caption.trim(), seo: { ...(seo ?? {}), title: seoTitle } } : { title: title.trim(), caption: ref.trim() },
      })).id;
      await uploadVideo(id, file, setPct);
      uploaded = true;
      setPct(null);
      if (mode === 'plan') {
        const r = await api<any>(`/api/ws/videohub/${id}/publish`, { body: { platforms, caption: caption.trim(), local, timezone: 'Europe/Istanbul', trial } });
        toast(`${r.moved ? 'O gün Instagram\'da başka video olduğu için kaydırıldı. ' : ''}Yüklendi ve planlandı: ${fmtDate(r.publish_at)} · ${platforms.map((p) => P_NAME[p]).join(', ')}`);
      } else if (hasText) {
        toast('Video SEO metniyle yüklendi. Kartındaki "Paylaş" ile paylaşabilirsiniz.');
      } else {
        toast('Video yüklendi. Yapay zekâ SEO başlığını ve açıklamasını yazıyor…');
        await api(`/api/ws/videohub/${id}/seo`, { body: {} }).catch((e: any) => toast(`SEO metni başlatılamadı: ${e.message}`, 'err'));
      }
      reset(); reload();
    } catch (e: any) {
      // Video yüklenemediyse boş kaydı temizle (planlama hatasında video kalır, karttan paylaşılabilir)
      if (id && !uploaded) await api(`/api/ws/videohub/${id}`, { method: 'DELETE' }).catch(() => {});
      toast(e.message, 'err'); reload();
    } finally { setPct(null); }
  }
  const busy = pct != null || writing;
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Yeni video yükle</h3>
      <div
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
        style={{ border: `2px dashed ${drag ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 12, padding: 22, textAlign: 'center', cursor: 'pointer', background: drag ? 'var(--accent-soft)' : 'var(--surface-2)' }}
      >
        <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" hidden onChange={(e) => pick(e.target.files?.[0])} />
        {file ? <b>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</b> : <span>Videoyu buraya sürükleyin ya da <b>tıklayıp seçin</b><br /><span className="faint">MP4 / MOV, dikey (9:16) önerilir, en fazla 300 MB</span></span>}
      </div>
      <Field label="İç başlık" hint="Ekip içi kısa ad. Yayın başlığını yapay zekâ içeriğe göre kendisi koyar.">
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Örn. Cam balkon kancalı montaj - Şahinbey" />
      </Field>
      <Field label="Videoda ne var? (açıklama referansı)" hint="Ürün, renk, konum, öne çıkan özellik… Yapay zekâ bu metni referans alıp uzun SEO/GEO açıklaması yazar.">
        <textarea rows={3} value={ref} maxLength={2200} onChange={(e) => setRef(e.target.value)} placeholder="Örn. Şahinbey'de cam balkona krem renk plise perde montajı, kancalı sistem, delmeden takıldı. Ölçüye özel üretim." />
      </Field>

      {/* 1) SEO metni — yüklemeden önce */}
      {!caption ? (
        <div className="row"><Btn className="btn primary" loading={writing} disabled={pct != null} onClick={() => write(false)}>{writing ? 'SEO metni yazılıyor… (30-60 sn)' : '✨ SEO metnini yaz'}</Btn></div>
      ) : (
        <div className="stack" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 14, background: 'var(--surface-2)' }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className="badge ok">✨ SEO/GEO metni hazır · {caption.length}/2200</span>
            {(seo?.keywords ?? []).slice(0, 5).map((k: string) => <span key={k} className="badge">{k}</span>)}
          </div>
          <Field label="Yayın başlığı (YouTube / Pinterest başlığı)">
            <input value={seoTitle} maxLength={100} onChange={(e) => setSeoTitle(e.target.value)} />
          </Field>
          <Field label="Paylaşım metni" hint="Tüm platformlarda açıklama olarak kullanılır. Elle de düzeltebilirsiniz.">
            <textarea rows={10} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} />
          </Field>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input style={{ flex: '1 1 260px' }} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ne değişsin? (isteğe bağlı) Örn. daha kısa olsun, kiracılara hitap etsin" />
            <Btn className="btn" loading={writing} disabled={pct != null} onClick={() => write(true)}>✨ Değiştir / geliştir</Btn>
          </div>
        </div>
      )}

      {/* 2) Yükle / planla */}
      {canApprove && caption && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          <span className="faint">Paylaşılacak yerler:</span>
          {targets.map((p) => (
            <label key={p} className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={platforms.includes(p)} onChange={(e) => setSel(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))} />{P_NAME[p]}
            </label>
          ))}
          {platforms.includes('instagram') && (
            <label className="row" style={{ gap: 6 }} title="Instagram önce takipçi olmayanlara gösterir; diğer platformlar deneme tutunca gönderilir">
              <input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />Instagram'da önce deneme
            </label>
          )}
        </div>
      )}
      {pct != null && (
        <div style={{ background: 'var(--surface-2)', borderRadius: 99, height: 10, overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent)', transition: 'width .2s' }} />
        </div>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Btn className={`btn ${caption ? 'primary' : ''}`} loading={pct != null && !plan} disabled={busy} onClick={() => send('draft')}>
          {pct != null && !plan ? `Yükleniyor %${pct}` : caption ? '⬆ Yükle' : '⬆ Yükle (metni sonra yaz)'}
        </Btn>
        {canApprove && caption && (!plan ? (
          <button className="btn" disabled={busy} onClick={() => { setPlan(true); if (!local) setLocal(nextSlotLocal()); }}>📅 Planla</button>
        ) : (
          <>
            <input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />
            <Btn className="btn primary" loading={pct != null} disabled={writing} onClick={() => send('plan')}>{pct != null ? `Yükleniyor %${pct}` : 'Yükle ve planla'}</Btn>
            <button className="btn ghost" disabled={busy} onClick={() => setPlan(false)}>Vazgeç</button>
          </>
        ))}
      </div>
      {plan && <p className="faint" style={{ margin: 0 }}>Video yüklenir ve seçilen saatte {platforms.map((p) => P_NAME[p]).join(', ') || '—'} hesaplarında otomatik paylaşılır (saat Türkiye saatidir).</p>}
    </div>
  );
}

function PublishPanel({ item, targets, done, cancel }: { item: any; targets: string[]; done: () => void; cancel: () => void }) {
  const toast = useToast();
  const [sel, setSel] = useState<string[]>(targets);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [local, setLocal] = useState('');
  const [caption, setCaption] = useState(item.caption ?? '');
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!sel.length) return toast('En az bir platform seçin.', 'err');
    if (when === 'later' && !local) return toast('Paylaşım saatini seçin.', 'err');
    setBusy(true);
    try {
      const r = await api<any>(`/api/ws/videohub/${item.id}/publish`, { body: { platforms: sel, caption: caption.trim(), ...(when === 'later' ? { local, timezone: 'Europe/Istanbul' } : {}) } });
      toast(r.moved ? `O gün Instagram'da başka video olduğu için ${fmtDate(r.publish_at)} saatine kaydırıldı.` : when === 'later' ? `Planlandı: ${fmtDate(r.publish_at)}` : 'Paylaşım başladı; durum birkaç dakika içinde güncellenir.');
      done();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      {!targets.length && <p className="faint">Bağlı paylaşım hesabı yok. Entegrasyonlar sayfasından Instagram / YouTube / TikTok bağlayın.</p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        {targets.map((p) => (
          <label key={p} className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={sel.includes(p)} onChange={(e) => setSel(e.target.checked ? [...sel, p] : sel.filter((x) => x !== p))} />{P_NAME[p]}
          </label>
        ))}
      </div>
      {sel.includes('tiktok') && <p className="faint">TikTok uygulama onayı gelene kadar TikTok paylaşımları yalnızca hesap sahibine görünür.</p>}
      <Field label={`Paylaşım metni · ${caption.length}/2200`} hint="Tüm platformlarda açıklama olarak kullanılır. YouTube başlığı kartın başlığıdır.">
        <textarea rows={10} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} />
      </Field>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} />Hemen</label>
        <label className="row" style={{ gap: 6 }}><input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} />İleri saat</label>
        {when === 'later' && <input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />}
      </div>
      <div className="row"><Btn className="btn sm primary" loading={busy} onClick={go}>Onayla ve paylaş</Btn><button className="btn sm ghost" onClick={cancel}>Vazgeç</button></div>
    </div>
  );
}

function VideoCard({ item, targets, reload }: { item: any; targets: string[]; reload: () => void }) {
  const { can } = useApp();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [ist, icls] = ITEM_ST[item.status] ?? [item.status, ''];
  const jobs: { platform: string; status: string; error?: string }[] = [
    ...(item.ig ? [{ platform: 'instagram', status: item.ig.status, error: item.ig.error }] : []),
    ...(item.social ?? []),
  ];
  const editable = ['draft', 'review', 'failed'].includes(item.status);
  const [full, setFull] = useState(false);
  const [reup, setReup] = useState<number | null>(null);
  const [seoBusy, setSeoBusy] = useState(false);
  async function writeSeo() {
    setSeoBusy(true);
    try { await api(`/api/ws/videohub/${item.id}/seo`, { body: {} }); toast('Yapay zekâ yazmaya başladı; 1 dakika içinde kartta görünür.'); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setSeoBusy(false); }
  }
  const seo = item.seo;
  const writing = !!seo?.pending && Date.now() - new Date(seo.started_at).getTime() < 4 * 60000;
  const ready = !!seo?.generated_at;
  return (
    <div className="card stack">
      {item.preview ? (
        <video src={item.preview} controls preload="none" playsInline style={{ width: '100%', maxHeight: 360, borderRadius: 10, background: '#000' }} />
      ) : (
        <div className="stack" style={{ padding: 22, textAlign: 'center', background: 'var(--surface-2)', borderRadius: 10, alignItems: 'center' }}>
          <span className="faint">{item.missing ? 'Video dosyası sunucuda bulunamadı. Aynı videoyu yeniden yükleyin; başarısız paylaşımlar kendiliğinden tekrar denenir.' : 'Video yüklenmemiş'}</span>
          {can('content.write') && (
            <label className="btn sm primary" style={{ cursor: 'pointer' }}>
              {reup != null ? `Yükleniyor %${reup}` : 'Videoyu yeniden yükle'}
              <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" hidden disabled={reup != null} onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return;
                setReup(0);
                try {
                  await uploadVideo(item.id, f, setReup);
                  if (jobs.some((j) => j.status === 'failed' && j.platform !== 'instagram')) await api(`/api/ws/videohub/${item.id}/retry`, { body: {} }).catch(() => {});
                  toast('Video yüklendi; başarısız paylaşımlar yeniden deneniyor.'); reload();
                } catch (er: any) { toast(er.message, 'err'); } finally { setReup(null); }
              }} />
            </label>
          )}
        </div>
      )}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><b>{item.title}</b><div className="faint">{item.uploader ?? 'Ekip'} · {fmtDate(item.created_at)}</div></div>
        <span className={`badge ${icls}`}>{ist}</span>
      </div>
      {writing ? <span className="badge info">✨ Yapay zekâ başlık ve açıklamayı yazıyor…</span>
      : seo?.error ? <span className="badge err" title={seo.error}>SEO metni yazılamadı: {String(seo.error).slice(0, 90)}</span>
      : ready ? (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="badge ok">✨ SEO/GEO metni hazır · {String(item.caption ?? '').length} karakter</span>
          {(seo.keywords ?? []).slice(0, 4).map((k: string) => <span key={k} className="badge">{k}</span>)}
        </div>
      ) : editable && <span className="badge warn">SEO metni henüz yazılmadı</span>}
      {jobs.some((j: any) => j.platform === 'tiktok' && String(j.external_id ?? '').startsWith('taslak:')) && (
        <div className="stack" style={{ gap: 6, padding: 10, borderRadius: 10, background: 'rgba(255,196,0,.08)', border: '1px solid rgba(255,196,0,.3)' }}>
          <p style={{ margin: 0, fontSize: 13 }}><b>TikTok'ta açıklama yok:</b> TikTok, onaydan geçmemiş uygulamaların taslak videosuna açıklama eklemeye izin vermiyor. Aşağıdan açıklamayı kopyalayın, TikTok'ta taslağı açıp yapıştırın ve Paylaş'a basın.</p>
          <div className="row"><button className="btn sm primary" onClick={async () => {
            const t = String(item.seo?.platforms?.tiktok || item.caption || '');
            try { await navigator.clipboard.writeText(t); toast('TikTok açıklaması kopyalandı. iPhone aynı Apple hesabındaysa telefonda doğrudan yapıştırabilirsiniz.'); }
            catch { prompt('Açıklamayı kopyalayın:', t); }
          }}>📋 TikTok açıklamasını kopyala</button></div>
        </div>
      )}
      {item.caption && (
        <div>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.5 }}>{full || item.caption.length <= 220 ? item.caption : item.caption.slice(0, 220) + '…'}</p>
          {item.caption.length > 220 && <button className="btn sm ghost" style={{ padding: '2px 0' }} onClick={() => setFull(!full)}>{full ? 'Kısalt' : 'Açıklamanın tamamı'}</button>}
        </div>
      )}
      {item.scheduled_at && item.status === 'scheduled' && <p className="faint" style={{ margin: 0 }}>Paylaşım saati: {fmtDate(item.scheduled_at)}</p>}
      {jobs.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {jobs.map((j: any) => { const [l, c] = j.platform === 'tiktok' && (j.status === 'awaiting_user' || String(j.external_id ?? '').startsWith('taslak:')) ? ['Taslak gönderildi · uygulamadan paylaşın', 'warn'] : (ST[j.status] ?? [j.status, '']); return <span key={j.platform} className={`badge ${c}`} title={j.error ?? ''}>{P_NAME[j.platform] ?? j.platform}: {l}</span>; })}
        </div>
      )}
      {jobs.filter((j) => j.status === 'failed' && j.error).map((j) => <p key={j.platform} className="faint" style={{ margin: 0 }}>{P_NAME[j.platform]}: {j.error}</p>)}
      {open ? (
        <PublishPanel item={item} targets={targets} cancel={() => setOpen(false)} done={() => { setOpen(false); reload(); }} />
      ) : (
        <div className="row">
          {can('content.approve') && editable && item.preview && <button className="btn sm primary" onClick={() => setOpen(true)}>Paylaş</button>}
          {can('content.write') && editable && !writing && <Btn className={`btn sm ${ready ? '' : 'primary'}`} loading={seoBusy} onClick={writeSeo}>{ready ? '✨ Yeniden yaz' : '✨ SEO metni yaz'}</Btn>}
          {can('content.approve') && jobs.some((j) => j.status === 'failed' && j.platform !== 'instagram') && <button className="btn sm" onClick={async () => {
            try { const r = await api<any>(`/api/ws/videohub/${item.id}/retry`, { body: {} }); toast(`Yeniden deneniyor: ${r.retried.map((p: string) => P_NAME[p] ?? p).join(', ')}`); reload(); } catch (e: any) { toast(e.message, 'err'); }
          }}>Başarısızları tekrar dene</button>}
          {item.preview && <a className="btn sm" href={item.preview} download>İndir</a>}
          {editable && can('content.write') && <button className="btn sm ghost" onClick={async () => {
            if (!confirm('Video silinsin mi? Bu işlem geri alınamaz.')) return;
            try { await api(`/api/ws/videohub/${item.id}`, { method: 'DELETE' }); toast('Video silindi'); reload(); } catch (e: any) { toast(e.message, 'err'); }
          }}>Sil</button>}
        </div>
      )}
    </div>
  );
}

export function VideoHub() {
  const { can } = useApp();
  const { data, error, loading, reload } = useApi<any>('/api/ws/videohub');
  const anyWriting = (data?.items ?? []).some((i: any) => i.seo?.pending && Date.now() - new Date(i.seo.started_at).getTime() < 4 * 60000);
  React.useEffect(() => {
    if (!anyWriting) return;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [anyWriting]);
  const [tab, setTab] = useState<'all' | 'draft' | 'done'>('all');
  if (error) return <ErrorBox error={error} retry={reload} />;
  const items: any[] = data?.items ?? [];
  const shown = items.filter((i) => tab === 'all' || (tab === 'draft' ? ['draft', 'review', 'failed'].includes(i.status) : ['approved', 'scheduled', 'published'].includes(i.status)));
  return (
    <div className="stack">
      <PageHead title="Diğer platformlarda paylaş" desc="Videoyu bir kez yükleyin: RGN AI açıklamayı yazar ve TikTok, YouTube, Threads (bağlıysa Pinterest) hesaplarına tek seferde gönderir. Instagram ve Facebook'u siz paylaşırsınız; burada yer almaz. TikTok videoyu taslak olarak alır, uygulamadan Paylaş'a basmanız gerekir." />
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <span className="faint">Bağlı hesaplar:</span>
        {(data?.targets ?? []).length ? data.targets.map((t: string) => <span key={t} className="badge ok">{P_NAME[t]}</span>) : <span className="badge warn">Bağlı hesap yok</span>}
      </div>
      {can('content.write') && <UploadBox reload={reload} targets={data?.targets ?? []} />}
      <div className="row" style={{ gap: 6 }}>
        {([['all', 'Tümü'], ['draft', 'Paylaşılmadı'], ['done', 'Planlı / yayımlandı']] as const).map(([k, l]) => (
          <button key={k} className={`btn sm ${tab === k ? 'primary' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
        <button className="btn sm ghost" onClick={reload}>Yenile</button>
      </div>
      {loading && !data ? <Loading /> : !shown.length ? (
        <Empty title="Henüz video yok">İlk videoyu yukarıdan yükleyin; ekipteki herkes burada görür.</Empty>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {shown.map((i) => <VideoCard key={i.id} item={i} targets={data?.targets ?? []} reload={reload} />)}
        </div>
      )}
    </div>
  );
}
