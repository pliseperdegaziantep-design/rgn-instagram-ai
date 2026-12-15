// Mali işler: satış özeti, faturalanmamış siparişler, fatura taslakları ve satıcı ayarları.
// Resmi fatura GİB e-Arşiv portalında / entegratörde kesilir; burada taslak hazırlanır ve kesilen fatura numarası işlenir.
import React, { useState } from 'react';
import { api, useApi, useToast, fmtDate, fmtNum } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox } from './ui';

const tl = (n: any) => (n == null ? '—' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 2 }).format(Number(n)));
const ST: Record<string, [string, string]> = { draft: ['Taslak', 'warn'], issued: ['Kesildi', 'ok'], cancelled: ['İptal', ''] };
const PROV: Record<string, string> = { trendyol: 'Trendyol', hepsiburada: 'Hepsiburada', amazon: 'Amazon' };

export function Finance() {
  const [tab, setTab] = useState<'ozet' | 'olcum' | 'bekleyen' | 'faturalar' | 'ayarlar'>('olcum');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHead title="Mali işler" desc="Satışları, faturalanmamış siparişleri ve fatura taslaklarını takip edin. RGN AI resmi fatura kesmez: taslağı hazırlar, siz GİB e-Arşiv portalında veya entegratörünüzde keser, numarasını buraya girersiniz. Mali müşavir asistanıyla Personelle sohbet sayfasından konuşabilirsiniz." />
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {([['olcum', 'Ölçüm (ROAS)'], ['ozet', 'Özet'], ['bekleyen', 'Faturalanmamış siparişler'], ['faturalar', 'Faturalar'], ['ayarlar', 'Ayarlar']] as const).map(([k, l]) => (
          <button key={k} className={`btn sm ${tab === k ? 'primary' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
        <a className="btn sm" href="#/personel?kisi=accountant" style={{ marginLeft: 'auto' }}>Mali müşavir asistanına sor</a>
      </div>
      {tab === 'olcum' && <Measurement />}
      {tab === 'ozet' && <Summary />}
      {tab === 'bekleyen' && <Uninvoiced onOpen={(id) => { setOpen(id); setTab('faturalar'); }} />}
      {tab === 'faturalar' && <Invoices open={open} setOpen={setOpen} />}
      {tab === 'ayarlar' && <Settings />}
    </>
  );
}

function Summary() {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi<any>(`/api/ws/finance/summary?days=${days}`, [days]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const d = data!;
  const maxM = Math.max(1, ...d.monthly.map((m: any) => m.total));
  return (
    <div className="stack">
      <div className="row" style={{ gap: 6 }}>
        {[7, 30, 90, 365].map((n) => <button key={n} className={`btn sm ${days === n ? 'primary' : ''}`} onClick={() => setDays(n)}>Son {n} gün</button>)}
      </div>
      <div className="grid g3">
        <div className="card"><div className="faint">Toplam satış (sipariş panelleri)</div><h2 style={{ margin: '4px 0' }}>{tl(d.sales.total)}</h2><div className="faint">Site {d.sales.site.orders} sipariş · {d.sales.marketplaces.reduce((s: number, m: any) => s + m.orders, 0)} pazaryeri</div></div>
        <div className="card"><div className="faint">Faturalanmamış</div><h2 style={{ margin: '4px 0' }}>{fmtNum(d.uninvoiced.site.orders + d.uninvoiced.marketplace.orders)} sipariş</h2><div className="faint">{tl(d.uninvoiced.site.total + d.uninvoiced.marketplace.total)}</div></div>
        <div className="card"><div className="faint">Kesilen faturalar</div><h2 style={{ margin: '4px 0' }}>{tl(d.invoices.issued_total)}</h2><div className="faint">{d.invoices.issued} fatura · KDV {tl(d.invoices.issued_vat)} · {d.invoices.drafts} taslak</div></div>
      </div>
      <div className="grid g3">
        <div className="card"><h3>Kanal bazında</h3>
          <table className="t"><tbody>
            <tr><td>Web sitesi</td><td>{d.sales.site.orders}</td><td style={{ textAlign: 'right' }}>{tl(d.sales.site.total)}</td></tr>
            {d.sales.marketplaces.map((m: any) => <tr key={m.provider}><td>{PROV[m.provider] ?? m.provider}</td><td>{m.orders}</td><td style={{ textAlign: 'right' }}>{tl(m.total)}</td></tr>)}
          </tbody></table>
          <div className="faint" style={{ marginTop: 6 }}>Site siparişlerinden {d.sales.site.paid} tanesi "ödendi" işaretli.</div>
        </div>
        <div className="card" style={{ gridColumn: 'span 2' }}><h3>Son 6 ay</h3>
          {d.monthly.length === 0 ? <p className="muted">Sipariş verisi yok.</p> : (
            <div className="stack" style={{ gap: 6 }}>
              {d.monthly.map((m: any) => (
                <div key={m.month} className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <span className="faint" style={{ width: 64 }}>{m.month}</span>
                  <div style={{ flex: 1, background: 'var(--surface-2)', borderRadius: 6, height: 14 }}><div style={{ width: `${(m.total / maxM) * 100}%`, background: 'var(--accent)', height: 14, borderRadius: 6 }} /></div>
                  <span style={{ width: 120, textAlign: 'right' }}>{tl(m.total)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="grid g3">
        {d.clean_start && <div className="card faint" style={{ gridColumn: '1 / -1' }}>Temiz başlangıç açık: rakamlar yalnızca 20 Kasım 2026'dan sonraki {d.period_days} günü kapsar; daha uzun dönem seçseniz de eski satışlar sayılmaz. Site ve pazaryeri sipariş sayfaları ise tüm geçmişi listeler.</div>}
        <div className="card"><h3>Önceki dönem ({d.previous_period.label})</h3>
          <h2 style={{ margin: '4px 0' }}>{tl(d.previous_period.total)}</h2>
          <div className="faint">Site {d.previous_period.site.orders} sipariş · {d.previous_period.marketplaces.reduce((s: number, m: any) => s + m.orders, 0)} pazaryeri</div>
          {d.previous_period.total > 0 && <div style={{ marginTop: 6 }}>Değişim: <b>{(((d.sales.total - d.previous_period.total) / d.previous_period.total) * 100).toFixed(0)}%</b></div>}
        </div>
        <div className="card"><h3>İptal / iade</h3>
          <div>Site: {d.cancellations.site.orders} sipariş · {tl(d.cancellations.site.total)}</div>
          {d.cancellations.marketplaces.map((m: any) => <div key={m.provider}>{PROV[m.provider] ?? m.provider}: {m.orders} · {tl(m.total)}</div>)}
        </div>
        <div className="card"><h3>Site siparişleri nereden geldi</h3>
          {d.site_by_source.length === 0 ? <p className="muted">Veri yok.</p> : (
            <table className="t"><tbody>{d.site_by_source.map((a: any) => <tr key={a.source}><td>{a.source}</td><td>{a.orders}</td><td style={{ textAlign: 'right' }}>{tl(a.total)}</td></tr>)}</tbody></table>
          )}
        </div>
      </div>
      <div className="faint">{d.notes.join(' ')}</div>
    </div>
  );
}

function Uninvoiced({ onOpen }: { onOpen: (id: string) => void }) {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/finance/uninvoiced');
  const [busy, setBusy] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data!.length) return <div className="card">Faturalanmamış sipariş yok.</div>;
  return (
    <div className="card">
      <table className="t responsive">
        <thead><tr><th>Sipariş</th><th>Müşteri</th><th>Tarih</th><th>Tutar</th><th></th></tr></thead>
        <tbody>
          {data!.map((o) => (
            <tr key={o.source_type + o.source_id}>
              <td>{o.source_type === 'site' ? `Site ${o.label}` : o.label}<div className="faint">{o.status ?? ''}{o.paid ? ' · ödendi' : ''}</div></td>
              <td>{o.customer_name ?? '—'}<div className="faint">{o.city ?? ''}</div></td>
              <td className="faint">{fmtDate(o.order_date)}</td>
              <td>{tl(o.total)}</td>
              <td>{can('quotes.create') && (
                <button className="btn sm" disabled={busy === o.source_id} onClick={async () => {
                  setBusy(o.source_id);
                  try { const r = await api<any>('/api/ws/invoices/from-order', { body: { source_type: o.source_type, source_id: o.source_id } }); toast('Taslak fatura oluşturuldu'); onOpen(r.id); }
                  catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
                }}>Taslak fatura</button>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Invoices({ open, setOpen }: { open: string | null; setOpen: (s: string | null) => void }) {
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/invoices');
  if (open) return <InvoiceDetail id={open} onClose={() => { setOpen(null); reload(); }} />;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  return (
    <div className="card">
      {!data!.length ? <p className="muted">Henüz fatura yok. "Faturalanmamış siparişler" sekmesinden taslak oluşturun.</p> : (
        <table className="t responsive">
          <thead><tr><th>Alıcı</th><th>Kaynak</th><th>Durum</th><th>No / Tarih</th><th>Toplam</th></tr></thead>
          <tbody>
            {data!.map((i) => (
              <tr key={i.id} className="click" onClick={() => setOpen(i.id)}>
                <td>{i.buyer_name}</td>
                <td className="faint">{i.source_label ?? 'Elle'}</td>
                <td><span className={`badge ${ST[i.status]?.[1] ?? ''}`}>{ST[i.status]?.[0] ?? i.status}</span></td>
                <td className="faint">{i.invoice_no ?? '—'} {i.invoice_date ? `· ${i.invoice_date.slice(0, 10)}` : ''}</td>
                <td>{tl(i.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function InvoiceDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast();
  const { can } = useApp();
  const { data, error, loading, reload } = useApi<any>(`/api/ws/invoices/${id}`);
  const [edit, setEdit] = useState<any>(null);
  const [no, setNo] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const inv = data!;
  const draft = inv.status === 'draft';
  const f = edit ?? inv;
  const save = async () => {
    try {
      await api(`/api/ws/invoices/${id}`, { method: 'PUT', body: { buyer_name: f.buyer_name, buyer_id_no: f.buyer_id_no || null, buyer_tax_office: f.buyer_tax_office || null, buyer_address: f.buyer_address || null, buyer_email: f.buyer_email || null, buyer_phone: f.buyer_phone || null, note: f.note || null, lines: f.lines.map((l: any) => ({ description: l.description, qty: Number(l.qty), unit_price: Number(l.unit_price), vat_rate: Number(l.vat_rate) })) } });
      toast('Kaydedildi'); setEdit(null); reload();
    } catch (e: any) { toast(e.message, 'err'); }
  };
  const setF = (k: string, v: any) => setEdit({ ...f, [k]: v });
  const setL = (i: number, k: string, v: any) => setEdit({ ...f, lines: f.lines.map((l: any, j: number) => (j === i ? { ...l, [k]: v } : l)) });
  const s = inv.seller ?? {};
  return (
    <div className="stack">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={onClose}>← Faturalar</button>
        <button className="btn sm" onClick={() => window.print()}>Yazdır / PDF</button>
        {draft && can('quotes.create') && !edit && <button className="btn sm" onClick={() => setEdit(JSON.parse(JSON.stringify(inv)))}>Düzenle</button>}
        {edit && <button className="btn sm primary" onClick={save}>Kaydet</button>}
        {edit && <button className="btn sm" onClick={() => setEdit(null)}>Vazgeç</button>}
        {inv.status !== 'cancelled' && can('quotes.create') && <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={async () => { if (!confirm(inv.status === 'issued' ? 'Bu yalnız RGN AI kaydını iptal eder. Resmi faturayı GİB/entegratörde ayrıca iptal etmeniz gerekir. Devam?' : 'Taslak iptal edilsin mi?')) return; try { await api(`/api/ws/invoices/${id}/cancel`, { method: 'POST' }); toast('İptal edildi'); reload(); } catch (e: any) { toast(e.message, 'err'); } }}>İptal et</button>}
      </div>
      <div className="card inv-print">
        {draft && <div className="badge warn" style={{ marginBottom: 8 }}>TASLAK — resmi fatura değildir</div>}
        <div className="row between" style={{ alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div><b>{s.seller_title ?? '(Satıcı unvanı: Ayarlar\'dan girin)'}</b><div className="faint">{s.address ?? ''}</div><div className="faint">{s.tax_office ? `${s.tax_office} VD` : ''} {s.tax_no ? `· ${s.tax_no}` : ''}</div></div>
          <div style={{ textAlign: 'right' }}><div><b>{inv.status === 'issued' ? `Fatura no: ${inv.invoice_no}` : 'Fatura taslağı'}</b></div><div className="faint">{inv.invoice_date ? inv.invoice_date.slice(0, 10) : fmtDate(inv.created_at)}</div><div className="faint">{inv.source_label ?? ''}</div></div>
        </div>
        <hr />
        <div className="grid g3" style={{ gap: 8 }}>
          {([['buyer_name', 'Alıcı adı / unvanı'], ['buyer_id_no', 'TCKN / VKN'], ['buyer_tax_office', 'Vergi dairesi'], ['buyer_phone', 'Telefon'], ['buyer_email', 'E-posta'], ['buyer_address', 'Adres']] as const).map(([k, l]) => (
            <label key={k} className="stack" style={{ gap: 2 }}><span className="faint">{l}</span>{edit ? <input value={f[k] ?? ''} onChange={(e) => setF(k, e.target.value)} /> : <span>{inv[k] || '—'}</span>}</label>
          ))}
        </div>
        <table className="t" style={{ marginTop: 12 }}>
          <thead><tr><th>Açıklama</th><th>Miktar</th><th>Birim fiyat</th><th>KDV %</th><th>KDV'siz</th><th>KDV</th><th>Toplam</th>{edit && <th></th>}</tr></thead>
          <tbody>
            {f.lines.map((l: any, i: number) => (
              <tr key={i}>
                <td>{edit ? <input value={l.description} onChange={(e) => setL(i, 'description', e.target.value)} style={{ width: '100%' }} /> : l.description}</td>
                <td>{edit ? <input type="number" value={l.qty} onChange={(e) => setL(i, 'qty', e.target.value)} style={{ width: 70 }} /> : l.qty}</td>
                <td>{edit ? <input type="number" value={l.unit_price} onChange={(e) => setL(i, 'unit_price', e.target.value)} style={{ width: 110 }} /> : tl(l.unit_price)}</td>
                <td>{edit ? <input type="number" value={l.vat_rate} onChange={(e) => setL(i, 'vat_rate', e.target.value)} style={{ width: 60 }} /> : l.vat_rate}</td>
                <td>{edit ? '' : tl(l.net)}</td><td>{edit ? '' : tl(l.vat)}</td><td>{edit ? '' : tl(l.total)}</td>
                {edit && <td><button className="btn sm" onClick={() => setEdit({ ...f, lines: f.lines.filter((_: any, j: number) => j !== i) })}>Sil</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {edit && <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setEdit({ ...f, lines: [...f.lines, { description: '', qty: 1, unit_price: 0, vat_rate: f.lines[0]?.vat_rate ?? 0 }] })}>+ Satır</button>}
        {!edit && (
          <div style={{ textAlign: 'right', marginTop: 10 }}>
            <div>Ara toplam (KDV'siz): <b>{tl(inv.subtotal)}</b></div>
            <div>KDV: <b>{tl(inv.vat_total)}</b></div>
            <div style={{ fontSize: 18 }}>Genel toplam: <b>{tl(inv.total)}</b></div>
          </div>
        )}
        {(inv.note || edit) && <div style={{ marginTop: 8 }}>{edit ? <textarea value={f.note ?? ''} onChange={(e) => setF('note', e.target.value)} placeholder="Not" style={{ width: '100%' }} /> : <span className="faint">Not: {inv.note}</span>}</div>}
      </div>
      {draft && !edit && can('quotes.create') && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Resmi faturayı kestiniz mi?</h3>
          <p className="muted" style={{ margin: 0 }}>Bu taslaktaki bilgilerle faturayı GİB e-Arşiv portalında veya entegratörünüzde kesin, sonra numarasını ve tarihini girin.</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="Fatura numarası (ör. GIB2026000000123)" value={no} onChange={(e) => setNo(e.target.value)} style={{ minWidth: 260 }} />
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <button className="btn primary sm" disabled={no.trim().length < 3} onClick={async () => { try { await api(`/api/ws/invoices/${id}/issued`, { body: { invoice_no: no.trim(), invoice_date: date } }); toast('Fatura kesildi olarak işaretlendi'); reload(); } catch (e: any) { toast(e.message, 'err'); } }}>Kesildi olarak işaretle</button>
          </div>
        </div>
      )}
      <style>{`@media print{.side,.topbar,.btn,.card:not(.inv-print){display:none!important}.inv-print{border:none!important;box-shadow:none!important}}`}</style>
    </div>
  );
}

function Settings() {
  const toast = useToast();
  const { can } = useApp();
  const { data, error, loading, reload } = useApi<any>('/api/ws/finance/settings');
  const [f, setF] = useState<any>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const v = f ?? data!;
  const ed = can('workspace.update');
  const set = (k: string, x: any) => setF({ ...v, [k]: x });
  return (
    <div className="card stack" style={{ maxWidth: 720 }}>
      <p className="muted" style={{ margin: 0 }}>Bu bilgiler fatura taslaklarında satıcı bilgisi olarak görünür. KDV oranını mali müşavirinizle doğrulayıp girin; oran girilmeden siparişten taslak oluşturulmaz.</p>
      {([['seller_title', 'Satıcı unvanı'], ['tax_office', 'Vergi dairesi'], ['tax_no', 'Vergi / TC kimlik no'], ['address', 'Adres'], ['phone', 'Telefon'], ['email', 'E-posta']] as const).map(([k, l]) => (
        <label key={k} className="stack" style={{ gap: 2 }}><span className="faint">{l}</span><input disabled={!ed} value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></label>
      ))}
      <label className="stack" style={{ gap: 2 }}><span className="faint">Varsayılan KDV oranı (%)</span><input disabled={!ed} type="number" min={0} max={100} value={v.default_vat_rate ?? ''} onChange={(e) => set('default_vat_rate', e.target.value === '' ? null : Number(e.target.value))} /></label>
      <label className="row" style={{ gap: 6, alignItems: 'center' }}><input disabled={!ed} type="checkbox" checked={v.prices_include_vat !== false} onChange={(e) => set('prices_include_vat', e.target.checked)} /> Sipariş fiyatları KDV dahil</label>
      {ed && <button className="btn primary" disabled={!f} onClick={async () => { try { await api('/api/ws/finance/settings', { method: 'PUT', body: { seller_title: v.seller_title || null, tax_office: v.tax_office || null, tax_no: v.tax_no || null, address: v.address || null, phone: v.phone || null, email: v.email || null, default_vat_rate: v.default_vat_rate == null ? null : Number(v.default_vat_rate), prices_include_vat: v.prices_include_vat !== false } }); toast('Kaydedildi'); setF(null); reload(); } catch (e: any) { toast(e.message, 'err'); } }}>Kaydet</button>}
    </div>
  );
}

function Measurement() {
  const toast = useToast();
  const { can } = useApp();
  const [days, setDays] = useState(30);
  const [onlyUnknown, setOnlyUnknown] = useState(true);
  const m = useApi<any>(`/api/ws/finance/measurement?days=${days}`, [days]);
  const o = useApi<any>(`/api/ws/finance/orders-attributed?days=${days}${onlyUnknown ? '&only_unknown=1' : ''}`, [days, onlyUnknown]);
  if (m.loading && !m.data) return <Loading />;
  if (m.error) return <ErrorBox error={m.error} retry={m.reload} />;
  const d = m.data!;
  const R = (x: any) => (x?.value == null ? '—' : `${x.value.toLocaleString('tr-TR')}x`);
  const setCh = async (ref: string, channel: string) => {
    try { await api('/api/ws/finance/order-channel', { method: 'PUT', body: { ref, channel } }); toast('Kaynak kaydedildi'); m.reload(); o.reload(); }
    catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <div className="stack">
      <div className="row" style={{ gap: 6 }}>
        {[7, 30, 90].map((n) => <button key={n} className={`btn sm ${days === n ? 'primary' : ''}`} onClick={() => setDays(n)}>Son {n} gün</button>)}
      </div>
      <div className="grid g3">
        <div className="card"><div className="faint">Toplam ciro (site + pazaryeri)</div><h2 style={{ margin: '4px 0' }}>{tl(d.totals.revenue)}</h2><div className="faint">{d.totals.orders} sipariş · kaynağı bilinen ciro %{d.totals.known_revenue_pct}</div></div>
        <div className="card"><div className="faint">Reklam harcaması</div><h2 style={{ margin: '4px 0' }}>{tl(d.roas.total.spend)}</h2><div className="faint">{d.ad_spend.map((a: any) => `${a.platform}: ${tl(a.spend)}`).join(' · ') || 'Reklam verisi yok'}</div></div>
        <div className="card"><div className="faint">Toplam ciro / reklam (MER)</div><h2 style={{ margin: '4px 0' }}>{R(d.roas.total)}</h2><div className="faint">Kaynaktan bağımsız genel oran</div></div>
      </div>
      <div className="grid g3">
        {(['meta_strict', 'meta_broad', 'google'] as const).map((k) => {
          const x = d.roas[k];
          return (
            <div key={k} className="card"><div className="faint">{x.label}</div><h2 style={{ margin: '4px 0' }}>ROAS {R(x)}</h2>
              <div className="faint">{x.orders} sipariş · {tl(x.revenue)} ciro · harcama {tl(x.spend)}{x.cost_per_order ? ` · sipariş başı ${tl(x.cost_per_order)}` : ''}</div></div>
          );
        })}
      </div>
      <div className="card"><h3>Kanal bazında</h3>
        <table className="t"><thead><tr><th>Kanal</th><th>Sipariş</th><th style={{ textAlign: 'right' }}>Ciro</th></tr></thead>
          <tbody>{d.channels.map((c: any) => <tr key={c.channel}><td>{c.channel}</td><td>{c.orders}</td><td style={{ textAlign: 'right' }}>{tl(c.revenue)}</td></tr>)}</tbody></table>
      </div>
      <div className="card">
        <div className="row between" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>Siparişlerin kaynağı</h3>
          <label className="row faint" style={{ gap: 6, alignItems: 'center' }}><input type="checkbox" checked={onlyUnknown} onChange={(e) => setOnlyUnknown(e.target.checked)} /> Yalnız kaynağı bilinmeyenler</label>
        </div>
        <p className="faint" style={{ margin: '6px 0' }}>Müşterinin sizi nereden bulduğunu seçin; seçtikçe ROAS netleşir. Otomatik bulunanlar: reklam tıklaması/UTM veya telefon numarasının WhatsApp/Instagram/Messenger görüşmesiyle eşleşmesi.</p>
        {o.loading && !o.data ? <Loading /> : !o.data?.orders.length ? <p className="muted">Liste boş.</p> : (
          <table className="t responsive">
            <thead><tr><th>Sipariş</th><th>Müşteri</th><th>Tarih</th><th>Tutar</th><th>Kaynak</th></tr></thead>
            <tbody>
              {o.data.orders.map((r: any) => (
                <tr key={r.ref}>
                  <td>{r.label}<div className="faint">{r.source ?? ''}</div></td>
                  <td>{r.customer_name ?? '—'}<div className="faint">{r.city ?? ''}</div></td>
                  <td className="faint">{fmtDate(r.order_date)}</td>
                  <td>{tl(r.amount)}</td>
                  <td>
                    {can('crm.write') ? (
                      <select value={r.channel} onChange={(e) => setCh(r.ref, e.target.value)}>
                        {o.data.channels.map((c: string) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    ) : r.channel}
                    <div className="faint">{r.how}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="faint">{d.notes.join(' ')}</div>
    </div>
  );
}
