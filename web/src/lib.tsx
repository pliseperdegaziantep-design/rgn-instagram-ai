import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public issues?: { path: string; message: string }[]) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers: { 'x-rgn': '1', ...(opts.body ? { 'content-type': 'application/json' } : {}) },
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.', 0, 'NETWORK');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('rgn:unauth'));
    throw new ApiError(data.error ?? 'İşlem tamamlanamadı.', res.status, data.code, data.issues);
  }
  return data as T;
}

/** Veri yükleme: yükleniyor / hata / yeniden dene durumlarıyla */
export function useApi<T = any>(path: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    setError(null);
    try {
      setData(await api<T>(path));
    } catch (e: any) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [path, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

/** Görev gibi süren işleri periyodik yenile */
export function usePoll(fn: () => void, active: boolean, ms = 2000) {
  useEffect(() => {
    if (!active) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [active, fn, ms]);
}

// ---------- Toast ----------
type Toast = { id: number; text: string; kind?: 'err' };
const ToastCtx = createContext<(text: string, kind?: 'err') => void>(() => {});
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind?: 'err') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind ?? ''}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Router (hash) ----------
export function useRoute() {
  const [hash, setHash] = useState(() => window.location.hash.slice(1) || '/');
  useEffect(() => {
    const h = () => setHash(window.location.hash.slice(1) || '/');
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  const [pathname, search = ''] = hash.split('?');
  return { path: pathname, params: new URLSearchParams(search) };
}
export const go = (to: string) => {
  window.location.hash = to;
};

// ---------- Kaydedilmemiş değişiklik uyarısı ----------
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const hc = (e: HashChangeEvent) => {
      if (!window.confirm('Kaydedilmemiş değişiklikler var. Sayfadan çıkılsın mı?')) {
        e.preventDefault();
        history.replaceState(null, '', e.oldURL);
      }
    };
    window.addEventListener('beforeunload', h);
    window.addEventListener('hashchange', hc);
    return () => {
      window.removeEventListener('beforeunload', h);
      window.removeEventListener('hashchange', hc);
    };
  }, [dirty]);
}

// ---------- Biçimlendirme ----------
export function fmtDate(iso: string | null | undefined, tz = 'Europe/Istanbul', withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return new Intl.DateTimeFormat('tr-TR', { timeZone: iso.length === 10 ? undefined : tz, day: '2-digit', month: 'short', year: 'numeric', ...(withTime && iso.length > 10 ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(d);
}
export const fmtNum = (n: number) => new Intl.NumberFormat('tr-TR').format(n ?? 0);
export const fmtUsd = (n: number) => '$' + Number(n ?? 0).toFixed(n < 1 ? 4 : 2);

export function useFocusTrapEsc(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return ref;
}
