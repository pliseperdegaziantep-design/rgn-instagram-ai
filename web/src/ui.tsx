import React from 'react';
import { ApiError } from './lib';

export const STATUS_LABELS: Record<string, [string, string]> = {
  draft: ['Taslak', ''],
  review: ['İncelemede', 'warn'],
  approved: ['Onaylandı', 'ok'],
  scheduled: ['Planlandı', 'info'],
  published: ['Yayımlandı', 'ok'],
  failed: ['Başarısız', 'err'],
  queued: ['Sırada', ''],
  running: ['Çalışıyor', 'info'],
  succeeded: ['Tamamlandı', 'ok'],
  cancelled: ['İptal', ''],
  blocked: ['Engellendi', 'err'],
  processing: ['İşleniyor', 'info'],
  ready: ['Hazır', 'ok'],
  pending: ['Bekliyor', 'warn'],
};

export function Status({ s }: { s: string }) {
  const [label, kind] = STATUS_LABELS[s] ?? [s, ''];
  return (
    <span className={`badge ${kind}`}>
      {(s === 'running' || s === 'processing') && <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />}
      {label}
    </span>
  );
}

export function PageHead({ title, desc, children }: { title: string; desc?: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <div>{children}</div>
      {action}
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: ApiError | Error | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="alert err" role="alert">
      <div style={{ flex: 1 }}>{error.message}</div>
      {retry && (
        <button className="btn sm" onClick={retry}>
          Tekrar dene
        </button>
      )}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="f">
      {label}
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="err-text">{error}</span>}
    </label>
  );
}

export function fieldErrors(e: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e?.issues ?? []) out[i.path] = i.message;
  return out;
}

export function Btn({ loading, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button {...p} disabled={p.disabled || loading} aria-busy={loading}>
      {loading && <span className="spinner" />}
      {children}
    </button>
  );
}

/** Metindeki [K1] işaretlerini tıklanabilir kaynak rozetine çevirir */
export function CitedText({ text, onCite }: { text: string; onCite?: (ref: string) => void }) {
  const parts = text.split(/(\[K\d+\])/g);
  return (
    <div className="pre">
      {parts.map((p, i) =>
        /^\[K\d+\]$/.test(p) ? (
          <button key={i} className="cite" onClick={() => onCite?.(p.slice(1, -1))} aria-label={`Kaynak ${p.slice(1, -1)}`}>
            {p.slice(1, -1)}
          </button>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        ),
      )}
    </div>
  );
}
