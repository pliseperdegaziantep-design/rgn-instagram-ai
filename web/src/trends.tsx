// Trend radarı: rakip ve sektör trendleri (kaynaklı) + işe uyarlama önerileri
import React, { useEffect, useState } from 'react';
import { api, useApi, go, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Empty, Loading, ErrorBox, Field, Btn } from './ui';

const KIND_TR: Record<string, string> = {
  rakip_hamlesi: 'Rakip hamlesi',
  icerik_formati: 'İçerik formatı',
  konu: 'Konu',
  kampanya: 'Kampanya',
  mevsimsel: 'Mevsimsel',
  sektor: 'Sektör gelişmesi',
};
const RUN_TR: Record<string, string> = { running: 'Çalışıyor', done: 'Tamamlandı', failed: 'Başarısız' };

export function Trends() {
  const { can } = useApp();
  const toast = useToast();
  const [filter, setFilter] = useState('new');
  const d = useApi<any>(`/api/ws/trends?status=${filter}`, [filter]);
  const [busy, setBusy] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const running = d.data?.runs?.[0]?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(d.reload, 8000);
    return () => clearInterval(t);
  }, [running]);

  const scan = async () => {
    setBusy('scan');
    try {
      await api('/api/ws/trends/scan', { method: 'POST' });
      toast('Tarama başladı. Web araması ve analiz birkaç dakika sürebilir.');
      d.reload();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setBusy('');
    }
  };
  const act = async (id: string, what: 'adopt' | 'dismiss') => {
    setBusy(id + what);
    try {
      const r = await api(`/api/ws/trends/${id}/${what}`, { method: 'POST' });
      if (what === 'adopt') {
        toast('İçerik taslağı oluşturuldu.');
        go(`/icerik/${r.content_item_id}`);
      } else d.reload();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <PageHead
        title="Trend radarı"
        desc="Yapay zekâ rakiplerinizi ve sektörünüzü web aramasıyla (Meta bağlıysa gerçek rakip Reels verisiyle de) tarar; her trendi kaynağıyla gösterir ve işinize uyarlanmış fikir önerir. Kaynağı doğrulanamayan öneriler otomatik atılır."
      >
        {can('research.write') && <button className="btn" onClick={() => setShowSettings(!showSettings)}>Takip ayarları</button>}
        {can('research.write') && <Btn className="btn primary" loading={busy === 'scan' || running} onClick={scan}>{running ? 'Taranıyor…' : 'Şimdi tara'}</Btn>}
      </PageHead>
      {showSettings && <Settings onSaved={() => setShowSettings(false)} />}
      {d.data?.ai && !d.data.ai.configured && <div className="badge err" style={{ marginBottom: 12 }}>Yapay zekâ bağlı değil; tarama yapılamaz.</div>}
      {d.data?.ai?.mock && <div className="badge" style={{ marginBottom: 12 }}>TEST modu: sonuçlar sahte veridir.</div>}
      <div className="row" style={{ gap: 6, marginBottom: 12 }}>
        {[['new', 'Yeni'], ['adopted', 'Uyarlananlar'], ['dismissed', 'Gizlenenler']].map(([k, l]) => (
          <button key={k} className={`btn sm ${filter === k ? 'primary' : ''}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      {d.loading && !d.data ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : (
        <div className="grid split wide">
          <div className="stack">
            {d.data.items.length === 0 ? (
              <Empty title={filter === 'new' ? 'Henüz yeni trend yok' : 'Bu listede kayıt yok'}>
                {filter === 'new' ? 'Takip ayarlarına rakiplerinizi ve konularınızı ekleyip "Şimdi tara"ya basın. Radar ayrıca haftada bir kendiliğinden tarar.' : null}
              </Empty>
            ) : d.data.items.map((t: any) => (
              <div key={t.id} className="card stack">
                <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <span className="badge">{KIND_TR[t.kind] ?? t.kind}</span>{' '}
                    {t.competitor && <span className="badge">{t.competitor}</span>}{' '}
                    <span className="faint">güven %{Math.round(Number(t.confidence) * 100)} · {fmtDate(t.created_at)}</span>
                    {t.is_mock && <span className="badge"> TEST</span>}
                  </div>
                </div>
                <h3 style={{ margin: 0 }}>{t.title}</h3>
                <p style={{ margin: 0 }}>{t.summary}</p>
                {t.why && <p className="faint" style={{ margin: 0 }}><b>Neden önemli:</b> {t.why}</p>}
                <div className="card" style={{ background: 'var(--bg2, transparent)' }}>
                  <b>İşinize uyarlama</b>
                  <p style={{ margin: '6px 0' }}>{t.adaptation.idea}</p>
                  {t.adaptation.hook && <p style={{ margin: '4px 0' }}><b>Kanca:</b> {t.adaptation.hook}</p>}
                  {t.adaptation.format && <p className="faint" style={{ margin: '4px 0' }}>Format: {t.adaptation.format}{t.adaptation.cta ? ` · Çağrı: ${t.adaptation.cta}` : ''}</p>}
                  {t.adaptation.caution && <p className="faint" style={{ margin: '4px 0' }}>Dikkat: {t.adaptation.caution}</p>}
                </div>
                <div>
                  <b className="faint">Kaynaklar</b>
                  <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                    {t.evidence.map((e: any, i: number) => (
                      <li key={i}>
                        {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer nofollow">{e.title}</a> : e.title}
                        {e.type === 'instagram' && <span className="badge ok"> gerçek Instagram verisi</span>}
                        {e.page_age && <span className="faint"> · {e.page_age}</span>}
                        {e.note && <div className="faint">{e.note}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
                {t.status === 'new' && can('content.write') && (
                  <div className="row" style={{ gap: 8 }}>
                    <Btn className="btn primary sm" loading={busy === t.id + 'adopt'} onClick={() => act(t.id, 'adopt')}>İçerik taslağına dönüştür</Btn>
                    <Btn className="btn sm" loading={busy === t.id + 'dismiss'} onClick={() => act(t.id, 'dismiss')}>Gizle</Btn>
                  </div>
                )}
                {t.content_item_id && <a href={`#/icerik/${t.content_item_id}`}>Oluşturulan taslak →</a>}
              </div>
            ))}
          </div>
          <div className="card stack" style={{ alignSelf: 'start' }}>
            <b>Son taramalar</b>
            {d.data.runs.length === 0 ? <p className="faint">Henüz tarama yok.</p> : d.data.runs.map((r: any) => (
              <div key={r.id} style={{ borderTop: '1px solid var(--line, #8883)', paddingTop: 6 }}>
                <span className={`badge ${r.status === 'done' ? 'ok' : r.status === 'failed' ? 'err' : ''}`}>{RUN_TR[r.status] ?? r.status}</span>{' '}
                <span className="faint">{fmtDate(r.created_at)} · {r.trigger === 'schedule' ? 'otomatik' : 'elle'}</span>
                {r.status === 'done' && <div className="faint">{r.searches} web araması, {r.n_sources} kaynak · {r.kept} trend kaydedildi{r.dropped ? `, ${r.dropped} kaynaksız öneri atıldı` : ''} · ${Number(r.cost_usd).toFixed(3)}</div>}
                {r.error && <div className="faint">{r.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function Settings({ onSaved }: { onSaved: () => void }) {
  const toast = useToast();
  const s = useApi<any>('/api/ws/trends/settings');
  const [f, setF] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (s.data && !f) setF({ ...s.data, topicsText: s.data.topics.join(', '), competitors: s.data.competitors.length ? s.data.competitors : [{ name: '', website: '', instagram: '' }] });
  }, [s.data]);
  if (!f) return <Loading />;
  const setC = (i: number, k: string, v: string) => setF({ ...f, competitors: f.competitors.map((c: any, j: number) => (j === i ? { ...c, [k]: v } : c)) });
  const save = async () => {
    setSaving(true);
    try {
      await api('/api/ws/trends/settings', {
        method: 'PUT',
        body: {
          enabled: f.enabled,
          cadence: f.cadence,
          region: f.region,
          topics: f.topicsText.split(',').map((x: string) => x.trim()).filter((x: string) => x.length >= 2),
          competitors: f.competitors.filter((c: any) => c.name?.trim()).map((c: any) => ({ name: c.name.trim(), website: c.website ?? '', instagram: c.instagram ?? '' })),
        },
      });
      toast('Takip ayarları kaydedildi.');
      onSaved();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="card stack" style={{ marginBottom: 14 }}>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Otomatik tarama açık</label>
        <Field label="Sıklık">
          <select value={f.cadence} onChange={(e) => setF({ ...f, cadence: e.target.value })}>
            <option value="weekly">Haftalık</option>
            <option value="daily">Günlük (daha fazla maliyet)</option>
          </select>
        </Field>
        <Field label="Bölge"><input value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} /></Field>
      </div>
      <Field label="Takip edilecek konular" hint="Virgülle ayırın. Örn: plise perde, sineklik, ev dekorasyonu">
        <input value={f.topicsText} onChange={(e) => setF({ ...f, topicsText: e.target.value })} />
      </Field>
      <b>Rakipler</b>
      {f.competitors.map((c: any, i: number) => (
        <div key={i} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input placeholder="Firma adı" value={c.name ?? ''} onChange={(e) => setC(i, 'name', e.target.value)} />
          <input placeholder="web sitesi (isteğe bağlı)" value={c.website ?? ''} onChange={(e) => setC(i, 'website', e.target.value)} />
          <input placeholder="@instagram (isteğe bağlı)" value={c.instagram ?? ''} onChange={(e) => setC(i, 'instagram', e.target.value)} />
          <button className="btn sm" onClick={() => setF({ ...f, competitors: f.competitors.filter((_: any, j: number) => j !== i) })}>Kaldır</button>
        </div>
      ))}
      {f.competitors.length < 15 && <button className="btn sm" onClick={() => setF({ ...f, competitors: [...f.competitors, { name: '', website: '', instagram: '' }] })}>+ Rakip ekle</button>}
      <p className="faint" style={{ margin: 0 }}>Instagram rakip verisi (izlenme, öne çıkan Reels) Meta bağlantısı kurulunca Instagram › Rakipler sekmesinden eklenen hesaplar için gerçek ölçümle gelir. Web taraması Meta olmadan da çalışır.</p>
      <div><Btn className="btn primary" loading={saving} onClick={save}>Kaydet</Btn></div>
    </div>
  );
}
