// WhatsApp bağlantı kartı (Entegrasyonlar)
import React, { useState } from 'react';
import { api, useApi, useToast } from './lib';
import { Field, Btn } from './ui';

export function WhatsAppBox({ p, reload }: { p: any; reload: () => void }) {
  const toast = useToast();
  const { data: setup } = useApi<any>('/api/ws/whatsapp/setup');
  const [form, setForm] = useState<null | 'meta' | '360dialog'>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const c = p.connections[0];
  async function save() {
    setBusy(true);
    try {
      const body = form === 'meta' ? { mode: 'meta', phone_number_id: f.phone_number_id, waba_id: f.waba_id ?? '', token: f.token } : { mode: '360dialog', api_key: f.api_key, display_phone: f.display_phone || undefined };
      const r = await api('/api/ws/whatsapp/connect', { body });
      toast(`WhatsApp bağlandı ${r.display ?? ''}`);
      setF({}); setForm(null); reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      <div className="alert info" style={{ margin: 0 }}>
        <b>Yalnız okuma ve öğrenme.</b> RGN AI bu WhatsApp hattında müşteriye mesaj göndermez, otomatik yanıt vermez. Telefondaki WhatsApp Business uygulamasından verdiğiniz cevaplardan ve geçmiş sohbetlerden öğrenir; numara ve ad saklanmaz, kayıtlar 12 ay sonra silinir.
      </div>
      {form ? (
        <div className="stack">
          {form === 'meta' ? (
            <>
              <Field label="Phone Number ID"><input value={f.phone_number_id ?? ''} onChange={(e) => setF({ ...f, phone_number_id: e.target.value })} /></Field>
              <Field label="WhatsApp Business Account ID (WABA)"><input value={f.waba_id ?? ''} onChange={(e) => setF({ ...f, waba_id: e.target.value })} /></Field>
              <Field label="Kalıcı erişim anahtarı (System User token)"><input type="password" autoComplete="off" value={f.token ?? ''} onChange={(e) => setF({ ...f, token: e.target.value })} /></Field>
              <p className="faint">Meta Business Suite → WhatsApp Yöneticisi / developers.facebook.com → uygulamanız → WhatsApp → API Kurulumu. Webhook adresi: <code className="mono">{setup?.webhook_url}</code> (alanlar: messages, smb_message_echoes, history, smb_app_state_sync).</p>
            </>
          ) : (
            <>
              <Field label="360dialog API anahtarı"><input type="password" autoComplete="off" value={f.api_key ?? ''} onChange={(e) => setF({ ...f, api_key: e.target.value })} /></Field>
              <Field label="Numara (görünen ad için, ör. 0530 028 89 03)"><input value={f.display_phone ?? ''} onChange={(e) => setF({ ...f, display_phone: e.target.value })} /></Field>
              <p className="faint">360dialog panelinde numaranızı "WhatsApp Business App ile birlikte kullanım" seçeneğiyle ekleyip API anahtarı oluşturun. Webhook adresini RGN AI kendisi kaydeder.</p>
            </>
          )}
          <div className="row"><Btn className="btn sm primary" loading={busy} onClick={save}>Doğrula ve bağla</Btn><button className="btn sm ghost" onClick={() => setForm(null)}>Vazgeç</button></div>
        </div>
      ) : (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {setup?.embedded && <a className="btn sm primary" href={setup.signup_url} target="_blank" rel="noopener">Mevcut numarayı bağla (Facebook)</a>}
          <button className="btn sm" onClick={() => setForm('360dialog')}>360dialog anahtarı gir</button>
          <button className="btn sm" onClick={() => setForm('meta')}>Meta Cloud API anahtarı gir</button>
        </div>
      )}
      {c?.last_error && <p className="faint">Son hata: {c.last_error}</p>}
      {c && <WaLearned />}
      <WaMetaTest />
    </div>
  );
}

/** Meta inceleme testi: yalnız Meta'nın test numarasından sahibin telefonuna hello_world şablonu (sunucuda ortam değişkenleri varsa görünür) */
function WaMetaTest() {
  const toast = useToast();
  const { data } = useApi<any>('/api/ws/whatsapp/test-send');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<null | { ok: boolean; text: string }>(null);
  if (!data?.enabled) return null;
  async function send() {
    setBusy(true);
    setRes(null);
    try {
      const r = await api('/api/ws/whatsapp/test-send', { body: {} });
      setRes({ ok: true, text: `Gönderildi · ${r.to_masked} · mesaj kimliği ${r.message_id}` });
      toast('Test mesajı gönderildi');
    } catch (e: any) {
      setRes({ ok: false, text: e.message });
    } finally { setBusy(false); }
  }
  return (
    <div className="stack" style={{ gap: 8, border: '1px solid #e6e9ef', borderRadius: 12, padding: '12px 14px', background: '#fff' }}>
      <div className="row between" style={{ alignItems: 'center' }}>
        <b style={{ fontSize: 14 }}>Meta inceleme testi</b>
        <span className="faint" style={{ fontSize: 12 }}>Alıcı: {data.to_masked}</span>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>Yalnız Meta'nın test numarasından sizin telefonunuza örnek mesaj gönderir; müşterilere ve 0530 hattına gönderim kapalıdır.</p>
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Btn className="btn sm" loading={busy} onClick={send}>Test mesajı gönder</Btn>
        {res && <span style={{ fontSize: 13, color: res.ok ? '#1a7f4b' : '#b42318' }}>{res.text}</span>}
      </div>
    </div>
  );
}

const HIST: Record<string, string> = { running: 'geçmiş aktarılıyor', done: 'geçmiş aktarıldı', off: 'geçmiş paylaşılmadı', error: 'geçmiş alınamadı' };
const STATUS: Record<string, string> = { learned: 'Öğrenildi', asked: 'Size soruldu', known: 'Daha önce cevapladınız' };

/** "WhatsApp'tan öğrenilenler": sayılar + liste, istenen madde hafızadan kaldırılabilir */
export function WaLearned() {
  const toast = useToast();
  const { data, reload } = useApi<any>('/api/ws/whatsapp/learned');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  if (!data) return null;
  const k = data.counts ?? {};
  const h = data.history ?? {};
  async function remove(id: string) {
    setBusy(id);
    try { await api(`/api/ws/whatsapp/learned/${id}`, { method: 'DELETE' }); toast('Hafızadan kaldırıldı'); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  async function run() {
    setBusy('run');
    try { const r = await api('/api/ws/whatsapp/learned/run', { body: {} }); toast(`${r.learned} yeni bilgi öğrenildi`); reload(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); }
  }
  const stat = (n: any, label: string) => (
    <div style={{ flex: '1 1 110px', padding: '10px 12px', border: '1px solid #e6e9ef', borderRadius: 10, background: '#fff' }}>
      <div style={{ fontSize: 20, fontWeight: 600 }}>{Number(n ?? 0).toLocaleString('tr-TR')}</div>
      <div className="faint" style={{ fontSize: 12 }}>{label}</div>
    </div>
  );
  return (
    <div className="stack" style={{ background: '#f7f9fc', border: '1px solid #e6e9ef', borderRadius: 12, padding: 14 }}>
      <div className="row between" style={{ alignItems: 'center' }}>
        <b>WhatsApp'tan öğrenilenler</b>
        <span className="faint" style={{ fontSize: 12 }}>{h.status ? `${HIST[h.status] ?? h.status}${h.progress != null && h.status === 'running' ? ` · %${h.progress}` : ''}` : ''}</span>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {stat(k.learned, 'öğrenilen cevap')}
        {stat(k.asked, 'size sorulan')}
        {stat(k.threads, 'okunan sohbet')}
        {stat(k.replies, 'telefondan cevap')}
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>Fiyat, ön ödeme ve kişisel bilgi içeren mesajlar öğrenilmez. Kritik konular (garanti, teslim, ödeme, bölge…) önce Onaylar'da size sorulur.</p>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Listeyi gizle' : `Listeyi göster (${(data.items ?? []).length})`}</button>
        <Btn className="btn sm ghost" loading={busy === 'run'} onClick={run}>Şimdi öğren</Btn>
      </div>
      {open && (
        <div className="stack" style={{ gap: 6 }}>
          {(data.items ?? []).length === 0 && <p className="faint">Henüz öğrenilen bir şey yok.</p>}
          {(data.items ?? []).map((it: any) => (
            <div key={it.id} style={{ background: '#fff', border: '1px solid #e6e9ef', borderRadius: 10, padding: '8px 10px' }}>
              <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13 }}><span className="faint">Soru: </span>{it.question}</div>
                  <div style={{ fontSize: 13, marginTop: 2 }}><span className="faint">Cevap: </span>{it.answer}</div>
                  <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>{STATUS[it.status] ?? it.status} · {new Date(it.msg_at).toLocaleDateString('tr-TR')}</div>
                </div>
                <Btn className="btn sm ghost" loading={busy === it.id} onClick={() => remove(it.id)}>Kaldır</Btn>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
