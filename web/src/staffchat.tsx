// Personel sohbeti: RGN AI şirketinin yapay zekâ personeliyle (CEO, finans, reklam, içerik...) birebir sohbet.
import React, { useEffect, useRef, useState } from 'react';
import { api, useApi, useRoute, go, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox } from './ui';

type Staff = { role: string; name: string; dept: string; scope: string; has_expertise: boolean; last_chat: { id: string; title: string; updated_at: string } | null };
type Msg = { id: number | string; role: 'user' | 'assistant'; content: string; created_at?: string; pending?: boolean };

const DEPT_ORDER = ['Yönetim', 'Finans', 'Hukuk', 'Reklam', 'İçerik', 'Satış', 'Marka', 'Web ve SEO', 'Analiz', 'Operasyon', 'Ekip', 'Ar-Ge', 'Diğer'];
const INITIALS = (n: string) => n.replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const STARTERS: Record<string, string[]> = {
  ceo: ['Bu haftanın tek önceliği ne olmalı?', 'Şirket karnemizi çıkar: ne iyi, ne kötü?', 'Önümüzdeki 90 gün için OKR öner'],
  cfo: ['Cam başı kârımızı hesaplamak için hangi verilere ihtiyacın var?', 'Kampanya indirimi kârımızı nasıl etkiler?', 'Kış sezonu nakit planı yapalım'],
  production_manager: ['Atölyede 5S\'e nereden başlayalım?', 'Ölçü hatalarını nasıl sıfıra indiririz?', 'Siparişten kargoya süreyi nasıl kısaltırız?'],
  hr_coach: ['Montaj ekibi için rol kartı yaz', 'Haftalık ekip toplantısı şablonu hazırla', 'İşe alım mülakat soruları öner'],
  marketplace_manager: ['Trendyol\'da görünürlüğü nasıl artırırız?', 'Hangi kupon türlerini kullanalım?', 'Mağaza puanını korumak için kontrol listesi'],
  google_ads_specialist: ['Google Ads hesabımızı nasıl iyileştiririz?', 'Negatif anahtar kelime listesi öner', 'Arama reklam metinleri yaz'],
  accountant: ['Bu ay mali durumumuz nasıl?', 'Faturalanmamış siparişlerimiz neler?', 'Mali müşavire bu ay hangi belgeleri göndermeliyim?'],
  lawyer: ['Sanal ortamda güvenliğimiz için kontrol listesi çıkar', 'Adımıza açılan sahte hesap için ne yapmalıyız?', 'Sitemizde yasal olarak eksik ne var?'],
  local_seo_specialist: ['Google İşletme Profilimizi nasıl güçlendiririz?', 'Bu hafta için bir Google Gönderisi yaz', 'Müşterilerden yorum isteme mesajı yaz'],
};

function Bubble({ m, name }: { m: Msg; name: string }) {
  const mine = m.role === 'user';
  // Basit biçim: **kalın** ve satır sonları; HTML yorumlanmaz (güvenli)
  const parts = m.content.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <React.Fragment key={i}>{p}</React.Fragment>));
  return (
    <div className={`sc-msg ${mine ? 'me' : 'ai'}`}>
      {!mine && <div className="sc-av">{INITIALS(name)}</div>}
      <div className="sc-bubble">
        <div className="sc-text">{m.pending ? <span className="faint">Yazıyor…</span> : parts}</div>
        {m.created_at && !m.pending && <div className="sc-time">{fmtDate(m.created_at)}</div>}
      </div>
    </div>
  );
}

export function StaffChat() {
  const { can } = useApp();
  const toast = useToast();
  const route = useRoute();
  const { data, error, loading, reload } = useApi<{ ai: any; staff: Staff[] }>('/api/ws/staff');
  const role = route.params.get('kisi') ?? 'ceo';
  const chatParam = route.params.get('sohbet');
  const [chatId, setChatId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [working, setWorking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const me = data?.staff.find((s) => s.role === role) ?? data?.staff[0];

  // Personel değişince: sohbet geçmişini yükle, son sohbeti (ya da URL'deki sohbeti) aç
  useEffect(() => {
    if (!me) return;
    let alive = true;
    (async () => {
      try {
        const list = await api<any[]>(`/api/ws/staff/${me.role}/chats`);
        if (!alive) return;
        setHistory(list);
        const target = chatParam ?? list[0]?.id ?? null;
        if (target) {
          const c = await api<any>(`/api/ws/staff/chats/${target}`);
          if (!alive) return;
          setChatId(c.id);
          setMsgs(c.messages);
        } else {
          setChatId(null);
          setMsgs([]);
        }
      } catch (e: any) {
        toast(e.message, 'err');
      }
    })();
    return () => { alive = false; };
  }, [me?.role, chatParam]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs.length]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!me) return null;

  // Sade liste: çekirdek ekip her zaman görünür; diğer uzmanlar tek tuşla açılır
  const CORE = ['ceo', 'content_manager', 'copywriter', 'analyst', 'ads_specialist', 'sales_assistant', 'customer_rep', 'marketplace_manager', 'accountant'];
  const visible = data!.staff.filter((s) => showAll || CORE.includes(s.role) || s.role === me!.role);
  const hiddenCount = data!.staff.length - visible.length;
  const groups = DEPT_ORDER.map((d) => [d, visible.filter((s) => (s.dept ?? 'Diğer') === d)] as const).filter(([, l]) => l.length);

  // CEO'ya görev: ekip arka planda çalışır, adımlar sohbete düşer; "Çalışma bitti" gelene kadar yenilenir
  async function mission() {
    const body = text.trim();
    if (body.length < 8 || busy || working) return toast('Görevi biraz daha açık yazın.', 'err');
    setBusy(true); setText('');
    try {
      const r = await api<any>('/api/ws/staff/ceo/mission', { body: { chat_id: chatId, message: body } });
      if (!chatId) { setChatId(r.chat_id); setHistory((h) => [{ id: r.chat_id, title: r.title, updated_at: new Date().toISOString() }, ...h]); }
      setWorking(true);
      const started = Date.now();
      const tick = async () => {
        try {
          const c = await api<any>(`/api/ws/staff/chats/${r.chat_id}`);
          setMsgs(c.messages);
          const last = c.messages[c.messages.length - 1];
          if (last && last.role === 'assistant' && /^(✅|⚠️)/.test(last.content)) { setWorking(false); return; }
        } catch { /* bir sonraki turda tekrar dene */ }
        if (Date.now() - started < 12 * 60e3) setTimeout(tick, 6000); else setWorking(false);
      };
      tick();
    } catch (e: any) { toast(e.message, 'err'); setText(body); } finally { setBusy(false); }
  }

  async function send(msg?: string) {
    const body = (msg ?? text).trim();
    if (!body || busy) return;
    setBusy(true);
    setText('');
    const tmp: Msg[] = [...msgs, { id: 'u' + Date.now(), role: 'user', content: body }, { id: 'p', role: 'assistant', content: '', pending: true }];
    setMsgs(tmp);
    try {
      const r = await api<any>(`/api/ws/staff/${me!.role}/chat`, { body: { chat_id: chatId, message: body } });
      setMsgs([...tmp.slice(0, -1), r.message]);
      if (r.mission_started) {
        setWorking(true);
        const cid = r.chat_id, started = Date.now(), base = tmp.length;
        const tick = async () => {
          try {
            const c = await api<any>(`/api/ws/staff/chats/${cid}`);
            setMsgs(c.messages);
            const last = c.messages[c.messages.length - 1];
            if (c.messages.length > base && last && last.role === 'assistant' && /^(✅|⚠️)/.test(last.content)) { setWorking(false); return; }
          } catch { /* bir sonraki turda */ }
          if (Date.now() - started < 12 * 60e3) setTimeout(tick, 6000); else setWorking(false);
        };
        setTimeout(tick, 6000);
      }
      if (!chatId) {
        setChatId(r.chat_id);
        setHistory((h) => [{ id: r.chat_id, title: r.title, updated_at: new Date().toISOString() }, ...h]);
      }
    } catch (e: any) {
      setMsgs(tmp.slice(0, -1));
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  function newChat() {
    setChatId(null);
    setMsgs([]);
    go(`/personel?kisi=${me!.role}&sohbet=`);
  }

  return (
    <>
      <style>{SC_CSS}</style>
      <PageHead title="Personelle sohbet" desc="Genel Müdüre görev verin: işi ekibe dağıtır, sonuçları toplar, içerik takvimini günceller ve size “çalışma bitti” diye sunar. Personelle birebir de konuşabilirsiniz. Her personel kendi uzmanlık becerileri ve markanın doğrulanmış bilgileriyle yanıt verir; yayın, gönderim ve bütçe kararı her zaman sizde." />
      {!data!.ai?.configured && <div className="card" style={{ marginBottom: 12 }}>Yapay zekâ bağlantısı yok; sohbet için yöneticinin sağlayıcı anahtarını tanımlaması gerekir.</div>}
      <div className="sc-wrap">
        <aside className="sc-list card">
          {groups.map(([d, list]) => (
            <div key={d} className="sc-group">
              <div className="sc-dept">{d}</div>
              {list.map((s) => (
                <a key={s.role} href={`#/personel?kisi=${s.role}`} className={`sc-person ${s.role === me.role ? 'on' : ''}`}>
                  <span className={`sc-av ${s.role === 'ceo' ? 'ceo' : ''}`}>{INITIALS(s.name)}</span>
                  <span className="sc-pn">
                    <b>{s.name}</b>
                    <span className="faint">{s.last_chat ? `Son: ${fmtDate(s.last_chat.updated_at)}` : s.has_expertise ? 'Uzmanlık becerileri yüklü' : 'Hazır'}</span>
                  </span>
                </a>
              ))}
            </div>
          ))}
          {(hiddenCount > 0 || showAll) && <button className="btn sm ghost" style={{ margin: 8 }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Yalnızca çekirdek ekibi göster' : `Diğer uzmanları göster (${hiddenCount})`}</button>}
        </aside>
        <section className="sc-main card">
          <header className="sc-head">
            <span className={`sc-av lg ${me.role === 'ceo' ? 'ceo' : ''}`}>{INITIALS(me.name)}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h3 style={{ margin: 0 }}>{me.name} <span className="badge">{me.dept}</span></h3>
              <div className="faint sc-scope">{me.scope}</div>
            </div>
            {history.length > 0 && (
              <select className="sc-hist" value={chatId ?? ''} onChange={(e) => go(`/personel?kisi=${me.role}&sohbet=${e.target.value}`)} aria-label="Geçmiş sohbetler">
                {!chatId && <option value="">Yeni sohbet</option>}
                {history.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
              </select>
            )}
            <button className="btn sm" onClick={newChat}>Yeni sohbet</button>
          </header>
          <div className="sc-body">
            {msgs.length === 0 && (
              <div className="sc-empty">
                <p className="muted">{me.name} ile konuşmaya başlayın. Örnek sorular:</p>
                <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                  {(STARTERS[me.role] ?? ['Bu hafta senin alanında ne yapmalıyız?', 'Alanındaki en büyük fırsatı söyle']).map((s) => (
                    <button key={s} className="btn sm" disabled={!can('tasks.run') || busy} onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m) => <Bubble key={m.id} m={m} name={me.name} />)}
            {working && <div className="faint" style={{ padding: '6px 12px' }}>⏳ Ekip çalışıyor… adımlar buraya düşecek; sayfadan çıkabilirsiniz, bitince bildirim gelir.</div>}
            <div ref={endRef} />
          </div>
          {can('tasks.run') ? (
            <form className="sc-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder={`${me.name} ile yazışın… (Enter gönderir, Shift+Enter yeni satır)`}
                rows={2}
                maxLength={6000}
              />
              <div className="stack" style={{ gap: 6 }}>
                <button className="btn primary" disabled={busy || working || !text.trim()}>{busy ? 'Bekleyin…' : 'Gönder'}</button>
                {me.role === 'ceo' && <button type="button" className="btn" disabled={busy || working || text.trim().length < 8} onClick={mission} title="CEO işi personele dağıtır, sonuçları toplar, takvimi günceller ve 'çalışma bitti' diye sunar">🎯 Görev ver</button>}
              </div>
            </form>
          ) : (
            <div className="faint" style={{ padding: 12 }}>Sohbet için görev verme yetkiniz olmalı.</div>
          )}
        </section>
      </div>
    </>
  );
}

const SC_CSS = `
.sc-wrap{display:grid;grid-template-columns:280px 1fr;gap:14px;align-items:start}
.sc-list{padding:10px;max-height:calc(100vh - 190px);overflow-y:auto}
.sc-group{margin-bottom:10px}
.sc-dept{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-3);padding:6px 8px}
.sc-person{display:flex;gap:10px;align-items:center;padding:8px;border-radius:10px;color:var(--text)}
.sc-person:hover{background:var(--surface-2)}
.sc-person.on{background:var(--accent-soft)}
.sc-pn{display:flex;flex-direction:column;min-width:0}
.sc-pn b{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sc-pn .faint{font-size:11px}
.sc-av{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;background:var(--surface-2);color:var(--text);border:1px solid var(--line)}
.sc-av.ceo{background:linear-gradient(135deg,#f5b301,#ff7a00);color:#111;border:none}
.sc-av.lg{width:44px;height:44px;font-size:15px}
.sc-main{display:flex;flex-direction:column;height:calc(100vh - 190px);min-height:480px;padding:0;overflow:hidden}
.sc-head{display:flex;gap:12px;align-items:center;padding:14px 16px;border-bottom:1px solid var(--line)}
.sc-scope{font-size:12px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sc-hist{max-width:220px}
.sc-body{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px}
.sc-empty{margin:auto 0;padding:20px;text-align:left}
.sc-msg{display:flex;gap:8px;align-items:flex-end}
.sc-msg.me{justify-content:flex-end}
.sc-bubble{max-width:78%;padding:10px 12px;border-radius:14px;background:var(--surface-2);border:1px solid var(--line)}
.sc-msg.me .sc-bubble{background:var(--accent);color:var(--accent-ink);border-color:transparent}
.sc-text{white-space:pre-wrap;word-wrap:break-word;line-height:1.55}
.sc-time{font-size:10px;opacity:.6;margin-top:4px;text-align:right}
.sc-input{display:flex;gap:8px;padding:12px;border-top:1px solid var(--line)}
.sc-input textarea{flex:1;resize:none}
@media (max-width:860px){.sc-wrap{grid-template-columns:1fr}.sc-list{max-height:none;display:flex;overflow-x:auto;gap:6px}.sc-group{margin:0;display:flex;gap:4px}.sc-dept{display:none}.sc-pn .faint{display:none}.sc-main{height:70vh}}
`;
