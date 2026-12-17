import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { ContentStudio } from './studio';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api, useRoute, go, ToastProvider, useToast } from './lib';
import { Loading } from './ui';
import * as P from './pages';
import * as Q from './pages2';
import { Instagram } from './instagram';
import { Trends } from './trends';
import { SiteChat } from './sitechat';
import { Marketplace } from './marketplace';
import { Departments } from './departments';
import { VideoHub } from './videohub';
import { PlannedVideos } from './planned';
import { Karne } from './karne';
import { Autopost } from './autopost';
import { SiteOrders } from './siteorders';
import { Talepler } from './talepler';
import { AuthPages } from './auth';
import { Today } from './today';
import { StaffChat } from './staffchat';
import { Finance } from './finance';

export type Me = {
  user: { id: string; email: string; name: string; timezone: string; isPlatformAdmin: boolean };
  workspaces: { id: string; name: string; role: string; onboarding_step: number; is_test_data: boolean }[];
  activeWorkspaceId: string | null;
  role: string | null;
  roleLabel: string | null;
  permissions: string[];
};
type AppCtx = { me: Me; refresh: () => Promise<void>; can: (p: string) => boolean; productName: string; ai: any };
const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);

// Sade menü (13.12.2026): 9 ana başlık tek sıra hâlinde; seyrek kullanılan sayfalar "Diğer" altında kapalı durur.
// Menüden çıkarılan sayfalar (Departmanlar, Yapay zekâ ekibi) silinmedi; adresleri çalışmaya devam eder.
type NavItem = { to: string; label: string; perm?: string; icon?: string; badge?: 'approvals' | 'unread' };
const MAIN: NavItem[] = [
  { to: '/', label: 'Bugün', icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { to: '/onaylar', label: 'Onaylar', icon: 'M9 12l2 2 4-4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', badge: 'approvals' },
  { to: '/gelen', label: 'Mesajlar', perm: 'inbox.read', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', badge: 'unread' },
  { to: '/site-siparisleri', label: 'Siparişler', perm: 'inbox.read', icon: 'M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6M9 21h.01M18 21h.01' },
  { to: '/raporlar', label: 'Reklam ve satış', perm: 'reports.read', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { to: '/icerik', label: 'İçerik', icon: 'M23 7l-7 5 7 5zM1 5h15v14H1z' },
  { to: '/karne', label: 'Karne', icon: 'M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z' },
  { to: '/personel', label: 'CEO ile sohbet', icon: 'M20 21a8 8 0 1 0-16 0M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
  { to: '/ayarlar', label: 'Ayarlar', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' },
];
const MORE_ICON = 'M5 12h.01M12 12h.01M19 12h.01';
const MORE: NavItem[] = [
  { to: '/talepler', label: 'Müşteri talepleri', perm: 'inbox.read' },
  { to: '/site-bot', label: 'Site botu (Plisa)', perm: 'inbox.read' },
  { to: '/bildirimler', label: 'Bildirimler' },
  { to: '/pazaryeri', label: 'Pazaryeri siparişleri', perm: 'inbox.read' },
  { to: '/musteriler', label: 'Müşteriler', perm: 'crm.read' },
  { to: '/mali', label: 'Mali işler · fatura', perm: 'reports.read' },
  { to: '/planli', label: 'Planlı videolar' },
  { to: '/videolar', label: 'Diğer platformlarda paylaş' },
  { to: '/instagram', label: 'Instagram' },
  { to: '/trendler', label: 'Trend radarı' },
  { to: '/hafiza', label: 'Marka hafızası' },
  { to: '/gorevler', label: 'Görevler' },
  { to: '/entegrasyonlar', label: 'Bağlantılar' },
  { to: '/ekip', label: 'Ekip ve yetkiler' },
  { to: '/kullanim', label: 'Kullanım', perm: 'usage.read' },
];
// Detay sayfaları (ör. /gorevler/123, /musteri/5) kendi başlığının sekmesinde açılır
const PREFIX: Record<string, string> = { '/gorevler/': '/gorevler', '/icerik/': '/icerik', '/hafiza/': '/hafiza', '/firsat/': '/firsatlar', '/musteri/': '/musteriler', '/gelen/': '/gelen' };
function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Shell({ children, path }: { children: React.ReactNode; path: string }) {
  const { me, refresh, can, productName, ai } = useApp();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  useEffect(() => { const f = () => setPalette(false); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const [counts, setCounts] = useState<any>(null);
  const [unread, setUnread] = useState(0);
  const [moreOpen, setMoreOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('rgn-nav-more') === '1'; } catch { return false; }
  });
  const toggleMore = () => setMoreOpen((v) => {
    try { localStorage.setItem('rgn-nav-more', v ? '0' : '1'); } catch {}
    return !v;
  });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((x) => !x);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    setOpen(false);
    if (me.activeWorkspaceId) {
      api('/api/ws/overview').then((o) => setCounts(o.counts)).catch(() => {});
      api('/api/ws/notifications').then((n: any[]) => setUnread(n.filter((x) => !x.read_at).length)).catch(() => {});
    }
  }, [path, me.activeWorkspaceId]);

  async function switchWs(id: string) {
    await api(`/api/workspaces/${id}/activate`, { method: 'POST' });
    await refresh();
    go('/');
    toast('Çalışma alanı değiştirildi');
  }
  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    await refresh();
  }
  const ws = me.workspaces.find((w) => w.id === me.activeWorkspaceId);

  return (
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Ana menü">
        <div className="brand">
          <div className="logo">{productName.slice(0, 1)}</div>
          {productName}
        </div>
        <div className="ws-switch">
          <label className="f">
            <span className="faint">Çalışma alanı</span>
            <select value={me.activeWorkspaceId ?? ''} onChange={(e) => (e.target.value === '__new' ? go('/kurulum?yeni=1') : switchWs(e.target.value))}>
              {me.workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.is_test_data ? ' (TEST)' : ''}
                </option>
              ))}
              <option value="__new">+ Yeni marka ekle</option>
            </select>
          </label>
        </div>
        <nav className="nav nv-nav">
          {(() => {
            const cur = Object.keys(PREFIX).reduce((p, k) => (path.startsWith(k) ? PREFIX[k] : p), path);
            const show = (i: NavItem) => !i.perm || can(i.perm);
            const badgeOf = (i: NavItem) => (i.badge === 'approvals' && counts ? counts.review + counts.approvals : i.badge === 'unread' ? unread : 0);
            const more = MORE.filter(show);
            const inMore = more.some((i) => i.to === cur);
            return (
              <>
                {MAIN.filter(show).map((i) => (
                  <a key={i.to} href={`#${i.to}`} className={`nv-solo ${cur === i.to ? 'active' : ''}`} aria-current={cur === i.to ? 'page' : undefined}>
                    <span className="nv-navl"><Icon d={i.icon!} />{i.label}</span>
                    {badgeOf(i) > 0 && <span className="count">{badgeOf(i)}</span>}
                  </a>
                ))}
                <div className={`nv-grp ${inMore ? 'on' : ''}`}>
                  <button type="button" className="nv-head" aria-expanded={moreOpen || inMore} onClick={toggleMore}>
                    <span className="nv-navl"><Icon d={MORE_ICON} />Diğer</span>
                    <span className={`nv-chev ${moreOpen || inMore ? 'up' : ''}`} aria-hidden="true">›</span>
                  </button>
                  {(moreOpen || inMore) && (
                    <div className="nv-items">
                      {more.map((i) => (
                        <a key={i.to} href={`#${i.to}`} className={cur === i.to ? 'active' : ''} aria-current={cur === i.to ? 'page' : undefined}>{i.label}</a>
                      ))}
                    </div>
                  )}
                </div>
              </>
            );
          })()}
          {me.user.isPlatformAdmin && (
            <a href="#/yonetim" className={`nv-solo ${path === '/yonetim' ? 'active' : ''}`}>
              <span className="nv-navl"><Icon d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6z" />Platform</span>
            </a>
          )}
        </nav>
        <div style={{ marginTop: 'auto', padding: '12px 8px 0', borderTop: '1px solid var(--line)' }}>
          <div style={{ fontWeight: 600 }}>{me.user.name}</div>
          <div className="faint">
            {me.roleLabel} · {ws?.name}
          </div>
          <button className="btn ghost sm" style={{ marginTop: 6, paddingLeft: 0 }} onClick={logout}>
            Çıkış yap
          </button>
        </div>
      </aside>
      {open && <div className="overlay" style={{ zIndex: 20, padding: 0 }} onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="btn menu-btn" onClick={() => setOpen(true)} aria-label="Menüyü aç">
            ☰
          </button>
          <button className="btn ghost back-btn" onClick={() => { if (history.length > 1) history.back(); else location.hash = '#/'; }} aria-label="Geri" title="Geri">←</button>
          <button className="btn search-btn nv-cmd" onClick={() => setPalette(true)} aria-label="Yapay zekâya söyle ya da ara">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>
            <span className="lbl">Yapay zekâya söyle ya da ara…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="grow" />
          <a className="btn ghost" href="#/bildirimler" aria-label={`Bildirimler${unread ? ` (${unread} okunmamış)` : ''}`}>🔔{unread > 0 && <span className="count">{unread}</span>}</a>
          <span className={`badge hide-sm ${ai?.configured ? (ai.mock ? 'warn' : 'ok') : 'err'}`} title="Yapay zekâ sağlayıcı durumu">
            <span className={`dot ${ai?.configured ? (ai.mock ? 'warn' : 'ok') : 'err'}`} />
            {ai?.configured ? (ai.mock ? 'YZ: TEST sağlayıcı' : `YZ: ${ai.provider}`) : 'YZ bağlı değil'}
          </span>
          {can('tasks.run') && (
            <a className="btn primary" href="#/ekip-yz" aria-label="Görev ver">
              +<span className="hide-sm"> Görev ver</span>
            </a>
          )}
        </header>
        <main className="content" id="main">
          {children}
        </main>
      </div>
      {palette && <P.CommandPalette onClose={() => setPalette(false)} />}
    </div>
  );
}

function App() {
  const route = useRoute();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [cfg, setCfg] = useState<any>({ productName: 'RGN AI' });

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/api/auth/me'));
    } catch {
      setMe(null);
    }
  }, []);
  useEffect(() => {
    refresh();
    api('/api/public/config')
      .then((c) => {
        setCfg(c);
        document.title = c.productName;
      })
      .catch((e) => e.code === 'DB_NOT_READY' && setCfg((x: any) => ({ ...x, dbDown: e.message })));
    const h = () => setMe(null);
    window.addEventListener('rgn:unauth', h);
    return () => window.removeEventListener('rgn:unauth', h);
  }, [refresh]);

  if (cfg.dbDown)
    return (
      <div className="auth-wrap">
        <div className="card auth-card stack">
          <div className="brand"><div className="logo">{(cfg.productName ?? 'R').slice(0, 1)}</div>{cfg.productName}</div>
          <h1>Sistem kuruluyor</h1>
          <p className="muted">{cfg.dbDown}</p>
          <button className="btn" onClick={() => window.location.reload()}>Tekrar dene</button>
        </div>
      </div>
    );
  if (me === undefined)
    return (
      <div className="auth-wrap">
        <Loading />
      </div>
    );
  if (me === null) return <AuthPages productName={cfg.productName} path={route.path} params={route.params} onDone={refresh} registrationOpen={cfg.registrationOpen !== false} />;

  const can = (p: string) => me.permissions.includes(p);
  const ctx: AppCtx = { me, refresh, can, productName: cfg.productName, ai: cfg.ai };
  const active = me.workspaces.find((w) => w.id === me.activeWorkspaceId);

  // İlk kurulum sihirbazı: marka yoksa veya kurulum bitmemişse
  if (route.path === '/davet')
    return (
      <Ctx.Provider value={ctx}>
        <div className="auth-wrap"><Q.AcceptInvite /></div>
      </Ctx.Provider>
    );
  if (!active || route.path === '/kurulum' || (active.onboarding_step > 0 && active.onboarding_step < 4 && active.role === 'owner'))
    return (
      <Ctx.Provider value={ctx}>
        <P.Onboarding isNew={!active || route.params.get('yeni') === '1'} />
      </Ctx.Provider>
    );

  const p = route.path;
  let page: React.ReactNode;
  if (p === '/') page = <Today />;
  else if (p === '/ekip-yz') page = <P.AiTeam />;
  else if (p === '/personel') page = <StaffChat />;
  else if (p === '/mali') page = <Finance />;
  else if (p === '/gorevler') page = <P.Tasks />;
  else if (p.startsWith('/gorevler/')) page = <P.TaskDetail id={p.split('/')[2]} />;
  else if (p === '/icerik') page = <ContentStudio key={active.id} />;
  else if (p.startsWith('/icerik/')) page = <P.ContentEditor id={p.split('/')[2]} />;
  else if (p === '/onaylar') page = <P.Approvals />;
  else if (p === '/hafiza') page = <P.Knowledge />;
  else if (p.startsWith('/hafiza/')) page = <P.SourceDetail id={p.split('/')[2]} />;
  else if (p === '/ekip') page = <P.Team />;
  else if (p === '/kullanim') page = <P.Usage />;
  else if (p === '/ayarlar') page = <P.Settings />;
  else if (p === '/yonetim' && me.user.isPlatformAdmin) page = <P.Admin />;
  else if (p === '/takvim') page = <Q.Calendar />;
  else if (p === '/firsatlar') page = <Q.Pipeline />;
  else if (p.startsWith('/firsat/')) page = <Q.DealDetail id={p.split('/')[2]} />;
  else if (p === '/musteriler') page = <Q.Contacts />;
  else if (p.startsWith('/musteri/')) page = <Q.ContactDetail id={p.split('/')[2]} />;
  else if (p === '/teklif') page = <Q.Quotes />;
  else if (p === '/gelen' || p.startsWith('/gelen/')) page = <Q.Inbox />;
  else if (p === '/otomasyonlar') page = <Q.Automations />;
  else if (p === '/arastirma') page = <Q.Research />;
  else if (p === '/instagram') page = <Instagram />;
  else if (p === '/trendler') page = <Trends />;
  else if (p === '/site-bot') page = <SiteChat />;
  else if (p === '/pazaryeri') page = <Marketplace />;
  else if (p === '/departmanlar') page = <Departments />;
  else if (p === '/videolar') page = <VideoHub />;
  else if (p === '/planli') page = <PlannedVideos />;
  else if (p === '/karne') page = <Karne />;
  else if (p === '/otomatik') page = <Autopost />;
  else if (p === '/site-siparisleri') page = <SiteOrders />;
  else if (p === '/talepler') page = <Talepler />;
  else if (p === '/raporlar') page = <Q.Reports />;
  else if (p === '/entegrasyonlar') page = <Q.Integrations />;
  else if (p === '/bildirimler') page = <Q.Notifications />;
  else if (p === '/davet') page = <Q.AcceptInvite />;
  else page = <P.NotFound />;

  return (
    <Ctx.Provider value={ctx}>
      <Shell path={p}>{page}</Shell>
    </Ctx.Provider>
  );
}

document.documentElement.dataset.nova = '1';
createRoot(document.getElementById('root')!).render(
  <ToastProvider>
    <App />
  </ToastProvider>,
);
