import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type http from 'node:http';
import express, { type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';

export type TvViewMode = 'lyrics' | 'cover' | 'video';

export interface TvTrackPayload {
  videoId: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  duration: number;
  durationText: string;
  cover: string;
  coverHD: string;
  isExplicit: boolean;
}

export interface TvPlaybackState {
  track: TvTrackPayload | null;
  queue: TvTrackPayload[];
  qIndex: number;
  isPlaying: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  autoPlayInf: boolean;
  mode: TvViewMode;
  videoAspect: '1:1' | '16:9';
  motionArtEnabled: boolean;
  needsAudioUnlock: boolean;
  roomName: string;
  qrOpen: boolean;
  playerStyle?: 'normal' | 'exhale';
  lyricsOpen?: boolean;
  immersiveOpen?: boolean;
  showQueue?: boolean;
  showClock?: boolean;
  immersiveParticles?: boolean;
  motionAspectOrder?: string[];
  motionProviderOrder?: string[];
  lyricsSource?: string;
  lyricsOffset?: number;
  shuffleMode?: 'off' | 'shuffle' | 'smart';
  fade?: boolean;
  sleepTimer?: string;
  bestPart?: number;
}

interface PairedDevice {
  id: string;
  name: string;
  userAgent: string;
  createdAt: number;
}

interface PendingPairRequest {
  requestId: string;
  pollToken: string;
  roomId: string;
  deviceName: string;
  userAgent: string;
  ip: string;
  status: 'pending' | 'approved' | 'rejected';
  deviceToken?: string;
  createdAt: number;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
}

interface TvRoom {
  roomId: string;
  roomName: string;
  hostSecret: string;
  qrToken: string;
  pairCode: string;
  pairCodeExpiresAt: number;
  pairCodeUsed: boolean;
  failedAttempts: number;
  pairedDevices: Map<string, PairedDevice>;
  tvSocket: WebSocket | null;
  controllerSockets: Map<WebSocket, string>; // socket -> deviceToken
  state: TvPlaybackState;
  createdAt: number;
  emptySince: number | null;
}

interface IpRateEntry {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_CODE_TTL_MS = 5 * 60 * 1000;
const PAIR_REQUEST_TTL_MS = 30 * 1000;
const EMPTY_ROOM_TTL_MS = 25 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_BLOCK_MS = 2 * 60 * 1000;
const MAX_FAILS_PER_WINDOW = 5;
const MAX_ROOM_FAILS = 5;
const MAX_WS_PAYLOAD_BYTES = 256 * 1024;
const HEARTBEAT_MS = 25 * 1000;

export function generatePairCodeRaw(): string {
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    raw += PAIR_ALPHABET[crypto.randomInt(0, PAIR_ALPHABET.length)];
  }
  return raw;
}

export function formatPairCode(raw: string): string {
  const clean = normalizePairCode(raw);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

export function normalizePairCode(input: string): string {
  return String(input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function safeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function sanitizeName(raw: unknown, fallback: string, maxLen = 40): string {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

function sanitizeTrack(raw: unknown): TvTrackPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const videoId = String(o.videoId ?? '').trim().slice(0, 64);
  const title = sanitizeName(o.title, '', 140);
  if (!videoId || !title) return null;
  return {
    videoId,
    title,
    artist: sanitizeName(o.artist, 'Artista', 120),
    ...(typeof o.artistId === 'string' ? { artistId: o.artistId.slice(0, 64) } : {}),
    ...(typeof o.album === 'string' ? { album: sanitizeName(o.album, '', 120) } : {}),
    ...(typeof o.albumId === 'string' ? { albumId: o.albumId.slice(0, 64) } : {}),
    duration: Number.isFinite(Number(o.duration)) ? Math.max(0, Number(o.duration)) : 0,
    durationText: String(o.durationText ?? '0:00').slice(0, 12),
    cover: safeHttpUrl(o.cover),
    coverHD: safeHttpUrl(o.coverHD),
    isExplicit: Boolean(o.isExplicit),
  };
}

function safeHttpUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 600);
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeQueue(raw: unknown): TvTrackPayload[] {
  if (!Array.isArray(raw)) return [];
  const out: TvTrackPayload[] = [];
  for (const item of raw.slice(0, 100)) {
    const t = sanitizeTrack(item);
    if (t) out.push(t);
  }
  return out;
}

function defaultState(roomName: string): TvPlaybackState {
  return {
    track: null,
    queue: [],
    qIndex: -1,
    isPlaying: false,
    buffering: false,
    currentTime: 0,
    duration: 0,
    volume: 80,
    shuffle: false,
    repeat: 'off',
    autoPlayInf: true,
    mode: 'lyrics',
    videoAspect: '1:1',
    motionArtEnabled: false,
    needsAudioUnlock: false,
    roomName,
    qrOpen: false,
    playerStyle: 'normal',
    lyricsOpen: false,
    immersiveOpen: false,
    showQueue: false,
    showClock: false,
    immersiveParticles: true,
    motionAspectOrder: [],
    motionProviderOrder: [],
    lyricsSource: 'auto',
    lyricsOffset: 0,
    shuffleMode: 'off',
    fade: false,
    sleepTimer: 'off',
    bestPart: 0,
  };
}

function getClientIp(req: { ip?: string; headers: IncomingMessage['headers']; socket: { remoteAddress?: string } }): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getOriginFromReq(req: Request): string {
  const envOrigin = process.env.APP_URL?.trim();
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  if (host) return `${proto}://${host}`;
  if (envOrigin) return envOrigin.replace(/\/+$/, '');
  return 'http://localhost:3000';
}

function isOriginAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser WS clients or same-origin upgrades without Origin
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    if (hostHeader && parsed.host.toLowerCase() === hostHeader) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl) {
      const appParsed = new URL(appUrl);
      if (parsed.host.toLowerCase() === appParsed.host.toLowerCase()) return true;
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
    return false;
  } catch {
    return false;
  }
}

export function isValidTvCommand(type: string): boolean {
  return (
    type === 'CMD_PLAY' ||
    type === 'CMD_PAUSE' ||
    type === 'CMD_SEEK' ||
    type === 'CMD_LOAD_TRACK' ||
    type === 'CMD_NEXT' ||
    type === 'CMD_PREV' ||
    type === 'CMD_SET_QUEUE' ||
    type === 'CMD_SET_VOLUME' ||
    type === 'CMD_SET_VIDEO_MODE' ||
    type === 'CMD_SET_VIDEO_ASPECT' ||
    type === 'CMD_SET_MOTION_ART' ||
    type === 'CMD_SYNC_PREFS' ||
    type === 'CMD_SET_SHUFFLE' ||
    type === 'CMD_SET_REPEAT' ||
    type === 'CMD_SHOW_QR' ||
    type === 'CMD_RENAME' ||
    type === 'CMD_CLOSE_ROOM'
  );
}

interface AuthedMeta {
  role: 'tv' | 'controller';
  roomId: string;
  token: string;
}

export interface TvRelayEngine {
  router: express.Router;
  attachWebSocket: (server: http.Server) => void;
  close: () => void;
  // Exposed for unit testing & diagnostics
  _stats: () => { rooms: number; pendingRequests: number };
}

export function createTvRelayEngine(): TvRelayEngine {
  const rooms = new Map<string, TvRoom>();
  const pendingRequests = new Map<string, PendingPairRequest>();
  const ipRates = new Map<string, IpRateEntry>();
  const socketMeta = new WeakMap<WebSocket, AuthedMeta>();
  const aliveSockets = new WeakSet<WebSocket>();
  const router = express.Router();

  const sendJson = (ws: WebSocket | null | undefined, payload: unknown) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore broken socket
    }
  };

  const broadcastControllers = (room: TvRoom, payload: unknown) => {
    for (const sock of room.controllerSockets.keys()) {
      sendJson(sock, payload);
    }
  };

  const broadcastRoomInfo = (room: TvRoom) => {
    const info = {
      type: 'TV_ROOM_INFO',
      roomId: room.roomId,
      roomName: room.roomName,
      connectedControllers: room.controllerSockets.size,
      pairedCount: room.pairedDevices.size,
      pairCode: formatPairCode(room.pairCode),
      pairCodeExpiresAt: room.pairCodeExpiresAt,
    };
    sendJson(room.tvSocket, info);
    broadcastControllers(room, info);
  };

  const refreshEmptyMarker = (room: TvRoom) => {
    if (!room.tvSocket && room.controllerSockets.size === 0) {
      if (room.emptySince === null) room.emptySince = Date.now();
    } else {
      room.emptySince = null;
    }
  };

  const rotatePairCode = (room: TvRoom) => {
    room.pairCode = generatePairCodeRaw();
    room.pairCodeExpiresAt = Date.now() + PAIR_CODE_TTL_MS;
    room.pairCodeUsed = false;
    room.failedAttempts = 0;
  };

  const findRoomByPairCode = (rawCode: string): TvRoom | null => {
    const clean = normalizePairCode(rawCode);
    if (clean.length !== 8) return null;
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.pairCodeUsed) continue;
      if (room.pairCodeExpiresAt <= now) continue;
      if (safeEqualStr(room.pairCode, clean)) return room;
    }
    return null;
  };

  const findRoomByQrToken = (qrToken: string): TvRoom | null => {
    if (!qrToken || qrToken.length < 16) return null;
    for (const room of rooms.values()) {
      if (safeEqualStr(room.qrToken, qrToken)) return room;
    }
    return null;
  };

  const checkRateLimit = (ip: string): { allowed: boolean; retryAfterSec?: number } => {
    const now = Date.now();
    const entry = ipRates.get(ip);
    if (!entry) return { allowed: true };
    if (entry.blockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.blockedUntil - now) / 1000) };
    }
    if (now - entry.windowStart > RATE_WINDOW_MS) {
      ipRates.delete(ip);
      return { allowed: true };
    }
    return { allowed: true };
  };

  const recordFailure = (ip: string, hintRoom?: TvRoom | null) => {
    const now = Date.now();
    let entry = ipRates.get(ip);
    if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
      entry = { failures: 0, windowStart: now, blockedUntil: 0 };
      ipRates.set(ip, entry);
    }
    entry.failures += 1;
    if (entry.failures >= MAX_FAILS_PER_WINDOW) {
      entry.blockedUntil = now + RATE_BLOCK_MS;
    }
    if (hintRoom) {
      hintRoom.failedAttempts += 1;
      if (hintRoom.failedAttempts >= MAX_ROOM_FAILS) {
        rotatePairCode(hintRoom);
        broadcastRoomInfo(hintRoom);
      }
    }
  };

  const extractBearer = (req: Request): string => {
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      return auth.slice(7).trim();
    }
    return '';
  };

  const verifyRoomAuth = (room: TvRoom, token: string): 'tv' | 'controller' | null => {
    if (!token || token.length < 16) return null;
    if (safeEqualStr(room.hostSecret, token)) return 'tv';
    for (const devToken of room.pairedDevices.keys()) {
      if (safeEqualStr(devToken, token)) return 'controller';
    }
    return null;
  };

  const issueDeviceToken = (room: TvRoom, deviceName: string, userAgent: string): string => {
    const token = crypto.randomBytes(24).toString('base64url');
    room.pairedDevices.set(token, {
      id: crypto.randomBytes(6).toString('base64url'),
      name: sanitizeName(deviceName, 'Control remoto', 40),
      userAgent: String(userAgent || '').slice(0, 160),
      createdAt: Date.now(),
    });
    return token;
  };

  const destroyRoom = (roomId: string) => {
    const room = rooms.get(roomId);
    if (!room) return;
    sendJson(room.tvSocket, { type: 'TV_ROOM_CLOSED' });
    broadcastControllers(room, { type: 'TV_ROOM_CLOSED' });
    try {
      room.tvSocket?.close(4000, 'Room closed');
    } catch {
      // Ignore
    }
    for (const sock of room.controllerSockets.keys()) {
      try {
        sock.close(4000, 'Room closed');
      } catch {
        // Ignore
      }
    }
    room.tvSocket = null;
    room.controllerSockets.clear();
    room.pairedDevices.clear();
    rooms.delete(roomId);
  };

  // REST: Create a TV room (called either by TV host OR by Phone/PC starting Google Cast)
  router.post('/room', (req: Request, res: Response) => {
    const initiator = req.body?.initiator === 'controller' ? 'controller' : 'tv';
    const roomName = sanitizeName(req.body?.roomName, 'TV Sala', 40);
    const deviceName = sanitizeName(req.body?.deviceName, 'Mi dispositivo', 40);

    const roomId = crypto.randomBytes(9).toString('base64url');
    const hostSecret = crypto.randomBytes(24).toString('base64url');
    const qrToken = crypto.randomBytes(24).toString('base64url');
    const pairCode = generatePairCodeRaw();
    const pairCodeExpiresAt = Date.now() + PAIR_CODE_TTL_MS;

    const room: TvRoom = {
      roomId,
      roomName,
      hostSecret,
      qrToken,
      pairCode,
      pairCodeExpiresAt,
      pairCodeUsed: false,
      failedAttempts: 0,
      pairedDevices: new Map(),
      tvSocket: null,
      controllerSockets: new Map(),
      state: defaultState(roomName),
      createdAt: Date.now(),
      emptySince: Date.now(),
    };
    rooms.set(roomId, room);

    const origin = getOriginFromReq(req);
    const pairUrl = `${origin}/?pair=${encodeURIComponent(qrToken)}`;

    if (initiator === 'controller') {
      const controllerToken = issueDeviceToken(room, deviceName, String(req.headers['user-agent'] ?? ''));
      const tvUrl = `${origin}/tv?room=${encodeURIComponent(roomId)}&t=${encodeURIComponent(hostSecret)}&auto=1`;
      res.status(201).json({
        ok: true,
        roomId,
        roomName,
        hostTokenForTv: hostSecret,
        controllerToken,
        qrToken,
        pairCode: formatPairCode(pairCode),
        pairCodeExpiresAt,
        pairUrl,
        tvUrl,
      });
      return;
    }

    res.status(201).json({
      ok: true,
      roomId,
      roomName,
      hostSecret,
      qrToken,
      pairCode: formatPairCode(pairCode),
      pairCodeExpiresAt,
      pairUrl,
    });
  });

  // REST: Instant secure pairing by scanning QR token (timingSafeEqual)
  router.post('/pair-qr', (req: Request, res: Response) => {
    const qrToken = String(req.body?.qrToken ?? req.body?.token ?? '').trim();
    const deviceName = sanitizeName(req.body?.deviceName, 'Celular', 40);
    const room = findRoomByQrToken(qrToken);
    if (!room) {
      res.status(404).json({ ok: false, error: 'El código QR no es válido o la sala ya se cerró.' });
      return;
    }
    const deviceToken = issueDeviceToken(room, deviceName, String(req.headers['user-agent'] ?? ''));
    broadcastRoomInfo(room);
    res.json({
      ok: true,
      roomId: room.roomId,
      roomName: room.roomName,
      deviceToken,
    });
  });

  // REST: Pair by manual 8-character code XXXX-XXXX (strict IP rate limit + TV approval required)
  router.post('/pair-code', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec ?? 120));
      res.status(429).json({
        ok: false,
        error: `Demasiados intentos fallidos. Espera ${rate.retryAfterSec ?? 120}s e inténtalo de nuevo.`,
      });
      return;
    }

    const code = normalizePairCode(req.body?.code ?? '');
    const deviceName = sanitizeName(req.body?.deviceName, 'Celular', 40);
    if (code.length !== 8) {
      recordFailure(ip, null);
      res.status(400).json({ ok: false, error: 'Ingresa el código completo de 8 caracteres.' });
      return;
    }

    const room = findRoomByPairCode(code);
    if (!room) {
      // Increment room failures globally only if an active room matches an expired/used code
      let hint: TvRoom | null = null;
      for (const r of rooms.values()) {
        if (safeEqualStr(r.pairCode, code)) {
          hint = r;
          break;
        }
      }
      recordFailure(ip, hint);
      res.status(404).json({ ok: false, error: 'Código incorrecto o expirado.' });
      return;
    }

    const requestId = crypto.randomBytes(12).toString('base64url');
    const pollToken = crypto.randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + PAIR_REQUEST_TTL_MS;

    const timer = setTimeout(() => {
      const pending = pendingRequests.get(requestId);
      if (pending && pending.status === 'pending') {
        pending.status = 'rejected';
        sendJson(room.tvSocket, { type: 'tv:pair_request_expired', requestId });
        setTimeout(() => pendingRequests.delete(requestId), 15_000).unref?.();
      }
    }, PAIR_REQUEST_TTL_MS);
    timer.unref?.();

    const pending: PendingPairRequest = {
      requestId,
      pollToken,
      roomId: room.roomId,
      deviceName,
      userAgent: String(req.headers['user-agent'] ?? '').slice(0, 160),
      ip,
      status: 'pending',
      createdAt: Date.now(),
      expiresAt,
      timer,
    };
    pendingRequests.set(requestId, pending);

    sendJson(room.tvSocket, {
      type: 'tv:pair_request',
      requestId,
      deviceName,
      expiresAt,
    });

    res.status(202).json({
      ok: true,
      status: 'pending',
      requestId,
      pollToken,
      roomId: room.roomId,
      roomName: room.roomName,
      expiresAt,
    });
  });

  // REST: Poll approval decision for a pending manual code request (requires pollToken)
  router.get('/pair-status', (req: Request, res: Response) => {
    const requestId = String(req.query.requestId ?? '').trim();
    const pollToken = String(req.query.pollToken ?? '').trim();
    const pending = pendingRequests.get(requestId);
    if (!pending || !pollToken || !safeEqualStr(pending.pollToken, pollToken)) {
      res.status(404).json({ ok: false, status: 'rejected', error: 'Solicitud no encontrada o expirada.' });
      return;
    }

    if (pending.status === 'pending') {
      if (Date.now() > pending.expiresAt) {
        pending.status = 'rejected';
        clearTimeout(pending.timer);
      } else {
        res.json({ ok: true, status: 'pending' });
        return;
      }
    }

    if (pending.status === 'approved' && pending.deviceToken) {
      const room = rooms.get(pending.roomId);
      const token = pending.deviceToken;
      clearTimeout(pending.timer);
      pendingRequests.delete(requestId);
      res.json({
        ok: true,
        status: 'approved',
        roomId: pending.roomId,
        roomName: room?.roomName ?? 'TV Sala',
        deviceToken: token,
      });
      return;
    }

    clearTimeout(pending.timer);
    pendingRequests.delete(requestId);
    res.json({ ok: true, status: 'rejected', error: 'Solicitud rechazada o sin respuesta en la TV.' });
  });

  // REST: Regenerate pairing code (host or authorized controller)
  router.post('/regenerate-code', (req: Request, res: Response) => {
    const roomId = String(req.body?.roomId ?? '').trim();
    const token = extractBearer(req) || String(req.body?.token ?? '').trim();
    const room = rooms.get(roomId);
    if (!room || !verifyRoomAuth(room, token)) {
      res.status(401).json({ ok: false, error: 'No autorizado.' });
      return;
    }
    rotatePairCode(room);
    broadcastRoomInfo(room);
    res.json({
      ok: true,
      pairCode: formatPairCode(room.pairCode),
      pairCodeExpiresAt: room.pairCodeExpiresAt,
    });
  });

  // REST: Rename room (host or authorized controller)
  router.post('/rename', (req: Request, res: Response) => {
    const roomId = String(req.body?.roomId ?? '').trim();
    const token = extractBearer(req) || String(req.body?.token ?? '').trim();
    const room = rooms.get(roomId);
    if (!room || !verifyRoomAuth(room, token)) {
      res.status(401).json({ ok: false, error: 'No autorizado.' });
      return;
    }
    const nextName = sanitizeName(req.body?.roomName, room.roomName, 40);
    room.roomName = nextName;
    room.state.roomName = nextName;
    broadcastRoomInfo(room);
    broadcastControllers(room, { type: 'TV_STATE', state: room.state });
    res.json({ ok: true, roomName: nextName });
  });

  // REST: Revoke other devices and optionally destroy the room
  router.post('/revoke', (req: Request, res: Response) => {
    const roomId = String(req.body?.roomId ?? '').trim();
    const token = extractBearer(req) || String(req.body?.token ?? '').trim();
    const destroy = Boolean(req.body?.destroy);
    const room = rooms.get(roomId);
    if (!room) {
      res.json({ ok: true, destroyed: destroy });
      return;
    }
    const role = verifyRoomAuth(room, token);
    if (!role) {
      res.status(401).json({ ok: false, error: 'No autorizado.' });
      return;
    }

    if (destroy) {
      destroyRoom(roomId);
      res.json({ ok: true, destroyed: true });
      return;
    }

    // Revoke all other paired devices except caller (if controller)
    const keepToken = role === 'controller' ? token : null;
    for (const devToken of Array.from(room.pairedDevices.keys())) {
      if (keepToken && safeEqualStr(devToken, keepToken)) continue;
      room.pairedDevices.delete(devToken);
    }
    for (const [sock, sockToken] of Array.from(room.controllerSockets.entries())) {
      if (keepToken && safeEqualStr(sockToken, keepToken)) continue;
      sendJson(sock, { type: 'TV_REVOKED' });
      try {
        sock.close(4003, 'Revoked');
      } catch {
        // Ignore
      }
      room.controllerSockets.delete(sock);
    }
    broadcastRoomInfo(room);
    res.json({ ok: true, destroyed: false, pairedCount: room.pairedDevices.size });
  });

  const handlePairDecision = (room: TvRoom, msg: Record<string, unknown>) => {
    const requestId = String(msg.requestId ?? '').trim();
    const accepted = Boolean(msg.accepted);
    const pending = pendingRequests.get(requestId);
    if (!pending || pending.roomId !== room.roomId || pending.status !== 'pending') return;

    clearTimeout(pending.timer);
    if (!accepted) {
      pending.status = 'rejected';
      setTimeout(() => pendingRequests.delete(requestId), 15_000).unref?.();
      return;
    }

    // Single-use manual code: immediately mark used & rotate after approval
    room.pairCodeUsed = true;
    rotatePairCode(room);

    const token = issueDeviceToken(room, pending.deviceName, pending.userAgent);
    pending.deviceToken = token;
    pending.status = 'approved';
    broadcastRoomInfo(room);
  };

  const handleControllerCommand = (room: TvRoom, msg: Record<string, unknown>) => {
    const type = String(msg.type ?? '');
    if (!isValidTvCommand(type)) return;

    if (type === 'CMD_RENAME') {
      const nextName = sanitizeName(msg.roomName, room.roomName, 40);
      room.roomName = nextName;
      room.state.roomName = nextName;
      broadcastRoomInfo(room);
      sendJson(room.tvSocket, { type: 'CMD_RENAME', roomName: nextName });
      broadcastControllers(room, { type: 'TV_STATE', state: room.state });
      return;
    }

    if (type === 'CMD_CLOSE_ROOM') {
      destroyRoom(room.roomId);
      return;
    }

    const sanitizedPayload: Record<string, unknown> = { type };
    if (type === 'CMD_SYNC_PREFS') {
      const raw = msg.prefs && typeof msg.prefs === 'object' ? msg.prefs as Record<string, unknown> : {};
      const prefs: Record<string, unknown> = {};
      if (raw.playerStyle === 'normal' || raw.playerStyle === 'exhale') prefs.playerStyle = raw.playerStyle;
      for (const key of ['lyricsOpen', 'immersiveOpen', 'showQueue', 'showClock', 'immersiveParticles', 'fade'] as const) {
        if (typeof raw[key] === 'boolean') prefs[key] = raw[key];
      }
      if (raw.motionArtEnabled !== undefined) prefs.motionArtEnabled = Boolean(raw.motionArtEnabled);
      if (raw.videoAspect === '1:1' || raw.videoAspect === '16:9') prefs.videoAspect = raw.videoAspect;
      if (typeof raw.lyricsSource === 'string') prefs.lyricsSource = raw.lyricsSource.slice(0, 32);
      if (typeof raw.lyricsOffset === 'number' && Number.isFinite(raw.lyricsOffset)) prefs.lyricsOffset = Math.max(-30, Math.min(30, raw.lyricsOffset));
      if (raw.shuffleMode === 'off' || raw.shuffleMode === 'shuffle' || raw.shuffleMode === 'smart') prefs.shuffleMode = raw.shuffleMode;
      if (typeof raw.sleepTimer === 'string') prefs.sleepTimer = raw.sleepTimer.slice(0, 32);
      if (typeof raw.bestPart === 'number' && Number.isFinite(raw.bestPart)) prefs.bestPart = Math.max(0, raw.bestPart);
      for (const key of ['motionAspectOrder', 'motionProviderOrder'] as const) {
        if (Array.isArray(raw[key])) prefs[key] = raw[key].filter((x): x is string => typeof x === 'string').slice(0, 12).map((x) => x.slice(0, 40));
      }
      if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) prefs.volume = Math.max(0, Math.min(100, Math.round(raw.volume)));
      if (raw.repeat === 'off' || raw.repeat === 'all' || raw.repeat === 'one') prefs.repeat = raw.repeat;
      if (typeof raw.mode === 'string' && ['lyrics', 'cover', 'video'].includes(raw.mode)) prefs.mode = raw.mode;
      Object.assign(room.state, prefs);
      sanitizedPayload.prefs = prefs;
    } else if (type === 'CMD_SEEK') {
      sanitizedPayload.time = Math.max(0, Number(msg.time) || 0);
    } else if (type === 'CMD_SET_VOLUME') {
      const vol = Math.max(0, Math.min(100, Math.round(Number(msg.volume) || 0)));
      sanitizedPayload.volume = vol;
      room.state.volume = vol;
    } else if (type === 'CMD_SET_VIDEO_MODE') {
      const mode: TvViewMode = msg.mode === 'cover' || msg.mode === 'video' ? msg.mode : 'lyrics';
      sanitizedPayload.mode = mode;
      room.state.mode = mode;
    } else if (type === 'CMD_SET_VIDEO_ASPECT') {
      const aspect: '1:1' | '16:9' = msg.aspect === '16:9' ? '16:9' : '1:1';
      sanitizedPayload.aspect = aspect;
      room.state.videoAspect = aspect;
    } else if (type === 'CMD_SET_MOTION_ART') {
      const enabled = Boolean(msg.enabled);
      sanitizedPayload.enabled = enabled;
      room.state.motionArtEnabled = enabled;
    } else if (type === 'CMD_SHOW_QR') {
      sanitizedPayload.open = Boolean(msg.open);
      room.state.qrOpen = Boolean(msg.open);
    } else if (type === 'CMD_LOAD_TRACK') {
      const track = sanitizeTrack(msg.track);
      if (!track) return;
      sanitizedPayload.track = track;
      sanitizedPayload.queue = sanitizeQueue(msg.queue);
      sanitizedPayload.startTime = Math.max(0, Number(msg.startTime) || 0);
      sanitizedPayload.autoPlay = msg.autoPlay !== false;
    } else if (type === 'CMD_SET_QUEUE') {
      sanitizedPayload.queue = sanitizeQueue(msg.queue);
      sanitizedPayload.index = Math.max(0, Math.min(99, Math.round(Number(msg.index) || 0)));
      if (typeof msg.autoPlayInf === 'boolean') {
        sanitizedPayload.autoPlayInf = msg.autoPlayInf;
        room.state.autoPlayInf = msg.autoPlayInf;
      }
    } else if (type === 'CMD_SET_SHUFFLE') {
      if (typeof msg.value === 'boolean') sanitizedPayload.value = msg.value;
    } else if (type === 'CMD_SET_REPEAT') {
      const r = msg.value;
      if (r === 'off' || r === 'all' || r === 'one') sanitizedPayload.value = r;
    }

    sendJson(room.tvSocket, sanitizedPayload);
  };

  let wss: WebSocketServer | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let cleanupTimer: ReturnType<typeof setInterval> | null = null;

  const attachWebSocket = (server: http.Server) => {
    wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });

    server.on('upgrade', (req, socket, head) => {
      try {
        const parsed = new URL(req.url || '/', 'http://localhost');
        if (parsed.pathname !== '/ws') {
          return; // Leave other upgrade paths (e.g. Vite HMR) alone
        }
      } catch {
        socket.destroy();
        return;
      }

      if (!isOriginAllowed(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      wss?.handleUpgrade(req, socket, head, (ws) => {
        wss?.emit('connection', ws, req);
      });
    });

    wss.on('connection', (ws) => {
      aliveSockets.add(ws);
      ws.on('pong', () => aliveSockets.add(ws));

      // Require strict authentication as the very first frame within 5s
      const authTimeout = setTimeout(() => {
        if (!socketMeta.has(ws)) {
          try {
            ws.close(4001, 'Authentication timeout');
          } catch {
            // Ignore
          }
        }
      }, 5000);
      authTimeout.unref?.();

      ws.on('message', (data) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(data)) as Record<string, unknown>;
          if (!msg || typeof msg !== 'object') return;
        } catch {
          ws.close(4002, 'Invalid JSON');
          return;
        }

        const meta = socketMeta.get(ws);
        if (!meta) {
          if (msg.type !== 'auth') {
            ws.close(4001, 'Authentication required');
            return;
          }
          const role = msg.role === 'tv' ? 'tv' : msg.role === 'controller' ? 'controller' : null;
          const roomId = String(msg.roomId ?? '').trim();
          const room = rooms.get(roomId);
          if (!role || !room) {
            sendJson(ws, { type: 'AUTH_ERROR', error: 'Sala no encontrada.' });
            ws.close(4003, 'Room not found');
            return;
          }

          if (role === 'tv') {
            const hostSecret = String(msg.hostSecret ?? '');
            if (!hostSecret || !safeEqualStr(room.hostSecret, hostSecret)) {
              sendJson(ws, { type: 'AUTH_ERROR', error: 'Credenciales de TV inválidas.' });
              ws.close(4003, 'Forbidden');
              return;
            }
            clearTimeout(authTimeout);
            if (room.tvSocket && room.tvSocket !== ws) {
              try {
                room.tvSocket.close(4009, 'Replaced by newer TV session');
              } catch {
                // Ignore
              }
            }
            room.tvSocket = ws;
            socketMeta.set(ws, { role: 'tv', roomId, token: hostSecret });
            refreshEmptyMarker(room);
            sendJson(ws, {
              type: 'AUTH_OK',
              role: 'tv',
              roomId: room.roomId,
              roomName: room.roomName,
              pairCode: formatPairCode(room.pairCode),
              pairCodeExpiresAt: room.pairCodeExpiresAt,
              qrToken: room.qrToken,
              state: room.state,
            });
            broadcastRoomInfo(room);
            return;
          }

          const deviceToken = String(msg.deviceToken ?? '');
          let matchedToken: string | null = null;
          for (const key of room.pairedDevices.keys()) {
            if (deviceToken && safeEqualStr(key, deviceToken)) {
              matchedToken = key;
              break;
            }
          }
          if (!matchedToken) {
            sendJson(ws, { type: 'AUTH_ERROR', error: 'Token de control inválido o revocado.' });
            ws.close(4003, 'Forbidden');
            return;
          }

          clearTimeout(authTimeout);
          room.controllerSockets.set(ws, matchedToken);
          socketMeta.set(ws, { role: 'controller', roomId, token: matchedToken });
          refreshEmptyMarker(room);
          sendJson(ws, {
            type: 'AUTH_OK',
            role: 'controller',
            roomId: room.roomId,
            roomName: room.roomName,
            state: room.state,
          });
          broadcastRoomInfo(room);
          return;
        }

        // Authenticated frame routing
        const room = rooms.get(meta.roomId);
        if (!room) {
          ws.close(4000, 'Room closed');
          return;
        }

        if (meta.role === 'tv') {
          if (msg.type === 'TV_STATE' && msg.state && typeof msg.state === 'object') {
            const st = msg.state as Record<string, unknown>;
            room.state = {
              track: sanitizeTrack(st.track),
              queue: sanitizeQueue(st.queue),
              qIndex: Number.isFinite(Number(st.qIndex)) ? Number(st.qIndex) : -1,
              isPlaying: Boolean(st.isPlaying),
              buffering: Boolean(st.buffering),
              currentTime: Number.isFinite(Number(st.currentTime)) ? Math.max(0, Number(st.currentTime)) : 0,
              duration: Number.isFinite(Number(st.duration)) ? Math.max(0, Number(st.duration)) : 0,
              volume: Number.isFinite(Number(st.volume)) ? Math.max(0, Math.min(100, Math.round(Number(st.volume)))) : 80,
              shuffle: Boolean(st.shuffle),
              repeat: st.repeat === 'all' || st.repeat === 'one' ? st.repeat : 'off',
              autoPlayInf: st.autoPlayInf !== false,
              mode: st.mode === 'cover' || st.mode === 'video' ? st.mode : 'lyrics',
              videoAspect: st.videoAspect === '16:9' ? '16:9' : '1:1',
              motionArtEnabled: Boolean(st.motionArtEnabled),
              needsAudioUnlock: Boolean(st.needsAudioUnlock),
              roomName: room.roomName,
              qrOpen: Boolean(st.qrOpen),
              playerStyle: st.playerStyle === 'exhale' ? 'exhale' : 'normal',
              lyricsOpen: Boolean(st.lyricsOpen),
              immersiveOpen: Boolean(st.immersiveOpen),
              showQueue: Boolean(st.showQueue),
              showClock: Boolean(st.showClock),
              immersiveParticles: st.immersiveParticles !== false,
              motionAspectOrder: Array.isArray(st.motionAspectOrder) ? st.motionAspectOrder.filter((x): x is string => typeof x === 'string').slice(0, 12) : [],
              motionProviderOrder: Array.isArray(st.motionProviderOrder) ? st.motionProviderOrder.filter((x): x is string => typeof x === 'string').slice(0, 12) : [],
              lyricsSource: typeof st.lyricsSource === 'string' ? st.lyricsSource.slice(0, 32) : 'auto',
              lyricsOffset: Number.isFinite(Number(st.lyricsOffset)) ? Math.max(-30, Math.min(30, Number(st.lyricsOffset))) : 0,
              shuffleMode: st.shuffleMode === 'shuffle' || st.shuffleMode === 'smart' ? st.shuffleMode : 'off',
              fade: Boolean(st.fade),
              sleepTimer: typeof st.sleepTimer === 'string' ? st.sleepTimer.slice(0, 32) : 'off',
              bestPart: Number.isFinite(Number(st.bestPart)) ? Math.max(0, Number(st.bestPart)) : 0,
            };
            broadcastControllers(room, { type: 'TV_STATE', state: room.state });
          } else if (msg.type === 'tv:pair_decision') {
            handlePairDecision(room, msg);
          } else if (msg.type === 'tv:regenerate_code') {
            rotatePairCode(room);
            broadcastRoomInfo(room);
          }
          return;
        }

        if (meta.role === 'controller') {
          if (typeof msg.type === 'string' && isValidTvCommand(msg.type)) {
            handleControllerCommand(room, msg);
          }
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        const meta = socketMeta.get(ws);
        if (!meta) return;
        const room = rooms.get(meta.roomId);
        if (!room) return;
        if (meta.role === 'tv' && room.tvSocket === ws) {
          room.tvSocket = null;
        } else if (meta.role === 'controller') {
          room.controllerSockets.delete(ws);
        }
        refreshEmptyMarker(room);
        broadcastRoomInfo(room);
      });
    });

    heartbeatTimer = setInterval(() => {
      if (!wss) return;
      for (const client of wss.clients) {
        if (!aliveSockets.has(client)) {
          client.terminate();
          continue;
        }
        aliveSockets.delete(client);
        try {
          client.ping();
        } catch {
          client.terminate();
        }
      }
    }, HEARTBEAT_MS);
    heartbeatTimer.unref?.();

    cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, room] of rooms.entries()) {
        if (room.emptySince !== null && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
          destroyRoom(id);
        }
      }
      for (const [reqId, pending] of pendingRequests.entries()) {
        if (now > pending.expiresAt + 30_000) {
          clearTimeout(pending.timer);
          pendingRequests.delete(reqId);
        }
      }
      for (const [ip, entry] of ipRates.entries()) {
        if (now > entry.blockedUntil && now - entry.windowStart > RATE_WINDOW_MS * 2) {
          ipRates.delete(ip);
        }
      }
    }, 60_000);
    cleanupTimer.unref?.();
  };

  const close = () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (cleanupTimer) clearInterval(cleanupTimer);
    for (const id of Array.from(rooms.keys())) {
      destroyRoom(id);
    }
    wss?.close();
  };

  return {
    router,
    attachWebSocket,
    close,
    _stats: () => ({ rooms: rooms.size, pendingRequests: pendingRequests.size }),
  };
}
