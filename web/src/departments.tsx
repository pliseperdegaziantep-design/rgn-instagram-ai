// Departmanlar: yapay zekâ ekibinin marka işlevlerine göre düzeni ve düzenli rutinleri
import React from 'react';
import { api, useApi, useToast, fmtDate } from './lib';
import { useApp } from './main';
import { PageHead, Loading, ErrorBox } from './ui';
import { DeskVideo, DESK_CSS, DV_CSS, DeskMood } from './deskscene';

const DAYS = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
function when(c: any) {
  const h = `${String(c.hour).padStart(2, '0')}:00`;
  if (c.every === 'daily') return `Her gün ${h}`;
  if (c.every === 'weekly') return `Her ${DAYS[c.dow]} ${h}`;
  return `Her ayın ${c.dom ?? 1}. günü ${h}`;
}
const ST: Record<string, [string, string]> = { queued: ['Sırada', 'info'], running: ['Çalışıyor', 'info'], succeeded: ['Hazır', 'ok'], failed: ['Hata', 'err'], blocked: ['Durdu', 'warn'], cancelled: ['İptal', ''] };

export function Departments() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any[]>('/api/ws/departments');
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  return (
    <>
      <style>{DESK_CSS + DV_CSS}</style>
      <PageHead title="Departmanlar" desc="Yapay zekâ ekibi marka işlevlerine göre çalışır. Rutinler zamanı gelince kendiliğinden başlar; çıktılar taslak olarak İçerik stüdyosu ve Onay bekleyenler'e düşer. Yayın, gönderim ve bütçe kararı her zaman sizde." />
      <div className="grid g3">
        {data!.map((d) => (
          <div key={d.key} className="card stack">
            {(() => {
              const sts = d.routines.map((r: any) => r.state?.status);
              const mood: DeskMood = sts.some((x: string) => x === 'running' || x === 'queued') ? 'working' : sts.some((x: string) => x === 'succeeded') ? 'done' : 'idle';
              return (
                <DeskVideo k={d.key} mood={mood} />
              );
            })()}
            <div className="row between"><h3 style={{ margin: 0 }}>{d.icon} {d.name}</h3></div>
            <p className="muted" style={{ margin: 0 }}>{d.mission}</p>
            <div className="faint">Hedef göstergeler: {d.kpis.join(' · ')}</div>
            {d.routines.map((r: any) => {
              const s = r.state ?? {};
              const on = s.enabled !== false;
              const badge = s.status ? ST[s.status] : null;
              return (
                <div key={r.key} className="source-card stack" style={{ gap: 6 }}>
                  <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
                    <b style={{ fontSize: 14 }}>{r.title}</b>
                    {badge && <span className={`badge ${badge[1]}`}>{badge[0]}</span>}
                  </div>
                  <div className="faint">{r.role_name} · {when(r.cadence)}{s.last_run_at ? ` · son: ${fmtDate(s.last_run_at)}` : ' · henüz çalışmadı'}</div>
                  {s.error && <div className="faint">Hata: {s.error}</div>}
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {can('tasks.run') && <button className="btn sm" onClick={async () => { try { await api(`/api/ws/departments/routines/${r.key}/run`, { method: 'POST' }); toast('Rutin başlatıldı; taslak birkaç dakikada hazır olur'); reload(); } catch (e: any) { toast(e.message, 'err'); } }}>Şimdi çalıştır</button>}
                    {s.content_item_id && <a className="btn sm" href={`#/icerik/${s.content_item_id}`}>Son çıktıyı aç</a>}
                    {can('tasks.run') && (
                      <label className="row faint" style={{ gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
                        <input type="checkbox" checked={on} onChange={async (e) => { try { await api(`/api/ws/departments/routines/${r.key}/toggle`, { body: { enabled: e.target.checked } }); reload(); } catch (er: any) { toast(er.message, 'err'); } }} />
                        Otomatik
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
