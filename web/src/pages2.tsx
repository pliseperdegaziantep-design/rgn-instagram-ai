// Aşama 3–6 ekranları: takvim, CRM, teklif, gelen kutusu, otomasyon, araştırma, raporlar, entegrasyonlar, davet
import React, { useEffect, useMemo, useState } from 'react';
import { ChannelData } from './channels';
import { api, useApi, usePoll, go, useToast, fmtDate, fmtNum, fmtUsd } from './lib';
import { useApp } from './main';
import { Status, PageHead, Empty, Loading, ErrorBox, Field, Btn, fieldErrors, CitedText } from './ui';
import { MarketKeyBox, MARKETS } from './marketplace';
import { WhatsAppBox } from './whatsapp';

const money = (v: number | null | undefined, cur = 'TRY') => (v == null ? '—' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(v));
const uuid = () => (crypto as any).randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));
const hashParams = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '');

// ================= Görev merkezi (doğal dil) =================
const CHANNEL_TR: Record<string, string> = { site_chat: 'Site satış botu', web_form: 'Web formu', instagram: 'Instagram', whatsapp: 'WhatsApp', manual: 'Manuel', email: 'E-posta', phone: 'Telefon', trendyol_question: 'Trendyol müşteri sorusu', hepsiburada_question: 'Hepsiburada müşteri sorusu', instagram_comment: 'Instagram yorumu', instagram_dm: 'Instagram DM', facebook_comment: 'Facebook yorumu', messenger: 'Messenger', youtube_comment: 'YouTube yorumu', threads_comment: 'Threads yorumu' };

export function PlanBox() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit() {
    setLoading(true);
    try {
      const r = await api('/api/ws/plan', { body: { request: text } });
      toast('Koordinatör planlıyor');
      go(`/gorevler/${r.id}`);
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="card stack">
      <h2>Tek cümleyle iş verin</h2>
      <p className="muted">Koordinatör talebinizi en fazla 4 alt göreve böler, uygun uzmanlara atar. Çıktılar İçerik stüdyosu'na taslak olarak düşer; hiçbir şey onaysız yayımlanmaz.</p>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Örn. Bu hafta yerel ölçü taleplerini artıracak üç içerik hazırla, takvime yerleştir ve reklam taslaklarını incelememe sun." aria-label="Talep" />
      <div className="row"><Btn className="btn primary" loading={loading} disabled={text.trim().length < 10} onClick={submit}>Planla ve başlat</Btn></div>
    </div>
  );
}

export function PlanChildren({ id, parentDone }: { id: string; parentDone: boolean }) {
  const { data, reload } = useApi<any[]>(`/api/ws/tasks/${id}/children`, [id, parentDone]);
  usePoll(reload, !parentDone || !!data?.some((t) => ['queued', 'running'].includes(t.status)), 2000);
  if (!data?.length) return null;
  return (
    <div className="card">
      <h2 style={{ marginBottom: 8 }}>Alt görevler</h2>
      <table className="t responsive"><tbody>
        {data.map((t) => (
          <tr key={t.id} className="click" onClick={() => go(`/gorevler/${t.id}`)}><td>{t.goal}</td><td className="muted">{t.agent_role}</td><td><Status s={t.status} /></td><td>{t.content_item_id && <a href={`#/icerik/${t.content_item_id}`} onClick={(e) => e.stopPropagation()}>İçerik →</a>}</td></tr>
        ))}
      </tbody></table>
    </div>
  );
}

// ================= Takvim =================
export function Calendar() {
  const { me, can } = useApp();
  const toast = useToast();
  const tz = me.user.timezone;
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [status, setStatus] = useState('');
  const start = new Date(month); start.setDate(1 - ((start.getDay() + 6) % 7));
  const end = new Date(start); end.setDate(start.getDate() + 42);
  const url = `/api/ws/calendar?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}${status ? `&status=${status}` : ''}`;
  const { data, error, loading, reload } = useApi<any>(url, [url]);
  const [drag, setDrag] = useState<string | null>(null);
  const dayKey = (d: Date | string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
  const timeOf = (iso: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  async function move(id: string, day: string, iso: string) {
    try {
      await api(`/api/ws/content/${id}/schedule`, { body: { local: `${day}T${timeOf(iso)}`, timezone: tz } });
      toast('Tarih değişti');
      reload();
    } catch (e: any) { toast(e.message, 'err'); }
  }
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  return (
    <>
      <PageHead title="İçerik takvimi" desc={`Saat dilimi: ${tz}. İçerikleri sürükleyip başka güne bırakarak tarih değiştirin.`}>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Durum filtresi" style={{ width: 160 }}>
          <option value="">Tüm durumlar</option><option value="draft">Taslak</option><option value="review">İncelemede</option><option value="approved">Onaylı</option><option value="scheduled">Planlı</option><option value="published">Yayımlandı</option>
        </select>
        <button className="btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Önceki ay">←</button>
        <b style={{ minWidth: 130, textAlign: 'center' }}>{month.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</b>
        <button className="btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Sonraki ay">→</button>
      </PageHead>
      {error && <ErrorBox error={error} retry={reload} />}
      <div className="cal" role="grid">
        {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((d) => <div key={d} className="cal-h">{d}</div>)}
        {days.map((d) => {
          const k = dayKey(d);
          const items = (data?.items ?? []).filter((x: any) => dayKey(x.scheduled_at) === k);
          const fus = (data?.followups ?? []).filter((x: any) => dayKey(x.due_at) === k);
          const other = d.getMonth() !== month.getMonth();
          return (
            <div key={k} className={`cal-d ${other ? 'other' : ''} ${k === dayKey(new Date()) ? 'today' : ''}`} onDragOver={(e) => can('content.write') && e.preventDefault()}
              onDrop={() => { const it = data.items.find((x: any) => x.id === drag); if (it && dayKey(it.scheduled_at) !== k) move(it.id, k, it.scheduled_at); setDrag(null); }}>
              <div className="cal-n">{d.getDate()}</div>
              {items.map((x: any) => (
                <a key={x.id} href={`#/icerik/${x.id}`} draggable={can('content.write')} onDragStart={() => setDrag(x.id)} className={`cal-i s-${x.status}`} title={`${x.title} — ${x.status}`}>
                  {timeOf(x.scheduled_at)} {x.title}
                </a>
              ))}
              {fus.map((f: any) => <div key={f.id} className="cal-i s-fu" title="Takip görevi">☎ {f.title}</div>)}
            </div>
          );
        })}
      </div>
      {loading && !data && <Loading />}
      {data && !data.items.length && <p className="faint" style={{ marginTop: 10 }}>Bu ayda tarih verilmiş içerik yok. İçerik düzenleyicide "Planla" ile ya da görev verirken tarih belirterek takvime ekleyin.</p>}
    </>
  );
}

// ================= CRM: satış hattı =================
export function Pipeline() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/pipeline');
  const [drag, setDrag] = useState<string | null>(null);
  const [newDeal, setNewDeal] = useState(false);
  if (loading && !data) return <Loading rows={5} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  async function moveTo(dealId: string, stage: any) {
    try {
      let body: any = { stage_id: stage.id };
      if (stage.kind === 'lost') { const r = prompt('Kaybetme nedeni?'); if (!r) return; body.lost_reason = r; }
      if (stage.kind === 'won') { const v = prompt('Gerçekleşen satış tutarı (TL)? Boş bırakırsanız gelire dahil edilmez.'); if (v) body.actual_value = Number(v.replace(',', '.')); }
      await api(`/api/ws/deals/${dealId}`, { method: 'PATCH', body });
      reload();
    } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Satış fırsatları" desc="Kartları sürükleyerek aşama değiştirin. Kazanıldı/kaybedildi aşamaları tutar ve neden ister.">
        <a className="btn" href="#/musteriler">Kişiler</a>
        <a className="btn" href="#/teklif">Teklif hesapla</a>
        {can('crm.write') && <button className="btn primary" onClick={() => setNewDeal(true)}>+ Fırsat</button>}
      </PageHead>
      {newDeal && <DealForm onDone={() => { setNewDeal(false); reload(); }} />}
      <div className="kanban">
        {data.stages.map((s: any) => {
          const ds = data.deals.filter((d: any) => d.stage_id === s.id);
          const total = ds.reduce((a: number, d: any) => a + Number(d.actual_value ?? d.estimated_value ?? 0), 0);
          return (
            <div key={s.id} className={`col k-${s.kind}`} onDragOver={(e) => can('crm.write') && e.preventDefault()} onDrop={() => { if (drag) moveTo(drag, s); setDrag(null); }}>
              <div className="col-h"><b>{s.name}</b><span className="faint">{ds.length} · {money(total)}</span></div>
              {ds.map((d: any) => (
                <a key={d.id} href={`#/firsat/${d.id}`} className="deal" draggable={can('crm.write')} onDragStart={() => setDrag(d.id)}>
                  <b>{d.title}</b>
                  <span className="faint">{d.contact_name ?? '—'}{d.category ? ` · ${d.category}` : ''}</span>
                  <span>{money(d.actual_value ?? d.estimated_value, d.currency)}</span>
                  {d.next_followup_at && <span className="faint">Takip: {fmtDate(d.next_followup_at)}</span>}
                </a>
              ))}
              {!ds.length && <p className="faint" style={{ padding: 8 }}>Boş</p>}
            </div>
          );
        })}
      </div>
    </>
  );
}

function DealForm({ onDone, contactId }: { onDone: () => void; contactId?: string }) {
  const toast = useToast();
  const { data: contacts } = useApi<any[]>('/api/ws/contacts');
  const [f, setF] = useState<any>({ title: '', contact_id: contactId ?? '', category: '', estimated_value: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/ws/deals', { body: { title: f.title, contact_id: f.contact_id || null, category: f.category || null, estimated_value: f.estimated_value ? Number(f.estimated_value) : null } });
      toast('Fırsat oluşturuldu');
      onDone();
    } catch (e: any) { setFe(fieldErrors(e)); toast(e.message, 'err'); }
  }
  return (
    <form className="card grid g4" onSubmit={submit} style={{ alignItems: 'end', marginBottom: 14 }}>
      <Field label="Başlık" error={fe.title}><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
      <Field label="Kişi"><select value={f.contact_id} onChange={(e) => setF({ ...f, contact_id: e.target.value })}><option value="">—</option>{contacts?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Kategori" hint="Örn. olcu_montaj, demonte, bayi, proje"><input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      <Field label="Tahmini değer (TL)"><input inputMode="decimal" value={f.estimated_value} onChange={(e) => setF({ ...f, estimated_value: e.target.value })} /></Field>
      <div className="row"><button className="btn primary" type="submit">Kaydet</button><button type="button" className="btn" onClick={onDone}>Vazgeç</button></div>
    </form>
  );
}

export function DealDetail({ id }: { id: string }) {
  const { can, me } = useApp();
  const toast = useToast();
  const { data: d, error, loading, reload } = useApi<any>(`/api/ws/deals/${id}`, [id]);
  const { data: pipe } = useApi<any>('/api/ws/pipeline');
  const [note, setNote] = useState('');
  const [fu, setFu] = useState({ title: '', due: '' });
  const [assisting, setAssisting] = useState<string | null>(null);
  usePoll(reload, !!assisting, 2000);
  if (loading && !d) return <Loading rows={6} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); toast(msg); reload(); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <>
      <PageHead title={d.title} desc={`${d.stage_name}${d.category ? ' · ' + d.category : ''}`}>
        {can('tasks.run') && <Btn className="btn" loading={!!assisting && !d.followups.some((f: any) => f.created_by_kind === 'ai')} onClick={async () => { const r = await api(`/api/ws/deals/${id}/assist`, { body: {} }); setAssisting(r.id); toast('Satış asistanı çalışıyor'); }}>Satış asistanı: takip öner</Btn>}
        <a className="btn" href={`#/teklif?deal=${id}`}>Teklif hazırla</a>
      </PageHead>
      {assisting && <p className="faint" style={{ marginTop: -8, marginBottom: 12 }}><a href={`#/gorevler/${assisting}`}>Asistan görevini görüntüle →</a></p>}
      <div className="grid split">
        <div className="stack">
          <div className="card stack">
            <div className="grid g3">
              <Field label="Aşama"><select value={d.stage_id} disabled={!can('crm.write')} onChange={(e) => {
                const s = pipe?.stages.find((x: any) => x.id === e.target.value);
                const body: any = { stage_id: e.target.value };
                if (s?.kind === 'lost') { const r = prompt('Kaybetme nedeni?'); if (!r) return; body.lost_reason = r; }
                if (s?.kind === 'won') { const v = prompt('Gerçekleşen satış tutarı (TL)?'); if (v) body.actual_value = Number(v.replace(',', '.')); }
                act(() => api(`/api/ws/deals/${id}`, { method: 'PATCH', body }), 'Aşama güncellendi');
              }}>{pipe?.stages.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <Field label="Tahmini değer"><input defaultValue={d.estimated_value ?? ''} disabled={!can('crm.write')} inputMode="decimal" onBlur={(e) => e.target.value !== String(d.estimated_value ?? '') && act(() => api(`/api/ws/deals/${id}`, { method: 'PATCH', body: { estimated_value: e.target.value ? Number(e.target.value) : null } }), 'Kaydedildi')} /></Field>
              <Field label="Gerçekleşen satış"><input defaultValue={d.actual_value ?? ''} disabled={!can('crm.write')} inputMode="decimal" onBlur={(e) => e.target.value !== String(d.actual_value ?? '') && act(() => api(`/api/ws/deals/${id}`, { method: 'PATCH', body: { actual_value: e.target.value ? Number(e.target.value) : null } }), 'Kaydedildi')} /></Field>
            </div>
            {d.lost_reason && <div className="alert warn">Kaybetme nedeni: {d.lost_reason}</div>}
            {Object.keys(d.utm ?? {}).length > 0 && <p className="faint">Kaynak: {Object.entries(d.utm).map(([k, v]) => `${k}=${v}`).join(' · ')}</p>}
          </div>
          <div className="card stack">
            <h2>Geçmiş</h2>
            {can('crm.write') && <div className="row"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Not ekle…" style={{ flex: 1 }} aria-label="Not" /><button className="btn" disabled={!note.trim()} onClick={() => act(async () => { await api(`/api/ws/deals/${id}/notes`, { body: { body: note } }); setNote(''); }, 'Not eklendi')}>Ekle</button></div>}
            {d.activities.map((a: any) => <div key={a.id} className="source-card"><div className="faint">{fmtDate(a.created_at, me.user.timezone)} · {a.user_name ?? (a.kind === 'ai' ? 'Yapay zekâ' : 'Sistem')}</div><div className="pre">{a.body}</div></div>)}
          </div>
        </div>
        <div className="stack">
          <div className="card stack">
            <h2>Müşteri</h2>
            {d.contact_id ? <a href={`#/musteri/${d.contact_id}`}><b>{d.contact_name}</b></a> : <p className="muted">Kişi bağlı değil</p>}
            {d.contact_phone && <a href={`tel:${d.contact_phone}`}>{d.contact_phone}</a>}
            {d.contact_email && <span>{d.contact_email}</span>}
          </div>
          <div className="card stack">
            <h2>Takip görevleri</h2>
            {d.followups.map((f: any) => (
              <div key={f.id} className="row between"><span style={{ textDecoration: f.done_at ? 'line-through' : undefined }}>{f.title}<br /><span className="faint">{fmtDate(f.due_at, me.user.timezone)}{f.created_by_kind !== 'user' ? ` · ${f.created_by_kind === 'ai' ? 'YZ önerisi' : 'otomasyon'}` : ''}</span></span>
                {!f.done_at && can('crm.write') && <button className="btn sm" onClick={() => act(() => api(`/api/ws/followups/${f.id}/done`, { method: 'POST' }), 'Tamamlandı')}>✓</button>}</div>
            ))}
            {can('crm.write') && <div className="stack"><input placeholder="Takip başlığı" value={fu.title} onChange={(e) => setFu({ ...fu, title: e.target.value })} aria-label="Takip başlığı" /><input type="datetime-local" value={fu.due} onChange={(e) => setFu({ ...fu, due: e.target.value })} aria-label="Takip zamanı" />
              <button className="btn" disabled={!fu.title || !fu.due} onClick={() => act(async () => { await api('/api/ws/followups', { body: { title: fu.title, due_at: new Date(fu.due).toISOString(), deal_id: id } }); setFu({ title: '', due: '' }); }, 'Takip eklendi')}>Takip ekle</button></div>}
          </div>
          <div className="card stack">
            <h2>Teklifler</h2>
            {d.quotes.length === 0 ? <p className="muted">Teklif yok</p> : d.quotes.map((q: any) => <div key={q.id} className="row between"><span>{money(q.total, q.currency)}</span><span className="faint">kural v{q.rule_version} · {fmtDate(q.created_at)}</span></div>)}
          </div>
        </div>
      </div>
    </>
  );
}

export function Contacts() {
  const { can } = useApp();
  const toast = useToast();
  const [term, setTerm] = useState('');
  const { data, error, loading, reload } = useApi<any[]>(`/api/ws/contacts${term ? `?q=${encodeURIComponent(term)}` : ''}`, [term]);
  const [f, setF] = useState({ name: '', phone: '', email: '', city: '' });
  const [adding, setAdding] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try { await api('/api/ws/contacts', { body: { ...f, email: f.email || null } }); toast('Kişi eklendi'); setAdding(false); setF({ name: '', phone: '', email: '', city: '' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Müşteriler" desc="Kişiler, kanallar ve fırsatlar tek kartta. Belirsiz eşleşmeler otomatik birleştirilmez; size öneri olarak gelir.">
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ad, telefon, e-posta ara" style={{ width: 220 }} aria-label="Kişi ara" />
        <a className="btn" href="#/firsatlar">Satış fırsatları</a>
        {can('crm.write') && <button className="btn primary" onClick={() => setAdding(true)}>+ Kişi</button>}
      </PageHead>
      {adding && (
        <form className="card grid g4" onSubmit={add} style={{ alignItems: 'end', marginBottom: 14 }}>
          <Field label="Ad soyad"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field label="Telefon"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" /></Field>
          <Field label="E-posta"><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} type="email" /></Field>
          <Field label="Şehir"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" type="submit">Kaydet</button><button type="button" className="btn" onClick={() => setAdding(false)}>Vazgeç</button></div>
        </form>
      )}
      <div className="card">
        {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? <Empty title="Henüz kişi yok">Web formu bağladığınızda gelen talepler burada otomatik oluşur.</Empty> : (
          <table className="t responsive"><thead><tr><th>Kişi</th><th>İletişim</th><th>Şehir</th><th>Kaynak</th><th>Fırsat</th></tr></thead>
            <tbody>{data!.map((c) => <tr key={c.id} className="click" onClick={() => go(`/musteri/${c.id}`)}><td><b>{c.name}</b>{c.company_name && <div className="faint">{c.company_name}</div>}</td><td>{c.phone}<div className="faint">{c.email}</div></td><td>{c.city}</td><td className="muted">{c.source}</td><td>{c.deals}</td></tr>)}</tbody></table>
        )}
      </div>
    </>
  );
}

export function ContactDetail({ id }: { id: string }) {
  const { can, me } = useApp();
  const toast = useToast();
  const { data: c, error, loading, reload } = useApi<any>(`/api/ws/contacts/${id}`, [id]);
  const [dealForm, setDealForm] = useState(false);
  if (loading && !c) return <Loading rows={5} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const decide = async (sid: string, action: string) => { try { await api(`/api/ws/match-suggestions/${sid}`, { body: { action } }); toast(action === 'merge' ? 'Kayıtlar birleştirildi' : 'Öneri kapatıldı'); reload(); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <>
      <PageHead title={c.name} desc={[c.phone, c.email, c.city].filter(Boolean).join(' · ')}>
        {c.phone && <a className="btn" href={`tel:${c.phone}`}>Ara</a>}
        {c.phone && <a className="btn" href={`https://wa.me/${c.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp'ta aç</a>}
        {can('crm.write') && <button className="btn primary" onClick={() => setDealForm(true)}>+ Fırsat</button>}
      </PageHead>
      {dealForm && <DealForm contactId={id} onDone={() => { setDealForm(false); reload(); }} />}
      {c.match_suggestions.map((s: any) => (
        <div key={s.id} className="alert warn" style={{ marginBottom: 10 }}>
          <span style={{ flex: 1 }}>Olası aynı kişi: <a href={`#/musteri/${s.other_id}`}>{s.other_name}</a> ({[s.other_phone, s.other_email].filter(Boolean).join(', ')}). {s.reason}.</span>
          {can('crm.write') && <><button className="btn sm" onClick={() => decide(s.id, 'merge')}>Birleştir</button><button className="btn sm ghost" onClick={() => decide(s.id, 'dismiss')}>Farklı kişi</button></>}
        </div>
      ))}
      <div className="grid g3">
        <div className="card stack"><h2>Fırsatlar</h2>{c.deals.length ? c.deals.map((d: any) => <a key={d.id} href={`#/firsat/${d.id}`} className="row between"><span>{d.title}</span><span className="badge">{d.stage}</span></a>) : <p className="muted">Yok</p>}</div>
        <div className="card stack"><h2>Görüşmeler</h2>{c.conversations.length ? c.conversations.map((v: any) => <a key={v.id} href={`#/gelen/${v.id}`} className="row between"><span>{v.subject}</span><span className="faint">{v.channel}</span></a>) : <p className="muted">Yok</p>}</div>
        <div className="card stack"><h2>Takipler</h2>{c.followups.length ? c.followups.map((f: any) => <div key={f.id}>{f.title}<div className="faint">{fmtDate(f.due_at, me.user.timezone)}{f.done_at ? ' · tamamlandı' : ''}</div></div>) : <p className="muted">Yok</p>}</div>
      </div>
    </>
  );
}

// ================= Teklif ve fiyat kuralları =================
const RULE_TEMPLATE = {
  currency: 'TRY',
  products: [{ code: 'PLISE', name: 'Plise perde', unit: 'm2', unit_price: 0, min_area_m2: 0.5 }],
  extras: [{ code: 'MONTAJ', name: 'Montaj', type: 'per_item', amount: 0 }],
  vat_percent: 20,
  prices_include_vat: true,
};
export function Quotes() {
  const { can } = useApp();
  const toast = useToast();
  const deal = hashParams().get('deal');
  const { data: sets, reload } = useApi<any[]>('/api/ws/pricing');
  const active = (sets ?? []).filter((s) => s.is_active);
  const [setId, setSetId] = useState('');
  const [items, setItems] = useState<any[]>([{ product: '', width_cm: '', height_cm: '', length_cm: '', qty: 1 }]);
  const [extras, setExtras] = useState<string[]>([]);
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ name: string; json: string } | null>(null);
  const rs = active.find((s) => s.id === setId) ?? active[0];
  useEffect(() => { if (rs && !setId) setSetId(rs.id); }, [rs?.id]);
  const input = () => ({ items: items.filter((i) => i.product).map((i) => ({ product: i.product, qty: Number(i.qty) || 1, ...(i.width_cm ? { width_cm: Number(i.width_cm) } : {}), ...(i.height_cm ? { height_cm: Number(i.height_cm) } : {}), ...(i.length_cm ? { length_cm: Number(i.length_cm) } : {}) })), extras });
  async function calc(save = false) {
    setErr(null);
    try {
      const r = await api(save ? '/api/ws/quotes' : '/api/ws/quotes/preview', { body: { rule_set_id: rs.id, input: input(), ...(save && deal ? { deal_id: deal } : {}) } });
      setResult(r);
      if (save) { toast('Teklif kaydedildi'); if (deal) go(`/firsat/${deal}`); }
    } catch (e: any) { setErr(e.message); setResult(null); }
  }
  async function saveRules() {
    try {
      const rules = JSON.parse(editor!.json);
      const r = await api('/api/ws/pricing', { body: { name: editor!.name, rules } });
      toast(`Kural seti kaydedildi (v${r.version})`);
      setEditor(null); reload();
    } catch (e: any) { toast(e instanceof SyntaxError ? 'JSON biçimi hatalı' : e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Teklif hesaplama" desc="Hesap, sürümlü iş kurallarıyla yapılır; yapay zekâ fiyat hesaplamaz. Her teklif kullanılan kural sürümünü saklar.">
        {can('pricing.manage') && <button className="btn" onClick={() => setEditor({ name: rs?.name ?? 'Perakende', json: JSON.stringify(rs?.rules ?? RULE_TEMPLATE, null, 2) })}>{rs ? 'Kuralları düzenle (yeni sürüm)' : 'Kural seti oluştur'}</button>}
      </PageHead>
      {editor && (
        <div className="card stack" style={{ marginBottom: 14 }}>
          <Field label="Kural seti adı"><input value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value })} /></Field>
          <Field label="Kurallar (JSON)" hint="unit: m2 | mt | adet · extras.type: fixed | per_item | percent · Fiyatları kendiniz girin; sistem tahmin etmez."><textarea rows={16} className="mono" value={editor.json} onChange={(e) => setEditor({ ...editor, json: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" onClick={saveRules}>Yeni sürüm olarak kaydet ve etkinleştir</button><button className="btn" onClick={() => setEditor(null)}>Vazgeç</button></div>
        </div>
      )}
      {!rs ? <div className="card"><Empty title="Fiyat kuralı tanımlanmamış">Ürün birim fiyatlarını, asgari alanı ve ek kalemleri tanımlayın. Sonra ölçü girerek tutarlı teklif hesaplayın.</Empty></div> : (
        <div className="grid g2">
          <div className="card stack">
            {active.length > 1 && <Field label="Kural seti"><select value={setId} onChange={(e) => setSetId(e.target.value)}>{active.map((s) => <option key={s.id} value={s.id}>{s.name} v{s.version}</option>)}</select></Field>}
            <p className="faint">{rs.name} · sürüm {rs.version}</p>
            {items.map((it, i) => {
              const p = rs.rules.products.find((x: any) => x.code === it.product);
              return (
                <div key={i} className="row" style={{ alignItems: 'end' }}>
                  <Field label="Ürün"><select value={it.product} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, product: e.target.value } : x)))}><option value="">Seçin</option>{rs.rules.products.map((p: any) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></Field>
                  {p?.unit === 'm2' && <><Field label="En (cm)"><input inputMode="decimal" style={{ width: 80 }} value={it.width_cm} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, width_cm: e.target.value } : x)))} /></Field><Field label="Boy (cm)"><input inputMode="decimal" style={{ width: 80 }} value={it.height_cm} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, height_cm: e.target.value } : x)))} /></Field></>}
                  {p?.unit === 'mt' && <Field label="Uzunluk (cm)"><input inputMode="decimal" style={{ width: 100 }} value={it.length_cm} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, length_cm: e.target.value } : x)))} /></Field>}
                  <Field label="Adet"><input inputMode="numeric" style={{ width: 60 }} value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></Field>
                  {items.length > 1 && <button className="btn sm ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Satırı sil">✕</button>}
                </div>
              );
            })}
            <button className="btn sm" onClick={() => setItems([...items, { product: '', width_cm: '', height_cm: '', length_cm: '', qty: 1 }])}>+ Kalem</button>
            {rs.rules.extras?.length > 0 && <div className="row">{rs.rules.extras.map((x: any) => <label key={x.code} className="row" style={{ gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={extras.includes(x.code)} onChange={(e) => setExtras(e.target.checked ? [...extras, x.code] : extras.filter((c) => c !== x.code))} />{x.name}</label>)}</div>}
            {err && <div className="alert err">{err}</div>}
            <div className="row"><button className="btn" onClick={() => calc(false)}>Hesapla</button>{can('quotes.create') && <button className="btn primary" onClick={() => calc(true)}>{deal ? 'Kaydet ve fırsata ekle' : 'Teklifi kaydet'}</button>}</div>
          </div>
          <div className="card">
            <h2 style={{ marginBottom: 8 }}>Sonuç</h2>
            {!result ? <p className="muted">Ölçüleri girip hesaplayın.</p> : (
              <table className="t"><tbody>
                {result.lines.map((l: any, i: number) => <tr key={i}><td>{l.label}<div className="faint">{l.detail}</div></td><td style={{ textAlign: 'right' }}>{money(l.amount, result.currency)}</td></tr>)}
                <tr><td><b>Toplam</b><div className="faint">{result.vat_note}{result.vat ? ` (KDV ${money(result.vat, result.currency)})` : ''}</div></td><td style={{ textAlign: 'right' }}><b>{money(result.total, result.currency)}</b></td></tr>
              </tbody></table>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ================= Ortak gelen kutusu =================
export function Inbox() {
  const { can, me } = useApp();
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const [term, setTerm] = useState('');
  const sel = window.location.hash.split('/')[2]?.split('?')[0];
  const { data, error, loading, reload } = useApi<any[]>(`/api/ws/inbox?status=${status}${term ? `&q=${encodeURIComponent(term)}` : ''}`, [status, term]);
  usePoll(reload, true, 15000);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', message: '', channel: 'whatsapp_manual' });
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try { const r = await api('/api/ws/inbox', { body: f }); toast(r.match_suggestion ? 'Kaydedildi — olası eşleşen kişi var, müşteri kartında onaylayın' : 'Görüşme eklendi'); setAdding(false); go(`/gelen/${r.id}`); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Ortak gelen kutusu" desc="Web formu, webhook, elle girilen talepler ve Instagram yorumları (15 dakikada bir çekilir, her yoruma yanıt taslağı hazırlanır; gönderim onayınızla).">
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Ara" style={{ width: 180 }} aria-label="Görüşme ara" />
        {can('inbox.reply') && <button className="btn primary" onClick={() => setAdding(true)}>+ Talep gir</button>}
      </PageHead>
      {adding && (
        <form className="card grid g4" onSubmit={add} style={{ alignItems: 'end', marginBottom: 14 }}>
          <Field label="Ad"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field label="Telefon"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" /></Field>
          <Field label="Kanal"><select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option value="whatsapp_manual">WhatsApp (elle)</option><option value="instagram_manual">Instagram (elle)</option><option value="phone">Telefon</option><option value="manual">Diğer</option></select></Field>
          <Field label="Mesaj"><input value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" type="submit">Kaydet</button><button type="button" className="btn" onClick={() => setAdding(false)}>Vazgeç</button></div>
        </form>
      )}
      <div className="inbox">
        <div className="card inbox-list" style={{ padding: 0 }}>
          <div className="tabs" style={{ padding: '0 8px', marginBottom: 0 }}>{[['open', 'Açık'], ['pending', 'Beklemede'], ['closed', 'Kapalı'], ['all', 'Tümü']].map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
          {loading && !data ? <div style={{ padding: 12 }}><Loading /></div> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? <Empty title="Görüşme yok">Entegrasyonlar'dan web formunu bağlayın veya talebi elle girin.</Empty> : data!.map((v) => (
            <a key={v.id} href={`#/gelen/${v.id}`} className={`conv ${v.id === sel ? 'sel' : ''} ${v.is_unread ? 'unread' : ''}`}>
              <div className="row between"><b>{v.contact_name ?? 'Bilinmeyen'}</b><span className="faint">{fmtDate(v.last_message_at, me.user.timezone)}</span></div>
              {v.contact_phone && <div style={{ fontWeight: 600 }}>{v.contact_phone}</div>}
              <div className="faint" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.last_body}</div>
              <div className="row" style={{ gap: 4 }}><span className="badge">{v.channel}</span>{v.needs_human && <span className="badge warn">İnsana devredildi</span>}{!v.first_response_at && <span className="badge err">Yanıtsız</span>}{v.assignee_name && <span className="badge info">{v.assignee_name}</span>}</div>
            </a>
          ))}
        </div>
        <div className="inbox-main">{sel ? <Conversation id={sel} onChange={reload} /> : <div className="card"><Empty title="Bir görüşme seçin" /></div>}</div>
      </div>
    </>
  );
}

function Conversation({ id, onChange }: { id: string; onChange: () => void }) {
  const { can, me } = useApp();
  const toast = useToast();
  const { data: v, error, loading, reload } = useApi<any>(`/api/ws/inbox/${id}`, [id]);
  const { data: members } = useApi<any[]>('/api/ws/members');
  const [text, setText] = useState('');
  const [draftId, setDraftId] = useState<string | undefined>();
  const [aiTask, setAiTask] = useState<string | null>(null);
  const [sendKey, setSendKey] = useState(uuid());
  const draft = v?.messages?.find((m: any) => m.delivery_status === 'draft');
  usePoll(async () => { await reload(); }, !!aiTask && !draft, 1500);
  useEffect(() => { if (draft && aiTask) { setText(draft.body); setDraftId(draft.id); setAiTask(null); } }, [draft?.id]);
  if (loading && !v) return <div className="card"><Loading rows={5} /></div>;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const patch = async (body: any, msg: string) => { try { await api(`/api/ws/inbox/${id}`, { method: 'PATCH', body }); toast(msg); reload(); onChange(); } catch (e: any) { toast(e.message, 'err'); } };
  async function send(kind: 'manual_sent' | 'note' | 'send') {
    try {
      await api(`/api/ws/inbox/${id}/messages`, { body: { kind, body: text, idempotency_key: sendKey, draft_id: kind !== 'note' ? draftId : undefined } });
      if (kind === 'manual_sent') { try { await navigator.clipboard.writeText(text); } catch {} }
      toast(kind === 'note' ? 'Not eklendi' : kind === 'send' ? (v.channel === 'whatsapp' ? 'WhatsApp mesajı gönderildi' : /question/.test(v.channel) ? 'Yanıt pazaryerine gönderildi' : 'Yanıt gönderildi') : 'Kaydedildi ve panoya kopyalandı — müşteriye kendiniz iletin');
      setText(''); setDraftId(undefined); setSendKey(uuid()); reload(); onChange();
    } catch (e: any) { toast(e.message, 'err'); }
  }
  const waLink = v.contact_phone ? `https://wa.me/${v.contact_phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}` : null;
  return (
    <div className="card stack">
      <div className="row between">
        <div className="stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0 }}>{v.contact_name ?? 'Bilinmeyen'}</h2>
          {v.contact_phone ? (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <a href={`tel:${v.contact_phone}`} style={{ fontSize: 20, fontWeight: 700 }}>{v.contact_phone}</a>
              <a className="btn sm" href={`tel:${v.contact_phone}`}>Ara</a>
              <a className="btn sm primary" href={`https://wa.me/${v.contact_phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">WhatsApp'tan yaz</a>
              <button className="btn sm ghost" onClick={() => { navigator.clipboard?.writeText(v.contact_phone); toast('Numara kopyalandı'); }}>Kopyala</button>
            </div>
          ) : v.contact_email ? <a href={`mailto:${v.contact_email}`}>{v.contact_email}</a> : <span className="faint">Telefon bırakılmadı</span>}
          <span className="faint">{CHANNEL_TR[v.channel] ?? v.channel}{v.contact_id && <> · <a href={`#/musteri/${v.contact_id}`}>Müşteri kartı →</a></>}</span>
        </div>
        {can('inbox.reply') && (
          <div className="row">
            <select value={v.assignee_id ?? ''} onChange={(e) => patch({ assignee_id: e.target.value || null }, 'Atandı')} aria-label="Temsilci" style={{ width: 150 }}><option value="">Atanmamış</option>{members?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            {v.status !== 'closed' ? <button className="btn" onClick={() => patch({ status: 'closed' }, 'Kapatıldı')}>Kapat</button> : <button className="btn" onClick={() => patch({ status: 'open' }, 'Yeniden açıldı')}>Yeniden aç</button>}
            <button className="btn ghost" onClick={() => patch({ is_unread: true }, 'Okunmadı yapıldı')}>Okunmadı</button>
            <button className="btn ghost" onClick={() => patch({ needs_human: !v.needs_human }, v.needs_human ? 'Devir kaldırıldı' : 'İnsana devredildi')}>{v.needs_human ? 'Devri kaldır' : 'İnsana devret'}</button>
          </div>
        )}
      </div>
      <div className="msgs">
        {v.messages.filter((m: any) => m.delivery_status !== 'draft').map((m: any) => (
          <div key={m.id} className={`msg ${m.direction}`}>
            <div className="pre">{m.body}</div>
            <div className="faint">{m.direction === 'note' ? 'Dahili not · ' : ''}{m.author_name ?? (m.direction === 'in' ? v.contact_name : '')} · {fmtDate(m.created_at, me.user.timezone)}{m.delivery_status === 'manual_sent' ? ' · elle gönderildi' : ''}{m.meta?.via === 'bot' ? ' · otomatik asistan' : m.meta?.via === 'business_app' ? ' · telefondan yazıldı' : ''}{m.direction === 'out' && m.delivery_status === 'failed' ? ' · gönderilemedi' : m.direction === 'out' && m.delivery_status === 'read' ? ' · okundu' : ''}</div>
          </div>
        ))}
      </div>
      {can('inbox.reply') && (
        <div className="stack">
          <div className="alert info" style={{ fontSize: 12.5 }}>{v.send_note}</div>
          {draft && draftId && draft.citations?.length > 0 && <div className="faint">Taslağın kaynakları: {draft.citations.map((c: any) => <a key={c.ref} href={`#/hafiza/${c.source_id}?chunk=${c.chunk_id}`} style={{ marginRight: 8 }}>{c.ref} {c.title}</a>)}</div>}
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Yanıt yazın veya YZ taslağı isteyin" aria-label="Yanıt" />
          <div className="row">
            <Btn className="btn" loading={!!aiTask} onClick={async () => { try { const r = await api(`/api/ws/inbox/${id}/ai-draft`, { method: 'POST' }); setAiTask(r.task_id); } catch (e: any) { toast(e.message, 'err'); } }}>YZ taslağı</Btn>
            {v.can_send_via_provider && <button className="btn primary" disabled={/question/.test(v.channel) ? text.trim().length < 10 : !text.trim()} onClick={() => send('send')}>{v.channel === 'whatsapp' ? "WhatsApp'tan gönder" : /question/.test(v.channel) ? 'Pazaryerine gönder' : 'Doğrudan gönder'}</button>}
            <button className={`btn ${v.can_send_via_provider ? '' : 'primary'}`} disabled={!text.trim()} onClick={() => send('manual_sent')}>Onayla, kopyala, gönderildi işaretle</button>
            {waLink && <a className="btn" href={waLink} target="_blank" rel="noreferrer" onClick={() => text.trim() && send('manual_sent')}>WhatsApp'ta aç</a>}
            <button className="btn ghost" disabled={!text.trim()} onClick={() => send('note')}>Dahili not</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ================= Otomasyonlar =================
const TEMPLATES = [
  { name: 'Yeni talepte fırsat + takip görevi', trigger: 'lead.created', conditions: [], actions: [{ type: 'create_deal', params: {} }, { type: 'create_followup', params: { title: 'Talebe dön', due_in_hours: 2 } }] },
  { name: 'Yanıtsız görüşme için takip', trigger: 'conversation.unanswered', conditions: [{ field: 'hours_waiting', op: 'gte', value: 2 }], actions: [{ type: 'create_followup', params: { title: 'Yanıtsız görüşmeye dön', due_in_hours: 1 } }] },
  { name: 'Onaylanan içeriği planla', trigger: 'content.approved', conditions: [{ field: 'scheduled_at', op: 'exists' }], actions: [{ type: 'schedule_content', params: {} }] },
  { name: 'İade/fiyat istisnasında insana devret', trigger: 'lead.created', conditions: [{ field: 'message', op: 'contains', value: 'iade' }], actions: [{ type: 'handoff', params: {} }, { type: 'notify', params: { title: 'İade talebi geldi' } }] },
];
export function Automations() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/automations');
  const [runs, setRuns] = useState<{ id: string; rows: any[] } | null>(null);
  const [json, setJson] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const act = async (fn: () => Promise<any>, msg: string) => { try { const r = await fn(); toast(msg); reload(); return r; } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <>
      <PageHead title="Otomasyonlar" desc="Tetikleyici → koşul → işlem. Yeni otomasyonlar kapalı başlar; önce deneme çalıştırması yapın.">
        {can('automations.manage') && (data.paused ? <button className="btn primary" onClick={() => act(() => api('/api/ws/automations/pause', { body: { paused: false } }), 'Otomasyonlar devam ediyor')}>Tümünü devam ettir</button>
          : <button className="btn danger" onClick={() => act(() => api('/api/ws/automations/pause', { body: { paused: true } }), 'Tüm otomasyonlar durduruldu')}>Tümünü durdur</button>)}
      </PageHead>
      {data.paused && <div className="alert err" style={{ marginBottom: 14 }}>Tüm otomasyonlar durduruldu. Hiçbiri çalışmıyor.</div>}
      {can('automations.manage') && (
        <div className="card stack" style={{ marginBottom: 14 }}>
          <h2>Şablondan ekle</h2>
          <div className="row">{TEMPLATES.map((t) => <button key={t.name} className="btn sm" onClick={() => setJson(JSON.stringify({ ...t, daily_limit: 50 }, null, 2))}>{t.name}</button>)}</div>
          {json != null && (
            <>
              <p className="faint">Tetikleyiciler: {Object.entries(data.triggers).map(([k, v]) => `${k} (${v})`).join(' · ')}<br />İşlemler: {Object.entries(data.actions).map(([k, v]) => `${k} (${v})`).join(' · ')}<br />Koşul operatörleri: eq, neq, contains, gte, lte, exists</p>
              <textarea rows={12} className="mono" value={json} onChange={(e) => setJson(e.target.value)} aria-label="Otomasyon tanımı" />
              <div className="row"><button className="btn primary" onClick={async () => { try { await act(() => api('/api/ws/automations', { body: JSON.parse(json) }), 'Otomasyon eklendi (kapalı)'); setJson(null); } catch { toast('JSON biçimi hatalı', 'err'); } }}>Kaydet</button><button className="btn" onClick={() => setJson(null)}>Vazgeç</button></div>
            </>
          )}
        </div>
      )}
      <div className="card">
        {!data.automations.length ? <Empty title="Otomasyon yok">Bir şablonla başlayın.</Empty> : (
          <table className="t responsive"><thead><tr><th>Ad</th><th>Tetikleyici</th><th>Bugün</th><th>Durum</th><th /></tr></thead>
            <tbody>{data.automations.map((a: any) => (
              <tr key={a.id}><td><b>{a.name}</b><div className="faint">{a.actions.map((x: any) => data.actions[x.type]).join(' → ')}</div></td><td className="muted">{data.triggers[a.trigger]}</td><td>{a.runs_today} / {a.daily_limit}</td><td>{a.is_enabled ? <span className="badge ok">Açık</span> : <span className="badge">Kapalı</span>}</td>
                <td className="row">
                  {can('automations.manage') && <button className="btn sm" onClick={async () => { const r = await act(() => api(`/api/ws/automations/${a.id}/test`, { body: { payload: { city: 'Gaziantep', message: 'deneme', hours_waiting: 3, contact_name: 'Deneme kişi' } } }), 'Deneme çalıştırıldı (kayıt oluşturmaz)'); if (r) alert(JSON.stringify(r, null, 2)); }}>Dene</button>}
                  {can('automations.manage') && <button className="btn sm" onClick={() => act(() => api(`/api/ws/automations/${a.id}`, { method: 'PATCH', body: { is_enabled: !a.is_enabled } }), a.is_enabled ? 'Kapatıldı' : 'Açıldı')}>{a.is_enabled ? 'Kapat' : 'Aç'}</button>}
                  <button className="btn sm ghost" onClick={async () => setRuns({ id: a.id, rows: await api(`/api/ws/automations/${a.id}/runs`) })}>Geçmiş</button>
                  {can('automations.manage') && <button className="btn sm danger" onClick={() => confirm('Silinsin mi?') && act(() => api(`/api/ws/automations/${a.id}`, { method: 'DELETE' }), 'Silindi')}>Sil</button>}
                </td></tr>
            ))}</tbody></table>
        )}
      </div>
      {runs && (
        <div className="card">
          <div className="row between"><h2>Çalışma geçmişi</h2><button className="btn sm ghost" onClick={() => setRuns(null)}>Kapat</button></div>
          {!runs.rows.length ? <p className="muted">Henüz çalışmadı.</p> : <table className="t"><tbody>{runs.rows.map((r) => <tr key={r.id}><td className="faint">{fmtDate(r.created_at)}</td><td><Status s={r.status === 'success' ? 'succeeded' : r.status === 'failed' ? 'failed' : 'pending'} /> {r.dry_run && <span className="badge">deneme</span>} {r.status}</td><td className="mono" style={{ fontSize: 11.5 }}>{JSON.stringify(r.detail)}</td></tr>)}</tbody></table>}
        </div>
      )}
    </>
  );
}

// ================= Araştırma =================
export function Research() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/research');
  const [f, setF] = useState({ kind: 'competitor_content', competitor: '', url: '', observed_at: new Date().toISOString().slice(0, 10), summary: '', running_since: '' });
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try { await api('/api/ws/research', { body: { ...f, url: f.url || undefined, competitor: f.competitor || undefined, running_since: f.running_since || undefined } }); toast('Gözlem kaydedildi'); setF({ ...f, summary: '', url: '' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Araştırma ve deney" desc="Erişilebilir, kullanımına izin verilen kaynaklardan gözlemlerinizi kaydedin. Kaynak bağlantısı ve gözlem tarihi saklanır; uzun süre yayında olan reklam kârlı kabul edilmez." />
      {can('research.write') && (
        <form className="card stack" onSubmit={add} style={{ marginBottom: 14 }}>
          <div className="grid g4">
            <Field label="Tür"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="competitor_content">Rakip içeriği</option><option value="competitor_ad">Rakip reklamı</option><option value="note">Not</option></select></Field>
            <Field label="Rakip"><input value={f.competitor} onChange={(e) => setF({ ...f, competitor: e.target.value })} /></Field>
            <Field label="Kaynak bağlantısı"><input type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
            <Field label="Gözlem tarihi"><input type="date" value={f.observed_at} onChange={(e) => setF({ ...f, observed_at: e.target.value })} /></Field>
          </div>
          {f.kind === 'competitor_ad' && <Field label="Yayın başlangıcı (biliniyorsa)"><input type="date" value={f.running_since} onChange={(e) => setF({ ...f, running_since: e.target.value })} /></Field>}
          <Field label="Gözlem" hint="Ne gördünüz? Kanca, format, teklif, yorumlarda ne soruluyor?"><textarea rows={3} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
          <div className="row"><button className="btn primary" type="submit">Kaydet</button></div>
        </form>
      )}
      <div className="card">
        {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? <Empty title="Gözlem yok" /> : (
          <div className="stack">{data!.map((r) => (
            <div key={r.id} className="source-card stack">
              <div className="row between"><b>{r.competitor ?? 'Not'} <span className="badge">{r.kind}</span></b><span className="faint">Gözlem: {fmtDate(r.observed_at)}{r.running_since ? ` · yayında: ${fmtDate(r.running_since)}'dan beri (kârlılık göstergesi değildir)` : ''}</span></div>
              <div className="pre">{r.summary}</div>
              {r.url && <a href={r.url} target="_blank" rel="noreferrer noopener">{r.url}</a>}
              {can('tasks.run') && <div><button className="btn sm" onClick={async () => { const t = await api(`/api/ws/research/${r.id}/ideas`, { method: 'POST' }); go(`/gorevler/${t.task_id}`); }}>Özgün açı ve deney hipotezi üret</button></div>}
            </div>
          ))}</div>
        )}
      </div>
    </>
  );
}

// ================= Raporlar =================
export function Reports() {
  const { can } = useApp();
  const toast = useToast();
  const [days, setDays] = useState(30);
  const { data: r, error, loading, reload } = useApi<any>(`/api/ws/reports?days=${days}`, [days]);
  const { data: ads, reload: reloadAds } = useApi<any>(`/api/ws/ads?days=${days}`, [days]);
  if (loading && !r) return <Loading rows={6} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  async function importCsv(file: File) {
    const fd = new FormData(); fd.append('file', file);
    try { const x = await api('/api/ws/ads/import', { form: fd }); toast(`${x.inserted} yeni, ${x.updated} güncellenen satır${x.errors.length ? `, ${x.errors.length} hatalı` : ''}`); if (x.errors.length) alert(x.errors.join('\n')); reload(); reloadAds(); } catch (e: any) { toast(e.message, 'err'); }
  }
  const won = r.pipeline.filter((s: any) => s.kind === 'won').reduce((a: number, s: any) => a + s.deals, 0);
  return (
    <>
      <ChannelData />
      <PageHead title="Raporlar" desc={`Son ${days} gün · ${fmtDate(r.generated_at)} itibarıyla. Eksik veri sıfır gibi gösterilmez.`}>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 120 }} aria-label="Dönem"><option value={7}>7 gün</option><option value={30}>30 gün</option><option value={90}>90 gün</option></select>
        {can('tasks.run') && <button className="btn" onClick={async () => { const t = await api('/api/ws/tasks', { body: { agent_role: 'analyst', goal: `Son ${days} günün verisini yorumla ve açıklanabilir öneriler üret`, format: 'report_summary' } }); go(`/gorevler/${t.id}`); }}>Analiste yorumlat</button>}
      </PageHead>
      {r.gaps.length > 0 && <div className="stack" style={{ marginBottom: 14 }}>{r.gaps.map((g: string, i: number) => <div key={i} className="alert warn">{g}</div>)}</div>}
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card stat"><div className="n">{money(r.revenue.crm_won.total)}</div><div className="l">{r.revenue.crm_won.label} · {r.revenue.crm_won.deals} fırsat</div></div>
        <div className="card stat"><div className="n">{money(r.revenue.manual_orders.total)}</div><div className="l">{r.revenue.manual_orders.label}</div></div>
        <div className="card stat"><div className="n">{r.revenue.platform_conversions.value ?? '—'}</div><div className="l">{r.revenue.platform_conversions.label}</div></div>
        <div className="card stat"><div className="n">{r.roas.value ?? '—'}</div><div className="l">ROAS {r.roas.value == null ? `· ${r.roas.reason}` : `· ${r.roas.method}`}</div></div>
      </div>
      <div className="grid g2">
        <div className="card"><h2 style={{ marginBottom: 8 }}>Satış hattı</h2>
          <table className="t"><tbody>{r.pipeline.map((s: any, i: number) => <tr key={i}><td>{s.stage}</td><td>{s.deals}</td><td style={{ textAlign: 'right' }}>{money(s.estimated)}</td></tr>)}</tbody></table>
          {r.lost_reasons.length > 0 && <><h3 style={{ margin: '12px 0 6px' }}>Kaybetme nedenleri</h3>{r.lost_reasons.map((l: any) => <div key={l.reason} className="row between"><span>{l.reason}</span><b>{l.n}</b></div>)}</>}
          <p className="faint" style={{ marginTop: 8 }}>Kazanılan: {won}</p>
        </div>
        <div className="card"><h2 style={{ marginBottom: 8 }}>Talepler ve gelen kutusu</h2>
          {r.leads_by_source.length ? r.leads_by_source.map((l: any) => <div key={l.source} className="row between"><span>{l.source}</span><b>{l.n}</b></div>) : <p className="muted">Bu dönemde yeni kişi yok.</p>}
          <p style={{ marginTop: 10 }}>Görüşme: {r.inbox.conversations} · Açık: {r.inbox.open} · Medyan ilk yanıt: {r.inbox.median_first_response_min == null ? 'veri yok' : `${Math.round(r.inbox.median_first_response_min)} dk`}</p>
          <h3 style={{ margin: '12px 0 6px' }}>İçerik ve yapay zekâ</h3>
          <p>{r.content.map((c: any) => `${c.status}: ${c.n}`).join(' · ') || 'İçerik yok'}</p>
          <p className="faint">{r.ai.tasks} görev · {fmtNum(Number(r.ai.tokens))} token · {fmtUsd(Number(r.ai.cost_usd))}</p>
        </div>
      </div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}><h2>Reklam performansı</h2>
          {can('integrations.manage') && <label className="btn sm">CSV içe aktar<input type="file" accept=".csv" hidden onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} /></label>}</div>
        <p className="faint" style={{ marginBottom: 8 }}>Reklam hesabı API bağlantısı kurulana kadar platformdan aldığınız raporu CSV olarak yükleyin. Sütunlar: date;campaign;spend;impressions;clicks;leads;conversions;currency;platform. Aynı gün ve kampanya tekrar yüklenirse üzerine yazılır, çift sayılmaz.</p>
        {!ads?.rows?.length ? <p className="muted">Reklam verisi yok.</p> : (
          <>
            <table className="t responsive"><thead><tr><th>Kampanya</th><th>Harcama</th><th>Tıklama</th><th>Aday</th><th>Aday maliyeti</th><th>Değerlendirme</th></tr></thead>
              <tbody>{ads.rows.map((x: any, i: number) => <tr key={i}><td>{x.campaign}<div className="faint">{x.platform} · {x.source} · {x.first_day}–{x.last_day} · güncelleme {fmtDate(x.last_update)}</div></td><td>{money(Number(x.spend), x.currency)}</td><td>{fmtNum(Number(x.clicks ?? 0))}</td><td>{x.leads ?? '—'}</td><td>{x.cpl == null ? '—' : money(x.cpl, x.currency)}</td><td className="faint">{x.verdict ?? 'Yeterli veri'}</td></tr>)}</tbody></table>
            <p style={{ marginTop: 8 }}>{ads.winner ? <>En iyi: <b>{ads.winner.campaign}</b> — ölçüt: {ads.winner.criterion}; dönem: {ads.winner.period}; örneklem: {ads.winner.sample}</> : <span className="muted">{ads.winner_note}</span>}</p>
          </>
        )}
      </div>
    </>
  );
}

// ================= Entegrasyonlar + API =================
const ST: Record<string, [string, string]> = { connected: ['Bağlı', 'ok'], missing_permission: ['İzin eksik', 'warn'], pending_review: ['Onay bekliyor', 'warn'], expired: ['Bağlantı süresi doldu', 'err'], unsupported: ['Henüz desteklenmiyor', ''], not_connected: ['Bağlı değil', ''], not_configured: ['Uygulama kurulumu bekliyor', 'warn'], pending_setup: ['Hesap seçin', 'warn'] };
const OAUTH = ['ga4', 'google_ads', 'tiktok', 'meta_ads', 'youtube', 'threads', 'pinterest', 'x'];
function OAuthBox({ p, reload }: { p: any; reload: () => void }) {
  const toast = useToast();
  const [choices, setChoices] = useState<any[] | null>(null);
  const [sel, setSel] = useState('');
  const c = p.connections[0];
  useEffect(() => { if (c?.status === 'pending_setup') api(`/api/ws/oauth/${p.key}/choices`).then(setChoices).catch(() => setChoices([])); }, [c?.status]);
  const start = async () => { try { const r = await api(`/api/ws/oauth/${p.key}/start`, { method: 'POST' }); window.location.href = r.url; } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="stack">
      {c?.status === 'pending_setup' && choices && (choices.length ? (
        <div className="row"><select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Hesap seçin"><option value="">{p.key === 'ga4' ? 'Mülk seçin' : p.key === 'meta_ads' ? 'Reklam hesabı seçin' : p.key === 'pinterest' ? 'Pinlerin gideceği panoyu seçin' : 'Hesap seçin'}</option>{choices.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <button className="btn sm primary" disabled={!sel} onClick={async () => { try { await api(`/api/ws/oauth/${p.key}/select`, { body: { id: sel } }); toast('Seçildi; veriler birazdan gelir'); reload(); } catch (e: any) { toast(e.message, 'err'); } }}>Kaydet</button></div>
      ) : <p className="faint">{p.key === 'pinterest' ? 'Pinterest hesabınızda pano yok. Pinterest\'te bir pano açıp Yeniden bağla\'ya basın.' : p.key === 'meta_ads' ? 'Bu Facebook hesabında erişilebilen reklam hesabı bulunamadı.' : `Bu Google hesabında erişilebilen ${p.key === 'ga4' ? 'Analytics mülkü' : 'Ads hesabı'} bulunamadı.`}</p>)}
      <div className="row">
        {p.status !== 'not_configured' && <button className="btn sm primary" onClick={start}>{c ? 'Yeniden bağla' : 'Bağla'}</button>}
        {c?.status === 'connected' && <button className="btn sm" onClick={async () => { await api(`/api/ws/oauth/${p.key}/sync`, { method: 'POST' }); toast('Senkron başlatıldı'); }}>Şimdi senkronla</button>}
      </div>
      {c?.last_error && <p className="faint">Son hata: {c.last_error}</p>}
    </div>
  );
}
export function Integrations() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/connections');
  const { data: keys, reload: reloadKeys } = useApi<any[]>(can('apikeys.manage') ? '/api/ws/api-keys' : null);
  const [created, setCreated] = useState<any>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  useEffect(() => { const h = hashParams(); if (h.get('baglandi')) toast(`Bağlandı: ${h.get('baglandi')}`); if (h.get('hata')) toast(h.get('hata')!, 'err'); }, []);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const origin = window.location.origin;
  return (
    <>
      <PageHead title="Entegrasyonlar" desc="Bağlantılar resmî oturum açma ekranlarıyla kurulur; şifre istenmez. Erişim anahtarları şifreli saklanır. Bağlantı kaldırılınca o hesaptan alınan veriler silinir." />
      {created && (
        <div className="card stack" style={{ marginBottom: 14 }}>
          <h2>Bağlantı hazır</h2>
          {created.secret ? (
            <><p>Webhook adresi: <code className="mono">{created.endpoint}</code></p><p>İmza anahtarı (yalnızca şimdi gösterilir): <code className="mono">{created.secret}</code></p>
              <p className="faint">İstek gövdesinin HMAC-SHA256 imzasını <code>x-rgn-signature: sha256=…</code> başlığıyla gönderin. Gövde: {'{ "event_id", "type": "lead", "name", "phone", "email", "message", "category", "utm" }'}. Aynı event_id ikinci kez işlenmez.</p></>
          ) : (
            <><p>Sitenize ekleyeceğiniz form kodu:</p>
              <textarea readOnly rows={9} className="mono" value={`<form id="rgn-form">\n  <input name="name" placeholder="Adınız" required>\n  <input name="phone" placeholder="Telefon" required>\n  <textarea name="message" placeholder="Mesajınız" required></textarea>\n  <input name="website" style="display:none" tabindex="-1" autocomplete="off">\n  <button>Gönder</button>\n</form>\n<script>\ndocument.getElementById('rgn-form').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));new URLSearchParams(location.search).forEach((v,k)=>{if(/^utm_|fbclid|gclid/.test(k))d[k]=v});const r=await fetch('${created.endpoint}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});alert((await r.json()).message||'Hata');};\n</script>`} /></>
          )}
          <div><button className="btn" onClick={() => setCreated(null)}>Tamam</button></div>
        </div>
      )}
      <div className="grid g3">
        {data!.map((p) => (
          <div key={p.key} className="card stack">
            <div className="row between"><h3>{p.name}</h3><span className={`badge ${ST[p.status]?.[1] ?? ''}`}>{ST[p.status]?.[0] ?? p.status}</span></div>
            <p className="faint">{p.needs}</p>
            {p.connections.map((c: any) => (
              <div key={c.id} className="row between"><span className="faint">{c.display_name}{c.last_sync_at ? ` · son: ${fmtDate(c.last_sync_at)}` : ''}</span>
                {can('integrations.manage') && <button className="btn sm danger" onClick={async () => { if (!confirm('Bağlantı ve bu bağlantıdan gelen görüşmeler silinsin mi?')) return; const r = await api(`/api/ws/connections/${c.id}`, { method: 'DELETE' }); toast(`Kaldırıldı (${r.deleted_conversations} görüşme silindi)`); reload(); }}>Kaldır</button>}</div>
            ))}
            {can('integrations.manage') && OAUTH.includes(p.key) && <OAuthBox p={p} reload={reload} />}
            {can('integrations.manage') && MARKETS.includes(p.key) && <MarketKeyBox p={p} reload={reload} />}
            {can('integrations.manage') && p.key === 'whatsapp' && <WhatsAppBox p={p} reload={reload} />}
            {p.key === 'instagram' && <div><button className="btn sm" onClick={() => go('/instagram')}>Instagram sayfasına git</button></div>}
            {can('integrations.manage') && ['web_form', 'custom_webhook'].includes(p.key) && <div><button className="btn sm primary" onClick={async () => { const r = await api('/api/ws/connections', { body: { provider: p.key } }); setCreated(r); reload(); }}>{p.connections.length ? 'Yeni ekle' : 'Bağla'}</button></div>}
            {!p.available && p.key !== 'whatsapp' && <p className="faint">Kurulumu birlikte yapacağız: uygulama ve izin onayı tamamlanınca bağlanabilir.</p>}
          </div>
        ))}
      </div>
      {can('apikeys.manage') && (
        <div className="card stack" style={{ marginTop: 14 }}>
          <h2>API ve MCP</h2>
          <p className="muted">Claude, ChatGPT, Cursor gibi yetkili dış araçlar görev oluşturup sonuç okuyabilir. Anahtar, oluşturan kişinin rolüyle ve bu marka ile sınırlıdır; yapılan her işlem denetim kaydına yazılır.</p>
          <p className="mono" style={{ fontSize: 12.5 }}>MCP adresi: {origin}/mcp · REST: {origin}/api/v1/tasks · Başlık: Authorization: Bearer rgn_…</p>
          {newKey && <div className="alert ok">Yeni anahtar (yalnızca şimdi gösterilir): <code className="mono">{newKey}</code></div>}
          <div className="row"><button className="btn" onClick={async () => { const n = prompt('Anahtar adı (ör. Claude Desktop)'); if (!n) return; try { const r = await api('/api/ws/api-keys', { body: { name: n } }); setNewKey(r.key); reloadKeys(); } catch (e: any) { toast(e.message, 'err'); } }}>+ Anahtar oluştur</button></div>
          {keys?.length ? <table className="t"><tbody>{keys.map((k) => <tr key={k.id}><td>{k.name}<div className="faint mono">{k.prefix}…</div></td><td className="faint">{k.user_name}</td><td className="faint">{k.last_used_at ? `son kullanım ${fmtDate(k.last_used_at)}` : 'kullanılmadı'}</td><td>{k.revoked_at ? <span className="badge">İptal</span> : <button className="btn sm danger" onClick={async () => { await api(`/api/ws/api-keys/${k.id}`, { method: 'DELETE' }); reloadKeys(); }}>İptal et</button>}</td></tr>)}</tbody></table> : null}
        </div>
      )}
    </>
  );
}

// ================= Davet kabul =================
export function AcceptInvite() {
  const { refresh } = useApp();
  const toast = useToast();
  const token = hashParams().get('token');
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="card stack" style={{ maxWidth: 480 }}>
      <h1>Ekip daveti</h1>
      <p className="muted">Daveti kabul ettiğinizde markanın çalışma alanına erişirsiniz.</p>
      {err && <div className="alert err">{err}</div>}
      <div className="row"><button className="btn primary" onClick={async () => { try { await api('/api/invitations/accept', { body: { token } }); toast('Ekibe katıldınız'); await refresh(); go('/'); } catch (e: any) { setErr(e.message); } }}>Daveti kabul et</button></div>
    </div>
  );
}

// ================= Bildirimler =================
export function Notifications() {
  const { data, reload } = useApi<any[]>('/api/ws/notifications');
  const markAll = () => api('/api/ws/notifications/read', { method: 'POST' }).then(reload).catch(() => {});
  return (
    <>
      <PageHead title="Bildirimler" />
      {data?.some((n) => !n.read_at) && <div style={{ marginBottom: 10 }}><button className="btn sm" onClick={markAll}>Tümünü okundu işaretle</button></div>}
      <div className="card">{!data?.length ? <Empty title="Bildirim yok" /> : <div className="stack">{data.map((n) => <a key={n.id} href={n.link ? `#${n.link}` : undefined} className="source-card" style={{ color: 'inherit', textDecoration: 'none' }}><b>{n.title}</b>{n.body && <div className="faint">{n.body}</div>}<div className="faint">{fmtDate(n.created_at)}</div></a>)}</div>}</div>
    </>
  );
}
