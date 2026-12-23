export class RateLimitError extends Error {
  readonly retryAfterSec: number;
  constructor(retryAfterSec: number, message = 'HTTP 429 rate limited') {
    super(message);
    this.name = 'RateLimitError';
    this.retryAfterSec = Math.max(10, Math.min(3600, Math.round(retryAfterSec)));
  }
}

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; AppleMusicWebClone/2.0; +https://music.apple.com)';

export function parseRetryAfterSec(headerValue: string | null): number {
  if (!headerValue) return 300;
  const trimmed = headerValue.trim();
  const num = Number.parseInt(trimmed, 10);
  if (Number.isFinite(num) && String(num) === trimmed) {
    return Math.max(10, Math.min(3600, num));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    return Math.max(10, Math.min(3600, diffSec));
  }
  return 300;
}

function linkAbortSignals(timeoutMs: number, parent?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onParentAbort = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) {
      controller.abort(parent.reason);
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parent) parent.removeEventListener('abort', onParentAbort);
    },
  };
}

export interface FetchOpts {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function fetchWithTimeout(url: string, opts: FetchOpts = {}): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? 4000;
  const { signal, cleanup } = linkAbortSignals(timeoutMs, opts.signal);
  try {
    const res = await fetch(url, {
      method: opts.method ?? 'GET',
      signal,
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/json, text/plain, text/xml, */*',
        ...(opts.headers ?? {}),
      },
      body: opts.body,
    });
    if (res.status === 429) {
      const retryAfter = parseRetryAfterSec(res.headers.get('retry-after'));
      throw new RateLimitError(retryAfter);
    }
    return res;
  } finally {
    cleanup();
  }
}

export async function fetchJson<T>(url: string, opts: FetchOpts = {}): Promise<T | null> {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string | null> {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) return null;
  const text = await res.text();
  return text || null;
}

export async function fetchBuffer(url: string, opts: FetchOpts = {}): Promise<Buffer | null> {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) return null;
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

const ALLOWED_ATTRIBUTION_HOSTS = new Set([
  'lrc.red',
  'www.lrc.red',
  'unison.betterlyrics.org',
  'better-lyrics.boidu.dev',
  'spicylyrics.org',
  'github.com',
  'lrclib.net',
  'genius.com',
  'www.letras.mus.br',
]);

export function isSafeAttributionUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return undefined;
    if (!ALLOWED_ATTRIBUTION_HOSTS.has(parsed.hostname.toLowerCase())) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function validateExternalBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}
