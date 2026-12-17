import { toast } from 'sonner';
import { getStation } from './session';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** multipart body; Content-Type is set by the browser */
  form?: FormData;
  /** don't toast errors */
  silent?: boolean;
  /** skip the X-Station-Id header */
  noStation?: boolean;
  signal?: AbortSignal;
}

export function buildUrl(path: string, query?: Query) {
  const p = path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
  const qs = new URLSearchParams();
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${p}?${s}` : p;
}

let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

function redirectToLogin() {
  if (typeof window === 'undefined') return;
  if (window.location.pathname.startsWith('/login')) return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `/login?next=${next}`;
}

export function errorMessage(body: any, fallback: string): string {
  if (!body) return fallback;
  if (typeof body === 'string') return body || fallback;
  const m = body.message ?? body.error;
  if (Array.isArray(m)) return m.join(', ');
  if (typeof m === 'string' && m) return m;
  return fallback;
}

/** Toasts are de-duplicated by message so a burst of failing queries shows one toast. */
export function toastError(msg: string) {
  toast.error(msg, { id: `err:${msg}` });
}

async function raw(method: string, path: string, opts: RequestOptions = {}, retried = false): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const st = getStation();
  if (st && !opts.noStation) headers['X-Station-Id'] = st.id;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), { method, headers, body, credentials: 'include', signal: opts.signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    const msg = 'Cannot reach the server. Check that the API is running.';
    if (!opts.silent) toastError(msg);
    throw new ApiError(0, msg);
  }
  const isAuthCall = path.includes('/auth/login') || path.includes('/auth/refresh');
  if (res.status === 401 && !isAuthCall) {
    if (!retried && (await tryRefresh())) return raw(method, path, opts, true);
    redirectToLogin();
    throw new ApiError(401, 'Session expired. Please log in again.');
  }
  if (!res.ok) {
    let parsed: any = null;
    const text = await res.text().catch(() => '');
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    const msg = errorMessage(parsed, `${res.status} ${res.statusText || 'Request failed'}`);
    if (!opts.silent) toastError(msg);
    throw new ApiError(res.status, msg, parsed);
  }
  return res;
}

async function json<T>(method: string, path: string, opts?: RequestOptions): Promise<T> {
  const res = await raw(method, path, opts);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T = any>(path: string, query?: Query, opts?: RequestOptions) => json<T>('GET', path, { ...opts, query }),
  post: <T = any>(path: string, body?: unknown, opts?: RequestOptions) => json<T>('POST', path, { ...opts, body }),
  put: <T = any>(path: string, body?: unknown, opts?: RequestOptions) => json<T>('PUT', path, { ...opts, body }),
  patch: <T = any>(path: string, body?: unknown, opts?: RequestOptions) => json<T>('PATCH', path, { ...opts, body }),
  del: <T = any>(path: string, query?: Query, opts?: RequestOptions) => json<T>('DELETE', path, { ...opts, query }),
  upload: <T = any>(path: string, form: FormData, method: 'POST' | 'PUT' = 'POST', opts?: RequestOptions) =>
    json<T>(method, path, { ...opts, form }),

  /** Download a file (PDF/XLSX) as a blob and save it. */
  async download(path: string, query?: Query, fallbackName = 'download') {
    const res = await raw('GET', path, { query });
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
    const name = m ? decodeURIComponent(m[1]) : fallbackName;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
};
