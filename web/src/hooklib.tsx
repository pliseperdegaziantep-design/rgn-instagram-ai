// Kanca Kütüphanesi (15.12.2026): içerik önerilerinin beslendiği, markaya özel kanca kalıpları.
// Türe göre listelenir; her kanca düzenlenebilir, kapatılabilir, silinebilir, yenisi eklenebilir. Puan 5×20 kanca puanıdır.
import React, { useState } from 'react';
import { api, useApi, useToast } from './lib';
import { useApp } from './main';
import { Loading, ErrorBox } from './ui';

type Hook = { id: string; type: string; template: string; example: string | null; rules: string | null; score_criteria: string | null; tags: string[]; score: number | null; is_active: boolean; uses: number };
const TAG_LABEL: Record<string, string> = { cam_balkon: 'Cam balkon', delmesiz: 'Delmesiz', olcu: 'Ölçü', kargo_avrupa: 'Kargo / Avrupa', atolye: 'Atölye', gaziantep: 'Gaziantep', montaj: 'Montaj', kumas: 'Kumaş', gunes_isi: 'Güneş / ısı' };

export function ScoreDot({ v, pass = 60 }: { v: number | null | undefined; pass?: number }) {
  if (v == null) return <span className="hk-score">–</span>;
  return <span className={`hk-score ${v >= pass ? 'ok' : 'low'}`} title="Kanca puanı (netlik, duygu, kırılma, önem, vaat × 20)">{v}</span>;
}

function HookForm({ init, types, tags, onSave, onCancel }: { init?: Partial<Hook>; types: any[]; tags: string[]; onSave: (b: any) => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState<any>({ type: init?.type ?? types[0]?.key, template: init?.template ?? '', example: init?.example ?? '', rules: init?.rules ?? '', tags: init?.tags ?? [] });
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function check() {
    const text = (f.example || f.template).trim();
    if (!text) return;
    try { setPreview(await api('/api/ws/hooks/score', { method: 'POST', body: { text } })); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function save() {
    setBusy(true);
    try { await onSave({ ...f, example: f.example || null, rules: f.rules || null }); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  }
  const toggle = (t: string) => setF({ ...f, tags: f.tags.includes(t) ? f.tags.filter((x: string) => x !== t) : [...f.tags, t] });
  return (
    <div className="hk-form">
      <div className="hk-form-row">
        <label>Tür<select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
        <label className="grow">Kalıp<input className="input" value={f.template} placeholder="ör. {konu} hakkında kimsenin söylemediği tek detay" onChange={(e) => setF({ ...f, template: e.target.value })} /></label>
      </div>
      <label>Plise örneği<input className="input" value={f.example} placeholder="ör. Plise perdede kimsenin söylemediği tek detay" onChange={(e) => setF({ ...f, example: e.target.value })} onBlur={check} /></label>
      <label>Kurallar<textarea className="input" rows={2} value={f.rules} placeholder="İlk kare, ekran yazısı, bu kancada dikkat edilecekler" onChange={(e) => setF({ ...f, rules: e.target.value })} /></label>
      <div className="hk-tags">{tags.map((t) => <button type="button" key={t} className={`hk-tag ${f.tags.includes(t) ? 'on' : ''}`} onClick={() => toggle(t)}>{TAG_LABEL[t] ?? t}</button>)}</div>
      {preview && (
        <div className={`hk-preview ${preview.pass ? 'ok' : 'low'}`}>
          Puan <b>{preview.total}</b>/100 · netlik {preview.parts.netlik} · duygu {preview.parts.duygu} · kırılma {preview.parts.kirilma} · önem {preview.parts.onem} · vaat {preview.parts.vaat}
          {preview.flags?.length ? <> · <b>Kural dışı:</b> {preview.flags.join(', ')}</> : !preview.pass ? ' · 60 altı: yeniden yazmanız önerilir' : ''}
        </div>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn primary sm" disabled={busy || f.template.trim().length < 3} onClick={save}>Kaydet</button>
        <button className="btn ghost sm" onClick={check}>Puanla</button>
        <button className="btn ghost sm" onClick={onCancel}>Vazgeç</button>
      </div>
    </div>
  );
}

export function HookLibrary() {
  const { can } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/api/ws/hooks', []);
  const [edit, setEdit] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<string>('hepsi');
  if (loading && !data) return <Loading rows={3} />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const types: any[] = data?.types ?? [];
  const items: Hook[] = data?.items ?? [];
  const shown = type === 'hepsi' ? types : types.filter((t) => t.key === type);
  const w = can('content.write');

  async function create(b: any) { await api('/api/ws/hooks', { method: 'POST', body: b }); toast('Kanca eklendi'); setAdding(false); await reload(); }
  async function update(id: string, b: any) { await api(`/api/ws/hooks/${id}`, { method: 'PATCH', body: b }); toast('Kaydedildi'); setEdit(null); await reload(); }
  async function remove(h: Hook) {
    if (!confirm('Bu kanca kütüphaneden silinsin mi?')) return;
    try { await api(`/api/ws/hooks/${h.id}`, { method: 'DELETE' }); await reload(); } catch (e: any) { toast(e.message, 'err'); }
  }
  async function seed() {
    try { const r = await api('/api/ws/hooks/seed', { method: 'POST', body: {} }); toast(`${r.added} hazır kanca eklendi`); await reload(); } catch (e: any) { toast(e.message, 'err'); }
  }

  return (
    <div className="hk">
      <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="hk-chips">
          <button className={`hk-chip ${type === 'hepsi' ? 'on' : ''}`} onClick={() => setType('hepsi')}>Tümü ({items.length})</button>
          {types.map((t) => <button key={t.key} className={`hk-chip ${type === t.key ? 'on' : ''}`} onClick={() => setType(t.key)}>{t.label} ({items.filter((h) => h.type === t.key).length})</button>)}
        </div>
        {w && (
          <div className="row" style={{ gap: 6 }}>
            {!items.length && <button className="btn sm" onClick={seed}>Hazır plise setini yükle</button>}
            <button className="btn primary sm" onClick={() => setAdding(!adding)}>{adding ? 'Vazgeç' : '＋ Kanca ekle'}</button>
          </div>
        )}
      </div>
      <p className="faint" style={{ margin: '6px 0 0' }}>Her öneriye buradan farklı türde 3 kanca seçilir ve 5 ölçütte (netlik, duygu, kırılma, önem, vaat) 20'şer puanla değerlendirilir; 60 altı kanca yeniden yazılır. Videoda fiyat yok, ön ödeme yok, kancalı montaj yalnız cam balkon.</p>
      {adding && <HookForm types={types} tags={data?.tags ?? []} onSave={create} onCancel={() => setAdding(false)} />}
      {!items.length && !adding ? <div className="st-empty">Kütüphane boş. Hazır plise setini yükleyin ya da kendi kancanızı ekleyin.</div> : null}
      {shown.map((t) => {
        const xs = items.filter((h) => h.type === t.key);
        if (!xs.length) return null;
        return (
          <div key={t.key} className="hk-group">
            <div className="hk-ghead"><b>{t.label}</b><span className="faint">{t.criteria}</span></div>
            {xs.map((h) => edit === h.id ? (
              <HookForm key={h.id} init={h} types={types} tags={data?.tags ?? []} onSave={(b) => update(h.id, b)} onCancel={() => setEdit(null)} />
            ) : (
              <div key={h.id} className={`hk-item ${h.is_active ? '' : 'off'}`}>
                <ScoreDot v={h.score} pass={data?.pass} />
                <div className="hk-body">
                  <div className="hk-ex">{h.example || h.template}</div>
                  {h.example && h.template !== h.example && <div className="faint hk-tpl">Kalıp: {h.template}</div>}
                  {h.rules && <div className="faint hk-rules">{h.rules}</div>}
                  <div className="hk-tags">{(h.tags ?? []).map((g) => <span key={g} className="hk-tag on">{TAG_LABEL[g] ?? g}</span>)}{h.uses ? <span className="faint" style={{ fontSize: 12 }}>· {h.uses} öneride kullanıldı</span> : null}</div>
                </div>
                {w && (
                  <div className="hk-actions">
                    <button className="btn ghost sm" onClick={() => update(h.id, { is_active: !h.is_active }).catch((e) => toast(e.message, 'err'))}>{h.is_active ? 'Kapat' : 'Aç'}</button>
                    <button className="btn ghost sm" onClick={() => setEdit(h.id)}>Düzenle</button>
                    <button className="btn ghost sm" onClick={() => remove(h)}>Sil</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
