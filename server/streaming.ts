// Direct audio resolution + Range proxy (same engine as the Python backend).
// 1) InnerTube VISIONOS player client -> plain audio URLs (with `sig`).
// 2) yt-dlp fallback (background client, ~5-20 s).
// Every candidate URL is validated with Range requests, and the proxy always
// sends bounded 1 MiB chunks upstream so googlevideo serves the whole track.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const CHUNK = 1024 * 1024;
const DIRECT_TTL_MS = 30 * 60 * 1000;
const FAIL_TTL_MS = 45 * 1000;

export interface DirectEntry {
  url: string;
  headers: Record<string, string>;
  mimeType: string;
  bitrate: number | null;
  contentLength: number | null;
  client: string;
  expires: number;
}

export type ResolveResult =
  | {
      mode: 'direct';
      videoId: string;
      streamUrl: string;
      mimeType: string;
      bitrate: number | null;
      contentLength: number | null;
      client: string;
      reason: null;
    }
  | { mode: 'unavailable'; videoId: string; reason: string };

const directCache = new Map<string, DirectEntry>();
const failCache = new Map<string, { reason: string; expires: number }>();
let visitor: { value: string | null; expires: number } = { value: null, expires: 0 };

// Optional outbound HTTP proxy for YouTube/googlevideo (needed on datacenter IPs
// that YouTube challenges with "Sign in to confirm you're not a bot").
// PROXY_URL may list several proxies separated by commas; the resolver rotates
// to the next one when the current proxy stops working.
const PROXY_LIST = (process.env.PROXY_URL || process.env.YTDLP_PROXY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
let proxyIndex = 0;

function currentProxy(): string {
  return PROXY_LIST.length ? PROXY_LIST[proxyIndex % PROXY_LIST.length] : '';
}

function rotateProxy(): void {
  if (PROXY_LIST.length > 1) proxyIndex = (proxyIndex + 1) % PROXY_LIST.length;
}

type ProxyInit = RequestInit & { proxy?: string };

function withProxy(init: ProxyInit): ProxyInit {
  const proxy = currentProxy();
  return proxy ? { ...init, proxy } : init;
}

function timeoutSignal(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------- visitorData
async function getVisitor(force = false): Promise<string | null> {
  const now = Date.now();
  if (!force && visitor.value && visitor.expires > now) return visitor.value;
  try {
    const { signal, clear } = timeoutSignal(12000);
    try {
      const res = await fetch('https://music.youtube.com/', withProxy({
        headers: { 'User-Agent': WEB_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        signal,
      }));
      const html = await res.text();
      const m = html.match(/"VISITOR_DATA":"([^"]+)"/);
      if (m) {
        visitor = { value: m[1], expires: now + 30 * 60 * 1000 };
        return visitor.value;
      }
    } finally {
      clear();
    }
  } catch {
    // Keep the previous visitor value if any.
  }
  return visitor.value;
}

// ---------------------------------------------------------------- VISIONOS path
interface PlayerFormat {
  url?: string;
  mimeType?: string;
  bitrate?: number;
  contentLength?: string;
  signatureCipher?: string;
  cipher?: string;
}

interface PlayerResponse {
  playabilityStatus?: { status?: string; reason?: string };
  streamingData?: { adaptiveFormats?: PlayerFormat[]; formats?: PlayerFormat[] };
}

interface PlayerSpec {
  label: string;
  clientName: string;
  clientVersion: string;
  ua: string;
  client: Record<string, unknown>;
}

const VISIONOS_SPEC: PlayerSpec = {
  label: 'VISIONOS',
  clientName: '101',
  clientVersion: '1.02',
  ua: VISIONOS_UA,
  client: {
    clientName: 'VISIONOS',
    clientVersion: '1.02',
    deviceMake: 'Apple',
    deviceModel: 'RealityDevice17,1',
    userAgent: VISIONOS_UA,
    osName: 'visionOS',
    osVersion: '26.5.23O471',
    hl: 'en',
    gl: 'US',
  },
};

// iOS client: sometimes gets a playable response from IPs where VISIONOS is
// asked to "Sign in to confirm you're not a bot".
const IOS_UA =
  'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';

const IOS_SPEC: PlayerSpec = {
  label: 'IOS',
  clientName: '5',
  clientVersion: '20.10.4',
  ua: IOS_UA,
  client: {
    clientName: 'IOS',
    clientVersion: '20.10.4',
    deviceMake: 'Apple',
    deviceModel: 'iPhone16,2',
    userAgent: IOS_UA,
    osName: 'iPhone',
    osVersion: '18.3.2.22D82',
    hl: 'en',
    gl: 'US',
  },
};

async function playerFormats(
  videoId: string,
  visitorData: string | null,
  spec: PlayerSpec
): Promise<{ data: PlayerResponse | null; status: number; error: string }> {
  const client: Record<string, unknown> = { ...spec.client };
  if (visitorData) client.visitorData = visitorData;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: '*/*',
    Origin: 'https://www.youtube.com',
    'User-Agent': spec.ua,
    'X-Youtube-Client-Name': spec.clientName,
    'X-Youtube-Client-Version': spec.clientVersion,
    'X-Goog-Api-Format-Version': '1',
  };
  if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;

  const body = {
    context: { client },
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
  };

  const { signal, clear } = timeoutSignal(15000);
  try {
    const res = await fetch(PLAYER_URL, withProxy({
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    }));
    const text = await res.text();
    try {
      return { data: JSON.parse(text) as PlayerResponse, status: res.status, error: '' };
    } catch {
      return { data: null, status: res.status, error: 'respuesta no JSON' };
    }
  } catch (err) {
    return {
      data: null,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clear();
  }
}

function pickFormat(data: PlayerResponse): { fmt: PlayerFormat | null; why: string } {
  const sd = data.streamingData ?? {};
  const all = [...(sd.adaptiveFormats ?? []), ...(sd.formats ?? [])];
  const plain: PlayerFormat[] = [];
  let signed = 0;
  let total = 0;
  for (const f of all) {
    const mime = String(f.mimeType ?? '');
    if (!mime.startsWith('audio/')) continue;
    total += 1;
    if (f.url) plain.push(f);
    else if (f.signatureCipher || f.cipher) signed += 1;
  }
  if (plain.length === 0) {
    if (signed > 0) {
      return {
        fmt: null,
        why: `InnerTube protegió los ${total || signed} formatos de audio con firma (signatureCipher).`,
      };
    }
    return { fmt: null, why: 'InnerTube no entregó formatos de audio con URL directa.' };
  }
  plain.sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0));
  const mp4 = plain.filter((f) => String(f.mimeType ?? '').startsWith('audio/mp4'));
  return { fmt: mp4[0] ?? plain[0], why: '' };
}

function visionosReason(data: PlayerResponse | null, status: number, err: string): string {
  if (status !== 200) {
    return `InnerTube rechazó la consulta de audio directo (HTTP ${status}${err ? ': ' + err : ''}).`;
  }
  const ps = data?.playabilityStatus ?? {};
  const pstatus = String(ps.status ?? '');
  const preason = String(ps.reason ?? '').trim();
  if (pstatus === 'LOGIN_REQUIRED') {
    return `YouTube pidió verificación (${pstatus}: ${preason || 'sin detalle'}).`;
  }
  if (pstatus && pstatus !== 'OK') {
    return `InnerTube marcó el video como ${pstatus}${preason ? ': ' + preason : ''}.`;
  }
  return '';
}

// ---------------------------------------------------------------- validation
async function probe(url: string, ua: string, totalIn: number | null): Promise<{ ok: boolean; code: number }> {
  let total = totalIn;
  try {
    const a = timeoutSignal(12000);
    try {
      const r = await fetch(url, withProxy({ headers: { 'User-Agent': ua, Range: 'bytes=0-1023' }, signal: a.signal }));
      const status = r.status;
      const cr = r.headers.get('content-range') ?? '';
      await r.body?.cancel().catch(() => {});
      if (status !== 200 && status !== 206) return { ok: false, code: status };
      if (total === null) {
        const m = cr.match(/\/(\d+)$/);
        if (m) total = Number(m[1]);
      }
      if (total !== null && total <= 2048) return { ok: true, code: status };
      const start = Math.max(0, (total ?? 2 * CHUNK) - 2048);
      const b = timeoutSignal(12000);
      try {
        const r2 = await fetch(url, withProxy({
          headers: { 'User-Agent': ua, Range: `bytes=${start}-${start + 1023}` },
          signal: b.signal,
        }));
        const s2 = r2.status;
        await r2.body?.cancel().catch(() => {});
        if (s2 === 206) return { ok: true, code: status };
        if (s2 === 416 && start === 0) return { ok: true, code: status };
        return { ok: false, code: s2 };
      } finally {
        b.clear();
      }
    } finally {
      a.clear();
    }
  } catch {
    return { ok: false, code: 0 };
  }
}

// ---------------------------------------------------------------- yt-dlp fallback
function findYtDlp(): string | null {
  const candidates = [
    process.env.YTDLP_PATH,
    path.resolve(process.cwd(), '.venv', 'Scripts', 'yt-dlp.exe'),
    path.resolve(process.cwd(), '.venv', 'bin', 'yt-dlp'),
    path.resolve(process.cwd(), '..', '.venv', 'Scripts', 'yt-dlp.exe'),
    path.resolve(process.cwd(), '..', '.venv', 'bin', 'yt-dlp'),
  ].filter((p): p is string => Boolean(p));
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'yt-dlp';
}

interface YtDlpInfo {
  url?: string;
  protocol?: string;
  mime_type?: string;
  ext?: string;
  abr?: number;
  tbr?: number;
  filesize?: number;
  filesize_approx?: number;
  http_headers?: Record<string, string>;
  entries?: YtDlpInfo[];
}

async function extractYtDlp(videoId: string): Promise<YtDlpInfo> {
  const bin = findYtDlp();
  if (!bin) throw new Error('yt-dlp no está instalado');
  const args = [
    '-J',
    '--no-playlist',
    '--skip-download',
    '--no-warnings',
    ...(currentProxy() ? ['--proxy', currentProxy()] : []),
    '-f',
    'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
    `https://music.youtube.com/watch?v=${videoId}`,
  ];
  let stdout: string;
  try {
    ({ stdout } = await execFileAsync(bin, args, {
      timeout: 45000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    }));
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    const detail = String(e.stderr ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith('WARNING'))
      .slice(-2)
      .join(' ')
      .replace(/^ERROR:\s*/i, '');
    throw new Error(detail || e.message || 'yt-dlp falló');
  }
  const parsed = JSON.parse(stdout) as YtDlpInfo;
  if (Array.isArray(parsed.entries) && parsed.entries.length > 0) {
    return parsed.entries.find(Boolean) ?? parsed;
  }
  return parsed;
}

// ---------------------------------------------------------------- resolve
function storeEntry(
  videoId: string,
  entry: Omit<DirectEntry, 'expires'>
): ResolveResult {
  const full: DirectEntry = { ...entry, expires: Date.now() + DIRECT_TTL_MS };
  directCache.set(videoId, full);
  failCache.delete(videoId);
  return {
    mode: 'direct',
    videoId,
    streamUrl: `/api/stream/${videoId}`,
    mimeType: full.mimeType,
    bitrate: full.bitrate,
    contentLength: full.contentLength,
    client: full.client,
    reason: null,
  };
}

function cachedResolve(videoId: string): ResolveResult | null {
  const now = Date.now();
  const hit = directCache.get(videoId);
  if (hit && hit.expires > now) {
    return {
      mode: 'direct',
      videoId,
      streamUrl: `/api/stream/${videoId}`,
      mimeType: hit.mimeType,
      bitrate: hit.bitrate,
      contentLength: hit.contentLength,
      client: hit.client,
      reason: null,
    };
  }
  const fail = failCache.get(videoId);
  if (fail && fail.expires > now) {
    return { mode: 'unavailable', videoId, reason: fail.reason };
  }
  return null;
}

export async function resolve(videoId: string): Promise<ResolveResult> {
  const hit = cachedResolve(videoId);
  if (hit) return hit;

  let result = await resolveOnce(videoId);
  if (result.mode === 'direct') return result;

  // If the current proxy failed, rotate through the other configured proxies.
  const startIdx = proxyIndex;
  for (let pass = 0; pass < PROXY_LIST.length - 1; pass += 1) {
    rotateProxy();
    if (proxyIndex === startIdx) break;
    result = await resolveOnce(videoId);
    if (result.mode === 'direct') return result;
  }

  failCache.set(videoId, { reason: result.reason, expires: Date.now() + FAIL_TTL_MS });
  return result;
}

async function resolveOnce(videoId: string): Promise<ResolveResult> {
  let reason = 'No se pudo obtener el audio directo de esta pista.';

  // ---- 1) Fast path: InnerTube player clients (VISIONOS, then iOS).
  for (const spec of [VISIONOS_SPEC, IOS_SPEC]) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const visitorData = await getVisitor(attempt === 1);
      const { data, status, error } = await playerFormats(videoId, visitorData, spec);
      if (status !== 200 || !data) {
        reason = visionosReason(data, status, error);
        continue;
      }
      const picked = pickFormat(data);
      if (!picked.fmt || !picked.fmt.url) {
        reason = visionosReason(data, status, '') || picked.why;
        const pstatus = String(data.playabilityStatus?.status ?? '');
        if (pstatus === 'LOGIN_REQUIRED' || pstatus === 'ERROR' || pstatus === 'UNPLAYABLE') break;
        continue;
      }
      const cl = Number(picked.fmt.contentLength ?? 0);
      const total = cl > 0 ? cl : null;
      const ok = await probe(picked.fmt.url, spec.ua, total);
      if (ok.ok) {
        const mime = String(picked.fmt.mimeType ?? 'audio/mp4').split(';')[0].trim() || 'audio/mp4';
        return storeEntry(videoId, {
          url: picked.fmt.url,
          headers: { 'User-Agent': spec.ua },
          mimeType: mime,
          bitrate: picked.fmt.bitrate ?? null,
          contentLength: total,
          client: `InnerTube ${spec.label}`,
        });
      }
      reason =
        ok.code === 0
          ? 'La URL de audio directa no respondió a la verificación Range.'
          : `La URL de audio directa de InnerTube no superó la verificación Range (HTTP ${ok.code}).`;

      // Try another audio format from the same response before giving up.
      const alt = (data.streamingData?.adaptiveFormats ?? []).find(
        (f) =>
          f.url &&
          f.url !== picked.fmt?.url &&
          String(f.mimeType ?? '').startsWith('audio/')
      );
      if (!alt || !alt.url) continue;
      const cl2 = Number(alt.contentLength ?? 0);
      const total2 = cl2 > 0 ? cl2 : null;
      const ok2 = await probe(alt.url, spec.ua, total2);
      if (ok2.ok) {
        const mime = String(alt.mimeType ?? 'audio/mp4').split(';')[0].trim() || 'audio/mp4';
        return storeEntry(videoId, {
          url: alt.url,
          headers: { 'User-Agent': spec.ua },
          mimeType: mime,
          bitrate: alt.bitrate ?? null,
          contentLength: total2,
          client: `InnerTube ${spec.label}`,
        });
      }
    }
  }

  // ---- 2) Fallback: yt-dlp (slower).
  const directReason = reason;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let info: YtDlpInfo;
    try {
      info = await extractYtDlp(videoId);
    } catch (err) {
      let msg = err instanceof Error ? err.message : String(err);
      msg = msg.replace(/\s+/g, ' ').trim();
      if (msg.length > 160) msg = msg.slice(0, 159) + '…';
      reason = `yt-dlp tampoco pudo obtener el audio directo (${msg}).`;
      break;
    }
    const url = info.url;
    const protocol = String(info.protocol ?? 'https');
    if (!url || !url.startsWith('http') || protocol.includes('m3u8') || url.includes('.m3u8')) {
      reason = 'yt-dlp devolvió un formato sin URL HTTP directa (HLS o sin audio).';
      continue;
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(info.http_headers ?? {})) {
      const low = k.toLowerCase();
      if (low === 'user-agent' || low === 'referer' || low === 'origin' || low === 'accept-language') {
        headers[k] = String(v);
      }
    }
    const ua = headers['User-Agent'] ?? headers['user-agent'] ?? WEB_UA;
    if (!headers['User-Agent'] && !headers['user-agent']) headers['User-Agent'] = ua;
    const sizeVal = info.filesize ?? info.filesize_approx;
    const total = typeof sizeVal === 'number' && sizeVal > 0 ? Math.round(sizeVal) : null;
    const ok = await probe(url, ua, total);
    if (ok.ok) {
      const mime =
        String(info.mime_type ?? '').split(';')[0].trim() ||
        (info.ext === 'm4a' ? 'audio/mp4' : 'audio/webm');
      return storeEntry(videoId, {
        url,
        headers,
        mimeType: mime,
        bitrate: info.abr ?? info.tbr ?? null,
        contentLength: total,
        client: 'yt-dlp',
      });
    }
    reason = `La URL de audio directo tampoco superó la verificación Range con yt-dlp (HTTP ${ok.code}).`;
  }

  const reasons = directReason === reason ? [reason] : [directReason, reason];
  const fullReason = `${reasons.join(' ')} No hay reproductor de respaldo: esta pista necesita sesión o está restringida.`;
  return { mode: 'unavailable', videoId, reason: fullReason };
}

export function invalidate(videoId: string): void {
  directCache.delete(videoId);
  failCache.delete(videoId);
}

// ---------------------------------------------------------------- proxy
const RANGE_RE = /^bytes=(\d+)-(\d*)$/;

export function boundedRange(rangeHeader: string | null | undefined): string | null {
  if (!rangeHeader) return null;
  const value = rangeHeader.trim();
  const m = RANGE_RE.exec(value);
  if (!m) return value;
  const start = Number(m[1]);
  let end: number | null = m[2] ? Number(m[2]) : null;
  if (end === null || end - start + 1 > CHUNK) {
    end = start + CHUNK - 1;
  }
  return `bytes=${start}-${end}`;
}

export interface UpstreamStream {
  status: number;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}

export async function openStream(
  videoId: string,
  rangeHeader: string | null | undefined
): Promise<{ upstream: UpstreamStream } | { error: 'direct_unavailable' | 'upstream_failed'; reason: string }> {
  const currentEntry = (): DirectEntry | null => {
    const e = directCache.get(videoId);
    if (e && e.expires <= Date.now()) return null;
    return e ?? null;
  };

  let entry = currentEntry();
  if (!entry) {
    const res = await resolve(videoId);
    if (res.mode !== 'direct') {
      return { error: 'direct_unavailable', reason: res.reason };
    }
    entry = currentEntry();
    if (!entry) {
      return { error: 'direct_unavailable', reason: 'No se pudo resolver el audio directo.' };
    }
  }

  const upstreamRange = boundedRange(rangeHeader);

  const attempt = async (e: DirectEntry, retry: boolean): Promise<UpstreamStream | null> => {
    const headers: Record<string, string> = { ...e.headers };
    if (!headers['User-Agent'] && !headers['user-agent']) headers['User-Agent'] = WEB_UA;
    if (upstreamRange) headers.Range = upstreamRange;

    // Timeout only for response headers; a long body stream must not be cut.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let res: Response;
    try {
      res = await fetch(e.url, withProxy({ headers, signal: controller.signal }));
    } catch {
      clearTimeout(timer);
      if (retry) {
        invalidate(videoId);
        rotateProxy();
        const fresh = await resolve(videoId);
        if (fresh.mode === 'direct') {
          const ne = currentEntry();
          if (ne) return attempt(ne, false);
        }
      }
      return null;
    }
    clearTimeout(timer);

    if ((res.status === 403 || res.status === 404 || res.status === 410) && retry) {
      await res.body?.cancel().catch(() => {});
      invalidate(videoId);
      rotateProxy();
      const fresh = await resolve(videoId);
      if (fresh.mode === 'direct') {
        const ne = currentEntry();
        if (ne) return attempt(ne, false);
      }
      return null;
    }
    return { status: res.status, headers: res.headers, body: res.body };
  };

  const upstream = await attempt(entry, true);
  if (!upstream) {
    return {
      error: 'upstream_failed',
      reason: 'Googlevideo no respondió al pedido de audio. Pulsa Reproducir para reintentar.',
    };
  }
  return { upstream };
}

// Small helper used by /api/resolve/:videoId for a warm start of the next track.
export async function prefetch(videoId: string): Promise<void> {
  try {
    await resolve(videoId);
    // Yield so callers do not block on the microtask queue.
    await sleep(0);
  } catch {
    // Best-effort only.
  }
}
