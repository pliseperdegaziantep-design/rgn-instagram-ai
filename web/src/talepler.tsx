// Müşteri Talepleri — RGN AI'ya gelen talepler ve siteye (pliseperdegaziantep.com) iletim durumu.
// Ana kayıt sitedeki "Müşteri Talepleri"dir: aşama adları, sırası, sorumlu ve talep no oradan gelir (10 dk'da bir eşitlenir).
import React, { useState } from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox, Btn, Empty } from './ui';

const CHANNEL: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', site_sohbet: 'Site sohbet', whatsapp: 'WhatsApp',
  telefon: 'Telefon', eposta: 'E-posta', web_form: 'Web formu', pazaryeri: 'Pazaryeri', diger: 'Diğer',
};
const LOST: Record<string, string> = { fiyat: 'Fiyatı pahalı buldu', rakip: 'Başka yerden aldı', vazgecti: 'Vazgeçti', ulasilamadi: 'Ulaşılamadı', bolge_disi: 'Bölge dışı', urun_uygun_degil: 'Ürün uygun değil', diger: 'Diğer' };
const STAGE_TONE: Record<string, string> = { yeni: 'info', iletisim: '', kesif: 'warn', teklif: 'warn', siparis: 'ok', kayip: 'err' };

function SiteState({ l, onRetry, busy }: { l: any; onRetry: () => void; busy: boolean }) {
  if (l.status === 'iletildi')
    return <span className="badge ok" title={l.site_duplicate ? 'Bu telefonla sitede açık talep vardı; aynı talebe eklendi.' : undefined}>Siteye iletildi · Talep no {l.site_ref}{l.site_duplicate ? ' (mevcut talep)' : ''}</span>;
  if (l.status === 'bekliyor') return <span className="badge">Siteye gönderiliyor…</span>;
  return (
    <span className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <span className={`badge ${l.status === 'gecersiz' ? 'warn' : 'err'}`}>{l.status === 'gecersiz' ? 'Site kabul etmedi' : 'İletilemedi'}</span>
      {l.last_error && <span className="faint" style={{ fontSize: 12.5 }}>{l.last_error}</span>}
      <Btn className="btn sm" loading={busy} onClick={(e) => { e.stopPropagation(); onRetry(); }}>Tekrar dene</Btn>
    </span>
  );
}

export function Talepler() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/site-leads');
  const [stage, setStage] = useState<string>('acik');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  const stages: [string, string][] = data?.stages ?? [];
  const label = (s: string) => stages.find(([k]) => k === s)?.[1] ?? s;
  const items: any[] = data?.items ?? [];
  const count = (s: string) => items.filter((l) => l.site_stage === s).length;
  const shown = items.filter((l) => (stage === 'acik' ? !['siparis', 'kayip'].includes(l.site_stage) : stage === 'hepsi' ? true : l.site_stage === stage));
  const failed = items.filter((l) => l.status === 'hata' || l.status === 'gecersiz').length;

  async function retry(id: string) {
    setBusy(id);
    try { await api(`/api/ws/site-leads/${id}/retry`, { body: {} }); toast('Yeniden gönderiliyor.'); setTimeout(reload, 2500); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  }
  async function sync() {
    setBusy('sync');
    try { await api('/api/ws/site-leads/sync', { body: {} }); toast('Durumlar siteden alınıyor.'); setTimeout(reload, 3000); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  }

  return (
    <div className="stack">
      <PageHead title="Müşteri Talepleri" desc="RGN AI'ya hangi kanaldan gelirse gelsin telefonlu talepler sitenizdeki Müşteri Talepleri'ne iletilir. Aşama ve sorumlu sitede yönetilir; burada aynı adlarla görünür. Müşteriye buradan mesaj gitmez." />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {data?.bridge?.enabled
          ? <span className="badge ok">Site bağlantısı açık · {data.bridge.target}</span>
          : <span className="badge warn">Site bağlantısı kapalı — yönetici SITE_LEAD_SECRET ve SITE_LEAD_WORKSPACE ayarlarını girmeli</span>}
        {failed > 0 && <span className="badge err">{failed} talep iletilemedi</span>}
        <span style={{ flex: 1 }} />
        {data?.bridge?.enabled && <Btn className="btn sm" loading={busy === 'sync'} onClick={sync}>Durumları siteden yenile</Btn>}
      </div>
      <div className="row" role="tablist" aria-label="Aşama" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button role="tab" aria-selected={stage === 'acik'} className={`btn sm ${stage === 'acik' ? 'primary' : ''}`} onClick={() => setStage('acik')}>Açık ({items.filter((l) => !['siparis', 'kayip'].includes(l.site_stage)).length})</button>
        {stages.map(([k, v]) => (
          <button key={k} role="tab" aria-selected={stage === k} className={`btn sm ${stage === k ? 'primary' : ''}`} onClick={() => setStage(k)}>{v} ({count(k)})</button>
        ))}
        <button role="tab" aria-selected={stage === 'hepsi'} className={`btn sm ${stage === 'hepsi' ? 'primary' : ''}`} onClick={() => setStage('hepsi')}>Hepsi ({items.length})</button>
      </div>
      {!shown.length ? (
        <Empty title="Bu aşamada talep yok">Yeni talepler bir dakika içinde burada ve sitede görünür.</Empty>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="t">
            <thead><tr><th>Ad</th><th>Telefon</th><th>İlçe</th><th>İstek</th><th>Kaynak</th><th>Atanan</th><th>Aşama</th><th>Site</th></tr></thead>
            <tbody>
              {shown.map((l) => (
                <React.Fragment key={l.id}>
                  <tr className="click" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>
                    <td><b>{l.name ?? '—'}</b><div className="faint" style={{ fontSize: 12 }}>{fmtDate(l.created_at)}</div></td>
                    <td style={{ whiteSpace: 'nowrap' }}>{l.phone ?? '—'}</td>
                    <td>{[l.district, l.city].filter(Boolean).join(' / ') || '—'}</td>
                    <td style={{ maxWidth: 320 }}>{l.istek || <span className="faint">—</span>}{l.service && <div className="faint" style={{ fontSize: 12 }}>{l.service === 'montajli' ? 'Montajlı (keşif/ölçü)' : 'Kargo ile (demonte)'}</div>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>RGN AI · {CHANNEL[l.channel] ?? l.channel}</td>
                    <td>{l.site_assignee ?? <span className="faint">sitede atanacak</span>}</td>
                    <td><span className={`badge ${STAGE_TONE[l.site_stage] ?? ''}`}>{label(l.site_stage)}</span></td>
                    <td><SiteState l={l} busy={busy === l.id} onRetry={() => retry(l.id)} /></td>
                  </tr>
                  {open === l.id && (
                    <tr><td colSpan={8} style={{ background: 'var(--surface-2)' }}>
                      <div className="stack" style={{ gap: 6, fontSize: 13.5 }}>
                        <div><b>Aşama:</b> {label(l.site_stage)}{l.site_stage === 'kayip' && l.site_lost_reason ? ` — ${LOST[l.site_lost_reason] ?? l.site_lost_reason}` : ''}</div>
                        <div><b>Sorumlu:</b> {l.site_assignee ?? 'sitede atanacak'}</div>
                        <div><b>Site talep no:</b> {l.site_ref ?? '—'}{l.sent_at ? ` · gönderildi ${fmtDate(l.sent_at)}` : ''}{l.synced_at ? ` · son eşitleme ${fmtDate(l.synced_at)}` : ''}</div>
                        <div className="faint">Aşama, sorumlu ve not sitedeki sipariş panelinde (Müşteri Talepleri) değiştirilir; burada otomatik güncellenir.</div>
                        <div className="row" style={{ gap: 8 }}>
                          {l.conversation_id && can('inbox.read') && <a className="btn sm" href={`#/gelen/${l.conversation_id}`}>Görüşmeyi aç</a>}
                          <a className="btn sm" href="https://pliseperdegaziantep.com/siparis-sistemi.html" target="_blank" rel="noopener noreferrer">Sitede aç</a>
                        </div>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
