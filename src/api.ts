const TOKEN_KEY = 'orbit_token';
const LAST_USER_KEY = 'orbit_last_username';

let token = '';
try {
  token = localStorage.getItem(TOKEN_KEY) ?? '';
} catch {
  token = '';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getToken(): string {
  return token;
}

export function setToken(value: string) {
  token = value;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage may be unavailable (private mode)
  }
}

export function getLastUsername(): string {
  try {
    return localStorage.getItem(LAST_USER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setLastUsername(value: string) {
  try {
    localStorage.setItem(LAST_USER_KEY, value);
  } catch {
    // ignore
  }
}

type ApiOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
};

function normalizeServerBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}`;
    }
  } catch {
    return '';
  }
  return '';
}

export function getServerBase(): string {
  try {
    const stored = localStorage.getItem('voxa.serverUrl');
    if (stored !== null) return normalizeServerBase(stored);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
    return '';
  }
  return 'https://voxa-backend.fly.dev';
}

/** Resolves server-relative /uploads/... paths against the active server base. */
export function resolveMediaUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (/^\/uploads\/[a-zA-Z0-9_-]+\.(png|jpg|webp|gif)$/.test(url)) {
    return `${getServerBase()}${url}`;
  }
  if (/^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(url)) {
    return url;
  }
  return undefined;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`;

  const url = `${getServerBase()}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      localStorage.getItem('voxa.lang') === 'en'
        ? 'Could not reach the server. Check your connection.'
        : 'Sunucuya ulaşılamadı. Bağlantını kontrol et.',
      0,
    );
  }

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event('orbit:unauthorized'));
    }
    throw new ApiError(typeof data?.error === 'string' ? data.error : 'Bir şeyler ters gitti. Lütfen tekrar dene.', response.status);
  }

  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Bir şeyler ters gitti. Lütfen tekrar dene.';
}
