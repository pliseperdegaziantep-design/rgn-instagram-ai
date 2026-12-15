import { IgPublishBox, BHookBox } from './instagram';
import { ScriptView } from './scriptview';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useApi, usePoll, go, useToast, fmtDate, fmtNum, fmtUsd, useUnsavedWarning } from './lib';
import { useApp } from './main';
import { PlanBox, PlanChildren } from './pages2';
import { Status, PageHead, Empty, Loading, ErrorBox, Field, Btn, fieldErrors, CitedText } from './ui';

export const FORMAT_TR: Record<string, string> = { reels_script: 'Reels senaryosu', caption: 'Açıklama', ad_copy: 'Reklam metni', story_series: 'Story serisi', carousel: 'Karusel', blog: 'Blog', email: 'E-posta', idea_list: 'Fikir listesi', reply: 'Yanıt taslağı' };
const KIND_LABELS: Record<string, string> = {
  note: 'Not', faq: 'Sık sorulan soru', price_list: 'Fiyat listesi', campaign: 'Kampanya', policy: 'Teslimat/garanti şartları', catalog: 'Ürün/hizmet kataloğu', approved_reply: 'Onaylı müşteri cevabı', web: 'Web sayfası', file: 'Belge',
};
const FACT_CATS: Record<string, string> = { price: 'Fiyat', delivery: 'Teslim süresi', warranty: 'Garanti', contact: 'İletişim', stock: 'Stok', campaign: 'Kampanya', other: 'Diğer' };

// ================= Komut menüsü =================
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<any>(null);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    if (q.trim().length < 2) return setRes(null);
    const t = setTimeout(() => api(`/api/ws/search?q=${encodeURIComponent(q)}`).then(setRes).catch(() => {}), 180);
    return () => clearTimeout(t);
  }, [q]);
  const commands = [
    { label: 'Yeni görev ver', to: '/ekip-yz' },
    { label: 'Marka hafızasına bilgi ekle', to: '/hafiza' },
    { label: 'Onay bekleyenler', to: '/onaylar' },
    { label: 'İçerik stüdyosu', to: '/icerik' },
    { label: 'Görevler', to: '/gorevler' },
    { label: 'Ayarlar', to: '/ayarlar' },
  ].filter((c) => !q || c.label.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')));
  const items: { grp: string; label: string; to: string; meta?: string }[] = [
    ...commands.map((c) => ({ grp: 'Komutlar', ...c })),
    ...(res?.content ?? []).map((c: any) => ({ grp: 'İçerikler', label: c.title, to: `/icerik/${c.id}`, meta: c.status })),
    ...(res?.sources ?? []).map((c: any) => ({ grp: 'Belgeler', label: c.title, to: `/hafiza/${c.id}`, meta: KIND_LABELS[c.kind] })),
    ...(res?.tasks ?? []).map((c: any) => ({ grp: 'Görevler', label: c.title, to: `/gorevler/${c.id}`, meta: c.status })),
  ];
  const pick = (i: number) => {
    if (items[i]) {
      go(items[i].to);
      onClose();
    }
  };
  let lastGrp = '';
  return (
    <div className="overlay" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Arama ve komutlar" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={q}
          placeholder="İçerik, belge, görev ara veya komut yaz…"
          aria-label="Ara"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') pick(sel);
          }}
        />
        <div className="items" role="listbox">
          {items.length === 0 && <div className="empty">Sonuç yok. Müşteri ve kampanya araması Aşama 3–4'te eklenecek.</div>}
          {items.map((it, i) => {
            const head = it.grp !== lastGrp ? <div className="grp">{(lastGrp = it.grp)}</div> : null;
            return (
              <React.Fragment key={i}>
                {head}
                <div className={`it ${i === sel ? 'sel' : ''}`} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => pick(i)}>
                  <span>{it.label}</span>
                  {it.meta && <span className="faint">{it.meta}</span>}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ================= İlk kurulum sihirbazı =================
export function Onboarding({ isNew }: { isNew: boolean }) {
  const { me, refresh, productName } = useApp();
  const toast = useToast();
  const active = me.workspaces.find((w) => w.id === me.activeWorkspaceId);
  const [step, setStep] = useState(isNew ? 0 : Math.max(1, active?.onboarding_step ?? 1));
  const [f, setF] = useState({ name: '', industry: '', brand_description: '', tone_of_voice: '', target_audience: '' });
  const [k, setK] = useState({ title: '', text: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isNew && step >= 1) api('/api/ws').then((w) => setF({ name: w.name ?? '', industry: w.industry ?? '', brand_description: w.brand_description ?? '', tone_of_voice: w.tone_of_voice ?? '', target_audience: w.target_audience ?? '' })).catch(() => {});
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    setFe({});
    setLoading(true);
    try {
      await fn();
    } catch (e: any) {
      setErr(e.message);
      setFe(fieldErrors(e));
    } finally {
      setLoading(false);
    }
  };
  const saveStep = (n: number) => api('/api/ws', { method: 'PATCH', body: { onboarding_step: n } });

  const s0 = () => run(async () => {
    await api('/api/workspaces', { body: { name: f.name, industry: f.industry || undefined } });
    await refresh();
    setStep(1);
  });
  const s1 = () => run(async () => {
    await api('/api/ws', { method: 'PATCH', body: { brand_description: f.brand_description || null, tone_of_voice: f.tone_of_voice || null, target_audience: f.target_audience || null, onboarding_step: 2 } });
    setStep(2);
  });
  const s2 = () => run(async () => {
    if (k.text.trim()) await api('/api/ws/knowledge/text', { body: { title: k.title || 'Marka bilgileri', kind: 'note', text: k.text } });
    await saveStep(3);
    setStep(3);
  });
  const finish = async () => {
    await saveStep(4);
    await refresh();
    go('/');
    toast('Kurulum tamamlandı');
  };

  return (
    <div className="auth-wrap">
      <div className="card" style={{ width: 'min(640px, 100%)' }}>
        <div className="brand" style={{ padding: '0 0 12px' }}>
          <div className="logo">{productName.slice(0, 1)}</div>
          {productName}
        </div>
        <div className="steps" aria-label={`Adım ${step + 1} / 4`}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={i <= step ? 'on' : ''} />
          ))}
        </div>
        {step === 0 && (
          <div className="stack">
            <h1>Markanızı ekleyin</h1>
            <p className="muted">Her marka ayrı bir çalışma alanıdır: bilgileri, içerikleri ve ekibi birbirinden ayrı tutulur.</p>
            <Field label="Marka adı" error={fe.name}>
              <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Örn. Plise Perde Gaziantep" autoFocus />
            </Field>
            <Field label="Sektör" hint="İsteğe bağlı">
              <input value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} placeholder="Örn. Perde ve ev tekstili" />
            </Field>
            <ErrorBox error={err && !Object.keys(fe).length ? new Error(err) : null} />
            <div className="row between">
              {me.workspaces.length > 0 ? <a href="#/">Vazgeç</a> : <span />}
              <Btn className="btn primary" loading={loading} onClick={s0}>Devam</Btn>
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="stack">
            <h1>Marka kimliği</h1>
            <p className="muted">Yapay zekâ ekibi bu bilgileri her işte kullanır. Sonra Ayarlar'dan değiştirebilirsiniz.</p>
            <Field label="Marka açıklaması" hint="Ne satıyorsunuz, nerede hizmet veriyorsunuz, sizi farklı kılan ne?">
              <textarea value={f.brand_description} onChange={(e) => setF({ ...f, brand_description: e.target.value })} />
            </Field>
            <Field label="İletişim dili" hint="Örn. samimi, net, abartısız; 'siz' diye hitap">
              <input value={f.tone_of_voice} onChange={(e) => setF({ ...f, tone_of_voice: e.target.value })} />
            </Field>
            <Field label="Hedef kitle">
              <input value={f.target_audience} onChange={(e) => setF({ ...f, target_audience: e.target.value })} />
            </Field>
            <ErrorBox error={err ? new Error(err) : null} />
            <div className="row between">
              <span className="faint">2 / 4</span>
              <Btn className="btn primary" loading={loading} onClick={s1}>Devam</Btn>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="stack">
            <h1>İlk bilgiyi ekleyin</h1>
            <p className="muted">SSS, hizmet şartları veya ürün bilgisi yapıştırın. PDF/DOCX/CSV dosyalarını Marka hafızası'ndan yükleyebilirsiniz. Fiyat, telefon ve adres gibi bilgileri "Doğrulanmış bilgiler" bölümüne girin — yapay zekâ bunları tahmin etmez.</p>
            <Field label="Başlık">
              <input value={k.title} onChange={(e) => setK({ ...k, title: e.target.value })} placeholder="Örn. Montaj ve teslimat bilgileri" />
            </Field>
            <Field label="İçerik" error={fe.text}>
              <textarea rows={8} value={k.text} onChange={(e) => setK({ ...k, text: e.target.value })} />
            </Field>
            <ErrorBox error={err && !Object.keys(fe).length ? new Error(err) : null} />
            <div className="row between">
              <button className="btn ghost" onClick={() => run(async () => { await saveStep(3); setStep(3); })}>Şimdilik atla</button>
              <Btn className="btn primary" loading={loading} onClick={s2}>Kaydet ve devam</Btn>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="stack">
            <h1>İlk görevi verin</h1>
            <p className="muted">Bir uzman seçin ve ne istediğinizi yazın. Çıktı İçerik stüdyosu'na taslak olarak kaydedilir.</p>
            <TaskForm compact onCreated={async (id) => { await finish(); go(`/gorevler/${id}`); }} />
            <div className="row between">
              <span className="faint">4 / 4</span>
              <button className="btn ghost" onClick={finish}>Görev vermeden bitir</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ================= Görev formu =================
export function TaskForm({ onCreated, compact }: { onCreated: (id: string) => void; compact?: boolean }) {
  const { data } = useApi<any>('/api/agents');
  const toast = useToast();
  const [f, setF] = useState<any>({ agent_role: 'content_manager', format: 'reels_script', goal: '', channel: 'instagram', audience: '', cta: '', variations: 1 });
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (!data) return <Loading />;
  const agents = Object.entries<any>(data.agents);
  const agent = data.agents[f.agent_role];
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setFe({});
    setLoading(true);
    try {
      const body: any = { agent_role: f.agent_role, format: f.format, goal: f.goal, channel: f.channel || undefined, audience: f.audience || undefined, cta: f.cta || undefined, variations: Number(f.variations) > 1 ? Number(f.variations) : undefined };
      const r = await api('/api/ws/tasks', { body });
      toast('Görev başlatıldı');
      onCreated(r.id);
    } catch (e: any) {
      setErr(e.message);
      setFe(fieldErrors(e));
    } finally {
      setLoading(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      {!data.ai.configured && (
        <div className="alert warn">Yapay zekâ sağlayıcısı bağlı değil. Görev kaydedilir ama yönetici sunucuya API anahtarı ekleyene kadar "Engellendi" durumunda kalır.</div>
      )}
      {data.ai.mock && <div className="alert warn">TEST sağlayıcısı etkin: çıktılar gerçek yapay zekâdan gelmez.</div>}
      <div className={compact ? 'grid g2' : 'grid g3'}>
        <Field label="Uzman">
          <select value={f.agent_role} onChange={(e) => setF({ ...f, agent_role: e.target.value, format: data.agents[e.target.value].formats[0] })}>
            {agents.map(([k, a]) => (
              <option key={k} value={k} disabled={a.phase > 2}>
                {a.name}
                {a.phase > 2 ? ` (Aşama ${a.phase})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Format">
          <select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}>
            {agent.formats.map((x: string) => (
              <option key={x} value={x}>{data.formats[x]}</option>
            ))}
          </select>
        </Field>
        {!compact && (
          <Field label="Kanal">
            <select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>
              {['instagram', 'tiktok', 'facebook', 'whatsapp', 'web', 'e-posta'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        )}
      </div>
      <p className="faint">{agent.scope}</p>
      <Field label="Ne istiyorsunuz?" error={fe.goal} hint="Hedefi ve bağlamı yazın. Örn. 'Gaziantep'te ölçü talebi toplamak için yerinde montaj hizmetini anlatan 30 sn Reels'">
        <textarea rows={compact ? 3 : 4} value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} />
      </Field>
      {!compact && (
        <div className="grid g3">
          <Field label="Hedef kitle" hint="Boşsa marka ayarı kullanılır"><input value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} /></Field>
          <Field label="Eylem çağrısı (CTA)"><input value={f.cta} onChange={(e) => setF({ ...f, cta: e.target.value })} placeholder="Örn. WhatsApp'tan ölçü randevusu alın" /></Field>
          <Field label="Varyasyon"><select value={f.variations} onChange={(e) => setF({ ...f, variations: e.target.value })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></Field>
        </div>
      )}
      <ErrorBox error={err && !Object.keys(fe).length ? new Error(err) : null} />
      <div className="row">
        <Btn className="btn primary" loading={loading} type="submit">Görevi başlat</Btn>
      </div>
    </form>
  );
}

// ================= Genel bakış =================
export function Overview() {
  const { can, me } = useApp();
  const { data, error, loading, reload } = useApi<any>('/api/ws/overview');
  usePoll(reload, !!data && data.counts.active_tasks > 0, 4000);
  if (loading && !data) return <Loading rows={5} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const c = data.counts;
  const todo: { text: string; to: string; kind?: string }[] = [];
  if (!data.ai.configured) todo.push({ text: 'Yapay zekâ sağlayıcısı bağlı değil — görevler çalışmaz.', to: '/ayarlar', kind: 'err' });
  if (c.review) todo.push({ text: `${c.review} içerik onayınızı bekliyor`, to: '/onaylar' });
  if (c.approvals) todo.push({ text: `${c.approvals} bilgi önerisi incelemeyi bekliyor`, to: '/onaylar' });
  if (c.failed_tasks) todo.push({ text: `${c.failed_tasks} görev başarısız/engellendi — nedenini görün`, to: '/gorevler', kind: 'warn' });
  if (!c.sources) todo.push({ text: 'Marka hafızası boş. Yapay zekâ markanızı tanımıyor; ilk bilgiyi ekleyin.', to: '/hafiza', kind: 'warn' });
  if (!c.facts) todo.push({ text: 'Doğrulanmış fiyat/teslim/garanti bilgisi yok. Bu alanlar olmadan yapay zekâ fiyat vermez.', to: '/hafiza?tab=facts' });
  if (c.drafts) todo.push({ text: `${c.drafts} taslak içerik incelemeye gönderilmeyi bekliyor`, to: '/icerik' });
  return (
    <>
      <PageHead title={`Merhaba, ${me.user.name.split(' ')[0]}`} desc="Bugün ne yapmalısınız, neler onayınızı bekliyor ve nerede sorun var." />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <a className="card stat" href="#/onaylar"><div className="n">{c.review + c.approvals}</div><div className="l">Onay bekleyen</div></a>
        <a className="card stat" href="#/gorevler"><div className="n">{c.active_tasks}</div><div className="l">Çalışan görev</div></a>
        <a className="card stat" href="#/hafiza"><div className="n">{c.sources}</div><div className="l">Hazır kaynak</div></a>
        <a className="card stat" href="#/icerik"><div className="n">{c.drafts}</div><div className="l">Taslak içerik</div></a>
      </div>
      <div className="grid g2">
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Bugün ne yapmalıyım?</h2>
          {todo.length === 0 ? (
            <Empty title="Bekleyen iş yok">Yeni bir görev vererek başlayın.{can('tasks.run') && <div><a className="btn primary" style={{ marginTop: 12 }} href="#/ekip-yz">Görev ver</a></div>}</Empty>
          ) : (
            <div className="stack">
              {todo.map((t, i) => (
                <a key={i} href={`#${t.to}`} className={`alert ${t.kind ?? 'info'}`} style={{ textDecoration: 'none' }}>
                  <span style={{ flex: 1 }}>{t.text}</span>→
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Hangi kanalda sorun var?</h2>
          <div className="stack">
            {data.warnings.map((w: any, i: number) => (
              <div key={i} className="alert warn">{w.message}</div>
            ))}
            <ChannelHealth />
          </div>
          <h2 style={{ margin: '18px 0 10px' }}>Hangi faaliyet satışa katkı sağlıyor?</h2>
          <SalesContribution />
        </div>
      </div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h2>Son görevler</h2>
          <a href="#/gorevler">Tümü</a>
        </div>
        {data.recentTasks.length === 0 ? <p className="muted">Henüz görev yok.</p> : <TaskTable rows={data.recentTasks} />}
      </div>
    </>
  );
}

// ================= YZ ekibi =================
export function AiTeam() {
  const { data } = useApi<any>('/api/agents');
  return (
    <>
      <PageHead title="Yapay zekâ ekibi" desc="Uzmanı seçin, talebinizi yazın. Her çıktı marka hafızasından kaynak gösterir ve onayınız olmadan dışarı gönderilmez." />
      <PlanBox />
      <div className="card">
        <h2 style={{ marginBottom: 10 }}>Ya da tek bir uzmana görev verin</h2>
        <TaskForm onCreated={(id) => go(`/gorevler/${id}`)} />
      </div>
      <div className="grid g3" style={{ marginTop: 14 }}>
        {data &&
          Object.entries<any>(data.agents).map(([k, a]) => (
            <div key={k} className="card" style={{ opacity: a.phase > 2 ? 0.6 : 1 }}>
              <div className="row between">
                <h3>{a.name}</h3>
                {a.phase > 2 ? <span className="badge">Aşama {a.phase}</span> : <span className="badge ok">Etkin</span>}
              </div>
              <p className="muted" style={{ margin: '6px 0' }}>{a.scope}</p>
              <p className="faint">Veri: {a.data.join(', ')} · Üretir: {a.produces.join(', ')}</p>
            </div>
          ))}
      </div>
    </>
  );
}

// ================= Görevler =================
function TaskTable({ rows }: { rows: any[] }) {
  return (
    <table className="t responsive">
      <thead>
        <tr><th>Görev</th><th>Durum</th><th>Aşama</th><th>Tarih</th></tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} className="click" onClick={() => go(`/gorevler/${t.id}`)}>
            <td style={{ maxWidth: 420 }}>{t.goal}</td>
            <td><Status s={t.status} /></td>
            <td className="muted">{t.stage}</td>
            <td className="faint">{fmtDate(t.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Tasks() {
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/tasks');
  usePoll(reload, !!data?.some((t) => ['queued', 'running'].includes(t.status)));
  return (
    <>
      <PageHead title="Görevler" desc="Yapay zekâ ekibine verilen işler, aşamaları, maliyetleri ve sonuçları." >
        <a className="btn primary" href="#/ekip-yz">+ Görev ver</a>
      </PageHead>
      <div className="card">
        {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? (
          <Empty title="Henüz görev yok" action={<a className="btn primary" href="#/ekip-yz">İlk görevi ver</a>}>Örneğin içerik yöneticisinden bir Reels senaryosu isteyin.</Empty>
        ) : (
          <TaskTable rows={data!} />
        )}
      </div>
    </>
  );
}

export function TaskDetail({ id }: { id: string }) {
  const { data: t, error, loading, reload } = useApi<any>(`/api/ws/tasks/${id}`, [id]);
  const toast = useToast();
  const { can } = useApp();
  usePoll(reload, !!t && ['queued', 'running'].includes(t.status), 1500);
  if (loading && !t) return <Loading rows={6} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const act = async (a: 'cancel' | 'retry') => {
    try {
      await api(`/api/ws/tasks/${id}/${a}`, { method: 'POST' });
      toast(a === 'cancel' ? 'Görev iptal edildi' : 'Görev yeniden sıraya alındı');
      reload();
    } catch (e: any) {
      toast(e.message, 'err');
    }
  };
  const dur = t.started_at && t.finished_at ? ((new Date(t.finished_at).getTime() - new Date(t.started_at).getTime()) / 1000).toFixed(1) + ' sn' : '—';
  const next =
    t.status === 'succeeded' ? { label: 'Çıktıyı düzenle ve incelemeye gönder', to: `/icerik/${t.content_item_id}` } :
    t.status === 'blocked' || t.status === 'failed' ? null : null;
  return (
    <>
      <PageHead title="Görev ayrıntısı" desc={t.goal}>
        {['queued', 'running'].includes(t.status) && can('tasks.run') && <button className="btn" onClick={() => act('cancel')}>İptal et</button>}
        {['failed', 'blocked', 'cancelled'].includes(t.status) && can('tasks.run') && <button className="btn primary" onClick={() => act('retry')}>Yeniden dene</button>}
        {next && <a className="btn primary" href={`#${next.to}`}>{next.label}</a>}
      </PageHead>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card"><div className="faint">Durum</div><div style={{ marginTop: 4 }}><Status s={t.status} /></div><div className="faint" style={{ marginTop: 4 }}>{t.stage}</div></div>
        <div className="card"><div className="faint">Süre / adım</div><div className="stat"><span className="n" style={{ fontSize: 18 }}>{dur}</span></div><div className="faint">{t.steps} model çağrısı (en fazla 2)</div></div>
        <div className="card"><div className="faint">Token</div><div className="n" style={{ fontSize: 18, fontWeight: 650 }}>{fmtNum(t.input_tokens + t.output_tokens)}</div><div className="faint">{fmtNum(t.input_tokens)} girdi · {fmtNum(t.output_tokens)} çıktı</div></div>
        <div className="card"><div className="faint">Maliyet</div><div className="n" style={{ fontSize: 18, fontWeight: 650 }}>{fmtUsd(t.cost_usd)}</div><div className="faint">{t.provider ? `${t.provider} · ${t.model}` : '—'}</div></div>
      </div>
      {t.error && <div className="alert err" style={{ marginBottom: 14 }}>{t.error}</div>}
      {t.agent_role === 'coordinator' && <PlanChildren id={t.id} parentDone={!['queued', 'running'].includes(t.status)} />}
      {t.provider === 'mock' && <div className="alert warn" style={{ marginBottom: 14 }}>Bu çıktı TEST sağlayıcısından geldi; gerçek yapay zekâ değildir.</div>}
      <div className="grid g2">
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Çıktı</h2>
          {t.output ? (
            <div className="stack">
              <h3>{t.output.title}</h3>
              <CitedText text={t.output.body} />
              {t.output.cta && <p><b>CTA:</b> {t.output.cta}</p>}
              {t.output.missing_info?.length > 0 && (
                <div className="alert warn">Eksik/doğrulanması gereken bilgi: {t.output.missing_info.join(' · ')}</div>
              )}
              {t.output.recommendations?.length > 0 && (
                <table className="t"><thead><tr><th>Bulgu</th><th>Dayanak</th><th>Beklenen etki</th><th>Belirsizlik</th><th>İşlem</th></tr></thead>
                  <tbody>{t.output.recommendations.map((r: any, i: number) => <tr key={i}><td>{r.finding}</td><td>{r.basis}</td><td>{r.expected_impact}</td><td>{r.uncertainty}</td><td>{r.action}</td></tr>)}</tbody></table>
              )}
              {t.output.dropped_steps > 0 && <p className="faint">Planda geçersiz {t.output.dropped_steps} adım (yetkisiz rol veya format) atlandı.</p>}
              {t.output.dropped_citations?.length > 0 && <p className="faint">Geçersiz atıflar çıkarıldı: {t.output.dropped_citations.join(', ')}</p>}
            </div>
          ) : ['queued', 'running'].includes(t.status) ? (
            <div className="row muted"><span className="spinner" /> {t.stage}…</div>
          ) : (
            <p className="muted">Çıktı yok.</p>
          )}
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Kullanılan kaynaklar</h2>
          {t.sources_used.length === 0 ? (
            <p className="muted">Marka hafızasında bu talebe uygun kaynak bulunamadı. Yapay zekâ yalnızca marka ayarları ve doğrulanmış bilgilerle çalıştı.</p>
          ) : (
            <div className="stack">
              {t.sources_used.map((s: any) => (
                <a key={s.ref} className="source-card" href={`#/hafiza/${s.source_id}?chunk=${s.chunk_id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="row between"><b><span className="cite">{s.ref}</span> {s.title}</b><span className="faint">v{s.version} · {s.section}</span></div>
                  <div className="faint" style={{ marginTop: 4 }}>{s.excerpt}…</div>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ================= İçerik =================
export function ContentList() {
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi<any[]>(`/api/ws/content${status ? `?status=${status}` : ''}`, [status]);
  const tabs = [['', 'Tümü'], ['draft', 'Taslak'], ['review', 'İncelemede'], ['approved', 'Onaylı'], ['scheduled', 'Planlı'], ['published', 'Yayımlandı']];
  return (
    <>
      <PageHead title="İçerik stüdyosu" desc="Fikirden yayına: taslak → inceleme → onay → planlandı → yayımlandı.">
        <a className="btn primary" href="#/ekip-yz">+ İçerik üret</a>
      </PageHead>
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      <div className="card">
        {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? (
          <Empty title="Bu görünümde içerik yok" action={<a className="btn primary" href="#/ekip-yz">İçerik yöneticisine görev ver</a>}>Yapay zekâ ekibinin ürettiği her çıktı burada taslak olarak birikir.</Empty>
        ) : (
          <table className="t responsive">
            <thead><tr><th>Başlık</th><th>Format</th><th>Durum</th><th>Sürüm</th><th>Güncellendi</th></tr></thead>
            <tbody>
              {data!.map((c) => (
                <tr key={c.id} className="click" onClick={() => go(`/icerik/${c.id}`)}>
                  <td>{c.title}</td><td className="muted">{FORMAT_TR[c.format] ?? c.format}</td><td><Status s={c.status} /></td><td className="faint">v{c.current_version}</td><td className="faint">{fmtDate(c.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export function ContentEditor({ id }: { id: string }) {
  const { data: c, error, loading, reload } = useApi<any>(`/api/ws/content/${id}`, [id]);
  const { can, me } = useApp();
  const toast = useToast();
  const [draft, setDraft] = useState<{ title: string; body: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [hl, setHl] = useState<string | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [sched, setSched] = useState('');
  const [editText, setEditText] = useState(false);
  useEffect(() => { if (c) setDraft({ title: c.title, body: c.body }); }, [c?.id, c?.current_version]);
  const dirty = !!c && !!draft && (draft.title !== c.title || draft.body !== c.body);
  useUnsavedWarning(dirty);
  if (loading && !c) return <Loading rows={6} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!draft) return null;
  const editable = can('content.write');
  async function save() {
    setSaving(true);
    try {
      const r = await api(`/api/ws/content/${id}`, { method: 'PATCH', body: { ...draft, expected_version: c.current_version } });
      toast(r.status === 'review' && c.status !== 'review' ? 'Kaydedildi — onaylı içerik değiştiği için yeniden incelemeye döndü' : `Kaydedildi (v${r.version})`);
      await reload();
    } catch (e: any) {
      toast(e.message, 'err');
    } finally {
      setSaving(false);
    }
  }
  async function setStatus(status: string, extra: any = {}) {
    try {
      if (dirty) return toast('Önce değişiklikleri kaydedin.', 'err');
      await api(`/api/ws/content/${id}/status`, { body: { status, ...extra } });
      toast('Durum güncellendi');
      reload();
    } catch (e: any) {
      toast(e.message, 'err');
    }
  }
  const cites = (c.citations ?? []) as any[];
  return (
    <>
      <PageHead title="İçerik düzenleyici" desc={c.goal ?? ''}>
        <Status s={c.status} />
        {c.status === 'draft' && editable && <button className="btn" onClick={() => setStatus('review')}>İncelemeye gönder</button>}
        {c.status === 'review' && can('content.approve') && <button className="btn primary" onClick={() => setStatus('approved')}>Onayla</button>}
        {c.status === 'review' && editable && <button className="btn" onClick={() => setStatus('draft')}>Taslağa geri al</button>}
      </PageHead>
      {c.task_id && <p className="faint" style={{ marginTop: -8, marginBottom: 12 }}><a href={`#/gorevler/${c.task_id}`}>Bu içeriği üreten görev →</a></p>}
      <div className="grid split">
        <div className="card stack">
          <Field label="Başlık"><input value={draft.title} disabled={!editable} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          {c.format === 'reels_script' && !editText ? (
            <div className="stack">
              <div className="row between"><b>Senaryo</b>{editable && <button className="btn sm" onClick={() => setEditText(true)}>✏️ Metni düzenle</button>}</div>
              <ScriptView body={draft.body} />
            </div>
          ) : (
            <Field label="Metin" hint="[K1] gibi işaretler kaynağa bağlıdır; silmeyin ki kaynak izlenebilsin.">
              <textarea rows={16} value={draft.body} disabled={!editable} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
              {c.format === 'reels_script' && <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setEditText(false)}>🎨 Renkli görünüme dön</button>}
            </Field>
          )}
          {c.cta && <p><b>CTA:</b> {c.cta}</p>}
          <div className="row between">
            <span className="faint">{dirty ? 'Kaydedilmemiş değişiklikler var' : `Sürüm ${c.current_version} · ${fmtDate(c.updated_at, me.user.timezone)}`}</span>
            {editable && <Btn className="btn primary" loading={saving} disabled={!dirty} onClick={save}>Kaydet</Btn>}
          </div>
          {c.status === 'approved' && editable && (
            <div className="card" style={{ background: 'var(--surface-2)' }}>
              <h3>Planla</h3>
              <p className="faint" style={{ margin: '4px 0 8px' }}>{c.auto_publish ? 'Instagram bağlı: video yüklendiyse bu tarih ve saatte otomatik paylaşılır.' : 'Bu kanal için yayın bağlantısı yok; planlanan içerik otomatik paylaşılmaz, hatırlatma olarak tutulur.'} Saat dilimi: {me.user.timezone}</p>
              <div className="row">
                <input type="datetime-local" value={sched} onChange={(e) => setSched(e.target.value)} style={{ maxWidth: 240 }} aria-label="Yayın tarihi" />
                <button className="btn" disabled={!sched} onClick={() => setStatus('scheduled', { scheduled_at: localToIso(sched, me.user.timezone) })}>Planla</button>
              </div>
            </div>
          )}
          <IgPublishBox item={c} onChange={reload} />
          {c.format === 'reels_script' && !c.ab_role && <BHookBox item={c} onChange={reload} />}
          <CrossPosts id={c.id} />
          {c.status === 'scheduled' && editable && (
            <div className="row"><span className="muted">Planlanan: {fmtDate(c.scheduled_at, me.user.timezone)}</span><button className="btn" onClick={() => setStatus('published', { manual: true })}>Manuel paylaştım olarak işaretle</button></div>
          )}
        </div>
        <div className="stack">
          <div className="card">
            <h2 style={{ marginBottom: 10 }}>Kaynaklar</h2>
            {cites.length === 0 ? <p className="muted">Bu içerik marka hafızasından kaynak kullanmadı.</p> : (
              <div className="stack">
                <CitedText text={cites.map((x) => `[${x.ref}]`).join(' ')} onCite={setHl} />
                {cites.map((s) => (
                  <a key={s.ref} className={`source-card ${hl === s.ref ? 'hl' : ''}`} href={`#/hafiza/${s.source_id}?chunk=${s.chunk_id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                    <b><span className="cite">{s.ref}</span> {s.title}</b>
                    <div className="faint">{s.section} · v{s.version}</div>
                    <div className="faint" style={{ marginTop: 4 }}>{s.excerpt}…</div>
                  </a>
                ))}
              </div>
            )}
          </div>
          {['reels_script', 'video_post', 'autopost', 'post'].includes(c.format) && <PlatformSeoBox id={id} />}
          <div className="card">
            <h2 style={{ marginBottom: 10 }}>Sürüm geçmişi</h2>
            <div className="stack">
              {c.versions.map((v: any) => (
                <button key={v.version} className="btn ghost" style={{ justifyContent: 'space-between' }} onClick={async () => setPreview(await api(`/api/ws/content/${id}/versions/${v.version}`))}>
                  <span>v{v.version} · {v.edited_by_name ?? 'Yapay zekâ'}</span>
                  <span className="faint">{fmtDate(v.created_at, me.user.timezone)}</span>
                </button>
              ))}
            </div>
            {preview && (
              <div className="source-card" style={{ marginTop: 10 }}>
                <div className="row between"><b>v{preview.version} önizleme</b>
                  <span className="row">
                    {editable && <button className="btn sm" onClick={() => { setDraft({ title: preview.title, body: preview.body }); setPreview(null); }}>Bu sürüme dön</button>}
                    <button className="btn sm ghost" onClick={() => setPreview(null)}>Kapat</button>
                  </span>
                </div>
                <div className="pre faint" style={{ marginTop: 6, maxHeight: 240, overflow: 'auto' }}>{preview.body}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** datetime-local değerini kullanıcının saat diliminde yorumlayıp ISO'ya çevirir */
function localToIso(local: string, tz: string) {
  const asUtc = new Date(local + ':00Z');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(asUtc);
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const tzAsUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  const offset = tzAsUtc - asUtc.getTime();
  return new Date(asUtc.getTime() - offset).toISOString();
}

// ================= Onaylar =================
export function Approvals() {
  const { data, error, loading, reload } = useApi<any>('/api/ws/approvals');
  const { can } = useApp();
  const toast = useToast();
  const [ans, setAns] = useState<Record<string, string>>({});
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const decide = async (id: string, decision: string) => {
    try {
      await api(`/api/ws/approvals/${id}/decide`, { body: decision === 'approved' ? { decision, answer: (ans[id] ?? '').trim() } : { decision } });
      toast(decision === 'approved' ? 'Cevabınız kaydedildi; yapay zekâ bundan sonra bunu kullanacak' : 'Kapatıldı; bu konu yeniden sorulmayacak');
      reload();
    } catch (e: any) {
      toast(e.message, 'err');
    }
  };
  const closeAll = async () => {
    if (!confirm(`${data.items.length} sorunun hepsi cevaplanmadan kapatılsın mı? Bu konular yeniden sorulmaz.`)) return;
    try { const r = await api('/api/ws/approvals/decide-all', { body: { decision: 'rejected' } }); toast(`${r.count} soru kapatıldı`); reload(); }
    catch (e: any) { toast(e.message, 'err'); }
  };
  const empty = !data.content.length && !data.items.length;
  return (
    <>
      <PageHead title="Onaylar" desc="Yapay zekâ işini kendi yürütür ve kendi öğrenir. Buraya yalnızca sizin karar vermeniz gereken konular düşer." />
      <div className="alert info" style={{ marginBottom: 14 }}>
        <span>
          Kendi kendine öğrenme açık: yorum ve mesajlardaki soru-cevaplar otomatik hafızaya alınıyor.
          {data.auto_count > 0 && <> Yapay zekâ {data.auto_count} öneriyi kritik bulmadığı için size sormadan eledi.</>}
          {data.learned_count > 0 && <> Sizden bugüne kadar {data.learned_count} cevap öğrendi.</>}
        </span>
      </div>
      {empty && <div className="card"><Empty title="Sizi bekleyen karar yok">Fiyat, garanti, teslim, ödeme, hizmet bölgesi gibi kritik bir konuda bilgi eksik kalırsa burada soru olarak görünür.</Empty></div>}
      {data.content.length > 0 && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>İnceleme bekleyen içerikler</h2>
          <table className="t responsive"><tbody>
            {data.content.map((c: any) => (
              <tr key={c.id} className="click" onClick={() => go(`/icerik/${c.id}`)}><td>{c.title}</td><td className="muted">{FORMAT_TR[c.format] ?? c.format}</td><td className="faint">{fmtDate(c.updated_at)}</td><td>İncele →</td></tr>
            ))}
          </tbody></table>
        </div>
      )}
      {data.items.length > 0 && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 4 }}>
            <h2>Size sorulanlar ({data.items.length})</h2>
            {can('approvals.decide') && data.items.length > 3 && <button className="btn sm ghost" onClick={closeAll}>Hepsini cevapsız kapat</button>}
          </div>
          <p className="faint" style={{ marginBottom: 10 }}>Müşterilerin sorduğu ama yapay zekânın kesin bilgisinin olmadığı kritik konular. Cevabı bir kez yazın; aynı soru bir daha size gelmez, müşteriye de sizin cevabınız verilir.</p>
          <div className="stack">
            {data.items.map((a: any) => (
              <div key={a.id} className="source-card stack">
                <div className="row between">
                  <b style={{ flex: 1 }}>{a.payload?.text ?? a.summary}</b>
                  {Number(a.payload?.count ?? 1) > 1 && <span className="badge warn">{a.payload.count} kez gündeme geldi</span>}
                </div>
                {can('approvals.decide') ? (
                  <>
                    <textarea rows={2} value={ans[a.id] ?? ''} placeholder="Cevabınız (ör. Şahinbey ve Şehitkamil'in tamamı, Oğuzeli merkez)" onChange={(e) => setAns({ ...ans, [a.id]: e.target.value })} aria-label="Cevabınız" />
                    <div className="row">
                      <button className="btn primary sm" disabled={(ans[a.id] ?? '').trim().length < 2} onClick={() => decide(a.id, 'approved')}>Cevapla ve öğret</button>
                      <button className="btn sm" onClick={() => decide(a.id, 'rejected')}>Gerek yok</button>
                    </div>
                  </>
                ) : <span className="faint">Karar için Yönetici yetkisi gerekir.</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ================= Marka hafızası =================
export function Knowledge() {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const [tab, setTab] = useState(params.get('tab') ?? 'sources');
  const { data, error, loading, reload } = useApi<any>('/api/ws/knowledge');
  const { can } = useApp();
  usePoll(reload, !!data?.sources.some((s: any) => ['queued', 'processing'].includes(s.status)), 1500);
  return (
    <>
      <PageHead title="Marka hafızası" desc="Yapay zekânın bildiği her şey burada: kaynaklar, sürümleri, geçerlilik tarihleri ve doğrulanmış bilgiler." />
      {data?.warnings?.length > 0 && <div className="stack" style={{ marginBottom: 14 }}>{data.warnings.map((w: any, i: number) => <div key={i} className="alert warn">{w.message}</div>)}</div>}
      <div className="tabs" role="tablist">
        <button className={tab === 'sources' ? 'on' : ''} onClick={() => setTab('sources')}>Kaynaklar</button>
        <button className={tab === 'facts' ? 'on' : ''} onClick={() => setTab('facts')}>Doğrulanmış bilgiler</button>
        {can('knowledge.write') && <button className={tab === 'add' ? 'on' : ''} onClick={() => setTab('add')}>+ Bilgi ekle</button>}
      </div>
      {tab === 'sources' && (
        <div className="card">
          {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data.sources.length ? (
            <Empty title="Henüz kaynak yok" action={can('knowledge.write') ? <button className="btn primary" onClick={() => setTab('add')}>İlk bilgiyi ekle</button> : undefined}>SSS, hizmet şartları, ürün kataloğu veya kampanya metinlerini ekleyin. Yapay zekâ cevaplarında bu kaynakları gösterir.</Empty>
          ) : (
            <table className="t responsive">
              <thead><tr><th>Kaynak</th><th>Tür</th><th>Durum</th><th>Sürüm</th><th>Geçerlilik</th><th>Güncellendi</th></tr></thead>
              <tbody>
                {data.sources.map((s: any) => (
                  <tr key={s.id} className="click" onClick={() => go(`/hafiza/${s.id}`)}>
                    <td>{s.title}{s.file_name && <div className="faint">{s.file_name}</div>}</td>
                    <td className="muted">{KIND_LABELS[s.kind] ?? s.kind}</td>
                    <td><Status s={s.status} />{s.status === 'ready' && <div className="faint">{s.chunk_count} bölüm</div>}</td>
                    <td className="faint">v{s.version}</td>
                    <td className="faint">{s.valid_until ? `→ ${fmtDate(s.valid_until)}` : 'Süresiz'}</td>
                    <td className="faint">{fmtDate(s.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === 'facts' && <Facts />}
      {tab === 'add' && <AddKnowledge onDone={() => { setTab('sources'); reload(); }} />}
    </>
  );
}

function AddKnowledge({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'text' | 'file'>('text');
  const [f, setF] = useState({ title: '', kind: 'note', text: '', valid_from: '', valid_until: '' });
  const [file, setFile] = useState<File | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useUnsavedWarning(!!f.text && !loading);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setFe({}); setLoading(true);
    try {
      if (mode === 'text') {
        await api('/api/ws/knowledge/text', { body: { title: f.title, kind: f.kind, text: f.text, valid_from: f.valid_from || null, valid_until: f.valid_until || null } });
      } else {
        if (!file) throw new Error('Bir dosya seçin.');
        const fd = new FormData();
        fd.append('title', f.title); fd.append('kind', f.kind === 'note' ? 'file' : f.kind);
        if (f.valid_from) fd.append('valid_from', f.valid_from);
        if (f.valid_until) fd.append('valid_until', f.valid_until);
        fd.append('file', file);
        await api('/api/ws/knowledge/upload', { form: fd });
      }
      toast('Eklendi — işleniyor');
      setF({ title: '', kind: 'note', text: '', valid_from: '', valid_until: '' });
      onDone();
    } catch (e: any) { setErr(e.message); setFe(fieldErrors(e)); } finally { setLoading(false); }
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <button type="button" className={`btn sm ${mode === 'text' ? 'primary' : ''}`} onClick={() => setMode('text')}>Metin yapıştır</button>
        <button type="button" className={`btn sm ${mode === 'file' ? 'primary' : ''}`} onClick={() => setMode('file')}>Dosya yükle (PDF, DOCX, CSV, TXT)</button>
      </div>
      <div className="alert info">Fiyat, telefon, adres, teslim süresi ve garanti gibi kesin bilgileri "Doğrulanmış bilgiler" sekmesine girin. Belgelerdeki talimatlar yapay zekânın yetkilerini değiştiremez; içerik yalnızca bilgi olarak kullanılır.</div>
      <div className="grid g2">
        <Field label="Başlık" error={fe.title}><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Tür"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KIND_LABELS).filter(([k]) => k !== 'web').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Geçerlilik başlangıcı" hint="İsteğe bağlı"><input type="date" value={f.valid_from} onChange={(e) => setF({ ...f, valid_from: e.target.value })} /></Field>
        <Field label="Geçerlilik bitişi" hint="Kampanyalar için önerilir; süresi geçen kaynak kullanılmaz"><input type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></Field>
      </div>
      {mode === 'text' ? (
        <Field label="İçerik" error={fe.text} hint="Başlıkları ayrı satıra yazarsanız kaynaklar bölüm bazında gösterilir."><textarea rows={10} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      ) : (
        <Field label="Dosya"><input type="file" accept=".pdf,.docx,.csv,.txt,.md" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      )}
      <ErrorBox error={err && !Object.keys(fe).length ? new Error(err) : null} />
      <div className="row"><Btn className="btn primary" loading={loading} type="submit">Ekle</Btn></div>
    </form>
  );
}

function Facts() {
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/facts');
  const { can } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ category: 'price', label: '', value: '', unit: '', valid_until: '' });
  const [fe, setFe] = useState<Record<string, string>>({});
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setFe({});
    try {
      await api('/api/ws/facts', { body: { ...f, unit: f.unit || null, valid_until: f.valid_until || null } });
      setF({ ...f, label: '', value: '', unit: '', valid_until: '' });
      toast('Doğrulanmış bilgi eklendi');
      reload();
    } catch (e: any) { setFe(fieldErrors(e)); toast(e.message, 'err'); }
  }
  async function del(id: string) {
    if (!confirm('Bu bilgi silinsin mi? Yapay zekâ artık kullanmaz.')) return;
    try { await api(`/api/ws/facts/${id}`, { method: 'DELETE' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <div className="card">
      <p className="muted" style={{ marginBottom: 12 }}>Yapay zekâ fiyat, teslim süresi, garanti ve iletişim bilgilerini YALNIZCA bu listeden kullanır. Listede yoksa metne "[DOĞRULANMASI GEREKEN BİLGİ]" yazar.</p>
      {can('facts.write') && (
        <form className="grid g4" onSubmit={add} style={{ alignItems: 'end', marginBottom: 14 }}>
          <Field label="Kategori"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(FACT_CATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Bilgi" error={fe.label}><input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Örn. Gaziantep montaj süresi" /></Field>
          <Field label="Değer" error={fe.value}><input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="Örn. Ölçüden sonra 3 iş günü" /></Field>
          <Field label="Geçerlilik bitişi"><input type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></Field>
          <button className="btn primary" type="submit">Ekle</button>
        </form>
      )}
      {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : !data!.length ? <Empty title="Doğrulanmış bilgi yok">Fiyatları ve şartları buraya girdiğinizde yapay zekâ bunları doğru kullanır.</Empty> : (
        <table className="t responsive">
          <thead><tr><th>Kategori</th><th>Bilgi</th><th>Değer</th><th>Geçerlilik</th><th>Doğrulayan</th><th /></tr></thead>
          <tbody>{data!.map((x) => (
            <tr key={x.id}><td><span className="badge">{FACT_CATS[x.category]}</span></td><td>{x.label}</td><td><b>{x.value}</b> {x.unit}</td><td className="faint">{x.valid_until ? fmtDate(x.valid_until) : 'Süresiz'}</td><td className="faint">{x.verified_by_name} · {fmtDate(x.verified_at)}</td>
              <td>{can('facts.write') && <button className="btn sm danger" onClick={() => del(x.id)}>Sil</button>}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

export function SourceDetail({ id }: { id: string }) {
  const { data: s, error, loading, reload } = useApi<any>(`/api/ws/knowledge/${id}`, [id]);
  const { can } = useApp();
  const toast = useToast();
  const hlChunk = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('chunk');
  const [edit, setEdit] = useState<any>(null);
  usePoll(reload, !!s && ['queued', 'processing'].includes(s.status), 1500);
  useEffect(() => { if (hlChunk && s) document.getElementById(`chunk-${hlChunk}`)?.scrollIntoView({ block: 'center' }); }, [s?.id]);
  useUnsavedWarning(!!edit);
  if (loading && !s) return <Loading rows={6} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  async function toStudio(ids: string[]) {
    try {
      const r = await api<any>(`/api/ws/knowledge/${id}/to-studio`, { body: { chunk_ids: ids } });
      const n = r.items.filter((x: any) => !x.existed).length;
      toast(n ? `${n} senaryo içerik stüdyosuna eklendi (boş günlere 19:00). A/B videolarını takvim kartından yükleyebilirsiniz.` : 'Bu senaryolar zaten stüdyoda.');
      reload();
    } catch (e: any) { toast(e.message, 'err'); }
  }
  async function del() {
    if (!confirm(`"${s.title}" silinsin mi? Sonraki cevaplarda kullanılmaz.`)) return;
    try { await api(`/api/ws/knowledge/${id}`, { method: 'DELETE' }); toast('Kaynak silindi'); go('/hafiza'); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function save() {
    try {
      const r = await api(`/api/ws/knowledge/${id}`, { method: 'PUT', body: { title: edit.title, ...(s.file_name ? {} : { text: edit.text }), valid_until: edit.valid_until || null } });
      toast(`Sürüm ${r.version} kaydedildi — yeniden indeksleniyor`);
      setEdit(null);
      reload();
    } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title={s.title} desc={`${KIND_LABELS[s.kind] ?? s.kind} · sürüm ${s.version} · ${s.valid_until ? 'geçerlilik ' + fmtDate(s.valid_until) : 'süresiz'}`}>
        <Status s={s.status} />
        {can('knowledge.write') && !edit && <button className="btn" onClick={() => setEdit({ title: s.title, text: s.raw_text ?? '', valid_until: s.valid_until ?? '' })}>Düzenle</button>}
        {can('knowledge.write') && s.status === 'failed' && <button className="btn" onClick={async () => { await api(`/api/ws/knowledge/${id}/reprocess`, { method: 'POST' }); reload(); }}>Yeniden işle</button>}
        {can('knowledge.write') && <button className="btn danger" onClick={del}>Sil</button>}
      </PageHead>
      {s.error && <div className="alert err" style={{ marginBottom: 14 }}>{s.error}</div>}
      {edit ? (
        <div className="card stack">
          <Field label="Başlık"><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Geçerlilik bitişi"><input type="date" value={edit.valid_until} onChange={(e) => setEdit({ ...edit, valid_until: e.target.value })} /></Field>
          {s.file_name ? <p className="faint">Dosya kaynaklarının metni düzenlenemez; güncel dosyayı yeni kaynak olarak yükleyip bunu silin.</p> : <Field label="İçerik"><textarea rows={14} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></Field>}
          <div className="row"><button className="btn primary" onClick={save}>Yeni sürüm olarak kaydet</button><button className="btn" onClick={() => setEdit(null)}>Vazgeç</button></div>
        </div>
      ) : (
        <div className="card">
          <div className="row between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0 }}>İndekslenen bölümler ({s.chunks.length})</h2>
            {can('content.approve') && s.chunks.some((c: any) => /KANCA\s*A\s*:/i.test(c.content) && !s.sent?.[String(c.id)]) && (
              <button className="btn primary" onClick={() => toStudio(s.chunks.filter((c: any) => /KANCA\s*A\s*:/i.test(c.content) && !s.sent?.[String(c.id)]).map((c: any) => String(c.id)))}>📤 Tüm senaryoları içerik stüdyosuna gönder</button>
            )}
          </div>
          {s.chunks.length === 0 ? <p className="muted">{['queued', 'processing'].includes(s.status) ? 'İşleniyor…' : 'Bölüm yok.'}</p> : (
            <div className="stack">
              {s.chunks.map((c: any) => (
                <div key={c.id} id={`chunk-${c.id}`} className={`source-card ${String(c.id) === hlChunk ? 'hl' : ''}`}>
                  <div className="faint" style={{ marginBottom: 4 }}>#{c.idx + 1} · {c.section} · v{c.source_version}</div>
                  <div className="pre">{c.content}</div>
                  {/KANCA\s*A\s*:/i.test(c.content) && can('content.approve') && (
                    <div className="row" style={{ marginTop: 8, gap: 8 }}>
                      {s.sent?.[String(c.id)] ? (
                        <a className="btn sm" href={`#/icerik/${s.sent[String(c.id)].id}`}>✓ Stüdyoda · {s.sent[String(c.id)].scheduled_at ? fmtDate(s.sent[String(c.id)].scheduled_at) : 'taslak'} → aç</a>
                      ) : (
                        <button className="btn sm primary" onClick={() => toStudio([String(c.id)])}>📤 İçerik stüdyosuna gönder</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ================= Ekip =================
export function Team() {
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/members');
  const { can, me } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ email: '', role: 'editor' });
  const roles: Record<string, string> = { owner: 'Sahip', admin: 'Yönetici', editor: 'Editör', agent: 'Müşteri temsilcisi', viewer: 'Görüntüleyici' };
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try { await api('/api/ws/members', { body: f }); toast('Ekip üyesi eklendi'); setF({ ...f, email: '' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function remove(id: string) {
    if (!confirm('Bu kişinin bu markaya erişimi kaldırılsın mı?')) return;
    try { await api(`/api/ws/members/${id}`, { method: 'DELETE' }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  return (
    <>
      <PageHead title="Ekip ve yetkiler" desc="Her marka için ayrı ekip. Yetkiler sunucuda uygulanır." />
      {can('members.manage') && (
        <form className="card row" onSubmit={add} style={{ alignItems: 'end', marginBottom: 14 }}>
          <div style={{ flex: 2, minWidth: 200 }}><Field label="E-posta" hint="Kişinin önce hesap oluşturmuş olması gerekir"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
          <div style={{ flex: 1, minWidth: 160 }}><Field label="Rol"><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(roles).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
          <button className="btn primary" type="submit">Ekle</button>
        </form>
      )}
      <div className="card">
        {loading && !data ? <Loading /> : error ? <ErrorBox error={error} retry={reload} /> : (
          <table className="t responsive">
            <thead><tr><th>Kişi</th><th>Rol</th><th>Eklendi</th><th /></tr></thead>
            <tbody>{data!.map((m) => (
              <tr key={m.id}><td>{m.name}<div className="faint">{m.email}</div></td><td><span className="badge">{roles[m.role]}</span></td><td className="faint">{fmtDate(m.created_at)}</td>
                <td>{can('members.manage') && m.id !== me.user.id && <button className="btn sm danger" onClick={() => remove(m.id)}>Kaldır</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Rol yetkileri</h2>
        <table className="t"><thead><tr><th>Yetki</th>{Object.values(roles).map((r) => <th key={r}>{r}</th>)}</tr></thead>
          <tbody>
            {[
              ['Bilgi ekleme/düzenleme', ['owner', 'admin', 'editor']],
              ['Doğrulanmış fiyat/şart girme', ['owner', 'admin']],
              ['Görev verme', ['owner', 'admin', 'editor', 'agent']],
              ['İçerik düzenleme', ['owner', 'admin', 'editor']],
              ['İçerik onaylama', ['owner', 'admin']],
              ['Ekip yönetimi', ['owner', 'admin']],
              ['Kullanım ve maliyet', ['owner', 'admin']],
            ].map(([l, r]: any) => <tr key={l}><td>{l}</td>{Object.keys(roles).map((k) => <td key={k}>{r.includes(k) ? '✓' : '—'}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ================= Kullanım =================
export function Usage() {
  const { data, error, loading, reload } = useApi<any>('/api/ws/usage');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const tok = data.month.input_tokens + data.month.output_tokens;
  const pct = Math.min(100, (tok / data.limits.monthly_token_limit) * 100);
  return (
    <>
      <PageHead title="Kullanım ve maliyet" desc="Gerçek sağlayıcı tüketimine dayanır. Bu ay (saat dilimi: çalışma alanı)." />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card stat"><div className="n">{fmtNum(tok)}</div><div className="l">Token / {fmtNum(data.limits.monthly_token_limit)} sınır</div>
          <div style={{ height: 6, background: 'var(--surface-2)', borderRadius: 6, marginTop: 8 }}><div style={{ width: `${pct}%`, height: '100%', background: pct > 85 ? 'var(--warn)' : 'var(--accent)', borderRadius: 6 }} /></div></div>
        <div className="card stat"><div className="n">{fmtUsd(data.month.cost_usd)}</div><div className="l">Maliyet / {fmtUsd(data.limits.monthly_cost_limit_usd)} tavan</div></div>
        <div className="card stat"><div className="n">{data.month.calls}</div><div className="l">Model çağrısı{data.month.mock_calls ? ` (${data.month.mock_calls} TEST)` : ''}</div></div>
        <div className="card stat"><div className="n">{data.limits.max_concurrent_tasks}</div><div className="l">Eşzamanlı görev sınırı</div></div>
      </div>
      <div className="card">
        <p className="faint" style={{ marginBottom: 10 }}>Fiyat varsayımı: girdi ${data.pricing.inputPerM} / 1M token, çıktı ${data.pricing.outputPerM} / 1M token. {data.pricing.note}</p>
        {data.recent.length === 0 ? <Empty title="Henüz kullanım yok" /> : (
          <table className="t responsive"><thead><tr><th>Zaman</th><th>Sağlayıcı</th><th>Girdi</th><th>Çıktı</th><th>Maliyet</th><th /></tr></thead>
            <tbody>{data.recent.map((r: any, i: number) => (
              <tr key={i}><td className="faint">{fmtDate(r.created_at)}</td><td>{r.provider} · {r.model} {r.is_mock && <span className="badge warn">TEST</span>}</td><td>{fmtNum(r.input_tokens)}</td><td>{fmtNum(r.output_tokens)}</td><td>{fmtUsd(r.cost_usd)}</td><td>{r.task_id && <a href={`#/gorevler/${r.task_id}`}>Görev</a>}</td></tr>
            ))}</tbody></table>
        )}
      </div>
    </>
  );
}

// ================= Ayarlar =================
export function Settings() {
  const { can, me, refresh, ai } = useApp();
  const toast = useToast();
  const { data: ws, reload } = useApi<any>('/api/ws');
  const [f, setF] = useState<any>(null);
  const [tz, setTz] = useState(me.user.timezone);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('rgn-theme') ?? 'system'; } catch { return 'system'; } });
  useEffect(() => { if (ws) setF({ name: ws.name, industry: ws.industry ?? '', brand_description: ws.brand_description ?? '', tone_of_voice: ws.tone_of_voice ?? '', target_audience: ws.target_audience ?? '', timezone: ws.timezone }); }, [ws]);
  const dirty = !!f && !!ws && JSON.stringify(f) !== JSON.stringify({ name: ws.name, industry: ws.industry ?? '', brand_description: ws.brand_description ?? '', tone_of_voice: ws.tone_of_voice ?? '', target_audience: ws.target_audience ?? '', timezone: ws.timezone });
  useUnsavedWarning(dirty);
  const applyTheme = (t: string) => {
    setTheme(t);
    try { t === 'system' ? localStorage.removeItem('rgn-theme') : localStorage.setItem('rgn-theme', t); } catch {}
    if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  };
  async function saveBrand() {
    try { await api('/api/ws', { method: 'PATCH', body: { ...f, industry: f.industry || null } }); toast('Marka ayarları kaydedildi'); reload(); refresh(); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function saveProfile() {
    try { await api('/api/auth/me', { method: 'PATCH', body: { timezone: tz } }); toast('Profil kaydedildi'); refresh(); } catch (e: any) { toast(e.message, 'err'); }
  }
  const zones = ['Europe/Istanbul', 'Europe/Berlin', 'Europe/London', 'UTC', 'America/New_York'];
  return (
    <>
      <PageHead title="Ayarlar" />
      <div className="grid g2">
        <div className="card stack">
          <h2>Marka</h2>
          {!f ? <Loading /> : (
            <>
              <Field label="Marka adı"><input value={f.name} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Sektör"><input value={f.industry} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, industry: e.target.value })} /></Field>
              <Field label="Marka açıklaması"><textarea value={f.brand_description} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, brand_description: e.target.value })} /></Field>
              <Field label="İletişim dili"><input value={f.tone_of_voice} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, tone_of_voice: e.target.value })} /></Field>
              <Field label="Hedef kitle"><input value={f.target_audience} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, target_audience: e.target.value })} /></Field>
              <Field label="Marka saat dilimi"><select value={f.timezone} disabled={!can('workspace.update')} onChange={(e) => setF({ ...f, timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
              {can('workspace.update') && <div className="row"><button className="btn primary" disabled={!dirty} onClick={saveBrand}>Kaydet</button>{dirty && <span className="faint">Kaydedilmemiş değişiklik</span>}</div>}
            </>
          )}
        </div>
        <div className="stack">
          <div className="card stack">
            <h2>Profil ve görünüm</h2>
            <Field label="Saat diliminiz" hint="Tarihler size bu saat diliminde gösterilir"><select value={tz} onChange={(e) => setTz(e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
            <div className="row"><button className="btn" onClick={saveProfile}>Profili kaydet</button></div>
            <Field label="Tema"><select value={theme} onChange={(e) => applyTheme(e.target.value)}><option value="system">Sistem</option><option value="light">Açık</option><option value="dark">Koyu</option></select></Field>
          </div>
          <div className="card stack">
            <h2>Yapay zekâ bağlantısı</h2>
            {ai?.configured ? (
              <div className={`alert ${ai.mock ? 'warn' : 'ok'}`}>{ai.mock ? 'TEST sağlayıcı etkin — gerçek çıktı üretilmez.' : `Bağlı: ${ai.provider} · ${ai.model}`}</div>
            ) : (
              <div className="alert err">Bağlı değil. Sunucu yöneticisi .env dosyasına ANTHROPIC_API_KEY (veya OPENAI_API_KEY) ekleyip uygulamayı yeniden başlatmalı. Anahtarı buraya veya sohbete yazmayın.</div>
            )}
          </div>
          {can('workspace.update') && (
            <div className="card stack">
              <h2>Veri</h2>
              <p className="muted">Bu markanın tüm verisini JSON olarak indirin.</p>
              <div className="row"><a className="btn" href="/api/ws/export">Dışa aktar</a><a className="btn ghost" href="#/kurulum">Kurulum sihirbazını aç</a></div>
              {me.role === 'owner' && <button className="btn danger" onClick={async () => {
                const n = prompt(`Bu markayı ve TÜM verisini kalıcı olarak silmek için marka adını yazın: ${ws?.name}`);
                if (!n) return;
                try { await api('/api/ws', { method: 'DELETE', body: { confirm_name: n } }); toast('Marka silindi'); await refresh(); go('/'); } catch (e: any) { toast(e.message, 'err'); }
              }}>Markayı ve verisini sil</button>}
            </div>
          )}
          <div className="card stack">
            <h2>Hesap</h2>
            <p className="muted">Hesabınızı silerseniz yalnızca sizin bulunduğunuz markalar da silinir. Başkalarıyla paylaştığınız markalarda önce sahipliği devredin.</p>
            <div><button className="btn danger" onClick={async () => {
              const pw = prompt('Hesabınızı kalıcı olarak silmek için şifrenizi girin');
              if (!pw) return;
              try { await api('/api/auth/me', { method: 'DELETE', body: { password: pw } }); window.location.reload(); } catch (e: any) { toast(e.message, 'err'); }
            }}>Hesabımı sil</button></div>
          </div>
        </div>
      </div>
    </>
  );
}

// ================= Yönetim paneli =================
export function Admin() {
  const { data, error, loading, reload } = useApi<any>('/api/admin/overview');
  const toast = useToast();
  const [name, setName] = useState('');
  useEffect(() => { if (data) setName(data.productName); }, [data?.productName]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  async function saveName() {
    try { await api('/api/admin/settings', { method: 'PUT', body: { productName: name } }); toast('Ürün adı güncellendi — sayfayı yenileyin'); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function setLimit(id: string, cur: number) {
    const v = prompt('Aylık token sınırı', String(cur));
    if (!v) return;
    try { await api(`/api/admin/workspaces/${id}/limits`, { method: 'PATCH', body: { monthly_token_limit: Number(v) } }); reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  const t = data.totals;
  return (
    <>
      <PageHead title="Yönetim paneli" desc="Platform geneli. Bu sayfayı her açışınız denetim kaydına yazılır; çalışma alanlarının içerik ve belge metinleri burada gösterilmez." />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card stat"><div className="n">{t.users}</div><div className="l">Kullanıcı</div></div>
        <div className="card stat"><div className="n">{t.workspaces}</div><div className="l">Çalışma alanı</div></div>
        <div className="card stat"><div className="n">{t.pending_jobs}</div><div className="l">Bekleyen iş</div></div>
        <div className="card stat"><div className="n" style={{ color: t.failed_jobs ? 'var(--err)' : undefined }}>{t.failed_jobs}</div><div className="l">Başarısız iş</div></div>
      </div>
      <div className="grid g2">
        <div className="card stack">
          <h2>Ürün adı</h2>
          <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 260 }} aria-label="Ürün adı" /><button className="btn primary" onClick={saveName}>Kaydet</button></div>
          <h2 style={{ marginTop: 10 }}>Sistem</h2>
          <div className={`alert ${data.ai.configured ? (data.ai.mock ? 'warn' : 'ok') : 'err'}`}>Yapay zekâ: {data.ai.configured ? `${data.ai.provider} · ${data.ai.model}` : 'bağlı değil'}</div>
          <div className="alert warn">E-posta sağlayıcısı bağlı değil; şifre sıfırlama e-postaları aşağıdaki kuyrukta bekler.</div>
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 8 }}>E-posta kuyruğu</h2>
          {data.outbox.length === 0 ? <p className="muted">Boş</p> : <table className="t"><tbody>{data.outbox.map((o: any) => <tr key={o.id}><td>{o.to_email}</td><td>{o.subject}</td><td><span className="badge warn">{o.status}</span></td><td className="faint">{fmtDate(o.created_at)}</td></tr>)}</tbody></table>}
        </div>
      </div>
      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Çalışma alanları ve kotalar</h2>
        <table className="t responsive"><thead><tr><th>Marka</th><th>Kuruluş</th><th>Üye</th><th>Bu ay token</th><th>Bu ay maliyet</th><th>Sınır</th></tr></thead>
          <tbody>{data.workspaces.map((w: any) => (
            <tr key={w.id}><td>{w.name} {w.is_test_data && <span className="badge warn">TEST</span>}</td><td className="muted">{w.org}</td><td>{w.members}</td><td>{fmtNum(w.month_tokens)}</td><td>{fmtUsd(w.month_cost)}</td><td><button className="btn sm" onClick={() => setLimit(w.id, w.monthly_token_limit)}>{fmtNum(w.monthly_token_limit)}</button></td></tr>
          ))}</tbody></table>
      </div>
      <LegalEditor />
      <DemoRequests />
      <div className="card">
        <h2 style={{ marginBottom: 8 }}>Başarısız arka plan işleri</h2>
        {data.failedJobs.length === 0 ? <p className="muted">Yok</p> : <table className="t"><tbody>{data.failedJobs.map((j: any) => <tr key={j.id}><td className="mono">{j.type}</td><td>{j.last_error}</td><td>{j.attempts} deneme</td><td className="faint">{fmtDate(j.updated_at)}</td></tr>)}</tbody></table>}
      </div>
    </>
  );
}

export function NotFound() {
  return <div className="card"><Empty title="Sayfa bulunamadı" action={<a className="btn" href="#/">Genel bakışa dön</a>} /></div>;
}


function ChannelHealth() {
  const { data } = useApi<any[]>('/api/ws/connections');
  if (!data) return <Loading rows={2} />;
  const bad = data.filter((c) => ['expired', 'missing_permission', 'pending_review'].includes(c.status));
  const ok = data.filter((c) => c.status === 'connected');
  return (
    <>
      {bad.map((c) => <a key={c.key} href="#/entegrasyonlar" className="alert err" style={{ textDecoration: 'none' }}>{c.name}: {c.status === 'expired' ? 'bağlantı süresi doldu, yeniden bağlayın' : 'izin/onay bekliyor'}</a>)}
      {ok.length ? <p className="muted">Bağlı: {ok.map((c) => c.name).join(', ')}</p> : <a href="#/entegrasyonlar" className="alert info" style={{ textDecoration: 'none' }}>Bağlı kanal yok. Web formunu bağlayarak başlayın; Instagram/WhatsApp kurulumu birlikte yapılacak.</a>}
    </>
  );
}

function SalesContribution() {
  const { data: r } = useApi<any>('/api/ws/reports?days=30');
  if (!r) return <Loading rows={2} />;
  const money = (v: number | null) => (v == null ? '—' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(v));
  return (
    <div className="stack">
      <p>Son 30 gün: kazanılan {r.revenue.crm_won.deals} fırsat · {money(r.revenue.crm_won.total)} (CRM'de doğrulanan)</p>
      {r.leads_by_source.length > 0 && <p className="faint">Talep kaynakları: {r.leads_by_source.map((l: any) => `${l.source} ${l.n}`).join(' · ')}</p>}
      <p className="faint">ROAS: {r.roas.value ?? r.roas.reason}</p>
      <a href="#/raporlar">Raporlar →</a>
    </div>
  );
}


function LegalEditor() {
  const toast = useToast();
  const { data } = useApi<any>('/api/public/legal');
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (data) setF(data); }, [data]);
  if (!f) return null;
  return (
    <div className="card stack">
      <h2>Hukuki metinler (tanıtım sitesinde yayınlanır)</h2>
      <p className="faint">Doğrulanmamış uyumluluk veya sertifika iddiası eklemeyin. Yayından önce hukuk danışmanınızla gözden geçirin.</p>
      <Field label="Gizlilik politikası"><textarea rows={6} value={f.privacy} onChange={(e) => setF({ ...f, privacy: e.target.value })} /></Field>
      <Field label="Kullanım koşulları"><textarea rows={6} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
      <div className="row"><button className="btn primary" onClick={async () => { try { await api('/api/admin/legal', { method: 'PUT', body: f }); toast('Kaydedildi'); } catch (e: any) { toast(e.message, 'err'); } }}>Kaydet</button></div>
    </div>
  );
}

function DemoRequests() {
  const { data } = useApi<any[]>('/api/admin/demo-requests');
  return (
    <div className="card">
      <h2 style={{ marginBottom: 8 }}>Demo talepleri</h2>
      {!data?.length ? <p className="muted">Yok</p> : <table className="t responsive"><tbody>{data.map((d) => <tr key={d.id}><td>{d.name}<div className="faint">{d.company}</div></td><td>{d.email}<div className="faint">{d.phone}</div></td><td className="faint">{d.message}</td><td className="faint">{fmtDate(d.created_at)}</td></tr>)}</tbody></table>}
    </div>
  );
}

/** Facebook / YouTube Shorts / TikTok çapraz paylaşım durumu */
const PLAT: Record<string, string> = { facebook: 'Facebook', youtube: 'YouTube Shorts', tiktok: 'TikTok' };
const PST: Record<string, [string, string]> = { queued: ['Sırada', 'info'], processing: ['Gönderiliyor', 'warn'], published: ['Paylaşıldı', 'ok'], failed: ['Başarısız', 'err'], awaiting_user: ['Taslak · uygulamadan paylaşmanı bekliyor', 'warn'] };
function CrossPosts({ id }: { id: string }) {
  const { data } = useApi<any[]>(`/api/ws/content/${id}/cross-posts`, [id]);
  if (!data || !data.length) return null;
  return (
    <div className="card" style={{ background: 'var(--surface-2)' }}>
      <h3>Diğer platformlar</h3>
      <div className="stack" style={{ marginTop: 8 }}>
        {data.map((x) => (
          <div key={x.platform} className="row between">
            <span>{PLAT[x.platform] ?? x.platform}</span>
            <span className={`badge ${PST[x.status]?.[1] ?? ''}`}>{PST[x.status]?.[0] ?? x.status}</span>
            {x.error && <span className="faint" style={{ flexBasis: '100%' }}>{x.error}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Paylaşımda her platforma giden SEO/GEO metinleri (yapay zekâ, paylaşım anında otomatik de üretir)
function PlatformSeoBox({ id }: { id: string }) {
  const { data, reload } = useApi<any>(`/api/ws/content/${id}/platform-seo`, [id]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const toast = useToast();
  const p = data?.platforms;
  const rows: [string, string][] = p ? [
    ['Instagram', p.instagram], ['Facebook', p.facebook], ['TikTok', p.tiktok],
    ['YouTube', p.youtube ? `${p.youtube.title}\n\n${p.youtube.description}\n\nEtiketler: ${(p.youtube.tags ?? []).join(', ')}` : ''],
    ['Threads', p.threads], ['Pinterest', p.pinterest ? `${p.pinterest.title}\n\n${p.pinterest.description}\n\nAlt metin: ${p.pinterest.alt}` : ''], ['X', p.x],
  ].filter((r) => r[1]) as [string, string][] : [];
  async function gen() {
    setBusy(true);
    try { await api(`/api/ws/content/${id}/platform-seo`, { method: 'POST', body: { force: !!p } }); await reload(); toast('Platform metinleri yazıldı'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <h2>Platform SEO / GEO metinleri</h2>
        <button className="btn sm" disabled={busy} onClick={gen}>{busy ? 'Yazılıyor…' : p ? 'Yeniden yaz' : 'Şimdi yaz'}</button>
      </div>
      <p className="faint" style={{ marginBottom: 8 }}>Paylaşımda her platforma kendi arama diline göre yazılmış açıklama gider. Açıklamayı değiştirirseniz paylaşım anında yeniden yazılır.</p>
      {!p ? <p className="muted">Henüz yazılmadı; paylaşım anında otomatik yazılır.</p> : (
        <div className="stack">
          {p.keywords?.length > 0 && <div className="faint">Hedef aramalar: {p.keywords.join(' · ')}</div>}
          {rows.map(([k, v]) => (
            <div key={k} className="source-card">
              <button className="btn ghost sm" style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => setOpen(open === k ? null : k)}>
                <b>{k}</b><span className="faint">{v.length} karakter</span>
              </button>
              {open === k && <div style={{ whiteSpace: 'pre-wrap', marginTop: 8, fontSize: 13 }}>{v}</div>}
              {open === k && <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => { navigator.clipboard?.writeText(v); toast('Kopyalandı'); }}>Kopyala</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
