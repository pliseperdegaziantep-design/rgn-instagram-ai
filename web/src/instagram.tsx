// Instagram: hesap bağlantısı, sektör tanıma, Reels analizi, rakipler, hashtag, deneyler, haftalık plan
import React, { useEffect, useState } from 'react';
import { api, useApi, go, useToast, fmtDate, fmtNum } from './lib';
import { useApp } from './main';
import { PageHead, Empty, Loading, ErrorBox, Field, Btn } from './ui';

const TABS = [
  ['hesap', 'Hesap'],
  ['reels', 'Reels analizi'],
  ['rakipler', 'Rakipler'],
  ['hashtag', 'Hashtag'],
  ['deneyler', 'Deneyler'],
  ['plan', 'Haftalık plan'],
] as const;
const pct = (v: number | null | undefined) => (v == null ? '—' : (v * 100).toFixed(1) + '%');
const LABEL: Record<string, [string, string]> = {
  kazanan: ['Kazanan', 'ok'], zayif: ['Zayıf', 'err'], erken: ['Henüz erken', ''], az_veri: ['Az veri', ''], veri_yok: ['Veri yok', ''], normal: ['Normal', ''],
};
const FIELD_TR: Record<string, string> = { industry: 'Sektör', brand_description: 'Marka açıklaması', target_audience: 'Hedef kitle', tone_of_voice: 'İletişim dili' };

export function Instagram() {
  const toast = useToast();
  const [tab, setTab] = useState<string>('hesap');
  const st = useApi<any>('/api/ws/instagram');
  useEffect(() => {
    const p = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    if (p.get('baglandi')) toast(`Bağlandı: ${p.get('baglandi')}. Veriler ve sektör tespiti birkaç dakika içinde gelir.`);
    if (p.get('hata')) toast(p.get('hata')!, 'err');
  }, []);
  return (
    <>
      <PageHead title="Instagram" desc="Hesabınız bağlıyken Reels performansı, rakipler ve hashtag verisi gerçek Meta verisiyle çekilir; yapay zekâ bu veriden haftalık Reels planı ve deney üretir. Tahminler 'tahmin' olarak işaretlenir." />
      <div className="row" role="tablist" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`btn sm ${tab === k ? 'primary' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {st.loading && !st.data ? <Loading /> : st.error ? <ErrorBox error={st.error} retry={st.reload} /> : (
        <>
          {tab === 'hesap' && <Account s={st.data} reload={st.reload} />}
          {tab === 'reels' && <Reels />}
          {tab === 'rakipler' && <Competitors s={st.data} />}
          {tab === 'hashtag' && <Hashtags s={st.data} />}
          {tab === 'deneyler' && <Experiments />}
          {tab === 'plan' && <Plan s={st.data} />}
        </>
      )}
    </>
  );
}

function Account({ s, reload }: { s: any; reload: () => void }) {
  const { can } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const run = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key);
    try { await fn(); toast(ok); reload(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  return (
    <div className="stack">
      {!s.configured && (
        <div className="card stack">
          <h2>Meta uygulaması henüz kurulmadı</h2>
          <p className="muted">{s.setup_needed}</p>
          <div className="faint">Kurulumda gerekecek adresler — Yönlendirme: <code>{s.redirect_uri}</code> · Webhook: <code>{s.webhook_url}</code></div>
        </div>
      )}
      {s.configured && can('integrations.manage') && (
        <div className="card row between">
          <div><b>Instagram Profesyonel hesabı bağla</b><div className="faint">Facebook ile giriş yapılır; Instagram hesabının bir Facebook Sayfasına bağlı olması gerekir.</div></div>
          <div className="row">
            {s.accounts.length > 0 && <Btn className="btn" loading={busy === "sync"} onClick={() => run('sync', () => api('/api/ws/instagram/sync', { method: 'POST' }), 'Senkron başlatıldı')}>Şimdi senkronla</Btn>}
            <Btn className="btn primary" loading={busy === 'conn'} onClick={async () => { setBusy('conn'); try { const r = await api('/api/ws/instagram/connect', { method: 'POST' }); window.location.href = r.url; } catch (e: any) { toast(e.message, 'err'); setBusy(''); } }}>
              {s.accounts.length ? 'Yeniden bağla' : 'Bağla'}
            </Btn>
          </div>
        </div>
      )}
      {!s.accounts.length ? <div className="card"><Empty title="Bağlı hesap yok">Bağladığınızda sektörünüz yapay zekâyla otomatik tanınır.</Empty></div> : s.accounts.map((a: any) => {
        const p = a.ai_profile;
        return (
          <div key={a.id} className="card stack">
            <div className="row between">
              <div className="row">
                {a.profile_picture_url && <img src={a.profile_picture_url} alt="" width={44} height={44} style={{ borderRadius: '50%' }} />}
                <div><b>@{a.username}</b> <span className={`badge ${a.status === 'connected' ? 'ok' : 'err'}`}>{a.status === 'connected' ? 'Bağlı' : a.status === 'expired' ? 'Süresi doldu' : a.status}</span>
                  <div className="faint">{fmtNum(a.followers_count)} takipçi · {fmtNum(a.media_count)} gönderi · son senkron {a.last_synced_at ? fmtDate(a.last_synced_at) : 'bekleniyor'}{a.token_expires_at ? ` · bağlantı bitişi ${fmtDate(a.token_expires_at, undefined, false)}` : ''}</div></div>
              </div>
              {can('integrations.manage') && <button className="btn sm" onClick={() => confirm('Bağlantı kaldırılsın mı? Instagram görüşmeleri de silinir.') && run('del', () => api(`/api/ws/instagram/${a.id}`, { method: 'DELETE' }), 'Bağlantı kaldırıldı')}>Bağlantıyı kaldır</button>}
            </div>
            {a.last_error && <div className="badge err">{a.last_error}</div>}
            <div className="source-card stack">
              <div className="row between"><b>Yapay zekânın tanıdığı sektör</b>
                {can('integrations.manage') && <Btn className="btn sm" loading={busy === 'det'} onClick={() => run('det', () => api(`/api/ws/instagram/${a.id}/detect-profile`, { method: 'POST' }), 'Sektör yeniden tespit edildi')}>Yeniden tespit et</Btn>}
              </div>
              {!p ? <span className="faint">İlk senkrondan sonra otomatik yapılır…</span>
                : p.status === 'ai_not_configured' ? <span className="faint">Yapay zekâ bağlı olmadığı için tespit yapılamadı.</span>
                : p.status !== 'ok' ? <span className="faint">Tespit başarısız: {p.error}</span>
                : (
                  <>
                    <div><b>{p.industry}</b>{p.sub_sector ? ` — ${p.sub_sector}` : ''} <span className="badge">tahmin · güven {Math.round(p.confidence * 100)}%</span></div>
                    <div className="grid g2">
                      {(['brand_description', 'target_audience', 'tone_of_voice'] as const).map((f) => <div key={f}><div className="faint">{FIELD_TR[f]}</div>{p[f]}</div>)}
                      {p.products?.length > 0 && <div><div className="faint">Ürün/hizmet</div>{p.products.join(', ')}</div>}
                      {p.locations?.length > 0 && <div><div className="faint">Konum</div>{p.locations.join(', ')}</div>}
                    </div>
                    {p.evidence?.length > 0 && <details><summary className="faint">Dayanak ({p.source})</summary><ul>{p.evidence.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul></details>}
                    {p.applied_fields?.length > 0 && <div className="faint">Boş olduğu için otomatik dolduruldu: {p.applied_fields.map((f: string) => FIELD_TR[f]).join(', ')}</div>}
                    {can('workspace.update') && (
                      <div className="row"><button className="btn sm" onClick={() => confirm('Mevcut marka bilgilerinin üzerine bu tahmin yazılsın mı?') && run('apply', () => api(`/api/ws/instagram/${a.id}/apply-profile`, { body: { fields: ['industry', 'brand_description', 'target_audience', 'tone_of_voice'] } }), 'Marka profiline uygulandı')}>Tümünü marka profiline uygula</button></div>
                    )}
                    {p.competitor_hashtags?.length > 0 && <div className="faint">Rakip/sektör keşfi için önerilen hashtag'ler: {p.competitor_hashtags.map((h: string) => '#' + h).join(' ')}</div>}
                  </>
                )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Reels() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/instagram/reels');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const s = data.summary;
  return (
    <div className="stack">
      <div className="grid g4">
        <div className="card"><div className="faint">Reels</div><b>{s.total}</b> <span className="faint">({s.mature} olgun)</span></div>
        <div className="card"><div className="faint">Medyan izlenme</div><b>{s.median_views == null ? '—' : fmtNum(s.median_views)}</b></div>
        <div className="card"><div className="faint">Medyan paylaşım oranı</div><b>{pct(s.median_share_rate)}</b></div>
        <div className="card"><div className="faint">Medyan ort. izlenme süresi</div><b>{s.median_avg_watch_s ?? '—'} sn</b></div>
      </div>
      {s.note && <div className="faint">{s.note}</div>}
      {data.hooks?.length > 0 && (
        <div className="card stack"><h2>Hangi kanca işliyor?</h2>
          <table className="t"><thead><tr><th>Kanca türü</th><th>Reel</th><th>Medyana göre</th><th>Güven</th></tr></thead>
            <tbody>{data.hooks.map((h: any) => <tr key={h.hook}><td>{h.hook}</td><td>{h.n}</td><td>{h.median_views_ratio}x</td><td>{h.confidence}</td></tr>)}</tbody></table>
          <div className="faint">Kanca türleri yapay zekâ tahminidir; az örnekte sonuç yanıltıcı olabilir.</div>
        </div>
      )}
      <div className="card">
        <div className="row between"><h2>Reels</h2>{can('tasks.run') && <button className="btn sm" onClick={async () => { await api('/api/ws/growth/tag', { method: 'POST' }); toast('Etiketleme başlatıldı'); }}>Kanca/konu etiketle</button>}</div>
        {!data.reels.length ? <Empty title="Henüz Reels verisi yok">Hesap bağlanıp senkron tamamlanınca burada görünür.</Empty> : (
          <div style={{ overflowX: 'auto' }}><table className="t"><thead><tr><th>Reel</th><th>Tarih</th><th>İzlenme</th><th>Medyana göre</th><th>Paylaşım</th><th>Kayıt</th><th>Ort. süre</th><th>Durum</th></tr></thead>
            <tbody>{data.reels.map((r: any) => (
              <tr key={r.id}>
                <td style={{ maxWidth: 320 }}><a href={r.permalink} target="_blank" rel="noreferrer noopener">{(r.caption ?? '(açıklama yok)').slice(0, 90)}</a>{r.ai_tags && <div className="faint">{r.ai_tags.hook_type} · {r.ai_tags.topic}</div>}</td>
                <td>{fmtDate(r.posted_at, undefined, false)}</td><td>{r.views == null ? '—' : fmtNum(r.views)}</td><td>{r.views_ratio == null ? '—' : r.views_ratio + 'x'}</td>
                <td>{pct(r.share_rate)}</td><td>{pct(r.save_rate)}</td><td>{r.avg_watch_time_s == null ? "—" : r.avg_watch_time_s + " sn"}</td>
                <td><span className={`badge ${LABEL[r.label]?.[1] ?? ''}`}>{LABEL[r.label]?.[0] ?? r.label}</span></td>
              </tr>
            ))}</tbody></table></div>
        )}
      </div>
    </div>
  );
}

function Competitors({ s }: { s: any }) {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/competitors');
  const [u, setU] = useState('');
  const [busy, setBusy] = useState(false);
  const hints: string[] = s.accounts?.[0]?.ai_profile?.competitor_search_terms ?? [];
  return (
    <div className="stack">
      {can('research.write') && (
        <form className="card stack" onSubmit={async (e) => { e.preventDefault(); try { await api('/api/ws/competitors', { body: { username: u } }); setU(''); toast('Rakip eklendi; veriler birazdan gelir'); setTimeout(reload, 2500); } catch (e: any) { toast(e.message, 'err'); } }}>
          <div className="row"><Field label="Rakip Instagram kullanıcı adı"><input value={u} onChange={(e) => setU(e.target.value)} placeholder="@rakiphesap" /></Field><button className="btn primary" type="submit" style={{ alignSelf: 'end' }}>Ekle</button></div>
          <div className="faint">Meta yalnızca İşletme/İçerik Üretici hesaplarının herkese açık verisini paylaşır. {hints.length ? `Instagram'da şu aramalarla rakip bulabilirsiniz: ${hints.join(', ')}` : ''}</div>
        </form>
      )}
      <div className="card row between"><div><b>Otomatik rakip keşfi</b><div className="faint">Sistem, Instagram'da aynı ürünü satan hesapları haftada iki kez kendiliğinden bulur ve takibe alır (en fazla 60 hesap); veriler 6 saatte bir yenilenir. İlgisiz bulduğunuzu kaldırın, bir daha eklenmez.</div></div>{can('research.write') && <button className="btn" onClick={async () => { try { await api('/api/ws/competitors/discover', { method: 'POST' }); toast('Tarama başladı; yeni rakipler birkaç dakika içinde listeye düşer'); setTimeout(reload, 90000); } catch (e: any) { toast(e.message, 'err'); } }}>Şimdi tara</button>}</div>
      <div className="row"><Btn loading={busy} onClick={async () => { setBusy(true); try { const t = await api('/api/ws/growth/competitor-report', { method: 'POST' }); go(`/gorevler/${t.id}`); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }} className="btn primary" disabled={!can('tasks.run')}>Yapay zekâ rakip raporu üret</Btn></div>
      {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? <div className="card"><Empty title="Takip edilen rakip yok" /></div> : data!.map((c) => (
        <div key={c.id} className="card stack">
          <div className="row between">
            <div><b>@{c.username}</b> {c.name && <span className="faint">{c.name}</span>} {c.status !== 'ok' && <span className="badge err">{c.status === 'pending' ? 'Bekleniyor' : c.status === 'not_business' ? 'Profesyonel hesap değil' : 'Hata'}</span>}
              <div className="faint">{c.followers_count != null ? fmtNum(c.followers_count) + ' takipçi' : ''}{c.follower_growth != null ? ` (${c.follower_growth >= 0 ? '+' : ''}${fmtNum(c.follower_growth)} / ${c.follower_growth_days} gün)` : ''} · haftada {c.reels_per_week} Reel · medyan izlenme {c.median_views == null ? '—' : fmtNum(c.median_views)}</div>
              {c.last_error && <div className="faint">{c.last_error}</div>}</div>
            {can('research.write') && <button className="btn sm" onClick={async () => { await api(`/api/ws/competitors/${c.id}`, { method: 'DELETE' }); reload(); }}>Kaldır</button>}
          </div>
          {c.outliers.length > 0 && <div className="stack"><div className="faint">Öne çıkanlar (kendi medyanının ≥2 katı)</div>{c.outliers.map((o: any) => (
            <div key={o.id} className="source-card row between"><a href={o.permalink} target="_blank" rel="noreferrer noopener">{(o.caption ?? '(açıklama yok)').slice(0, 120)}</a><span className="badge ok">{o.ratio}x · {fmtNum(o.view_count)}</span></div>
          ))}</div>}
        </div>
      ))}
    </div>
  );
}

function Hashtags({ s }: { s: any }) {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/hashtags');
  const [t, setT] = useState('');
  const sugg: string[] = s.accounts?.[0]?.ai_profile?.competitor_hashtags ?? [];
  const search = async (tag: string) => { try { await api('/api/ws/hashtags', { body: { tag } }); setT(''); reload(); } catch (e: any) { toast(e.message, 'err'); } };
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  return (
    <div className="stack">
      {can('research.write') && (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); search(t); }}>
          <div className="row"><Field label="Hashtag ara" hint={`Instagram 7 günde 30 farklı hashtag'e izin verir. Kalan: ${data.remaining}`}><input value={t} onChange={(e) => setT(e.target.value)} placeholder="#pliseperde" /></Field><button className="btn primary" type="submit" style={{ alignSelf: 'end' }}>Ara</button></div>
          {sugg.length > 0 && <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}><span className="faint">Sektörünüze göre öneriler:</span>{sugg.map((h) => <button type="button" key={h} className="btn sm" onClick={() => search(h)}>#{h}</button>)}</div>}
        </form>
      )}
      <div className="card">{!data.media.length ? <Empty title="Henüz hashtag araması yok" /> : (
        <table className="t"><thead><tr><th>Hashtag</th><th>Tür</th><th>Gönderi</th><th>Beğeni</th><th>Yorum</th></tr></thead>
          <tbody>{data.media.map((m: any) => <tr key={m.id}><td>#{m.hashtag}</td><td>{m.kind === 'top' ? 'Popüler' : 'Yeni'}</td><td><a href={m.permalink} target="_blank" rel="noreferrer noopener">{(m.caption ?? '').slice(0, 90) || 'Gönderi'}</a></td><td>{m.like_count ?? '—'}</td><td>{m.comments_count ?? '—'}</td></tr>)}</tbody></table>
      )}</div>
    </div>
  );
}

const METRIC_TR: Record<string, string> = { views_ratio: 'İzlenme (medyanın katı)', share_rate: 'Paylaşım oranı', save_rate: 'Kayıt oranı', interactions_rate: 'Etkileşim oranı', avg_watch_time: 'Ort. izlenme süresi (sn)' };
const EXP_TR: Record<string, [string, string]> = { planned: ['Planlandı', ''], running: ['Sürüyor', ''], won: ['Kazandı', 'ok'], lost: ['Kaybetti', 'err'], inconclusive: ['Sonuçsuz', ''] };
function Experiments() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/experiments');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  return (
    <div className="stack">
      <div className="row between"><span className="faint">Her Reels bir deneydir. İçerik yayımlanıp 7 gün olgunlaşınca sonuç otomatik değerlendirilir; az veride "sonuçsuz" kalır.</span>
        {can('content.write') && <button className="btn sm" onClick={async () => { await api('/api/ws/experiments/evaluate', { method: 'POST' }); toast('Değerlendirildi'); reload(); }}>Şimdi değerlendir</button>}</div>
      {!data!.length ? <div className="card"><Empty title="Deney yok">Haftalık plan ürettiğinizde deneyler otomatik oluşur.</Empty></div> : data!.map((x) => (
        <div key={x.id} className="card stack">
          <div className="row between"><b>{x.title}</b><span className={`badge ${EXP_TR[x.status]?.[1] ?? ''}`}>{EXP_TR[x.status]?.[0] ?? x.status}</span></div>
          <div>{x.hypothesis}</div>
          <div className="faint">Değişken: {x.variable ?? '—'} · Ölçüt: {METRIC_TR[x.metric] ?? x.metric} ≥ {x.target}{x.result?.value != null ? ` · Sonuç: ${x.result.value}` : ''}{x.result?.note ? ` · ${x.result.note}` : ''}</div>
          {x.content_item_ids?.length > 0 && <div><a href={`#/icerik/${x.content_item_ids[0]}`}>İçeriği aç</a></div>}
          {['won', 'lost', 'inconclusive'].includes(x.status) && can('content.write') && (
            x.learned ? <div className="source-card">Öğrenilen: {x.learned}</div> : <LearnForm id={x.id} onDone={reload} />
          )}
        </div>
      ))}
    </div>
  );
}
function LearnForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [v, setV] = useState('');
  const toast = useToast();
  return (
    <form className="row" onSubmit={async (e) => { e.preventDefault(); await api(`/api/ws/experiments/${id}`, { method: 'PATCH', body: { learned: v } }); toast('Ders marka hafızası onayına gönderildi'); onDone(); }}>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Bu deneyden ne öğrendik?" style={{ flex: 1 }} /><button className="btn sm" type="submit" disabled={v.trim().length < 3}>Kaydet</button>
    </form>
  );
}

function Plan({ s }: { s: any }) {
  const { can } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ count: 5, focus: '' });
  const [offer, setOffer] = useState('');
  const [busy, setBusy] = useState('');
  const start = async (key: string, url: string, body: any) => {
    setBusy(key);
    try { const t = await api(url, { body }); if (t.ai && !t.ai.configured) toast('Yapay zekâ bağlı değil; görev beklemede kalacak.', 'err'); go(`/gorevler/${t.id}`); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  if (!can('tasks.run')) return <div className="card"><Empty title="Bu işlem için yetkiniz yok" /></div>;
  return (
    <div className="stack">
      <div className="card stack">
        <h2>Haftalık Reels planı</h2>
        <p className="muted">Kendi kazanan/zayıf Reels'leriniz, rakiplerin öne çıkan içerikleri, gözlemleriniz ve deney sonuçları kullanılır. Her Reel kanca, ekran yazısı, çekim planı, senaryo, açıklama ve ölçülebilir hedefle takvime taslak olarak düşer; yayımlamak için onay gerekir.</p>
        {!s.accounts?.length && <div className="faint">Instagram bağlı değil: plan genel ilkelere dayanır ve belirsizliği yüksek olur.</div>}
        <div className="grid g4">
          <Field label="Reels sayısı"><input type="number" min={1} max={14} value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })} /></Field>
          <div style={{ gridColumn: 'span 3' }}><Field label="Bu haftanın odağı (isteğe bağlı)"><input value={f.focus} onChange={(e) => setF({ ...f, focus: e.target.value })} placeholder="örn. yaz kampanyası, montaj kolaylığı" /></Field></div>
        </div>
        <div className="row"><Btn className="btn primary" loading={busy === 'plan'} onClick={() => start('plan', '/api/ws/growth/plan', { count: f.count, focus: f.focus || undefined })}>Planı üret</Btn></div>
      </div>
      <div className="card stack">
        <h2>Reklam metni (kazanan Reels diliyle)</h2>
        <Field label="Teklif / kampanya"><input value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="örn. Ücretsiz ölçü ve montaj, Gaziantep içi" /></Field>
        <div className="row"><Btn className="btn" loading={busy === "ad"} onClick={() => start('ad', '/api/ws/growth/ad-copy', { offer, variations: 3 })} disabled={offer.trim().length < 3}>Varyasyon üret</Btn></div>
      </div>
    </div>
  );
}

/** İçerik düzenleyicide: Reels videosu yükleme ve onaylı içeriği Instagram'a gönderme */
export function IgPublishBox({ item, onChange }: { item: any; onChange: () => void }) {
  const { can } = useApp();
  const toast = useToast();
  const st = useApi<any>('/api/ws/instagram');
  const job = useApi<any>(`/api/ws/content/${item.id}/publish-instagram`);
  const [up, setUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const accounts = (st.data?.accounts ?? []).filter((a: any) => a.status === 'connected');
  useEffect(() => {
    if (!job.data || ['published', 'failed'].includes(job.data.status)) return;
    const t = setTimeout(() => { job.reload(); onChange(); }, 5000);
    return () => clearTimeout(t);
  }, [job.data]);
  if (!['reels_script', 'caption'].includes(item.format) || !accounts.length) return null;
  const J: Record<string, string> = { queued: 'Sırada', processing: 'Instagram videoyu işliyor', publishing: 'Yayımlanıyor', needs_check: 'Durum doğrulanıyor', published: 'Yayımlandı', failed: 'Başarısız' };
  return (
    <div className="card stack" style={{ background: 'var(--surface-2)' }}>
      <h3>{item.format === 'reels_script' && !item.ab_role ? <>Video <span className="badge a-hook">TikTok · YouTube · Threads</span></> : 'Instagram Reels'}</h3>
      {item.format === 'reels_script' && !item.ab_role && <p className="faint" style={{ margin: 0 }}>Video planlanan saatte TikTok, YouTube ve Threads'e RGN AI tarafından gönderilir. Instagram'ı siz paylaşırsınız; saati gelince bildirim gelir, Facebook'a Instagram kendisi aktarır.</p>}
      {item.auto_publish && !job.data && <p className="faint">Otomatik paylaşım açık: videoyu yüklediğiniz anda {item.scheduled_at ? fmtDate(item.scheduled_at) : 'hemen'} için sıraya alınır.{item.first_comment ? ' Yayından sonra ilk yorum eklenir (sabitlemeyi Instagram\'da elle yapın).' : ''}</p>}
      {job.data && <div><span className={`badge ${job.data.status === 'published' ? 'ok' : job.data.status === 'failed' ? 'err' : ''}`}>{J[job.data.status] ?? job.data.status}</span> <span className="faint">{fmtDate(job.data.publish_at)}{job.data.error ? ` · ${job.data.error}` : ''}</span></div>}
      {job.data && !['queued', 'failed'].includes(job.data.status) ? null : (
        <>
          {can('content.write') && (
            <label className="row">
              <span className="faint">{item.video_key ? 'Video yüklendi ✓ (değiştir)' : item.format === 'reels_script' ? 'A kancalı video (MP4/MOV, dikey)' : 'Reels videosu (MP4/MOV, dikey)'}</span>
              <input type="file" accept="video/mp4,video/quicktime" disabled={up} onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setUp(true);
                const fd = new FormData();
                fd.append('file', f);
                try { const r = await api(`/api/ws/content/${item.id}/video`, { form: fd }); toast(r?.auto_published ? `Video yüklendi; ${fmtDate(r.publish_at)} için paylaşım sırasında` : 'Video yüklendi'); job.reload(); onChange(); } catch (er: any) { toast(er.message, 'err'); } finally { setUp(false); }
              }} />
            </label>
          )}
          {can('content.approve') && !item.auto_publish && !job.data && ['approved', 'scheduled'].includes(item.status) && item.video_key && (
            <div className="row">
              <span className="faint">{item.scheduled_at && new Date(item.scheduled_at) > new Date() ? `Planlanan saatte (${fmtDate(item.scheduled_at)}) yayımlanır` : 'Hemen yayımlanır'}</span>
              <Btn className="btn primary" loading={busy} onClick={async () => {
                if (!confirm(`@${accounts[0].username} hesabında yayımlansın mı? Bu işlem herkese açık paylaşım yapar.`)) return;
                setBusy(true);
                try { await api(`/api/ws/content/${item.id}/publish-instagram`, { body: { ig_account_id: accounts[0].id } }); toast('Yayın sırasına alındı'); job.reload(); onChange(); } catch (er: any) { toast(er.message, 'err'); } finally { setBusy(false); }
              }}>Instagram'da yayımla</Btn>
            </div>
          )}
          {!['approved', 'scheduled'].includes(item.status) && <span className="faint">Yayımlamak için önce içeriği onaylayın.</span>}
        </>
      )}
    </div>
  );
}

/** İçerik düzenleyicide: B kancalı video — Instagram'da deneme olarak paylaşılır; ertesi gün tutarsa herkese ve diğer platformlara */
export function BHookBox({ item, onChange }: { item: any; onChange: () => void }) {
  // B kancası (deneme Reels) kaldırıldı: Instagram elle paylaşılıyor
  if (item) return null;
  const { can } = useApp();
  const toast = useToast();
  const [up, setUp] = useState(false);
  const b = item.b;
  const S: Record<string, [string, string]> = {
    testing: ['Deneme yayında · ertesi gün ölçülecek', ''], tuttu: ['Tuttu ✓ · herkese ve diğer platformlara gönderildi', 'ok'], bitti: ['Tutmadı · yalnızca denemede kaldı', 'err'],
    bekliyor: ['Yedekte · A ölçülünce karar verilecek', ''], gerek_yok: ['A tuttu · B gerekmedi', 'ok'],
  };
  const st = b?.status === 'published' ? (S[b.trial_status ?? ''] ?? ['Yayımlandı', 'ok']) : b?.has_media ? (b.status === 'scheduled' ? ['Deneme sırada', ''] : (S[b.trial_status ?? ''] ?? ['Video yüklendi', ''])) : null;
  return (
    <div className="card stack" style={{ background: 'var(--surface-2)', borderLeft: '5px solid #a06eff' }}>
      <h3>B kancası videosu <span className="badge b-hook">Yedek · A tutmazsa</span></h3>
      <p className="faint" style={{ margin: 0 }}>B videosu yedekte bekler. A paylaşıldıktan yaklaşık 24 saat sonra ölçülür: A hesap ortalamasını geçtiyse B paylaşılmaz. Geçemediyse B ilk boş güne Instagram <b>denemesi</b> olarak planlanır; o da tutarsa herkese açılır ve diğer platformlara gider. Günde en fazla 1 Instagram videosu gider.</p>
      {st && <div><span className={`badge ${st[1]}`}>{st[0]}</span>{b?.scheduled_at && b.status !== 'published' && <span className="faint"> · {fmtDate(b.scheduled_at)}</span>}{b?.trial_result?.views != null && <span className="faint"> · {b.trial_result.views} izlenme (medyan {b.trial_result.median_views})</span>}</div>}
      {can('content.write') && b?.status !== 'published' && (
        <label className="row">
          <span className="faint">{b?.has_media ? 'B videosu yüklendi ✓ (değiştir)' : 'B kancalı video (MP4/MOV, dikey)'}</span>
          <input type="file" accept="video/mp4,video/quicktime" disabled={up} onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setUp(true);
            const fd = new FormData();
            fd.append('file', f);
            try { const r = await api(`/api/ws/content/${item.id}/video?slot=b`, { form: fd }); toast('B videosu yedeğe alındı; A paylaşıldıktan ~24 saat sonra tutmazsa deneme olarak paylaşılacak.'); onChange(); }
            catch (er: any) { toast(er.message, 'err'); } finally { setUp(false); }
          }} />
        </label>
      )}
    </div>
  );
}
