import { useApi, go } from './lib';
import { PageHead, ErrorBox, Loading } from './ui';

const G: Record<string, [string, string]> = { yesil: ['🟢 Tuttu', 'ok'], sari: ['🟡 Orta', 'wait'], kirmizi: ['🔴 Tutmadı', 'bad'], veri_yok: ['veri yok', ''] };
const d = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });
const n = (v: any) => (v == null ? '–' : new Intl.NumberFormat('tr-TR').format(v));
const MODE: Record<string, [string, string]> = { otomatik: ['otomatik', 'ok'], manuel: ['sen paylaşıyorsun', 'wait'], instagram: ['Instagram üzerinden', 'ok'], taslak: ['taslak · elle onay', 'wait'], kapali: ['çalışmıyor', 'bad'] };

export function Karne() {
  const { data, error, loading, reload } = useApi<any>('/api/ws/karne');
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (loading && !data) return <Loading rows={6} />;
  const h = data.hooks, s = data.health;
  const bad = s.connections.filter((c: any) => !c.ok);
  return (
    <div className="stack pv">
      <PageHead title="Karne" desc="Videoların açılışı tuttu mu, sistemin hangi parçası gerçekten çalışıyor: ikisi tek sayfada." />

      {data.last && (
        <div className="pv-item" style={{ borderLeftColor: data.last.grade === 'kirmizi' ? '#ff6b6b' : data.last.grade === 'sari' ? '#f5b800' : '#3fd08a' }}>
          <div className="pv-body">
            <b>{data.last.grade === 'kirmizi' ? 'Son videonun açılışı tutmadı' : data.last.grade === 'sari' ? 'Son videonun açılışı orta' : 'Son videonun açılışı tuttu'} · geçme %{data.last.skip}</b>
            <div className="faint" style={{ fontSize: 13 }}>{data.last.grade === 'yesil' ? 'Bu açılışın farklı camlarla yeni çekimlerini yap.' : 'Sıradaki videoyu paylaşmadan önce ilk kareyi ürün hareketiyle (takma, ölçme, çekip bırakma) başlat; konuşma arkadan gelsin.'}</div>
          </div>
        </div>
      )}

      <h3 style={{ margin: 0 }}>Bu haftanın çekim listesi</h3>
      <div className="faint" style={{ fontSize: 13 }}>Sabit fikir listesi (veriden seçilmedi): en çok izlenen iki videonun elle incelenmesine dayanır. Her video ilk karede ürün hareketiyle başlar, numaralı 3 adım, 15–20 saniye.</div>
      {data.shoot.variations.map((v: any, i: number) => (
        <div key={v.title} className="pv-item"><div className="pv-body"><b>{i + 1}. {v.title}</b><div className="faint" style={{ fontSize: 13 }}>{v.how}</div></div></div>
      ))}
      {data.shoot.missing.length > 0 && (
        <div className="card" style={{ fontSize: 13 }}>
          <b>Takvimde videosu eksik olanlar</b>
          {data.shoot.missing.map((m: any) => <div key={m.id} style={{ marginTop: 4 }}><a href={`#/icerik/${m.id}`}>{d(m.scheduled_at)} · {m.title}</a></div>)}
        </div>
      )}

      <h3 style={{ margin: 0 }}>Açılış karnesi</h3>
      {h.since && <div className="faint" style={{ fontSize: 13 }}>Yalnızca {d(h.since)} tarihinden sonraki videolar sayılıyor (temiz başlangıç).</div>}
      <div className="faint" style={{ fontSize: 13 }}>Not, izleyicilerin videoyu ilk saniyelerde geçme oranına göre verilir: %{h.thresholds.green_max} altı yeşil, %{h.thresholds.red_min} üstü kırmızı.</div>
      <div className="pv-stats">
        <div><b style={{ color: '#3fd08a' }}>{h.summary.yesil}</b><span>tuttu · ort. {n(h.summary.avg_views.yesil)} izlenme</span></div>
        <div><b style={{ color: '#f5b800' }}>{h.summary.sari}</b><span>orta · ort. {n(h.summary.avg_views.sari)} izlenme</span></div>
        <div><b style={{ color: '#ff6b6b' }}>{h.summary.kirmizi}</b><span>tutmadı · ort. {n(h.summary.avg_views.kirmizi)} izlenme</span></div>
      </div>
      {h.reels.filter((r: any) => r.early).map((r: any) => (
        <div key={r.id} className="card faint" style={{ fontSize: 13 }}>{d(r.posted_at)} · {r.title} — henüz 24 saat dolmadı, not verilmedi.</div>
      ))}
      {h.reels.filter((r: any) => r.grade !== 'veri_yok').slice(0, 30).map((r: any) => (
        <a key={r.id} className={`pv-item ${r.grade === 'yesil' ? 'done' : ''}`} href={r.permalink} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', borderLeftColor: r.grade === 'kirmizi' ? '#ff6b6b' : r.grade === 'sari' ? '#f5b800' : '#3fd08a' }}>
          <div className="pv-body">
            <div className="pv-top"><b className="pv-time">{d(r.posted_at)}</b><span className={`pv-chip ${G[r.grade][1]}`}>{G[r.grade][0]}</span></div>
            <div className="pv-title">{r.title}</div>
            <div className="pv-chips">
              <span className="pv-chip">geçme %{r.skip}</span>
              <span className="pv-chip">{n(r.views)} izlenme</span>
              {r.watch_s ? <span className="pv-chip">ort. {r.watch_s} sn</span> : null}
              <span className="pv-chip">{n(r.shares)} paylaşım · {n(r.saved)} kaydetme</span>
            </div>
          </div>
        </a>
      ))}

      <h3 style={{ margin: '12px 0 0' }}>Paylaşım gerçekte nasıl çalışıyor</h3>
      {s.publishing.map((p: any) => (
        <div key={p.platform} className="pv-item" style={{ borderLeftColor: p.mode === 'kapali' ? '#ff6b6b' : p.mode === 'otomatik' || p.mode === 'instagram' ? '#3fd08a' : '#f5b800' }}>
          <div className="pv-body">
            <div className="pv-top"><b>{p.platform}</b><span className={`pv-chip ${MODE[p.mode][1]}`}>{MODE[p.mode][0]}</span></div>
            <div className="faint" style={{ fontSize: 13 }}>{p.note}</div>
          </div>
        </div>
      ))}

      <h3 style={{ margin: '12px 0 0' }}>Sistem sağlığı</h3>
      <div className="pv-stats">
        <div className={bad.length ? 'warn' : ''}><b>{bad.length}</b><span>kopuk bağlantı</span></div>
        <div className={s.budget.will_exceed ? 'warn' : ''}><b>${s.budget.spent} / ${s.budget.limit}</b><span>YZ bütçesi · ay sonu tahmini ${s.budget.projected}</span></div>
        {s.stuck_jobs > 0 && <div className="warn"><b>{s.stuck_jobs}</b><span>30 dakikadır bekleyen iş</span></div>}
        <div className={s.pending_approvals > 20 ? 'warn' : ''}><b>{n(s.pending_approvals)}</b><span>onay bekleyen</span></div>
      </div>
      {bad.map((c: any) => (
        <div key={c.provider} className="pv-item" style={{ borderLeftColor: '#ff6b6b' }}>
          <div className="pv-body">
            <div className="pv-top"><b>{c.name ?? c.provider}</b><span className="pv-chip bad">{c.status === 'expired' ? 'süresi dolmuş' : c.status}</span></div>
            <div className="faint" style={{ fontSize: 13 }}>{c.error ?? 'Yeniden bağlanması gerekiyor.'}</div>
            <div className="pv-actions"><button className="btn sm" onClick={() => go('/entegrasyonlar')}>Entegrasyonlara git</button></div>
          </div>
        </div>
      ))}
      {s.failed_jobs.length ? (
        <div className="card">
          <b>Son 7 günde başarısız olan arka plan işleri</b>
          {s.failed_jobs.map((f: any) => (
            <div key={f.type} style={{ fontSize: 13, marginTop: 6 }}><b>{f.type}</b> × {f.n} <span className="faint">· {f.last_error}</span></div>
          ))}
        </div>
      ) : <div className="card faint">Son 7 günde başarısız arka plan işi yok.</div>}
      {s.social_failed.map((f: any) => (
        <div key={f.platform} className="card" style={{ fontSize: 13 }}><b>{f.platform}</b>: {f.n} paylaşım gönderilemedi <span className="faint">· {f.error}</span></div>
      ))}
    </div>
  );
}
