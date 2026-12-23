import { TTLCache } from './cache.ts';

export type MotionProviderId = 'boidu' | 'm8tec' | 'spotify' | 'apple';

export interface MotionCandidate {
  provider: MotionProviderId;
  format: 'squareMp4' | 'squareHls' | 'verticalMp4' | 'verticalHls' | 'canvasMp4';
  url: string;
  isHls: boolean;
}

export interface MotionArtworkResult {
  ok: true;
  provider: MotionProviderId | null;
  squareMp4: string | null;
  squareHls: string | null;
  verticalMp4: string | null;
  verticalHls: string | null;
  canvasMp4: string | null;
  candidates: MotionCandidate[];
  latencyMs: number;
  cached: boolean;
}

export interface MotionArtworkQuery {
  artist: string;
  title: string;
  album: string;
  duration: number;
  albumId: string;
  order: MotionProviderId[];
  aspect: 'square' | 'vertical';
  allowVerticalInSquare: boolean;
}

const HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PROVIDER_TIMEOUT_MS = 5000;
const APPLE_TIMEOUT_MS = 8000;
const CIRCUIT_FAIL_THRESHOLD = 2;
const CIRCUIT_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes
const MAX_RETRY_AFTER_MS = 10 * 60 * 1000;

export const DEFAULT_PROVIDER_ORDER: MotionProviderId[] = ['boidu', 'm8tec', 'spotify', 'apple'];
const KNOWN_PROVIDERS = new Set<MotionProviderId>(DEFAULT_PROVIDER_ORDER);

const VERSION_TAGS = ['remix', 'live', 'karaoke', 'instrumental', 'acoustic', 'sped up', 'slowed', '8d'];
const NOISE_PAREN_RE =
  /\((?:explicit|clean|single|ep|album version|original mix|remaster(?:ed)?(?:\s+\d{4})?|feat\.?[^)]*|ft\.?[^)]*|with\s+[^)]*)\)/gi;
const BRACKET_NOISE_RE =
  /\[(?:explicit|clean|official[^\]]*|audio|video|lyric[^\]]*|visualizer|hd|4k)\]/gi;

const motionCache = new TTLCache(600);
const albumIdCache = new TTLCache(400);

interface CircuitState {
  failures: number;
  openUntil: number;
}

export class MotionCircuitBreaker {
  private readonly states = new Map<MotionProviderId, CircuitState>();

  isOpen(id: MotionProviderId, now = Date.now()): boolean {
    const st = this.states.get(id);
    if (!st) return false;
    if (now >= st.openUntil) {
      if (st.openUntil > 0) {
        st.openUntil = 0;
        st.failures = 0;
      }
      return false;
    }
    return true;
  }

  recordSuccess(id: MotionProviderId): void {
    this.states.delete(id);
  }

  recordFailure(id: MotionProviderId, status?: number, retryAfterHeader?: string | null, now = Date.now()): void {
    if (status === 429) {
      let waitMs = CIRCUIT_COOLDOWN_MS;
      if (retryAfterHeader) {
        const secs = Number(retryAfterHeader);
        if (Number.isFinite(secs) && secs > 0) {
          waitMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(5000, Math.round(secs * 1000)));
        } else {
          const dt = Date.parse(retryAfterHeader);
          if (Number.isFinite(dt) && dt > now) {
            waitMs = Math.min(MAX_RETRY_AFTER_MS, Math.max(5000, dt - now));
          }
        }
      }
      this.states.set(id, { failures: CIRCUIT_FAIL_THRESHOLD, openUntil: now + waitMs });
      return;
    }

    const prev = this.states.get(id) ?? { failures: 0, openUntil: 0 };
    const nextFailures = prev.failures + 1;
    this.states.set(id, {
      failures: nextFailures,
      openUntil: nextFailures >= CIRCUIT_FAIL_THRESHOLD ? now + CIRCUIT_COOLDOWN_MS : 0,
    });
  }

  clear(): void {
    this.states.clear();
  }
}

const breaker = new MotionCircuitBreaker();

export function parseProviderOrder(raw?: string): MotionProviderId[] {
  const parts = String(raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase() as MotionProviderId)
    .filter((id) => KNOWN_PROVIDERS.has(id));
  const unique: MotionProviderId[] = [];
  for (const id of parts) {
    if (!unique.includes(id)) unique.push(id);
  }
  return unique.length > 0 ? unique : [...DEFAULT_PROVIDER_ORDER];
}

export function normalizeMatchText(raw: string): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(NOISE_PAREN_RE, ' ')
    .replace(BRACKET_NOISE_RE, ' ')
    .replace(/\b(?:feat|ft)\.?\s+.+$/i, ' ')
    .replace(/\s*-\s*single$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractVersionFlags(raw: string): Set<string> {
  const lower = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const flags = new Set<string>();
  for (const tag of VERSION_TAGS) {
    if (lower.includes(tag)) flags.add(tag);
  }
  if (/\bdeluxe\b|\bedicion especial\b|\bspecial edition\b|\bexpanded\b/.test(lower)) {
    flags.add('deluxe');
  }
  return flags;
}

export function isAlbumMatch(
  targetArtist: string,
  targetAlbum: string,
  candidateArtist: string,
  candidateAlbum: string
): boolean {
  const normTA = normalizeMatchText(targetArtist);
  const normTAl = normalizeMatchText(targetAlbum);
  const normCA = normalizeMatchText(candidateArtist);
  const normCAl = normalizeMatchText(candidateAlbum);
  if (!normTA || !normTAl || !normCA || !normCAl) return false;

  // Guard against confusing standard albums with Deluxe/Remix/Live/Karaoke
  const targetFlags = extractVersionFlags(targetAlbum);
  const candFlags = extractVersionFlags(candidateAlbum);
  for (const flag of candFlags) {
    if (!targetFlags.has(flag)) return false;
  }

  const artistWords = normTA.split(' ').filter((w) => w.length >= 2);
  const artistMatch =
    normCA.includes(normTA) ||
    normTA.includes(normCA) ||
    (artistWords.length > 0 && artistWords.every((w) => normCA.includes(w)));
  if (!artistMatch) return false;

  return normCAl === normTAl || normCAl.startsWith(normTAl) || normTAl.startsWith(normCAl);
}

export function isAllowedMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isNumericAppleId(raw: string): boolean {
  return /^\d{6,14}$/.test(raw.trim());
}

async function resolveItunesAlbumId(artist: string, album: string, title: string): Promise<string | null> {
  const targetAlbum = album.trim() || title.trim();
  if (!artist.trim() || !targetAlbum) return null;
  const cacheKey = `aid:${normalizeMatchText(artist)}|${normalizeMatchText(targetAlbum)}`;
  const cached = albumIdCache.get<string | null>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const term = `${artist} ${targetAlbum}`.trim();
    const url = `https://itunes.apple.com/search?media=music&entity=album&limit=5&term=${encodeURIComponent(term)}`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, PROVIDER_TIMEOUT_MS);
    if (!res.ok) {
      albumIdCache.set(cacheKey, null, 10 * 60 * 1000);
      return null;
    }
    const data = (await res.json()) as {
      results?: Array<{ collectionId?: number; artistName?: string; collectionName?: string }>;
    };
    const results = data.results ?? [];
    for (const item of results) {
      if (!item.collectionId || !item.artistName || !item.collectionName) continue;
      if (isAlbumMatch(artist, targetAlbum, item.artistName, item.collectionName)) {
        const idStr = String(item.collectionId);
        albumIdCache.set(cacheKey, idStr, HIT_TTL_MS);
        return idStr;
      }
    }
    albumIdCache.set(cacheKey, null, 60 * 60 * 1000);
    return null;
  } catch {
    return null;
  }
}

interface ProviderAssets {
  squareMp4?: string | null;
  squareHls?: string | null;
  verticalMp4?: string | null;
  verticalHls?: string | null;
  canvasMp4?: string | null;
}

function hasAnyAsset(a: ProviderAssets): boolean {
  return Boolean(a.squareMp4 || a.squareHls || a.verticalMp4 || a.verticalHls || a.canvasMp4);
}

/* ── Provider 1: artwork.boidu.dev (~430ms) ───────────────────────────── */
async function fetchFromBoidu(q: MotionArtworkQuery, resolvedAlbumId: string | null): Promise<ProviderAssets | null> {
  if (breaker.isOpen('boidu')) return null;
  const endpoint = resolvedAlbumId
    ? `https://artwork.boidu.dev/?id=${encodeURIComponent(resolvedAlbumId)}`
    : `https://artwork.boidu.dev/?s=${encodeURIComponent(q.title)}&a=${encodeURIComponent(q.artist)}${
        q.album ? `&al=${encodeURIComponent(q.album)}` : ''
      }${q.duration > 0 ? `&d=${Math.round(q.duration)}` : ''}`;

  try {
    const res = await fetchWithTimeout(endpoint, { headers: { Accept: 'application/json' } }, PROVIDER_TIMEOUT_MS);
    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        breaker.recordFailure('boidu', res.status, res.headers.get('retry-after'));
      }
      return null;
    }
    const json = (await res.json()) as Record<string, unknown>;
    breaker.recordSuccess('boidu');

    const pickUrl = (val: unknown) => isAllowedMediaUrl(val);
    // Explicitly ignore any static image fields!
    const assets: ProviderAssets = {
      squareMp4: pickUrl(json.videoUrl),
      verticalMp4: pickUrl(json.videoUrlVertical),
      squareHls: pickUrl(json.animated),
      verticalHls: pickUrl(json.animatedVertical),
    };
    return hasAnyAsset(assets) ? assets : null;
  } catch {
    breaker.recordFailure('boidu');
    return null;
  }
}

/* ── Provider 2: artwork.m8tec.top (~1.1s) ────────────────────────────── */
async function fetchFromM8tec(q: MotionArtworkQuery, resolvedAlbumId: string | null): Promise<ProviderAssets | null> {
  if (breaker.isOpen('m8tec')) return null;

  const tryUrl = async (endpoint: string): Promise<{ assets: ProviderAssets | null; failed: boolean }> => {
    try {
      const res = await fetchWithTimeout(endpoint, { headers: { Accept: 'application/json' } }, PROVIDER_TIMEOUT_MS);
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) {
          breaker.recordFailure('m8tec', res.status, res.headers.get('retry-after'));
          return { assets: null, failed: true };
        }
        return { assets: null, failed: false };
      }
      const json = (await res.json()) as Record<string, unknown>;
      const dataObj = json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : json;
      const squareHls = isAllowedMediaUrl(dataObj.url);
      const verticalHls = isAllowedMediaUrl(dataObj.url_tall);
      breaker.recordSuccess('m8tec');
      const assets: ProviderAssets = { squareHls, verticalHls };
      return { assets: hasAnyAsset(assets) ? assets : null, failed: false };
    } catch {
      breaker.recordFailure('m8tec');
      return { assets: null, failed: true };
    }
  };

  if (resolvedAlbumId) {
    const appleUrl = `https://music.apple.com/us/album/-/${resolvedAlbumId}`;
    const r = await tryUrl(
      `https://artwork.m8tec.top/api/v1/artwork/url?url=${encodeURIComponent(appleUrl)}`
    );
    if (r.assets || r.failed) return r.assets;
  }

  if (q.artist && (q.album || q.title)) {
    const searchUrl = `https://artwork.m8tec.top/api/v1/artwork/search?artist=${encodeURIComponent(q.artist)}&album=${encodeURIComponent(q.album || q.title)}`;
    const r = await tryUrl(searchUrl);
    return r.assets;
  }
  return null;
}

/* ── Provider 3: Spotify Canvas via artwork.boidu.dev/canvas (~800ms) ── */
async function fetchFromSpotifyCanvas(q: MotionArtworkQuery): Promise<ProviderAssets | null> {
  if (breaker.isOpen('spotify')) return null;
  if (!q.title && !q.artist) return null;

  const endpoint = `https://artwork.boidu.dev/canvas?s=${encodeURIComponent(q.title)}&a=${encodeURIComponent(q.artist)}${
    q.album ? `&al=${encodeURIComponent(q.album)}` : ''
  }${q.duration > 0 ? `&d=${Math.round(q.duration)}` : ''}`;

  try {
    const res = await fetchWithTimeout(endpoint, { headers: { Accept: 'application/json' } }, PROVIDER_TIMEOUT_MS);
    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        breaker.recordFailure('spotify', res.status, res.headers.get('retry-after'));
      }
      return null;
    }
    const json = (await res.json()) as Record<string, unknown>;
    breaker.recordSuccess('spotify');
    const canvasMp4 = isAllowedMediaUrl(json.videoUrl ?? json.canvasUrl ?? json.url);
    if (!canvasMp4) return null;
    return { canvasMp4 };
  } catch {
    breaker.recordFailure('spotify');
    return null;
  }
}

/* ── Provider 4: Apple Music Directo (JWT cached until exp) ───────────── */
let cachedAppleJwt: { token: string; expMs: number } | null = null;

function decodeJwtExpMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return Date.now() + 60 * 60 * 1000;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { exp?: number };
    if (typeof payload.exp === 'number' && payload.exp > 0) {
      return payload.exp * 1000 - 60_000; // Refresh 1m early
    }
  } catch {
    // Fallback TTL
  }
  return Date.now() + 60 * 60 * 1000;
}

async function getAppleJwt(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedAppleJwt && cachedAppleJwt.expMs > Date.now()) {
    return cachedAppleJwt.token;
  }
  cachedAppleJwt = null;

  // 1. Primary token endpoint
  try {
    const res = await fetchWithTimeout(
      'https://am-mint.binimum.org/token',
      { headers: { Accept: 'application/json, text/plain' } },
      PROVIDER_TIMEOUT_MS
    );
    if (res.ok) {
      const text = (await res.text()).trim();
      let token = '';
      if (text.startsWith('eyJ')) {
        token = text;
      } else {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        token = String(parsed.token ?? parsed.jwt ?? parsed.accessToken ?? '').trim();
      }
      if (token.startsWith('eyJ') && token.length > 40) {
        cachedAppleJwt = { token, expMs: decodeJwtExpMs(token) };
        return token;
      }
    }
  } catch {
    // Fall through to Apple web bundle scrape
  }

  // 2. Fallback: extract public developer JWT from Apple Music browse bundle
  try {
    const pageRes = await fetchWithTimeout(
      'https://music.apple.com/us/browse',
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
      APPLE_TIMEOUT_MS
    );
    if (!pageRes.ok) return null;
    const html = await pageRes.text();
    const match = html.match(/src="(\/assets\/index[^"]+\.js)"/i);
    if (!match) return null;
    const jsRes = await fetchWithTimeout(
      `https://music.apple.com${match[1]}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
      APPLE_TIMEOUT_MS
    );
    if (!jsRes.ok) return null;
    const js = await jsRes.text();
    const jwtMatch = js.match(/eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6[^"'`\s]+/);
    if (jwtMatch?.[0]) {
      cachedAppleJwt = { token: jwtMatch[0], expMs: decodeJwtExpMs(jwtMatch[0]) };
      return jwtMatch[0];
    }
  } catch {
    return null;
  }

  return null;
}

function extractEditorialVideoUrls(albumData: Record<string, unknown>): ProviderAssets {
  const attrs =
    albumData.attributes && typeof albumData.attributes === 'object'
      ? (albumData.attributes as Record<string, unknown>)
      : {};
  const ev =
    attrs.editorialVideo && typeof attrs.editorialVideo === 'object'
      ? (attrs.editorialVideo as Record<string, unknown>)
      : {};

  const pickVideo = (node: unknown): string | null => {
    if (!node || typeof node !== 'object') return null;
    const obj = node as Record<string, unknown>;
    return isAllowedMediaUrl(obj.video);
  };

  return {
    squareHls: pickVideo(ev.motionDetailSquare) ?? pickVideo(ev.motionSquareVideo1x1),
    verticalHls: pickVideo(ev.motionDetailTall) ?? pickVideo(ev.motionTallVideo3x4),
  };
}

async function fetchFromAppleDirect(
  resolvedAlbumId: string | null,
  retried = false
): Promise<ProviderAssets | null> {
  if (!resolvedAlbumId || breaker.isOpen('apple')) return null;

  const token = await getAppleJwt(retried);
  if (!token) return null;

  try {
    const endpoint = `https://amp-api.music.apple.com/v1/catalog/us/albums/${encodeURIComponent(resolvedAlbumId)}?extend=editorialVideo`;
    const res = await fetchWithTimeout(
      endpoint,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: 'https://music.apple.com',
          Referer: 'https://music.apple.com/',
          Accept: 'application/json',
        },
      },
      APPLE_TIMEOUT_MS
    );

    if ((res.status === 401 || res.status === 403) && !retried) {
      cachedAppleJwt = null;
      return fetchFromAppleDirect(resolvedAlbumId, true);
    }

    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        breaker.recordFailure('apple', res.status, res.headers.get('retry-after'));
      }
      return null;
    }

    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const first = json.data?.[0];
    if (!first) return null;
    breaker.recordSuccess('apple');
    const assets = extractEditorialVideoUrls(first);
    return hasAnyAsset(assets) ? assets : null;
  } catch {
    breaker.recordFailure('apple');
    return null;
  }
}

export function clearMotionArtworkCache(): void {
  motionCache.clear();
  albumIdCache.clear();
  breaker.clear();
}

export async function fetchMotionArtwork(rawQuery: MotionArtworkQuery): Promise<MotionArtworkResult> {
  const startedAt = Date.now();
  const q: MotionArtworkQuery = {
    artist: rawQuery.artist.trim(),
    title: rawQuery.title.trim(),
    album: rawQuery.album.trim(),
    duration: Number.isFinite(rawQuery.duration) ? Math.max(0, rawQuery.duration) : 0,
    albumId: isNumericAppleId(rawQuery.albumId) ? rawQuery.albumId.trim() : '',
    order: rawQuery.order.length > 0 ? rawQuery.order : [...DEFAULT_PROVIDER_ORDER],
    aspect: rawQuery.aspect === 'vertical' ? 'vertical' : 'square',
    allowVerticalInSquare: Boolean(rawQuery.allowVerticalInSquare),
  };

  const cacheKey = [
    'ma',
    normalizeMatchText(q.artist),
    normalizeMatchText(q.title),
    normalizeMatchText(q.album),
    q.albumId,
    q.order.join(','),
  ].join('|');

  const cached = motionCache.get<MotionArtworkResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true, latencyMs: Date.now() - startedAt };
  }

  // Resolve numeric Apple/iTunes album ID once if needed by boidu/m8tec/apple
  let resolvedAlbumId: string | null = q.albumId || null;
  const needsAlbumId = q.order.some((id) => id === 'boidu' || id === 'm8tec' || id === 'apple');
  if (!resolvedAlbumId && needsAlbumId) {
    resolvedAlbumId = await resolveItunesAlbumId(q.artist, q.album, q.title);
  }

  let primaryProvider: MotionProviderId | null = null;
  let squareMp4: string | null = null;
  let squareHls: string | null = null;
  let verticalMp4: string | null = null;
  let verticalHls: string | null = null;
  let canvasMp4: string | null = null;
  const candidates: MotionCandidate[] = [];

  const settled = await Promise.allSettled(
    q.order.map(async (id) => {
      let assets: ProviderAssets | null = null;
      if (id === 'boidu') assets = await fetchFromBoidu(q, resolvedAlbumId);
      else if (id === 'm8tec') assets = await fetchFromM8tec(q, resolvedAlbumId);
      else if (id === 'spotify') assets = await fetchFromSpotifyCanvas(q);
      else if (id === 'apple') assets = await fetchFromAppleDirect(resolvedAlbumId);
      return { id, assets };
    })
  );

  for (const entry of settled) {
    if (entry.status !== 'fulfilled') continue;
    const { id, assets } = entry.value;
    if (!assets || !hasAnyAsset(assets)) continue;

    if (!primaryProvider) primaryProvider = id;
    if (assets.squareMp4 && !squareMp4) squareMp4 = assets.squareMp4;
    if (assets.squareHls && !squareHls) squareHls = assets.squareHls;
    if (assets.verticalMp4 && !verticalMp4) verticalMp4 = assets.verticalMp4;
    if (assets.verticalHls && !verticalHls) verticalHls = assets.verticalHls;
    if (assets.canvasMp4 && !canvasMp4) canvasMp4 = assets.canvasMp4;

    if (assets.squareMp4) candidates.push({ provider: id, format: 'squareMp4', url: assets.squareMp4, isHls: false });
    if (assets.squareHls) candidates.push({ provider: id, format: 'squareHls', url: assets.squareHls, isHls: true });
    if (assets.verticalMp4) candidates.push({ provider: id, format: 'verticalMp4', url: assets.verticalMp4, isHls: false });
    if (assets.verticalHls) candidates.push({ provider: id, format: 'verticalHls', url: assets.verticalHls, isHls: true });
    if (assets.canvasMp4) candidates.push({ provider: id, format: 'canvasMp4', url: assets.canvasMp4, isHls: false });
  }

  const result: MotionArtworkResult = {
    ok: true,
    provider: primaryProvider,
    squareMp4,
    squareHls,
    verticalMp4,
    verticalHls,
    canvasMp4,
    candidates,
    latencyMs: Date.now() - startedAt,
    cached: false,
  };

  motionCache.set(cacheKey, result, primaryProvider ? HIT_TTL_MS : MISS_TTL_MS);
  return result;
}
