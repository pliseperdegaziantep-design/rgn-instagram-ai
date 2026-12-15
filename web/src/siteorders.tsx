// Web sitesi siparişleri + ölçü kontrolü (site panelinden salt okunur senkron)
import React, { useState } from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox, Field, Btn, Empty } from './ui';

const tl = (v: any) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(Number(v) || 0);
const n = (v: any) => Number(v) || 0;
const CANCEL = /iptal/i;

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' }) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--text)';
  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, marginTop: 4, color }}>{value}</div>
      {sub && <div className="faint" style={{ fontSize: 12.5, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Connect({ done }: { done: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ site_url: 'https://pliseperdegaziantep.com', username: '', password: '' });
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { await api('/api/ws/site-orders/connect', { body: f }); toast('Sipariş paneli bağlandı. Siparişler birkaç saniye içinde gelir.'); setF({ ...f, password: '' }); done(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <h3 style={{ margin: 0 }}>Site sipariş panelini bağla</h3>
      <p className="faint" style={{ margin: 0 }}>Sitenizin /panel yönetici girişini yazın. RGN yalnızca siparişleri ve ölçüleri <b>okur</b>; panelde hiçbir şeyi değiştirmez. Şifre şifrelenerek saklanır, kimlik/vergi numaraları hiç alınmaz.</p>
      <Field label="Site adresi"><input value={f.site_url} onChange={(e) => setF({ ...f, site_url: e.target.value })} /></Field>
      <Field label="Panel kullanıcı adı (yönetici)"><input autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
      <Field label="Panel şifresi"><input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <div className="row"><Btn className="btn primary" loading={busy} onClick={go}>Bağla ve siparişleri çek</Btn></div>
    </div>
  );
}

function IssueForm({ types, preset, done }: { types: string[]; preset: string; done: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ order_no: preset, issue_type: types[0] ?? 'Diğer', note: '', solution: '' });
  React.useEffect(() => setF((x) => ({ ...x, order_no: preset })), [preset]);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api('/api/ws/site-orders/issues', { body: f }); toast('Ölçü hatası kaydedildi.'); setF({ ...f, note: '', solution: '' }); done(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10 }}>
        <Field label="Sipariş no"><input value={f.order_no} onChange={(e) => setF({ ...f, order_no: e.target.value })} placeholder="ör. 48213" /></Field>
        <Field label="Hata türü"><select value={f.issue_type} onChange={(e) => setF({ ...f, issue_type: e.target.value })}>{types.map((t) => <option key={t}>{t}</option>)}</select></Field>
      </div>
      <Field label="Ne oldu?"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="ör. Müşteri eni boy yerine yazmış, perde kısa geldi" /></Field>
      <Field label="Çözüm"><input value={f.solution} onChange={(e) => setF({ ...f, solution: e.target.value })} placeholder="ör. Yeniden üretildi, video ile ölçü teyidi istendi" /></Field>
      <div className="row"><Btn className="btn sm primary" loading={busy} onClick={save}>Kaydet</Btn></div>
    </div>
  );
}

function Lines({ o }: { o: any }) {
  const rows = o.cards?.length ? o.cards.map((k: any) => ({ k: `Kanat ${k.panel}`, w: k.width, h: k.height, extra: k.opener ? 'açılır' : '' }))
    : (o.lines ?? []).map((l: any) => ({ k: `${l.line ?? ''}. ${l.code ?? ''} ${l.color ?? ''}`.trim(), w: l.width, h: l.height, extra: [l.qty > 1 ? `${l.qty} adet` : '', l.mount, l.glass].filter(Boolean).join(' · ') }));
  return (
    <table style={{ width: '100%', fontSize: 13 }}>
      <tbody>{rows.map((r: any, i: number) => <tr key={i}><td className="faint">{r.k}</td><td><b>{r.w ?? '—'} × {r.h ?? '—'}</b> cm</td><td className="faint">{r.extra}</td></tr>)}</tbody>
    </table>
  );
}

export function SiteOrders() {
  const { can } = useApp();
  const toast = useToast();
  const [days, setDays] = useState(30);
  const [preset, setPreset] = useState('');
  const [onlyFlag, setOnlyFlag] = useState(true);
  const { data, error, loading, reload } = useApi<any>(`/api/ws/site-orders?days=${days}`);
  const [syncing, setSyncing] = useState(false);
  const [reconnect, setReconnect] = useState(false);
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  const conn = data?.connection;
  const orders: any[] = data?.orders ?? [];
  const live = orders.filter((o) => !CANCEL.test(o.status ?? ''));
  const flagged = live.filter((o) => o.flags?.some((f: any) => f.level === 'warn'));
  const ciro = live.reduce((s, o) => s + n(o.total), 0);
  const tahsil = live.reduce((s, o) => s + n(o.revenue), 0);
  const m2 = live.reduce((s, o) => s + n(o.m2), 0);
  const gads = live.filter((o) => o.attribution?.google_click).length;
  const maxTop = Math.max(1, ...(data?.top_issues ?? []).map((t: any) => t.n));
  async function sync() {
    setSyncing(true);
    try { const r = await api<any>('/api/ws/site-orders/sync', { body: {} }); toast(`${r.orders} sipariş güncellendi.`); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setSyncing(false); }
  }
  const list = onlyFlag ? flagged : live;
  return (
    <div className="stack">
      <PageHead title="Site siparişleri ve ölçü kontrolü" desc="Web sitenizdeki sipariş panelinden siparişler ve ölçüler 30 dakikada bir okunur. Olağan dışı ölçüler işaretlenir; ölçü hataları kaydedilir ve en sık hata listesi oluşur." />
      {!conn ? (can('integrations.manage') ? <Connect done={reload} /> : <Empty title="Sipariş paneli bağlı değil">Yönetici Entegrasyon yetkisiyle bağlamalı.</Empty>) : (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`badge ${conn.last_error ? 'err' : 'ok'}`}>{conn.display_name}</span>
            <span className="faint">Son senkron: {conn.last_sync_at ? fmtDate(conn.last_sync_at) : 'bekleniyor'}</span>
            {conn.last_error && <span className="faint" style={{ color: 'var(--err)' }}>{conn.last_error}</span>}
            <span style={{ flex: 1 }} />
            {[7, 30, 90].map((d) => <button key={d} className={`btn sm ${days === d ? 'primary' : ''}`} onClick={() => setDays(d)}>{d} gün</button>)}
            <Btn className="btn sm" loading={syncing} onClick={sync}>Şimdi senkronla</Btn>
            {can('integrations.manage') && <button className="btn sm" onClick={() => setReconnect(!reconnect)}>{reconnect ? 'Vazgeç' : 'Bağlantıyı yenile'}</button>}
          </div>
          {can('integrations.manage') && (reconnect || /şifre|kullanıcı adı|giriş/i.test(String(conn.last_error ?? ''))) && (
            <div className="card stack">
              <div className="faint" style={{ fontSize: 13 }}>Panel girişi değiştiyse yönetici kullanıcı adı ve şifresini yeniden girin; şifre şifreli saklanır, panelde hiçbir şey değiştirilmez.</div>
              <Connect done={() => { setReconnect(false); reload(); }} />
            </div>
          )}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>
            <Kpi label="Sipariş" value={String(live.length)} sub={`${orders.length - live.length} iptal hariç`} />
            <Kpi label="Sipariş tutarı" value={tl(ciro)} sub={tahsil ? `Tahsil edilen ${tl(tahsil)}` : 'Tahsilat panelde işaretlendikçe görünür'} tone="ok" />
            <Kpi label="Toplam m²" value={m2.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sub={live.length ? `Sipariş başı ${(m2 / live.length).toFixed(1)} m²` : undefined} />
            <Kpi label="Ölçü uyarısı" value={String(flagged.length)} sub="Kontrol edilmesi önerilen sipariş" tone={flagged.length ? 'warn' : 'ok'} />
            <Kpi label="Google reklamından" value={String(gads)} sub="Reklam tıklamasıyla gelen sipariş" />
          </div>

          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0 }}>📏 Ölçü kontrolü</h3>
              <div className="row" style={{ gap: 6 }}>
                <button className={`btn sm ${onlyFlag ? 'primary' : ''}`} onClick={() => setOnlyFlag(true)}>Uyarılı ({flagged.length})</button>
                <button className={`btn sm ${!onlyFlag ? 'primary' : ''}`} onClick={() => setOnlyFlag(false)}>Tümü ({live.length})</button>
              </div>
            </div>
            {!list.length ? <p className="faint" style={{ margin: 0 }}>{onlyFlag ? 'Bu dönemde olağan dışı ölçü yok. 👍' : 'Bu dönemde sipariş yok.'}</p> : (
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 12 }}>
                {list.slice(0, 60).map((o) => (
                  <div key={o.order_no} className="card stack" style={{ padding: 12, borderLeft: o.flags?.some((f: any) => f.level === 'warn') ? '4px solid var(--warn)' : undefined }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div><b>#{o.order_no}</b> · {o.customer_name ?? '—'}<div className="faint" style={{ fontSize: 12 }}>{fmtDate(o.order_date)} · {o.city ?? ''} · {o.status}</div></div>
                      <b>{tl(o.total)}</b>
                    </div>
                    <Lines o={o} />
                    {(o.flags ?? []).map((f: any, i: number) => <span key={i} className={`badge ${f.level === 'warn' ? 'warn' : ''}`} style={{ whiteSpace: 'normal' }}>{f.text}</span>)}
                    <div className="row"><button className="btn sm ghost" onClick={() => { setPreset(o.order_no); document.getElementById('olcu-hata')?.scrollIntoView({ behavior: 'smooth' }); }}>Ölçü hatası kaydet</button></div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <div className="grid" id="olcu-hata" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 12 }}>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Ölçü hatası kaydı</h3>
          <p className="faint" style={{ margin: 0 }}>Tarih otomatik eklenir. Her kayıt "en sık hata" listesini besler.</p>
          <IssueForm types={data?.issue_types ?? ['Diğer']} preset={preset} done={reload} />
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>En sık ölçü hataları</h3>
          {!(data?.top_issues ?? []).length ? <p className="faint" style={{ margin: 0 }}>Henüz kayıt yok.</p> : (data.top_issues as any[]).map((t) => (
            <div key={t.issue_type}>
              <div className="row" style={{ justifyContent: 'space-between' }}><span>{t.issue_type}</span><b>{t.n}</b></div>
              <div style={{ background: 'var(--surface-2)', borderRadius: 99, height: 6, overflow: 'hidden', marginTop: 4 }}><div style={{ width: `${(t.n / maxTop) * 100}%`, height: '100%', background: 'var(--warn)' }} /></div>
            </div>
          ))}
          {(data?.issues ?? []).length > 0 && (
            <table style={{ width: '100%', fontSize: 12.5, marginTop: 6 }}>
              <thead><tr className="faint"><th align="left">Tarih</th><th align="left">Sipariş</th><th align="left">Hata</th><th align="left">Çözüm</th><th /></tr></thead>
              <tbody>{(data.issues as any[]).slice(0, 15).map((i) => (
                <tr key={i.id}><td>{fmtDate(i.created_at, undefined, false)}</td><td>{i.order_no ?? '—'}</td><td title={i.note ?? ''}>{i.issue_type}</td><td>{i.solution ?? '—'}</td>
                  <td><button className="btn sm ghost" onClick={async () => { if (!confirm('Kayıt silinsin mi?')) return; await api(`/api/ws/site-orders/issues/${i.id}`, { method: 'DELETE' }); reload(); }}>×</button></td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
