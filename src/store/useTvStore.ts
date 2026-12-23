import { create } from 'zustand';
import type { RepeatMode, Track } from '../types/music';
import { formatPairCodeClient, normalizePairCodeClient } from '../utils/tvHelpers';
import {
  endCastSession,
  extractCastErrorCode,
  getCastErrorMessage,
  requestCastSessionSync,
} from '../utils/castSender';
import { getSuggestedDeviceName } from '../utils/device';
import { playerController } from '../utils/playerController';
import { syncPlaybackClock } from '../utils/playbackClock';

export type TvViewMode = 'lyrics' | 'cover' | 'video';
export type TvVideoAspect = '1:1' | '16:9';

export interface TvPlaybackState {
  track: Track | null;
  queue: Track[];
  qIndex: number;
  isPlaying: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoPlayInf: boolean;
  mode: TvViewMode;
  videoAspect?: TvVideoAspect;
  motionArtEnabled?: boolean;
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

export interface SavedTv {
  roomId: string;
  roomName: string;
  deviceToken: string;
  lastConnectedAt: number;
}

export type TvConnectionStatus = 'disconnected' | 'connecting' | 'reconnecting' | 'connected';

export type TvCommand =
  | { type: 'CMD_PLAY' }
  | { type: 'CMD_PAUSE' }
  | { type: 'CMD_SEEK'; time: number }
  | { type: 'CMD_LOAD_TRACK'; track: Track; queue: Track[]; startTime: number; autoPlay: boolean }
  | { type: 'CMD_NEXT' }
  | { type: 'CMD_PREV' }
  | { type: 'CMD_SET_QUEUE'; queue: Track[]; index: number; autoPlayInf?: boolean }
  | { type: 'CMD_SET_VOLUME'; volume: number }
  | { type: 'CMD_SET_VIDEO_MODE'; mode: TvViewMode }
  | { type: 'CMD_SET_VIDEO_ASPECT'; aspect: TvVideoAspect }
  | { type: 'CMD_SET_MOTION_ART'; enabled: boolean }
  | { type: 'CMD_SYNC_PREFS'; prefs: Partial<TvPlaybackState> }
  | { type: 'CMD_SET_SHUFFLE'; value: boolean }
  | { type: 'CMD_SET_REPEAT'; value: RepeatMode }
  | { type: 'CMD_SHOW_QR'; open: boolean }
  | { type: 'CMD_RENAME'; roomName: string }
  | { type: 'CMD_CLOSE_ROOM' };

const SAVED_TVS_KEY = 'music-saved-tvs-v1';

function loadSavedTvs(): SavedTv[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_TVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is SavedTv =>
          x &&
          typeof x.roomId === 'string' &&
          typeof x.roomName === 'string' &&
          typeof x.deviceToken === 'string'
      )
      .slice(0, 8);
  } catch {
    return [];
  }
}

function persistSavedTvs(list: SavedTv[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_TVS_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // Ignore storage errors
  }
}

export function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

interface TvStoreState {
  status: TvConnectionStatus;
  roomId: string | null;
  roomName: string;
  deviceToken: string | null;
  isCastSession: boolean;
  pairedCount: number;
  connectedControllers: number;
  tvState: TvPlaybackState | null;
  savedTvs: SavedTv[];
  pendingCodeError: string | null;
  waitingApproval: boolean;
  castLaunching: boolean;
  error: string | null;

  connectToRoom: (opts: {
    roomId: string;
    roomName: string;
    deviceToken: string;
    isCastSession?: boolean;
    onConnected?: () => void;
  }) => void;
  forgetSavedTv: (roomId: string) => void;
  startGoogleCast: (handoff?: {
    track: Track | null;
    queue: Track[];
    currentTime: number;
    isPlaying: boolean;
  }) => Promise<{ ok: boolean; code?: string; message?: string }>;
  pairByQrToken: (qrToken: string, handoff?: { track: Track | null; queue: Track[]; currentTime: number; isPlaying: boolean }) => Promise<boolean>;
  pairByManualCode: (code: string, handoff?: { track: Track | null; queue: Track[]; currentTime: number; isPlaying: boolean }) => Promise<boolean>;
  cancelPendingApproval: () => void;
  sendCommand: (cmd: TvCommand) => boolean;
  renameRoom: (name: string) => Promise<void>;
  resumeLocally: () => { track: Track | null; queue: Track[]; currentTime: number };
  disconnectAndCloseRoom: () => Promise<void>;
  clearError: () => void;
}

let activeWs: WebSocket | null = null;
let reconnectTimer: number | null = null;
let reconnectAttempts = 0;
let intentionalClose = false;
let pollAbort: AbortController | null = null;
let onMirrorStateCallback: ((st: TvPlaybackState) => void) | null = null;
let onRoomClosedCallback: (() => void) | null = null;
let pendingHandoff: { track: Track | null; queue: Track[]; currentTime: number; isPlaying: boolean } | null = null;

export function registerTvMirrorHandlers(handlers: {
  onState: (st: TvPlaybackState) => void;
  onClosed: () => void;
}): () => void {
  onMirrorStateCallback = handlers.onState;
  onRoomClosedCallback = handlers.onClosed;
  return () => {
    if (onMirrorStateCallback === handlers.onState) onMirrorStateCallback = null;
    if (onRoomClosedCallback === handlers.onClosed) onRoomClosedCallback = null;
  };
}

function closeSocket(): void {
  if (reconnectTimer) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (activeWs) {
    try {
      activeWs.onclose = null;
      activeWs.onerror = null;
      activeWs.onmessage = null;
      activeWs.close();
    } catch {
      // Ignore
    }
    activeWs = null;
  }
}

export const useTvStore = create<TvStoreState>((set, get) => ({
  status: 'disconnected',
  roomId: null,
  roomName: 'TV Sala',
  deviceToken: null,
  isCastSession: false,
  pairedCount: 0,
  connectedControllers: 0,
  tvState: null,
  savedTvs: loadSavedTvs(),
  pendingCodeError: null,
  waitingApproval: false,
  castLaunching: false,
  error: null,

  clearError: () => set({ error: null, pendingCodeError: null }),

  cancelPendingApproval: () => {
    if (pollAbort) {
      pollAbort.abort();
      pollAbort = null;
    }
    set({ waitingApproval: false, pendingCodeError: null });
  },

  forgetSavedTv: (roomId) => {
    const next = get().savedTvs.filter((t) => t.roomId !== roomId);
    persistSavedTvs(next);
    set({ savedTvs: next });
  },

  connectToRoom: ({ roomId, roomName, deviceToken, isCastSession = false, onConnected }) => {
    intentionalClose = false;
    closeSocket();
    reconnectAttempts = 0;

    // Persist in saved TVs list
    const updated: SavedTv[] = [
      { roomId, roomName, deviceToken, lastConnectedAt: Date.now() },
      ...get().savedTvs.filter((t) => t.roomId !== roomId),
    ].slice(0, 8);
    persistSavedTvs(updated);

    set({
      status: 'connecting',
      roomId,
      roomName,
      deviceToken,
      isCastSession,
      savedTvs: updated,
      error: null,
      pendingCodeError: null,
      waitingApproval: false,
    });

    // Zero-echo: pause & mute local YouTube player immediately upon connecting to a TV
    playerController.pause();
    playerController.setVolume(0, true);

    const openSocket = () => {
      if (intentionalClose) return;
      const ws = new WebSocket(buildWsUrl());
      activeWs = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            role: 'controller',
            roomId,
            deviceToken,
          })
        );
      };

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'AUTH_OK') {
          reconnectAttempts = 0;
          const serverName = typeof msg.roomName === 'string' ? msg.roomName : roomName;
          const st = (msg.state as TvPlaybackState | undefined) ?? null;
          set({
            status: 'connected',
            roomName: serverName,
            tvState: st,
            error: null,
          });
          if (st && onMirrorStateCallback) onMirrorStateCallback(st);

          // Perform seamless initial handoff if a song was playing locally
          if (pendingHandoff?.track) {
            const h = pendingHandoff;
            pendingHandoff = null;
            ws.send(
              JSON.stringify({
                type: 'CMD_LOAD_TRACK',
                track: h.track,
                queue: h.queue,
                startTime: h.currentTime,
                autoPlay: true,
              })
            );
          }
          onConnected?.();
          return;
        }

        if (msg.type === 'AUTH_ERROR' || msg.type === 'TV_REVOKED') {
          intentionalClose = true;
          closeSocket();
          set({
            status: 'disconnected',
            roomId: null,
            deviceToken: null,
            isCastSession: false,
            tvState: null,
            error: typeof msg.error === 'string' ? msg.error : 'Sesión de TV cerrada o revocada.',
          });
          onRoomClosedCallback?.();
          return;
        }

        if (msg.type === 'TV_ROOM_CLOSED') {
          intentionalClose = true;
          closeSocket();
          if (get().isCastSession) endCastSession();
          set({
            status: 'disconnected',
            roomId: null,
            deviceToken: null,
            isCastSession: false,
            tvState: null,
          });
          onRoomClosedCallback?.();
          return;
        }

        if (msg.type === 'TV_ROOM_INFO') {
          const nextName = typeof msg.roomName === 'string' ? msg.roomName : get().roomName;
          set({
            roomName: nextName,
            connectedControllers: Number(msg.connectedControllers) || 0,
            pairedCount: Number(msg.pairedCount) || 0,
          });
          const saved = get().savedTvs.map((s) =>
            s.roomId === roomId ? { ...s, roomName: nextName } : s
          );
          persistSavedTvs(saved);
          set({ savedTvs: saved });
          return;
        }

        if (msg.type === 'TV_STATE' && msg.state && typeof msg.state === 'object') {
          const st = msg.state as TvPlaybackState;
          set({ tvState: st, roomName: st.roomName || get().roomName });
          syncPlaybackClock(st.currentTime, st.isPlaying);
          if (onMirrorStateCallback) onMirrorStateCallback(st);
        }
      };

      ws.onclose = () => {
        if (intentionalClose) return;
        reconnectAttempts += 1;
        if (reconnectAttempts > 12) {
          set({
            status: 'disconnected',
            error: 'Se perdió la conexión con la TV.',
          });
          return;
        }
        set({ status: 'reconnecting' });
        const delay = Math.min(8000, 600 * Math.pow(1.6, reconnectAttempts - 1));
        reconnectTimer = window.setTimeout(openSocket, delay);
      };

      ws.onerror = () => {
        // Handled by onclose
      };
    };

    openSocket();
  },

  startGoogleCast: (handoff) => {
    // CRITICAL: Call requestSession() SYNCHRONOUSLY inside click handler BEFORE any await!
    // Putting `await fetch('/api/tv/room')` first breaks Chrome desktop user-gesture activation.
    let sessionPromise: ReturnType<typeof requestCastSessionSync>;
    try {
      sessionPromise = requestCastSessionSync();
    } catch (syncErr: unknown) {
      const code = extractCastErrorCode(syncErr);
      const message = getCastErrorMessage(code);
      if (code !== 'cancel') {
        console.warn('[Cast] synchronous requestSession failed:', code, syncErr);
        set({ error: message });
      }
      return Promise.resolve({ ok: false, code, message });
    }

    set({ castLaunching: true, error: null });

    return sessionPromise
      .then(async (session) => {
        const res = await fetch('/api/tv/room', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            initiator: 'controller',
            roomName: session.deviceName || 'TV Sala',
            deviceName: getSuggestedDeviceName(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw { code: 'room_error', message: data.error || 'No se pudo crear la sala de TV.' };
        }

        const absoluteTvUrl =
          typeof data.tvUrl === 'string' && /^https?:\/\//i.test(data.tvUrl)
            ? data.tvUrl
            : `${window.location.origin}${data.tvUrl || '/tv'}`;

        // Send URL to DeMille/url-cast-receiver (5CB45E5A) and KEEP Cast session open
        await session.sendUrl(absoluteTvUrl);
        pendingHandoff = handoff?.track ? handoff : null;

        // Best-effort rename to real Chromecast friendly name
        if (session.deviceName && session.deviceName !== 'TV Sala') {
          void fetch('/api/tv/rename', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${data.controllerToken}`,
            },
            body: JSON.stringify({ roomId: data.roomId, roomName: session.deviceName }),
          }).catch(() => {});
        }

        get().connectToRoom({
          roomId: data.roomId,
          roomName: session.deviceName || data.roomName || 'TV Sala',
          deviceToken: data.controllerToken,
          isCastSession: true,
        });
        return { ok: true };
      })
      .catch((err: unknown) => {
        const code = extractCastErrorCode(err);
        if (code === 'cancel') {
          return { ok: false, code: 'cancel' };
        }
        console.warn('[Cast] session or launch failed:', code, err);
        const explicitMsg =
          typeof err === 'object' && err && 'message' in err && code === 'room_error'
            ? String((err as { message?: unknown }).message || '')
            : '';
        const message = explicitMsg || getCastErrorMessage(code);
        set({ error: message });
        return { ok: false, code, message };
      })
      .finally(() => {
        set({ castLaunching: false });
      });
  },

  pairByQrToken: async (qrToken, handoff) => {
    set({ error: null, pendingCodeError: null });
    try {
      const res = await fetch('/api/tv/pair-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrToken,
          deviceName: getSuggestedDeviceName(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        set({ error: data.error || 'Código QR inválido.' });
        return false;
      }
      pendingHandoff = handoff?.track ? handoff : null;
      get().connectToRoom({
        roomId: data.roomId,
        roomName: data.roomName || 'TV Sala',
        deviceToken: data.deviceToken,
      });
      return true;
    } catch {
      set({ error: 'No se pudo conectar con la TV.' });
      return false;
    }
  },

  pairByManualCode: async (rawCode, handoff) => {
    const clean = normalizePairCodeClient(rawCode);
    if (clean.length !== 8) {
      set({ pendingCodeError: 'Escribe los 8 caracteres del código.' });
      return false;
    }

    if (pollAbort) pollAbort.abort();
    pollAbort = new AbortController();
    const signal = pollAbort.signal;

    set({ waitingApproval: true, pendingCodeError: null, error: null });
    try {
      const res = await fetch('/api/tv/pair-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: formatPairCodeClient(clean),
          deviceName: getSuggestedDeviceName(),
        }),
        signal,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        set({
          waitingApproval: false,
          pendingCodeError: data.error || 'Código incorrecto o expirado.',
        });
        return false;
      }

      const { requestId, pollToken } = data as { requestId: string; pollToken: string };
      const startedAt = Date.now();

      while (!signal.aborted && Date.now() - startedAt < 32_000) {
        await new Promise<void>((resolve) => {
          const t = window.setTimeout(resolve, 900);
          signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(t);
              resolve();
            },
            { once: true }
          );
        });
        if (signal.aborted) return false;

        const stRes = await fetch(
          `/api/tv/pair-status?requestId=${encodeURIComponent(requestId)}&pollToken=${encodeURIComponent(pollToken)}`,
          { signal }
        );
        const stData = await stRes.json();
        if (stData.status === 'approved' && stData.deviceToken) {
          pendingHandoff = handoff?.track ? handoff : null;
          get().connectToRoom({
            roomId: stData.roomId,
            roomName: stData.roomName || 'TV Sala',
            deviceToken: stData.deviceToken,
          });
          return true;
        }
        if (stData.status === 'rejected' || !stRes.ok) {
          set({
            waitingApproval: false,
            pendingCodeError: stData.error || 'La TV rechazó la conexión.',
          });
          return false;
        }
      }

      set({
        waitingApproval: false,
        pendingCodeError: 'La TV no respondió a tiempo. Inténtalo de nuevo.',
      });
      return false;
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      set({
        waitingApproval: false,
        pendingCodeError: 'Error de red al conectar con la TV.',
      });
      return false;
    }
  },

  sendCommand: (cmd) => {
    if (!activeWs || activeWs.readyState !== WebSocket.OPEN || get().status !== 'connected') {
      return false;
    }
    try {
      activeWs.send(JSON.stringify(cmd));
      return true;
    } catch {
      return false;
    }
  },

  renameRoom: async (name) => {
    const clean = name.trim().slice(0, 40);
    const { roomId, deviceToken } = get();
    if (!clean || !roomId || !deviceToken) return;
    get().sendCommand({ type: 'CMD_RENAME', roomName: clean });
    set({ roomName: clean });
    try {
      await fetch('/api/tv/rename', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deviceToken}`,
        },
        body: JSON.stringify({ roomId, roomName: clean }),
      });
    } catch {
      // Best-effort HTTP sync alongside WS command
    }
  },

  resumeLocally: () => {
    const tvState = get().tvState;
    const resumeTrack = tvState?.track ?? null;
    const resumeQueue = tvState?.queue ?? [];
    const resumeTime = tvState?.currentTime ?? 0;

    get().sendCommand({ type: 'CMD_PAUSE' });
    intentionalClose = true;
    closeSocket();
    if (get().isCastSession) endCastSession();
    set({
      status: 'disconnected',
      roomId: null,
      deviceToken: null,
      isCastSession: false,
      tvState: null,
    });
    return { track: resumeTrack, queue: resumeQueue, currentTime: resumeTime };
  },

  disconnectAndCloseRoom: async () => {
    const { roomId, deviceToken, isCastSession } = get();
    get().sendCommand({ type: 'CMD_CLOSE_ROOM' });
    if (roomId && deviceToken) {
      try {
        await fetch('/api/tv/revoke', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${deviceToken}`,
          },
          body: JSON.stringify({ roomId, destroy: true }),
        });
      } catch {
        // Ignore network errors on teardown
      }
    }
    intentionalClose = true;
    closeSocket();
    if (isCastSession) endCastSession();
    set({
      status: 'disconnected',
      roomId: null,
      deviceToken: null,
      isCastSession: false,
      tvState: null,
    });
  },
}));
