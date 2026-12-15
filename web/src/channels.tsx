// Raporlar · kanal paneli: reklam harcaması ve site trafiği tek bakışta, sade ve okunur
import React, { useState } from 'react';
import { useApi, fmtNum } from './lib';

const tl = (v: number, cur = 'TRY') => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur || 'TRY', maximumFractionDigits: 0 }).format(v || 0);
const n = (v: any) => Number(v) || 0;

/** "GADS_A_GAZIANTEP_MONTAJ_20261025" → "Gaziantep Montaj" (+ etiket ve tarih) */
function prettyName(raw: string) {
  const s = String(raw ?? '');
  const date = s.match(/(20\d{2})(\d{2})(\d{2})/);
  let t = s.replace(/_?20\d{6}/, '').replace(/[_-]+/g, ' ').trim();
  const tags: string[] = [];
  t = t.replace(/\b(GADS|PPG|CLAUDE|GOOGLE|META|SEARCH|REELS?|WA|IG|VIDEO)\b/gi, (m) => { tags.push(m.toUpperCase()); return ''; });
  t = t.replace(/\b([ABCD]\d?|P\d|TR|GAZ|\dx\d+|\d+TL|SON\d|\dREEL)\b/gi, (m) => { tags.push(m.toUpperCase()); return ''; });
  // İngilizce küçük harf: "GAZIANTEP" → "gaziantep" (tr-TR "gazıantep" yapar)
  const words = t.split(/\s+/).filter(Boolean).map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()));
  let name = words.join(' ').replace(/Turkiye/g, 'Türkiye').replace(/Olcu/g, 'Ölçü').replace(/Yeni Musteri/g, 'Yeni Müşteri');
  if (!name) {
    // Ad yalnızca kısaltmalardan oluşuyorsa okunur bir ad üret: GOOGLE_TR_P4_SEARCH → "Türkiye arama"
    const parts = [tags.includes('GAZ') ? 'Gaziantep' : tags.includes('TR') ? 'Türkiye' : '', tags.includes('SEARCH') ? 'arama' : tags.some((x) => x.startsWith('REEL')) ? 'Reels' : 'kampanya'].filter(Boolean);
    name = parts.join(' ');
  }
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name, tags: tags.filter((x) => !['GOOGLE', 'META'].includes(x)).slice(0, 3), date: date ? `${date[3]}.${date[2]}` : null };
}

const GA_TR: Record<string, string> = {
  'Organic Social': 'Sosyal medya (organik)', Direct: 'Doğrudan', 'Paid Search': 'Google reklam', 'Organic Search': 'Google arama (organik)',
  Unassigned: 'Belirsiz', 'AI Assistant': 'Yapay zekâ asistanları', Referral: 'Başka siteler', 'Organic Video': 'Video (organik)',
  'Cross-network': 'Çapraz ağ', 'Paid Social': 'Sosyal medya reklamı', Email: 'E-posta', Display: 'Görüntülü reklam',
};

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'info' }) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--text)';
  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, marginTop: 4, color }}>{value}</div>
      {sub && <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Bar({ pct, color = 'var(--accent)' }: { pct: number; color?: string }) {
  return (
    <div style={{ background: 'var(--surface-2)', borderRadius: 99, height: 6, overflow: 'hidden', marginTop: 6 }}>
      <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, height: '100%', background: color, borderRadius: 99 }} />
    </div>
  );
}

type Row = { campaign: string; spend: number; clicks: number; result: number; extra?: string; currency?: string };

function CampaignTable({ title, icon, rows, resultLabel, note }: { title: string; icon: string; rows: Row[]; resultLabel: string; note: string }) {
  const [all, setAll] = useState(false);
  const total = rows.reduce((a, r) => a + r.spend, 0);
  const results = rows.reduce((a, r) => a + r.result, 0);
  const max = Math.max(...rows.map((r) => r.spend), 1);
  const sorted = [...rows].sort((a, b) => b.spend - a.spend);
  const shown = all ? sorted : sorted.slice(0, 6);
  const cur = rows[0]?.currency ?? 'TRY';
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between" style={{ alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
        <h3 style={{ margin: 0 }}>{icon} {title}</h3>
        <span className="faint">{tl(total, cur)} harcama · {fmtNum(results)} {resultLabel.toLocaleLowerCase('tr-TR')} · {results ? `${tl(total / results, cur)} / ${resultLabel.toLocaleLowerCase('tr-TR')}` : 'sonuç yok'}</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="t" style={{ minWidth: 560 }}>
          <thead><tr><th>Kampanya</th><th style={{ textAlign: 'right' }}>Harcama</th><th style={{ textAlign: 'right' }}>Tıklama</th><th style={{ textAlign: 'right' }}>{resultLabel}</th><th style={{ textAlign: 'right' }}>Sonuç başı</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const p = prettyName(r.campaign);
              const cpr = r.result ? r.spend / r.result : null;
              const dead = r.spend > 150 && !r.result;
              return (
                <tr key={r.campaign} title={r.campaign}>
                  <td style={{ minWidth: 220 }}>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <b>{p.name}</b>
                      {p.tags.map((t) => <span key={t} className="badge" style={{ fontSize: 10.5 }}>{t}</span>)}
                      {dead && <span className="badge warn" style={{ fontSize: 10.5 }}>Sonuç yok</span>}
                    </div>
                    <Bar pct={(r.spend / max) * 100} color={dead ? 'var(--warn)' : 'var(--accent)'} />
                    {(p.date || r.extra) && <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{p.date ? `Başlangıç ${p.date}` : ''}{p.date && r.extra ? ' · ' : ''}{r.extra ?? ''}</div>}
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{tl(r.spend, r.currency)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtNum(r.clicks)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: r.result ? 'var(--ok)' : 'var(--text-2)' }}>{fmtNum(r.result)}</td>
                  <td style={{ textAlign: 'right' }}>{cpr != null ? tl(cpr, r.currency) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sorted.length > 6 && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(!all)}>{all ? 'Daha az göster' : `Tüm kampanyalar (${sorted.length})`}</button>}
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>{note}</p>
    </div>
  );
}

export function ChannelData() {
  const { data } = useApi<any>('/api/ws/channels');
  if (!data) return null;
  const ga4 = data.ga4 ?? { channels: [] };
  const tiktok = data.tiktok ?? { videos: [], snapshots: [] };
  const gads: Row[] = (data.google_ads?.campaigns ?? []).map((c: any) => ({ campaign: c.campaign, spend: n(c.spend), clicks: n(c.clicks), result: n(c.conversions), currency: c.currency }));
  const meta: Row[] = (data.meta_ads?.campaigns ?? []).map((c: any) => ({ campaign: c.campaign, spend: n(c.spend), clicks: n(c.clicks), result: n(c.messages), currency: c.currency, extra: n(c.leads) ? `${n(c.leads)} form/lead` : undefined }));
  if (!ga4.channels.length && !tiktok.videos.length && !gads.length && !meta.length) return null;

  const gSpend = gads.reduce((a, r) => a + r.spend, 0), mSpend = meta.reduce((a, r) => a + r.spend, 0);
  const gConv = gads.reduce((a, r) => a + r.result, 0), mMsg = meta.reduce((a, r) => a + r.result, 0);
  const sessions = ga4.channels.reduce((a: number, c: any) => a + n(c.sessions), 0);
  const keyEv = ga4.channels.reduce((a: number, c: any) => a + n(c.key_events), 0);
  const deadSpend = [...gads, ...meta].filter((r) => r.spend > 150 && !r.result).reduce((a, r) => a + r.spend, 0);
  const maxSess = Math.max(...ga4.channels.map((c: any) => n(c.sessions)), 1);

  return (
    <div className="stack" style={{ gap: 14, marginBottom: 14 }}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <Kpi label="Toplam reklam harcaması" value={tl(gSpend + mSpend)} sub={`Google ${tl(gSpend)} · Meta ${tl(mSpend)}`} />
        <Kpi label="WhatsApp / Messenger mesajı" value={fmtNum(mMsg)} sub={mMsg ? `Mesaj başı ${tl(mSpend / mMsg)} (Meta)` : 'Meta reklamlarından'} tone="ok" />
        <Kpi label="Google dönüşümü" value={fmtNum(gConv)} sub={gConv ? `Dönüşüm başı ${tl(gSpend / gConv)}` : 'Henüz dönüşüm yok'} tone={gConv ? 'ok' : undefined} />
        <Kpi label="Site ziyareti (28 gün)" value={fmtNum(sessions)} sub={`${fmtNum(keyEv)} önemli işlem (arama, WhatsApp, form)`} />
        {deadSpend > 0 && <Kpi label="Sonuç getirmeyen harcama" value={tl(deadSpend)} sub="Sonuçsuz kampanyalar · gözden geçirin" tone="warn" />}
      </div>

      {gads.length > 0 && <CampaignTable title="Google Ads · son 30 gün" icon="🔎" rows={gads} resultLabel="Dönüşüm" note="Dönüşüm: Google Ads'te tanımlı hedefler (arama, WhatsApp tıklaması, form). Sarı işaretli kampanyalar 150 ₺'den fazla harcayıp sonuç getirmedi." />}
      {meta.length > 0 && <CampaignTable title="Meta (Instagram + Facebook) · son 30 gün" icon="📱" rows={meta} resultLabel="Mesaj" note="Mesaj: reklamdan başlayan WhatsApp / Messenger / Instagram konuşması. Satışa dönüşleri Ortak gelen kutusu ve Satış fırsatlarından izlenir." />}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        {ga4.channels.length > 0 && (
          <div className="card stack" style={{ gap: 10 }}>
            <div className="row between" style={{ alignItems: 'baseline' }}><h3 style={{ margin: 0 }}>🌐 Siteye nereden geliyorlar?</h3><span className="faint">28 gün · {fmtNum(sessions)} ziyaret</span></div>
            {[...ga4.channels].sort((a: any, b: any) => n(b.sessions) - n(a.sessions)).map((c: any) => (
              <div key={c.channel}>
                <div className="row between" style={{ fontSize: 13.5 }}>
                  <span><b>{GA_TR[c.channel] ?? c.channel}</b></span>
                  <span>{fmtNum(c.sessions)} ziyaret <span className="faint">· %{Math.round((n(c.sessions) / Math.max(sessions, 1)) * 100)}{n(c.key_events) ? ` · ${n(c.key_events)} işlem` : ''}</span></span>
                </div>
                <Bar pct={(n(c.sessions) / maxSess) * 100} color={n(c.key_events) ? 'var(--ok)' : 'var(--accent)'} />
              </div>
            ))}
            <p className="faint" style={{ margin: 0, fontSize: 12 }}>Yeşil çubuk: o kanaldan gelenler sitede arama, WhatsApp veya form gibi önemli bir işlem yaptı.</p>
          </div>
        )}
        {tiktok.videos.length > 0 && (
          <div className="card stack" style={{ gap: 8 }}>
            <div className="row between"><h3 style={{ margin: 0 }}>🎵 TikTok videoları</h3>{tiktok.snapshots.length > 0 && <span className="faint">{fmtNum(tiktok.snapshots.at(-1).followers)} takipçi</span>}</div>
            {[...tiktok.videos].sort((a: any, b: any) => n(b.view_count) - n(a.view_count)).slice(0, 8).map((v: any) => (
              <div key={v.video_id} className="row between" style={{ fontSize: 13.5 }}>
                <a href={v.share_url} target="_blank" rel="noreferrer noopener">{(v.title || v.description || 'Video').slice(0, 60)}</a>
                <span>{fmtNum(v.view_count)} izlenme</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
