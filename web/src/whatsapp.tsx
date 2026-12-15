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
  const auto = c ? c.config?.auto_reply !== false : true;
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
      {c?.status === 'connected' && (
        <label className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={auto} onChange={async (e) => { try { await api('/api/ws/whatsapp/auto-reply', { body: { enabled: e.target.checked } }); toast(e.target.checked ? 'Otomatik yanıt açık' : 'Otomatik yanıt kapalı'); reload(); } catch (er: any) { toast(er.message, 'err'); } }} />
          Satış asistanı gelen mesajları otomatik yanıtlasın
        </label>
      )}
      {form ? (
        <div className="stack">
          {form === 'meta' ? (
            <>
              <Field label="Phone Number ID"><input value={f.phone_number_id ?? ''} onChange={(e) => setF({ ...f, phone_number_id: e.target.value })} /></Field>
              <Field label="WhatsApp Business Account ID (WABA)"><input value={f.waba_id ?? ''} onChange={(e) => setF({ ...f, waba_id: e.target.value })} /></Field>
              <Field label="Kalıcı erişim anahtarı (System User token)"><input type="password" autoComplete="off" value={f.token ?? ''} onChange={(e) => setF({ ...f, token: e.target.value })} /></Field>
              <p className="faint">Meta Business Suite → WhatsApp Yöneticisi / developers.facebook.com → uygulamanız → WhatsApp → API Kurulumu. Webhook adresi: <code className="mono">{setup?.webhook_url}</code> (alan: messages).</p>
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
    </div>
  );
}
