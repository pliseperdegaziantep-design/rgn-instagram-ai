// Web sitesi satış botu: ayarlar, sitene eklenecek kod, canlı önizleme, sohbet geçmişi
import React, { useEffect, useState } from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox, Field, Btn, Empty } from './ui';

export function SiteChat() {
  const { can } = useApp();
  const toast = useToast();
  const w = useApi<any>('/api/ws/site-chat');
  const s = useApi<any>('/api/ws/site-chat/sessions');
  const [f, setF] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (w.data) setF({ ...w.data, originsText: (w.data.allowed_origins ?? []).filter((o: string) => !o.includes('://www.')).map((o: string) => o.replace(/^https?:\/\//, '')).join(', '), whatsapp: w.data.whatsapp ?? '', privacy_url: w.data.privacy_url ?? '', logo_url: w.data.logo_url ?? '' });
  }, [w.data]);
  if (w.loading && !w.data) return <Loading />;
  if (w.error) return <ErrorBox error={w.error} retry={w.reload} />;
  if (!f) return <Loading />;
  const editable = can('integrations.manage');
  const save = async () => {
    setSaving(true);
    try {
      await api('/api/ws/site-chat', {
        method: 'PUT',
        body: {
          enabled: f.enabled,
          allowed_origins: f.originsText.split(',').map((x: string) => x.trim()).filter(Boolean),
          bot_name: f.bot_name, welcome: f.welcome, whatsapp: f.whatsapp, privacy_url: f.privacy_url, logo_url: f.logo_url ?? '', color: f.color, daily_message_cap: Number(f.daily_message_cap),
        },
      });
      toast('Kaydedildi.');
      w.reload();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setSaving(false);
    }
  };
  const preview = () => {
    if ((window as any).__rgnChat) return toast('Önizleme sağ altta açık.');
    const sc = document.createElement('script');
    sc.src = '/widget/chat.js';
    sc.setAttribute('data-key', w.data.public_key);
    document.body.appendChild(sc);
    toast('Önizleme sağ altta açıldı (bu sohbetler de kaydedilir).');
  };
  const st = s.data?.stats;
  return (
    <>
      <PageHead title="Site satış botu" desc="Web sitenizdeki ziyaretçilere yalnızca doğrulanmış bilgiler ve marka hafızasıyla yanıt verir; satın alma sinyalinde onaylı iletişim formu açar ve talebi gelen kutusuna düşürür. Ön ödeme istemez, fiyat uydurmaz.">
        {w.data.enabled && <button className="btn" onClick={preview}>Canlı önizleme</button>}
      </PageHead>
      {st && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', marginBottom: 14 }}>
          {[['Sohbet (30 gün)', st.sessions], ['Mesaj', st.messages], ['Bırakılan iletişim', st.leads], ['Ustaya devir', st.handoffs], ['YZ maliyeti', '$' + Number(st.cost).toFixed(2)]].map(([l, v]) => (
            <div key={l as string} className="card"><div className="faint">{l}</div><b style={{ fontSize: 22 }}>{v}</b></div>
          ))}
        </div>
      )}
      <div className="grid split even">
        <div className="card stack">
          <b>Ayarlar</b>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" disabled={!editable} checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Bot açık</label>
          <Field label="İzinli site(ler)" hint="Virgülle ayırın. www'li hali otomatik eklenir. Bot başka sitelerde çalışmaz."><input disabled={!editable} value={f.originsText} onChange={(e) => setF({ ...f, originsText: e.target.value })} placeholder="pliseperdegaziantep.com" /></Field>
          <Field label="Bot adı"><input disabled={!editable} value={f.bot_name} onChange={(e) => setF({ ...f, bot_name: e.target.value })} /></Field>
          <Field label="Karşılama mesajı"><textarea rows={2} disabled={!editable} value={f.welcome} onChange={(e) => setF({ ...f, welcome: e.target.value })} /></Field>
          <Field label="Devir için WhatsApp numarası" hint="Ülke koduyla, yalnız rakam: 905xxxxxxxxx"><input disabled={!editable} value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
          <Field label="Sohbet balonu logosu" hint="Kare logo adresi (https). Balonda logonuz hafif zıplama, parıltı ve sallanma animasyonuyla görünür; boş bırakılırsa standart simge kullanılır.">
            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
              {f.logo_url ? <img src={f.logo_url} alt="" style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--line)' }} /> : null}
              <input disabled={!editable} value={f.logo_url ?? ''} onChange={(e) => setF({ ...f, logo_url: e.target.value })} placeholder="https://pliseperdegaziantep.com/favicon-yellow-192.png" />
            </div>
          </Field>
          <Field label="KVKK aydınlatma metni adresi" hint="Sohbet penceresinin altında bağlantı olarak görünür."><input disabled={!editable} value={f.privacy_url} onChange={(e) => setF({ ...f, privacy_url: e.target.value })} placeholder="https://pliseperdegaziantep.com/kvkk" /></Field>
          <div className="row" style={{ gap: 12 }}>
            <Field label="Renk"><input type="color" disabled={!editable} value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></Field>
            <Field label="Günlük mesaj sınırı" hint="Aşılınca bot WhatsApp/forma yönlendirir."><input type="number" min={10} max={5000} disabled={!editable} value={f.daily_message_cap} onChange={(e) => setF({ ...f, daily_message_cap: e.target.value })} /></Field>
          </div>
          {editable && <div><Btn className="btn primary" loading={saving} onClick={save}>Kaydet</Btn></div>}
        </div>
        <div className="card stack">
          <b>Sitenize eklenecek kod</b>
          <p className="faint" style={{ margin: 0 }}>Bu tek satırı sitenizin tüm sayfalarında &lt;/body&gt; etiketinden hemen önce ekleyin.</p>
          <textarea rows={3} readOnly value={w.data.embed} onFocus={(e) => e.currentTarget.select()} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(w.data.embed); toast('Kopyalandı.'); }}>Kopyala</button>
            {editable && <button className="btn sm" onClick={async () => { if (!confirm('Anahtar yenilensin mi? Sitedeki eski kod çalışmayı bırakır.')) return; await api('/api/ws/site-chat/rotate-key', { method: 'POST' }); w.reload(); }}>Anahtarı yenile</button>}
          </div>
          <p className="faint" style={{ margin: 0 }}>Bot yanıtlarını Marka hafızası › Doğrulanmış bilgiler ve kaynaklardan alır. Bir fiyat ya da koşul değişince oradan güncelleyin; bot hemen yeni bilgiyle konuşur.</p>
        </div>
      </div>
      <h3 style={{ marginTop: 20 }}>Son sohbetler</h3>
      {s.loading && !s.data ? <Loading /> : s.error ? <ErrorBox error={s.error} retry={s.reload} /> : s.data.sessions.length === 0 ? (
        <Empty title="Henüz sohbet yok">Kodu sitenize ekledikten sonra ziyaretçi sohbetleri burada görünür.</Empty>
      ) : (
        <div className="stack">
          {s.data.sessions.map((x: any) => (
            <div key={x.id} className="card">
              <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', cursor: 'pointer' }} onClick={() => setOpen(open === x.id ? null : x.id)}>
                <div>
                  <b>{x.contact_name ?? 'Anonim ziyaretçi'}</b>{' '}
                  {x.contact_id && <span className="badge ok">İletişim bıraktı</span>}{' '}
                  {x.handoff && <span className="badge">Ustaya devir</span>}{' '}
                  {x.is_mock && <span className="badge">TEST</span>}
                  <div className="faint">{fmtDate(x.updated_at)} · {x.msg_count} mesaj · ${Number(x.cost_usd).toFixed(3)}{x.page_url ? ` · ${x.page_url.replace(/^https?:\/\//, '').slice(0, 60)}` : ''}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {x.contact_phone && (() => {
                    const d = String(x.contact_phone).replace(/\D/g, '');
                    const intl = d.startsWith('90') ? d : d.startsWith('0') ? '9' + d : '90' + d;
                    return (<>
                      <b style={{ alignSelf: 'center' }}>{x.contact_phone}</b>
                      <a className="btn sm primary" href={`tel:+${intl}`} onClick={(e) => e.stopPropagation()}>📞 Ara</a>
                      <a className="btn sm" href={`https://wa.me/${intl}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>WhatsApp'tan yaz</a>
                    </>);
                  })()}
                  {x.conversation_id && <a className="btn sm" href={`#/gelen/${x.conversation_id}`} onClick={(e) => e.stopPropagation()}>Gelen kutusunda aç</a>}
                  <span className="faint">{open === x.id ? '▲' : '▼'}</span>
                </div>
              </div>
              {open === x.id && (
                <div className="stack" style={{ marginTop: 10 }}>
                  {x.messages.map((m: any, i: number) => (
                    <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '80%', background: m.role === 'user' ? 'var(--accent-soft, #1f6feb22)' : 'var(--bg2, #8881)', padding: '6px 10px', borderRadius: 10, whiteSpace: 'pre-wrap' }}>
                      <span className="faint" style={{ fontSize: 11 }}>{m.role === 'user' ? 'Ziyaretçi' : 'Bot'}</span>
                      <div>{m.text}</div>
                    </div>
                  ))}
                  {editable && <div><button className="btn sm" onClick={async () => { if (!confirm('Bu sohbet kalıcı olarak silinsin mi?')) return; await api(`/api/ws/site-chat/sessions/${x.id}`, { method: 'DELETE' }); s.reload(); }}>Sohbeti sil</button></div>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
