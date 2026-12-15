// Bugün ekranı (sade): bekleyen işler, son 7 günün satış ve reklam özeti, kısa yollar.
import React from 'react';
import { useApi, usePoll } from './lib';
import { useApp } from './main';

const tl = (n: number) => Math.round(n).toLocaleString('tr-TR') + ' TL';

function Focus({ n, kicker, text, to }: { n: number; kicker: string; text: string; to: string }) {
  return (
    <a className={`nv-focus ${n > 0 ? 'has' : ''}`} href={`#${to}`}>
      <div className="nv-focus-top">
        <span>{kicker}</span>
        <span className="nv-arrow" aria-hidden="true">→</span>
      </div>
      <div className="nv-big">{n}</div>
      <div className="nv-focus-text">{text}</div>
    </a>
  );
}

const SHORTCUTS = [
  { to: '/gelen', label: 'Mesajlar', note: 'Yorumlar ve DM' },
  { to: '/site-siparisleri', label: 'Siparişler', note: 'Site paneli ve ölçüler' },
  { to: '/raporlar', label: 'Reklam ve satış', note: 'Harcama, ciro, kaynak' },
  { to: '/icerik', label: 'İçerik', note: 'Fikirler ve takvim' },
];

export function Today() {
  const { me, can } = useApp();
  const ov = useApi<any>('/api/ws/overview');
  const chat = useApi<any>('/api/ws/site-chat/sessions');
  const ms = useApi<any>(can('reports.read') ? '/api/ws/finance/measurement?days=7' : null);
  usePoll(ov.reload, true, 30000);
  const c = ov.data?.counts ?? {};
  const st = chat.data?.stats ?? {};
  const m = can('reports.read') && ms.data?.totals ? ms.data : null;
  const spend = m ? (m.ad_spend ?? []).reduce((s: number, x: any) => s + Number(x.spend ?? 0), 0) : 0;

  // Kullanıcı adı marka adıyla aynıysa isim yerine yalnız selam yazılır
  const nm = (me.user.name || '').trim();
  const wsNames = me.workspaces.map((w) => w.name.toLocaleLowerCase('tr-TR'));
  const looksBrand = !nm || wsNames.some((w) => w.includes(nm.toLocaleLowerCase('tr-TR')) || nm.toLocaleLowerCase('tr-TR').includes(w.split(' ')[0]));
  const first = looksBrand ? '' : nm.split(' ')[0].charAt(0).toLocaleUpperCase('tr-TR') + nm.split(' ')[0].slice(1);
  const now = new Date();
  const hour = now.getHours();
  const hello = hour < 12 ? 'Günaydın' : hour < 18 ? 'İyi günler' : 'İyi akşamlar';
  const date = now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  const pending = (c.review ?? 0) + (c.approvals ?? 0);
  const waiting = [pending > 0, (st.handoffs ?? 0) > 0, (st.leads ?? 0) > 0].filter(Boolean).length;

  const todo: { text: string; to: string; kind?: string }[] = [];
  if (ov.data && !ov.data.ai?.configured) todo.push({ text: 'Yapay zekâ sağlayıcısı bağlı değil; görevler çalışmaz.', to: '/ayarlar', kind: 'err' });
  if (c.failed_tasks) todo.push({ text: `${c.failed_tasks} görev başarısız oldu ya da engellendi`, to: '/gorevler', kind: 'warn' });
  for (const w of ov.data?.warnings ?? []) todo.push({ text: String(w.message), to: '/entegrasyonlar', kind: 'warn' });

  return (
    <div className="nv-today">
      <div className="nv-hero">
        <div>
          <div className="nv-kicker">{date}</div>
          <h1 className="nv-h1">
            {hello}{first ? ` ${first}` : ''}.<br />
            <span>{waiting ? `Bugün ${waiting} şey seni bekliyor.` : 'Bekleyen iş yok, her şey yolunda.'}</span>
          </h1>
        </div>
      </div>

      <div className="nv-grid3">
        <Focus n={pending} kicker="Onay bekliyor" text="İçerik ve bilgi önerileri. Tek tek ya da toplu onaylanır." to="/onaylar" />
        <Focus n={st.handoffs ?? 0} kicker="Site botu · sana devredilen" text="Site sohbetinde seni bekleyen müşteri (son 30 gün)." to="/site-bot" />
        <Focus n={st.leads ?? 0} kicker="Numara bırakan müşteri" text="Site botuna iletişim bırakan, aranmayı bekleyen." to="/gelen" />
      </div>

      {m && (
        <section aria-label="Son 7 gün">
          <h2 className="nv-sec">Son 7 gün</h2>
          <div className="nv-stats">
            <a href="#/site-siparisleri"><span>Sipariş</span><b>{m.totals.orders ?? '–'}</b></a>
            <a href="#/raporlar"><span>Ciro</span><b>{tl(Number(m.totals.revenue ?? 0))}</b></a>
            <a href="#/raporlar"><span>Reklam harcaması</span><b>{tl(spend)}</b></a>
            <a href="#/raporlar"><span>Her 1 TL reklama ciro</span><b>{spend > 0 ? (Number(m.totals.revenue ?? 0) / spend).toFixed(1).replace('.', ',') + ' TL' : '–'}</b></a>
          </div>
        </section>
      )}

      {todo.length > 0 && (
        <section aria-label="Dikkat">
          <h2 className="nv-sec">Dikkat isteyenler</h2>
          <div className="stack">
            {todo.map((t, i) => (
              <a key={i} href={`#${t.to}`} className={`alert ${t.kind ?? 'info'}`} style={{ textDecoration: 'none' }}>
                <span style={{ flex: 1 }}>{t.text}</span>→
              </a>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Kısa yollar">
        <h2 className="nv-sec">Kısa yollar</h2>
        <div className="nv-short">
          {SHORTCUTS.map((s) => (
            <a key={s.to} href={`#${s.to}`}>
              <b>{s.label}</b>
              <span>{s.note}</span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
