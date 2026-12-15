// Pazaryerleri: anahtar girişi (Entegrasyonlar) ve sipariş listesi (/pazaryeri)
import React, { useState } from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { PageHead, Empty, Loading, ErrorBox, Field, Btn } from './ui';

export const MARKETS = ['trendyol', 'hepsiburada', 'amazon'];
const NAMES: Record<string, string> = { trendyol: 'Trendyol', hepsiburada: 'Hepsiburada', amazon: 'Amazon' };
const FIELDS: Record<string, [string, string, boolean?][]> = {
  trendyol: [['seller_id', 'Satıcı ID (Cari ID)'], ['api_key', 'API Key', true], ['api_secret', 'API Secret', true]],
  hepsiburada: [['merchant_id', 'Merchant ID'], ['username', 'API kullanıcı adı'], ['password', 'Servis anahtarı / şifre', true], ['integrator', 'Entegratör adı (boş bırakılabilir)']],
  amazon: [['client_id', 'LWA Client ID'], ['client_secret', 'LWA Client Secret', true], ['refresh_token', 'Refresh Token', true]],
};

export function MarketKeyBox({ p, reload }: { p: any; reload: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const c = p.connections[0];
  async function save() {
    setBusy(true);
    try {
      const body: Record<string, string> = {};
      for (const [k] of FIELDS[p.key]) if (f[k]?.trim()) body[k] = f[k].trim();
      await api(`/api/ws/marketplaces/${p.key}/connect`, { body });
      toast(`${NAMES[p.key]} bağlandı; son 30 günün siparişleri çekiliyor`);
      setF({}); setOpen(false); reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      {open ? (
        <div className="stack">
          {FIELDS[p.key].map(([k, label, secret]) => (
            <Field key={k} label={label}><input type={secret ? 'password' : 'text'} autoComplete="off" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
          ))}
          <p className="faint">Bilgiler kaydedilmeden önce {NAMES[p.key]} ile doğrulanır ve şifreli saklanır.</p>
          <div className="row"><Btn className="btn sm primary" loading={busy} onClick={save}>Doğrula ve kaydet</Btn><button className="btn sm ghost" onClick={() => setOpen(false)}>Vazgeç</button></div>
        </div>
      ) : (
        <div className="row">
          <button className="btn sm primary" onClick={() => setOpen(true)}>{c ? 'Anahtarları güncelle' : 'Anahtar gir ve bağla'}</button>
          {c?.status === 'connected' && <button className="btn sm" onClick={async () => { try { await api(`/api/ws/marketplaces/${p.key}/sync`, { method: 'POST' }); toast('Senkron başlatıldı'); } catch (e: any) { toast(e.message, 'err'); } }}>Şimdi senkronla</button>}
          {c?.status === 'connected' && <a className="btn sm" href="#/pazaryeri">Siparişler</a>}
        </div>
      )}
      {c?.last_error && <p className="faint">Son hata: {c.last_error}</p>}
    </div>
  );
}

const money = (v: any, cur = 'TRY') => (v == null ? '—' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur || 'TRY', maximumFractionDigits: 0 }).format(Number(v)));

export function Marketplace() {
  const [prov, setProv] = useState('');
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi<any[]>(`/api/ws/marketplace-orders?days=${days}${prov ? `&provider=${prov}` : ''}`, [prov, days]);
  if (error) return <ErrorBox error={error} retry={reload} />;
  const rows = data ?? [];
  const total = rows.reduce((a, r) => a + (Number(r.total) || 0), 0);
  return (
    <>
      <PageHead title="Pazaryeri siparişleri" desc="Trendyol, Hepsiburada ve Amazon siparişleri 5 dakikada bir otomatik çekilir. Müşteri soruları Ortak gelen kutusuna düşer ve yapay zekâ yanıtlar.">
        <div className="row">
          <select value={prov} onChange={(e) => setProv(e.target.value)} aria-label="Pazaryeri"><option value="">Tümü</option>{MARKETS.map((m) => <option key={m} value={m}>{NAMES[m]}</option>)}</select>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Dönem"><option value={7}>7 gün</option><option value={30}>30 gün</option><option value={90}>90 gün</option></select>
          <button className="btn" onClick={reload}>Yenile</button>
        </div>
      </PageHead>
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title="Henüz sipariş yok" action={<a className="btn primary" href="#/entegrasyonlar">Pazaryeri bağla</a>}>Entegrasyonlar sayfasından Trendyol, Hepsiburada veya Amazon anahtarlarını girdiğinizde siparişler burada görünür.</Empty>
      ) : (
        <div className="card stack">
          <div className="row between"><b>{rows.length} sipariş</b><span className="faint">Toplam {money(total)}</span></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="t">
              <thead><tr><th>Tarih</th><th>Pazaryeri</th><th>Sipariş</th><th>Müşteri</th><th>Ürünler</th><th>Tutar</th><th>Durum</th><th>Kargo</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="faint">{r.order_date ? fmtDate(r.order_date) : '—'}{r.due_date ? <div className="faint">Son kargo: {fmtDate(r.due_date)}</div> : null}</td>
                    <td><span className="badge">{NAMES[r.provider] ?? r.provider}</span></td>
                    <td className="mono">{r.order_number}</td>
                    <td>{r.customer_name ?? '—'}<div className="faint">{[r.district, r.city].filter(Boolean).join(' / ')}</div></td>
                    <td>{(r.items ?? []).map((i: any, k: number) => <div key={k}>{i.qty}× {i.name}{[i.size, i.color, i.sku].filter(Boolean).length ? <span className="faint"> · {[i.size, i.color, i.sku].filter(Boolean).join(' · ')}</span> : null}</div>)}</td>
                    <td>{money(r.total, r.currency)}</td>
                    <td><span className="badge">{r.status ?? '—'}</span></td>
                    <td className="faint">{r.cargo?.company ?? ''}{r.cargo?.tracking ? <div className="mono">{r.cargo.tracking}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
