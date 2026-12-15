// Site botu gelen kutusu: dönem özeti, filtreler, arama, sohbet listesi (sol) + seçili sohbet (sağ), okundu, talep, WhatsApp.
// Uygulama müşteriye hiçbir şey göndermez: WhatsApp bağlantısını personel kendisi açar.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, useToast, fmtDate } from './lib';
import { Loading, ErrorBox, Empty, Btn } from './ui';

type Outcome = 'talep' | 'telefon' | 'devir' | 'yanitsiz' | 'bilgi';
const OUTCOME: Record<Outcome, [string, string]> = {
  talep: ['Talep oluştu', 'o-talep'], telefon: ['Telefon bıraktı', 'o-tel'], devir: ['Ustaya devir', 'o-devir'], yanitsiz: ['Yanıtsız kaldı', 'o-yok'], bilgi: ['Bilgi aldı', 'o-bilgi'],
};
const PERIODS: [string, string][] = [['today', 'Bugün'], ['7d', '7 gün'], ['30d', '30 gün'], ['all', 'Tümü']];
const FILTERS: [string, string][] = [['all', 'Tümü'], ['unread', 'Okunmamış'], ['handoff', 'Ustaya devir'], ['phone', 'Telefon bıraktı'], ['price', 'Fiyat sordu'], ['order', 'Sipariş niyeti'], ['lead', 'Talep oluşan']];
const PAGES: [string, string][] = [['all', 'Tüm sayfalar'], ['urun', 'Ürün sayfası'], ['olcu', 'Ölçü sayfası'], ['ana', 'Ana sayfa'], ['diger', 'Diğer sayfalar']];
const SOURCES: [string, string][] = [['all', 'Tüm botlar'], ['plisa_v2', 'Plisa V2 (site)'], ['rgn_widget', 'RGN widget']];
const PlisaChip = ({ x }: { x: any }) => (x.source === 'plisa_v2' ? <span className="badge info" title="pliseperdegaziantep.com Plisa V2 sohbeti (siteden aktarıldı)">Plisa V2</span> : null);
function leadText(l: any) {
  if (l.by_site) return `Talep oluştu${l.ref ? ` · ${l.ref}` : ''} · sitede`;
  return `${l.ref ? `Talep ${l.ref}` : 'Talep'}${l.stage ? ` · ${STAGE[l.stage] ?? l.stage}` : ''}${l.assignee ? ` · ${l.assignee}` : ''}`;
}
const PAGE_LABEL: Record<string, string> = { urun: 'Ürün sayfası', olcu: 'Ölçü sayfası', ana: 'Ana sayfa', diger: 'Diğer sayfa' };
const STAGE: Record<string, string> = { yeni: 'Yeni talep', iletisim: 'Arandı', kesif: 'Keşif/ölçü planlandı', teklif: 'Teklif verildi', siparis: 'Siparişe döndü', kayip: 'Olmadı' };
const LEAD_STATUS: Record<string, string> = { bekliyor: 'Siteye gönderiliyor', iletildi: 'Siteye iletildi', hata: 'Gönderilemedi, yeniden denenecek', gecersiz: 'Site kabul etmedi' };

function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 60000;
  if (d < 1) return 'şimdi';
  if (d < 60) return `${Math.floor(d)} dk`;
  if (d < 24 * 60) return `${Math.floor(d / 60)} sa`;
  if (d < 7 * 24 * 60) return `${Math.floor(d / 1440)} gün`;
  return fmtDate(iso, undefined, false);
}
const usd = (n: number) => '$' + Number(n ?? 0).toFixed(n >= 10 ? 0 : 2);

function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
function useWide() {
  const [w, setW] = useState(() => typeof window === 'undefined' || window.innerWidth >= 960);
  useEffect(() => { const f = () => setW(window.innerWidth >= 960); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}

function Chips({ x }: { x: any }) {
  const i = x.insights ?? {};
  const place = i.district ? `${i.district} / ${i.city}` : i.city;
  return (
    <div className="sc-chips">
      {place && <span className="sc-chip" title="Şehir / ilçe">📍 {place}</span>}
      {(i.products ?? []).slice(0, 2).map((p: string) => <span key={p} className="sc-chip prod" title="Ürün">{p}</span>)}
      {(i.measures ?? []).slice(0, 3).map((m: string) => <span key={m} className="sc-chip" title="Ölçü">📏 {m}</span>)}
      {(i.measures ?? []).length > 3 && <span className="sc-chip">+{i.measures.length - 3} ölçü</span>}
      {i.price_given ? <span className="sc-chip ok" title="Bot fiyat söyledi">Fiyat verildi</span> : i.price_asked ? <span className="sc-chip" title="Ziyaretçi fiyat sordu, bot tutar söylemedi">Fiyat soruldu</span> : null}
    </div>
  );
}

function Row({ x, on, onClick }: { x: any; on: boolean; onClick: () => void }) {
  const [label, cls] = OUTCOME[x.outcome as Outcome] ?? OUTCOME.bilgi;
  return (
    <button type="button" className={`sc-row${on ? ' on' : ''}${x.unread ? ' unread' : ''}`} onClick={onClick} aria-current={on}>
      <div className="sc-row-top">
        {x.unread && <span className="sc-dot" aria-label="Okunmamış" />}
        <b className="sc-name">{x.contact_name ?? 'Anonim ziyaretçi'}</b>
        <span className={`sc-out ${cls}`}>{label}</span>
        <PlisaChip x={x} />
        {x.is_mock && <span className="badge">TEST</span>}
        <span className="sc-time" title={fmtDate(x.updated_at)}>{ago(x.updated_at)}</span>
      </div>
      <div className="sc-sum" title={x.summary_source === 'ai' ? 'Yapay zekâ özeti' : 'Otomatik konu'}>{x.summary}</div>
      <Chips x={x} />
      <div className="sc-meta">{x.msg_count} mesaj · {PAGE_LABEL[x.insights?.page_kind] ?? 'Sayfa yok'}</div>
    </button>
  );
}

function Detail({ id, canDelete, canReply, bridge, onChanged, onDeleted, onClose }: { id: string; canDelete: boolean; canReply: boolean; bridge: boolean; onChanged: (patch: any) => void; onDeleted: () => void; onClose?: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    setErr(null);
    try { setD(await api(`/api/ws/site-chat/sessions/${id}`)); } catch (e) { setErr(e); }
  }, [id]);
  useEffect(() => { setD(null); load(); }, [load]);
  if (err) return <ErrorBox error={err} retry={load} />;
  if (!d) return <Loading />;
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); } };
  const markRead = (read: boolean) => run('read', async () => {
    await api(`/api/ws/site-chat/sessions/${id}/read`, { method: 'POST', body: { read } });
    setD({ ...d, unread: !read });
    onChanged({ unread: !read });
  });
  const makeLead = () => run('lead', async () => {
    const r = await api<any>(`/api/ws/site-chat/sessions/${id}/lead`, { method: 'POST', body: {} });
    toast(r.already ? 'Bu sohbetin talebi zaten var.' : 'Talep oluşturuldu; Müşteri Talepleri\'ne gönderiliyor.');
    await load();
    onChanged({ lead: r.lead, outcome: 'talep' });
  });
  const del = () => run('del', async () => {
    if (!confirm('Bu sohbet kalıcı olarak silinsin mi? Bu işlem geri alınamaz.')) return;
    await api(`/api/ws/site-chat/sessions/${id}`, { method: 'DELETE' });
    toast('Sohbet silindi.');
    onDeleted();
  });
  const [label, cls] = OUTCOME[d.outcome as Outcome] ?? OUTCOME.bilgi;
  const leadTip = d.lead ? (d.lead.by_site ? 'Talep oluştu: müşteri sitedeki formu doldurdu (ikinci talep açılmaz)' : 'Talep zaten oluşturuldu') : !d.phone ? 'Telefon yok' : !bridge ? 'Site talep köprüsü ayarlı değil' : 'Bu sohbetten Müşteri Talepleri\'ne talep aç';
  return (
    <div className="sc-detail">
      <div className="sc-dhead">
        {onClose && <button className="btn sm" onClick={onClose}>← Liste</button>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <b>{d.contact_name ?? 'Anonim ziyaretçi'}</b>
            <span className={`sc-out ${cls}`}>{label}</span>
            <PlisaChip x={d} />
            {d.lead && <span className="badge info" title={d.lead.by_site ? 'Müşteri sitedeki Plisa talep formunu doldurdu; talep sitede açıldı' : LEAD_STATUS[d.lead.status] ?? ''}>{leadText(d.lead)}</span>}
            {d.quote_no && <span className="badge" title="Plisa teklif numarası">Teklif {d.quote_no}</span>}
          </div>
          <div className="faint" style={{ fontSize: 12.5 }}>
            {fmtDate(d.created_at)} · {d.msg_count} mesaj · YZ {usd(d.cost_usd)}
            {d.page_url && <> · <a href={d.page_url} target="_blank" rel="noreferrer">{d.page_url.replace(/^https?:\/\/[^/]+/, '') || '/'}</a></>}
          </div>
        </div>
      </div>
      <div className="sc-sumbox">
        <span className="faint" style={{ fontSize: 11.5 }}>{d.summary_source === 'ai' ? 'Özet (yapay zekâ)' : 'Konu (otomatik)'}</span>
        <div>{d.summary}</div>
        <Chips x={d} />
      </div>
      <div className="sc-actions">
        <span title={leadTip}>
          <Btn className="btn sm sc-navy" loading={busy === 'lead'} disabled={!canReply || !d.phone || !bridge || !!d.lead} onClick={makeLead}>{d.lead ? 'Talep oluştu' : 'Talep oluştur'}</Btn>
        </span>
        {d.phone && <a className="btn sm" href={`https://wa.me/${d.phone}`} target="_blank" rel="noreferrer" title="WhatsApp'ı siz açar, mesajı siz yazarsınız">WhatsApp'ta aç</a>}
        {d.phone && <a className="btn sm" href={`tel:+${d.phone}`}>Ara</a>}
        <Btn className="btn sm" loading={busy === 'read'} onClick={() => markRead(!!d.unread)}>{d.unread ? 'Okundu işaretle' : 'Okunmadı yap'}</Btn>
        {d.conversation_id && <a className="btn sm" href={`#/gelen/${d.conversation_id}`}>Gelen kutusunda aç</a>}
        {canDelete && <Btn className="btn sm danger" loading={busy === 'del'} onClick={del}>Sohbeti sil</Btn>}
      </div>
      <div className="sc-thread">
        {d.messages.map((m: any, i: number) => (
          <div key={i} className={`sc-bubble ${m.role === 'user' ? 'me' : 'bot'}`}>
            <span className="sc-who">{m.role === 'user' ? 'Ziyaretçi' : d.source === 'plisa_v2' ? 'Plisa' : 'Bot'}{m.at ? ` · ${fmtDate(m.at)}` : ''}</span>
            <div>{m.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SiteChatInbox({ canDelete, canReply }: { canDelete: boolean; canReply: boolean }) {
  const toast = useToast();
  const wide = useWide();
  const [period, setPeriod] = useState('7d');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState('all');
  const [source, setSource] = useState('all');
  const [qText, setQText] = useState('');
  const qd = useDebounced(qText.trim());
  const [data, setData] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [err, setErr] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const reqNo = useRef(0);

  const fetchPage = useCallback(async (offset: number) => {
    const n = ++reqNo.current;
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({ period, filter, page, source, q: qd, offset: String(offset), limit: '20' });
      const r = await api<any>(`/api/ws/site-chat/sessions?${qs}`);
      if (n !== reqNo.current) return;
      setData(r);
      setItems((prev) => (offset === 0 ? r.sessions : [...prev, ...r.sessions.filter((x: any) => !prev.some((p) => p.id === x.id))]));
      if (offset === 0 && wide) setSel((cur) => (cur && r.sessions.some((x: any) => x.id === cur) ? cur : r.sessions[0]?.id ?? null));
    } catch (e) {
      if (n === reqNo.current) setErr(e);
    } finally {
      if (n === reqNo.current) setLoading(false);
    }
  }, [period, filter, page, source, qd, wide]);
  useEffect(() => { fetchPage(0); }, [fetchPage]);

  const patch = (id: string, p: any) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
    if ('unread' in p) setData((d: any) => d && { ...d, summary: { ...d.summary, unread: Math.max(0, d.summary.unread + (p.unread ? 1 : -1)) } });
  };
  const readAll = async () => {
    if (!confirm('Tüm sohbetler sizin için okundu sayılsın mı?')) return;
    try { await api('/api/ws/site-chat/read-all', { method: 'POST', body: {} }); toast('Tümü okundu sayıldı.'); fetchPage(0); } catch (e: any) { toast(e.message, 'err'); }
  };
  const s = data?.summary;
  const more = data && items.length < data.total;
  const showList = wide || !sel;

  return (
    <section className="sc-inbox">
      <div className="sc-head">
        <h3 style={{ margin: 0 }}>Sohbetler</h3>
        <div className="sc-seg" role="tablist" aria-label="Dönem">
          {PERIODS.map(([k, l]) => <button key={k} type="button" className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}
        </div>
      </div>
      {s && (
        <div className="sc-kpis">
          {([['Sohbet', s.sessions, 'all'], ['Ustaya devredilen', s.handoffs, 'handoff'], ['İletişim bırakan', s.phones, 'phone'], ['Talebe dönüşen', s.leads, 'lead']] as [string, number, string][]).map(([l, v, fk]) => (
            <button key={l} type="button" className={`sc-kpi${filter === fk && fk !== 'all' ? ' on' : ''}`} onClick={() => setFilter(fk)} title="Bu filtreyle listele">
              <span>{l}</span><b>{v}</b>
            </button>
          ))}
          <div className="sc-kpi static"><span>YZ maliyeti</span><b>{usd(s.cost)}</b></div>
        </div>
      )}
      <div className="sc-filters">
        <div className="hk-chips">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" className={`hk-chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
              {l}{k === 'unread' && s?.unread ? ` (${s.unread})` : ''}
            </button>
          ))}
        </div>
        <div className="sc-tools">
          <input type="search" value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Mesajlarda ara (ör. Nova, 49 cm, İstanbul)" aria-label="Mesajlarda ara" />
          <select value={page} onChange={(e) => setPage(e.target.value)} aria-label="Sayfa">
            {PAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Bot">
            {SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {!!s?.unread && <button type="button" className="btn sm" onClick={readAll}>Tümünü okundu say</button>}
        </div>
      </div>
      {err ? <ErrorBox error={err} retry={() => fetchPage(0)} /> : !data ? <Loading /> : data.total === 0 && items.length === 0 ? (
        <Empty title={filter === 'all' && !qd && page === 'all' && source === 'all' ? 'Bu dönemde sohbet yok' : 'Bu filtreye uyan sohbet yok'}>
          {filter === 'all' && !qd && page === 'all' && source === 'all' ? 'Dönemi genişletin ya da kodu sitenize eklediğinizden emin olun.' : 'Filtreyi ya da aramayı değiştirin.'}
        </Empty>
      ) : (
        <div className={`sc-split${wide ? '' : ' one'}`}>
          {showList && (
            <div className="sc-list">
              <div className="faint sc-count">{data.total} sohbet · en yeni üstte</div>
              {items.map((x) => <Row key={x.id} x={x} on={sel === x.id} onClick={() => setSel(x.id)} />)}
              {more && <div style={{ padding: 10 }}><Btn className="btn sm" loading={loading} onClick={() => fetchPage(items.length)}>Daha fazla göster ({data.total - items.length})</Btn></div>}
            </div>
          )}
          {sel ? (
            <div className="sc-pane">
              <Detail key={sel} id={sel} canDelete={canDelete} canReply={canReply} bridge={!!data.bridge}
                onChanged={(p) => patch(sel, p)}
                onDeleted={() => { setItems((xs) => xs.filter((x) => x.id !== sel)); setData((d: any) => d && { ...d, total: Math.max(0, d.total - 1) }); setSel(null); }}
                onClose={wide ? undefined : () => setSel(null)} />
            </div>
          ) : wide ? <div className="sc-pane sc-empty faint">Soldan bir sohbet seçin.</div> : null}
        </div>
      )}
    </section>
  );
}
