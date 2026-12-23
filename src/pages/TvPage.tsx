import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlignLeft,
  Disc3,
  ListMusic,
  Monitor,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  SkipBack,
  SkipForward,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import type { LyricsData, RepeatMode, Track } from '../types/music';
import { api } from '../utils/api';
import {
  extractArtworkPalette,
  formatDuration,
  formatRemaining,
  getPaletteLuminance,
  isValidYoutubeVideoId,
} from '../utils/musicHelpers';
import { syncPlaybackClock } from '../utils/playbackClock';
import { playerController } from '../utils/playerController';
import { formatPairCodeClient, formatTvCountdown } from '../utils/tvHelpers';
import { setDeviceOverride } from '../utils/device';
import { buildWsUrl, type TvVideoAspect, type TvViewMode } from '../store/useTvStore';
import { useYouTubePlayer } from '../hooks/useYouTubePlayer';
import { useMusicStore } from '../store/useMusicStore';
import { useMotionArtworkStore } from '../store/useMotionArtworkStore';
import { isRectVisibleInViewport } from '../utils/motionArtworkHelpers';
import { Artwork } from '../components/Artwork';
import { MotionArtwork } from '../components/MotionArtwork';
import { AmllLyricsView } from '../components/NowPlaying/AmllLyricsView';
import { TvFluidBackdrop } from '../components/tv/TvFluidBackdrop';
import { Portal } from '../components/Portal';

interface PairRequestState {
  requestId: string;
  deviceName: string;
  expiresAt: number;
}

const TV_HOST_SESSION_KEY = 'music-tv-host-session-v1';

interface WakeLockSentinelLike {
  release?: () => Promise<void>;
}

const FOCUS_ORDER_CONTROLS = [
  'prev',
  'play',
  'next',
  'lyrics',
  'cover',
  'video',
  'queue',
  'qr',
  'exit',
] as const;

type TvControlId = (typeof FOCUS_ORDER_CONTROLS)[number];

function QrCanvas({ value, size = 240 }: { value: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !value) return;
    void QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#111114', light: '#ffffff' },
    }).catch(() => {});
  }, [value, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      aria-label="Código QR de conexión"
      className="block rounded-[20px] bg-white p-2 shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
    />
  );
}

export function TvPage() {
  // Reuse the exact singleton YouTube playback engine; TvPage owns #yt-mount geometry exclusively
  useYouTubePlayer({ manageMount: false });

  const currentTrack = useMusicStore((s) => s.currentTrack);
  const queue = useMusicStore((s) => s.queue);
  const currentIndex = useMusicStore((s) => s.currentIndex);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const isBuffering = useMusicStore((s) => s.isBuffering);
  const currentTime = useMusicStore((s) => s.currentTime);
  const duration = useMusicStore((s) => s.duration);
  const volume = useMusicStore((s) => s.volume);
  const shuffle = useMusicStore((s) => s.shuffle);
  const repeat = useMusicStore((s) => s.repeat);
  const autoPlay = useMusicStore((s) => s.autoPlay);
  const lyrics = useMusicStore((s) => s.lyrics);
  const lyricsLoading = useMusicStore((s) => s.lyricsLoading);
  const lyricsAlternatives = useMusicStore((s) => s.lyricsAlternatives);
  const lyricsSweepPending = useMusicStore((s) => s.lyricsSweepPending);

  const playTrack = useMusicStore((s) => s.playTrack);
  const playQueueAt = useMusicStore((s) => s.playQueueAt);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const requestSeek = useMusicStore((s) => s.requestSeek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const switchLyricsSource = useMusicStore((s) => s.switchLyricsSource);

  const [roomId, setRoomId] = useState<string>('');
  const [hostSecret, setHostSecret] = useState<string>('');
  const [roomName, setRoomName] = useState<string>('TV Sala');
  const [qrToken, setQrToken] = useState<string>('');
  const [pairCode, setPairCode] = useState<string>('');
  const [pairCodeExpiresAt, setPairCodeExpiresAt] = useState<number>(0);
  const [connectedCount, setConnectedCount] = useState<number>(0);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const tvMotionEnabled = useMotionArtworkStore((s) => s.tvEnabled);
  const setTvMotionEnabled = useMotionArtworkStore((s) => s.setTvEnabled);
  const tvVideoAspect = useMotionArtworkStore((s) => s.tvVideoAspect);
  const setTvVideoAspect = useMotionArtworkStore((s) => s.setTvVideoAspect);

  const [viewMode, setViewMode] = useState<TvViewMode>('lyrics');
  const [remotePrefs, setRemotePrefs] = useState({ playerStyle: 'normal' as 'normal' | 'exhale', lyricsOpen: false, immersiveOpen: false, showQueue: false, showClock: false, immersiveParticles: true });
  const [queueOpen, setQueueOpen] = useState(false);
  const [qrOverlayOpen, setQrOverlayOpen] = useState(false);
  const [pairRequest, setPairRequest] = useState<PairRequestState | null>(null);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [autoLaunched, setAutoLaunched] = useState(false);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [focusedControl, setFocusedControl] = useState<TvControlId>('play');
  const [pairDecisionFocus, setPairDecisionFocus] = useState<'reject' | 'accept'>('accept');
  const [queueFocusIdx, setQueueFocusIdx] = useState(0);
  const remoteLocked = Boolean(currentTrack && !pairRequest && !needsAudioUnlock);
  const [palette, setPalette] = useState<Array<[number, number, number]>>([
    [72, 118, 102],
    [122, 144, 86],
    [54, 108, 134],
    [92, 108, 96],
  ]);

  const wsRef = useRef<WebSocket | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const pendingAutoStartRef = useRef<{ startTime: number; autoPlay: boolean } | null>(null);
  const audioUnlockedOnceRef = useRef(false);
  const hasPlayedOnceRef = useRef(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pairUrl = qrToken ? `${origin}/?pair=${encodeURIComponent(qrToken)}` : '';

  const showControlsBriefly = useCallback((ms = 4000) => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, ms);
  }, []);

  // Wake Lock API to keep TV screen awake
  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    const acquire = () => {
      if (!nav.wakeLock) return;
      void nav.wakeLock
        .request('screen')
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
    };
    acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release?.().catch(() => {});
    };
  }, []);

  // Countdown tick (for pairing code TTL & 30s approval modal)
  useEffect(() => {
    const id = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-regenerate code when it hits 0:00 while waiting
  useEffect(() => {
    if (!roomId || !hostSecret || !pairCodeExpiresAt) return;
    if (nowTs < pairCodeExpiresAt) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'tv:regenerate_code' }));
    }
  }, [nowTs, pairCodeExpiresAt, roomId, hostSecret]);

  // Extract palette for fluid 96x96 backdrop
  useEffect(() => {
    if (!currentTrack) return;
    let alive = true;
    void extractArtworkPalette(currentTrack.cover, currentTrack.title).then((pal) => {
      if (alive) setPalette(pal);
    });
    return () => {
      alive = false;
    };
  }, [currentTrack?.videoId, currentTrack?.cover, currentTrack?.title]);

  // Reposition the indestructible #yt-mount iframe (1:1 left slot by default, or 16:9 fullscreen) with zero controls
  useEffect(() => {
    const mount = document.getElementById('yt-mount');
    if (!mount) return;

    const parkHidden = () => {
      mount.classList.remove('yt-mount-square', 'yt-mount-wide');
      mount.style.position = 'fixed';
      mount.style.left = '-9999px';
      mount.style.top = '0px';
      mount.style.width = '320px';
      mount.style.height = '200px';
      mount.style.opacity = '0.001';
      mount.style.pointerEvents = 'none';
      mount.style.clipPath = 'none';
      mount.style.borderRadius = '0px';
      mount.style.boxShadow = 'none';
      mount.style.zIndex = '0';
    };

    const blockedByOverlay = Boolean(pairRequest || qrOverlayOpen || needsAudioUnlock || queueOpen);
    if (viewMode !== 'video' || !currentTrack || blockedByOverlay) {
      parkHidden();
      if (viewMode !== 'video' && useMotionArtworkStore.getState().activeVisualSlot === 'yt-video') {
        useMotionArtworkStore.getState().setActiveVisualSlot('none');
      }
      return;
    }

    // Claim exclusive hardware decoder slot FIRST before revealing YouTube iframe
    useMotionArtworkStore.getState().setActiveVisualSlot('yt-video');

    let rafId = 0;
    let cancelled = false;
    const syncToTvMode = () => {
      if (cancelled) return;
      if (tvVideoAspect === '16:9') {
        mount.classList.remove('yt-mount-square');
        mount.classList.add('yt-mount-wide');
        mount.style.position = 'fixed';
        mount.style.left = '0px';
        mount.style.top = '0px';
        mount.style.width = '100vw';
        mount.style.height = '100vh';
        mount.style.opacity = '1';
        mount.style.pointerEvents = 'none';
        mount.style.clipPath = 'none';
        mount.style.borderRadius = '0px';
        mount.style.boxShadow = 'none';
        mount.style.zIndex = 'var(--z-yt-video)';
        return;
      }

      const slot = document.getElementById('tv-video-slot');
      if (!slot) {
        parkHidden();
        return;
      }
      const rect = slot.getBoundingClientRect();
      if (!isRectVisibleInViewport(rect, window.innerWidth, window.innerHeight)) {
        parkHidden();
        return;
      }
      mount.classList.remove('yt-mount-wide');
      mount.classList.add('yt-mount-square');
      mount.style.position = 'fixed';
      mount.style.left = `${Math.round(rect.left)}px`;
      mount.style.top = `${Math.round(rect.top)}px`;
      mount.style.width = `${Math.round(rect.width)}px`;
      mount.style.height = `${Math.round(rect.height)}px`;
      mount.style.opacity = '1';
      mount.style.pointerEvents = 'none';
      mount.style.clipPath = 'inset(0 round 18px)';
      mount.style.borderRadius = '18px';
      mount.style.boxShadow = '0 28px 72px rgba(0,0,0,0.5)';
      mount.style.zIndex = 'var(--z-yt-video)';
    };

    const scheduleSync = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncToTvMode);
    };

    const revealRaf = requestAnimationFrame(() => {
      scheduleSync();
      showControlsBriefly(3000);
    });
    const t1 = window.setTimeout(scheduleSync, 120);
    window.addEventListener('resize', scheduleSync);

    const slotEl = document.getElementById('tv-video-slot');
    const ro = slotEl && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
    if (ro && slotEl) ro.observe(slotEl);

    return () => {
      cancelled = true;
      cancelAnimationFrame(revealRaf);
      cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.removeEventListener('resize', scheduleSync);
      ro?.disconnect();
    };
  }, [viewMode, tvVideoAspect, currentTrack, pairRequest, qrOverlayOpen, needsAudioUnlock, queueOpen, showControlsBriefly]);

  // Keep controls visible while paused or queue/QR open
  useEffect(() => {
    if (!isPlaying || queueOpen || qrOverlayOpen) {
      setControlsVisible(true);
      if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
    } else {
      showControlsBriefly(3500);
    }
  }, [isPlaying, queueOpen, qrOverlayOpen, viewMode, showControlsBriefly]);

  // Create or join TV room from URL (?room=...&t=...&auto=1 for Google Cast)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room')?.trim();
    const urlToken = params.get('t')?.trim();
    const isAuto = params.get('auto') === '1';

    if (urlRoom && urlToken) {
      setRoomId(urlRoom);
      setHostSecret(urlToken);
      setAutoLaunched(isAuto);
      try {
        window.sessionStorage.setItem(
          TV_HOST_SESSION_KEY,
          JSON.stringify({ roomId: urlRoom, hostSecret: urlToken })
        );
      } catch {
        // Ignore
      }
      return;
    }

    // Try resuming existing TV host session on refresh
    try {
      const savedRaw = window.sessionStorage.getItem(TV_HOST_SESSION_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as { roomId?: string; hostSecret?: string };
        if (parsed.roomId && parsed.hostSecret) {
          setRoomId(parsed.roomId);
          setHostSecret(parsed.hostSecret);
          return;
        }
      }
    } catch {
      // Ignore
    }

    let cancelled = false;
    void fetch('/api/tv/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initiator: 'tv', roomName: 'TV Sala' }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || !data?.ok) return;
        setRoomId(data.roomId);
        setHostSecret(data.hostSecret);
        setRoomName(data.roomName || 'TV Sala');
        setQrToken(data.qrToken || '');
        setPairCode(data.pairCode || '');
        setPairCodeExpiresAt(Number(data.pairCodeExpiresAt) || 0);
        try {
          window.sessionStorage.setItem(
            TV_HOST_SESSION_KEY,
            JSON.stringify({ roomId: data.roomId, hostSecret: data.hostSecret })
          );
        } catch {
          // Ignore
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const createFreshRoom = useCallback(() => {
    try {
      window.sessionStorage.removeItem(TV_HOST_SESSION_KEY);
    } catch {
      // Ignore
    }
    void fetch('/api/tv/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initiator: 'tv', roomName }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!data?.ok) return;
        setRoomId(data.roomId);
        setHostSecret(data.hostSecret);
        setQrToken(data.qrToken || '');
        setPairCode(data.pairCode || '');
        setPairCodeExpiresAt(Number(data.pairCodeExpiresAt) || 0);
        setAutoLaunched(false);
        setQrOverlayOpen(false);
        setConnectedCount(0);
        try {
          window.sessionStorage.setItem(
            TV_HOST_SESSION_KEY,
            JSON.stringify({ roomId: data.roomId, hostSecret: data.hostSecret })
          );
        } catch {
          // Ignore
        }
      })
      .catch(() => {});
  }, [roomName]);

  const sendStateSnapshot = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const st = useMusicStore.getState();
    const curTime = playerController.isReady() ? playerController.getCurrentTime() : st.currentTime;
    const dur = playerController.isReady() ? playerController.getDuration() : st.duration;
    ws.send(
      JSON.stringify({
        type: 'TV_STATE',
        state: {
          track: st.currentTrack,
          queue: st.queue.slice(0, 60),
          qIndex: st.currentIndex,
          isPlaying: st.isPlaying,
          buffering: st.isBuffering,
          currentTime: curTime,
          duration: dur > 0 ? dur : st.currentTrack?.duration ?? st.duration,
          volume: st.isMuted ? 0 : st.volume,
          shuffle: st.shuffle,
          repeat: st.repeat,
          autoPlayInf: st.autoPlay,
          mode: viewMode,
          playerStyle: remotePrefs.playerStyle,
          lyricsOpen: remotePrefs.lyricsOpen,
          immersiveOpen: remotePrefs.immersiveOpen,
          showQueue: remotePrefs.showQueue,
          showClock: remotePrefs.showClock,
          immersiveParticles: remotePrefs.immersiveParticles,
          videoAspect: tvVideoAspect,
          motionArtEnabled: tvMotionEnabled,
          needsAudioUnlock,
          roomName,
          qrOpen: qrOverlayOpen,
        },
      })
    );
  }, [viewMode, remotePrefs, tvVideoAspect, tvMotionEnabled, needsAudioUnlock, roomName, qrOverlayOpen]);

  const sendStateRef = useRef(sendStateSnapshot);
  sendStateRef.current = sendStateSnapshot;

  // WebSocket connection as authenticated TV host
  useEffect(() => {
    if (!roomId || !hostSecret) return;
    let disposed = false;
    let attempts = 0;
    let timer: number | null = null;

    const connect = () => {
      if (disposed) return;
      setWsStatus(attempts === 0 ? 'connecting' : 'reconnecting');
      const ws = new WebSocket(buildWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'auth',
            role: 'tv',
            roomId,
            hostSecret,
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
          attempts = 0;
          setWsStatus('connected');
          if (typeof msg.roomName === 'string') setRoomName(msg.roomName);
          if (typeof msg.qrToken === 'string') setQrToken(msg.qrToken);
          if (typeof msg.pairCode === 'string') setPairCode(msg.pairCode);
          if (Number.isFinite(Number(msg.pairCodeExpiresAt))) {
            setPairCodeExpiresAt(Number(msg.pairCodeExpiresAt));
          }
          sendStateRef.current();
          return;
        }

        if (msg.type === 'AUTH_ERROR' || msg.type === 'TV_ROOM_CLOSED') {
          disposed = true;
          ws.close();
          createFreshRoom();
          return;
        }

        if (msg.type === 'TV_ROOM_INFO') {
          if (typeof msg.roomName === 'string') setRoomName(msg.roomName);
          if (typeof msg.pairCode === 'string') setPairCode(msg.pairCode);
          if (Number.isFinite(Number(msg.pairCodeExpiresAt))) {
            setPairCodeExpiresAt(Number(msg.pairCodeExpiresAt));
          }
          setConnectedCount(Number(msg.connectedControllers) || 0);
          return;
        }

        if (msg.type === 'tv:pair_request') {
          setPairRequest({
            requestId: String(msg.requestId ?? ''),
            deviceName: String(msg.deviceName ?? 'Dispositivo'),
            expiresAt: Number(msg.expiresAt) || Date.now() + 30_000,
          });
          setPairDecisionFocus('accept');
          return;
        }

        if (msg.type === 'tv:pair_request_expired') {
          setPairRequest((prev) => (prev?.requestId === msg.requestId ? null : prev));
          return;
        }

        // Incoming authenticated remote commands from Phone / PC
        const store = useMusicStore.getState();
        switch (msg.type) {
          case 'CMD_PLAY':
            playerController.play();
            store.setPlaying(true);
            hasPlayedOnceRef.current = true;
            sendStateRef.current();
            break;
          case 'CMD_PAUSE':
            playerController.pause();
            store.setPlaying(false);
            sendStateRef.current();
            break;
          case 'CMD_SEEK': {
            const target = Math.max(0, Number(msg.time) || 0);
            store.requestSeek(target);
            sendStateRef.current();
            break;
          }
          case 'CMD_LOAD_TRACK': {
            const t = msg.track as Track | undefined;
            if (!t) break;
            const q = Array.isArray(msg.queue) ? (msg.queue as Track[]) : [t];
            const startTime = Math.max(0, Number(msg.startTime) || 0);
            const auto = msg.autoPlay !== false;
            pendingAutoStartRef.current = { startTime, autoPlay: auto };
            hasPlayedOnceRef.current = true;
            store.playTrack(t, q, false);
            if (startTime > 0.5 && isValidYoutubeVideoId(t.videoId)) {
              window.setTimeout(() => {
                playerController.load(t.videoId, startTime, auto);
                syncPlaybackClock(startTime, auto);
              }, 120);
            }
            if (!audioUnlockedOnceRef.current && auto) {
              window.setTimeout(() => {
                const live = useMusicStore.getState();
                if (!live.isPlaying || playerController.getCurrentTime() < 0.05) {
                  setNeedsAudioUnlock(true);
                }
              }, 2400);
            }
            setQrOverlayOpen(false);
            sendStateRef.current();
            break;
          }
          case 'CMD_NEXT':
            store.skipNext();
            sendStateRef.current();
            break;
          case 'CMD_PREV':
            store.skipPrev();
            sendStateRef.current();
            break;
          case 'CMD_SET_QUEUE': {
            const q = Array.isArray(msg.queue) ? (msg.queue as Track[]) : [];
            const idx = Math.max(0, Math.min(q.length - 1, Number(msg.index) || 0));
            if (typeof msg.autoPlayInf === 'boolean' && store.autoPlay !== msg.autoPlayInf) {
              store.toggleAutoPlay();
            }
            if (q.length > 0) {
              store.reorderQueue(q);
              if (idx >= 0 && q[idx]?.videoId !== store.currentTrack?.videoId) {
                store.playQueueAt(idx);
              }
            }
            sendStateRef.current();
            break;
          }
          case 'CMD_SET_VOLUME':
            store.setVolume(Math.max(0, Math.min(100, Number(msg.volume) || 0)));
            sendStateRef.current();
            break;
          case 'CMD_SET_VIDEO_MODE': {
            const m: TvViewMode = msg.mode === 'cover' || msg.mode === 'video' ? msg.mode : 'lyrics';
            setViewMode(m);
            break;
          }
          case 'CMD_SET_VIDEO_ASPECT': {
            const a: TvVideoAspect = msg.aspect === '16:9' ? '16:9' : '1:1';
            setTvVideoAspect(a);
            break;
          }
          case 'CMD_SET_MOTION_ART': {
            setTvMotionEnabled(Boolean(msg.enabled));
            break;
          }
          case 'CMD_SYNC_PREFS': {
            const prefs = msg.prefs && typeof msg.prefs === 'object' ? msg.prefs as Record<string, unknown> : {};
            setRemotePrefs((prev) => ({
              ...prev,
              playerStyle: prefs.playerStyle === 'exhale' ? 'exhale' : prefs.playerStyle === 'normal' ? 'normal' : prev.playerStyle,
              lyricsOpen: typeof prefs.lyricsOpen === 'boolean' ? prefs.lyricsOpen : prev.lyricsOpen,
              immersiveOpen: typeof prefs.immersiveOpen === 'boolean' ? prefs.immersiveOpen : prev.immersiveOpen,
              showQueue: typeof prefs.showQueue === 'boolean' ? prefs.showQueue : prev.showQueue,
              showClock: typeof prefs.showClock === 'boolean' ? prefs.showClock : prev.showClock,
              immersiveParticles: typeof prefs.immersiveParticles === 'boolean' ? prefs.immersiveParticles : prev.immersiveParticles,
            }));
            if (prefs.mode === 'video' || prefs.mode === 'cover' || prefs.mode === 'lyrics') setViewMode(prefs.mode);
            else if (typeof prefs.lyricsOpen === 'boolean') setViewMode(prefs.lyricsOpen ? 'lyrics' : 'cover');
            if (typeof prefs.motionArtEnabled === 'boolean') setTvMotionEnabled(prefs.motionArtEnabled);
            if (prefs.videoAspect === '1:1' || prefs.videoAspect === '16:9') setTvVideoAspect(prefs.videoAspect);
            if (typeof prefs.volume === 'number') useMusicStore.getState().setVolume(Math.max(0, Math.min(100, prefs.volume)));
            if (prefs.repeat === 'off' || prefs.repeat === 'all' || prefs.repeat === 'one') {
              let safety = 0;
              while (useMusicStore.getState().repeat !== prefs.repeat && safety < 3) {
                useMusicStore.getState().cycleRepeat();
                safety += 1;
              }
            }
            break;
          }
          case 'CMD_SET_SHUFFLE':
            if (typeof msg.value === 'boolean' && store.shuffle !== msg.value) store.toggleShuffle();
            sendStateRef.current();
            break;
          case 'CMD_SET_REPEAT': {
            const target = msg.value as RepeatMode | undefined;
            if (target === 'off' || target === 'all' || target === 'one') {
              let safety = 0;
              while (useMusicStore.getState().repeat !== target && safety < 3) {
                useMusicStore.getState().cycleRepeat();
                safety += 1;
              }
            }
            sendStateRef.current();
            break;
          }
          case 'CMD_SHOW_QR':
            setQrOverlayOpen(Boolean(msg.open));
            break;
          case 'CMD_RENAME':
            if (typeof msg.roomName === 'string' && msg.roomName.trim()) {
              setRoomName(msg.roomName.trim().slice(0, 40));
            }
            break;
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        attempts += 1;
        setWsStatus('reconnecting');
        const delay = Math.min(8000, 600 * Math.pow(1.6, attempts - 1));
        timer = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (timer) window.clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [roomId, hostSecret, createFreshRoom]);

  // Broadcast TV_STATE ~2x/sec while playing + immediately on key state transitions
  useEffect(() => {
    sendStateSnapshot();
    const id = window.setInterval(() => {
      sendStateRef.current();
    }, isPlaying ? 500 : 1800);
    return () => window.clearInterval(id);
  }, [isPlaying, isBuffering, currentTrack?.videoId, currentIndex, volume, shuffle, repeat, autoPlay, viewMode, tvVideoAspect, tvMotionEnabled, qrOverlayOpen, needsAudioUnlock, sendStateSnapshot]);

  // Clear audio unlock overlay once playback genuinely advances
  useEffect(() => {
    if (isPlaying && currentTime > 0.25) {
      audioUnlockedOnceRef.current = true;
      if (needsAudioUnlock) setNeedsAudioUnlock(false);
    }
  }, [isPlaying, currentTime, needsAudioUnlock]);

  const handleUnlockAudio = useCallback(() => {
    audioUnlockedOnceRef.current = true;
    setNeedsAudioUnlock(false);
    playerController.play();
    useMusicStore.getState().setPlaying(true);
    const pending = pendingAutoStartRef.current;
    if (pending && currentTrack?.videoId && isValidYoutubeVideoId(currentTrack.videoId)) {
      playerController.load(currentTrack.videoId, pending.startTime, true);
      pendingAutoStartRef.current = null;
    }
    sendStateRef.current();
  }, [currentTrack]);

  const handlePairDecision = useCallback((accepted: boolean) => {
    if (!pairRequest) return;
    wsRef.current?.send(
      JSON.stringify({
        type: 'tv:pair_decision',
        requestId: pairRequest.requestId,
        accepted,
      })
    );
    setPairRequest(null);
  }, [pairRequest]);

  const handleRegenerateCode = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: 'tv:regenerate_code' }));
  }, []);

  const handleExitTv = useCallback(() => {
    setDeviceOverride('auto');
    try {
      wsRef.current?.close();
    } catch {
      // Ignore socket close error
    }
    try {
      window.localStorage.removeItem(TV_HOST_SESSION_KEY);
    } catch {
      // Ignore storage error
    }
    window.location.assign('/?mode=desktop');
  }, []);

  const activateFocusedControl = useCallback(() => {
    switch (focusedControl) {
      case 'prev':
        skipPrev();
        break;
      case 'play':
        togglePlayPause();
        break;
      case 'next':
        skipNext();
        break;
      case 'lyrics':
        setViewMode('lyrics');
        break;
      case 'cover':
        setViewMode('cover');
        break;
      case 'video':
        setViewMode('video');
        break;
      case 'queue':
        setQueueOpen((v) => !v);
        setQueueFocusIdx(Math.max(0, currentIndex));
        break;
      case 'qr':
        setQrOverlayOpen((v) => !v);
        break;
      case 'exit':
        handleExitTv();
        break;
    }
  }, [focusedControl, skipPrev, togglePlayPause, skipNext, currentIndex, handleExitTv]);

  // Complete D-pad / physical remote control handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'MediaPlayPause') {
        e.preventDefault();
        togglePlayPause();
        showControlsBriefly();
        return;
      }
      if (k === 'MediaTrackNext') {
        e.preventDefault();
        skipNext();
        showControlsBriefly();
        return;
      }
      if (k === 'MediaTrackPrevious') {
        e.preventDefault();
        skipPrev();
        showControlsBriefly();
        return;
      }

      // Screen 7: Audio unlock overlay
      if (needsAudioUnlock && (k === 'Enter' || k === ' ')) {
        e.preventDefault();
        handleUnlockAudio();
        return;
      }

      // Screen 6: Security approval modal
      if (pairRequest) {
        if (k === 'ArrowLeft') {
          e.preventDefault();
          setPairDecisionFocus('reject');
        } else if (k === 'ArrowRight') {
          e.preventDefault();
          setPairDecisionFocus('accept');
        } else if (k === 'Enter' || k === ' ') {
          e.preventDefault();
          handlePairDecision(pairDecisionFocus === 'accept');
        } else if (k === 'Escape' || k === 'Backspace') {
          e.preventDefault();
          handlePairDecision(false);
        }
        return;
      }

      if (remoteLocked) return;

      // Dismiss QR overlay
      if (qrOverlayOpen && (k === 'Escape' || k === 'Backspace')) {
        e.preventDefault();
        setQrOverlayOpen(false);
        return;
      }

      // Queue drawer navigation
      if (queueOpen) {
        if (k === 'ArrowDown') {
          e.preventDefault();
          setQueueFocusIdx((i) => Math.min(Math.max(0, queue.length - 1), i + 1));
        } else if (k === 'ArrowUp') {
          e.preventDefault();
          setQueueFocusIdx((i) => Math.max(0, i - 1));
        } else if (k === 'Enter' || k === ' ') {
          e.preventDefault();
          playQueueAt(queueFocusIdx);
          setQueueOpen(false);
        } else if (k === 'Escape' || k === 'Backspace' || k === 'ArrowLeft') {
          e.preventDefault();
          setQueueOpen(false);
        }
        return;
      }

      // Waiting screen: OK regenerates pairing code
      if (!currentTrack && !autoLaunched) {
        if (k === 'Enter' || k === ' ') {
          e.preventDefault();
          handleRegenerateCode();
        }
        return;
      }

      // Active playback controls bar
      if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'Enter' || k === ' ') {
        showControlsBriefly(3500);
      }

      if (k === 'ArrowRight') {
        e.preventDefault();
        const idx = FOCUS_ORDER_CONTROLS.indexOf(focusedControl);
        setFocusedControl(FOCUS_ORDER_CONTROLS[(idx + 1) % FOCUS_ORDER_CONTROLS.length]);
      } else if (k === 'ArrowLeft') {
        e.preventDefault();
        const idx = FOCUS_ORDER_CONTROLS.indexOf(focusedControl);
        setFocusedControl(
          FOCUS_ORDER_CONTROLS[(idx - 1 + FOCUS_ORDER_CONTROLS.length) % FOCUS_ORDER_CONTROLS.length]
        );
      } else if (k === 'Enter' || k === ' ') {
        e.preventDefault();
        if (viewMode === 'video' && !controlsVisible) {
          showControlsBriefly(3000);
          return;
        }
        activateFocusedControl();
      } else if (k === 'Escape' || k === 'Backspace') {
        if (viewMode === 'video') {
          e.preventDefault();
          setViewMode('lyrics');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    needsAudioUnlock,
    handleUnlockAudio,
    pairRequest,
    pairDecisionFocus,
    handlePairDecision,
    qrOverlayOpen,
    queueOpen,
    queue.length,
    queueFocusIdx,
    playQueueAt,
    currentTrack,
    autoLaunched,
    handleRegenerateCode,
    focusedControl,
    remoteLocked,
    activateFocusedControl,
    togglePlayPause,
    skipNext,
    skipPrev,
    viewMode,
    controlsVisible,
    showControlsBriefly,
  ]);

  // Keep lyrics hydrated on TV (fallback when Cast starts without local lyrics cache)
  useEffect(() => {
    if (!currentTrack) return;
    if (lyrics.mode === 'empty' && !lyricsLoading && useMusicStore.getState().lyricsForId !== currentTrack.videoId) {
      void api
        .lyrics({
          artist: currentTrack.artist,
          title: currentTrack.title,
          album: currentTrack.album,
          duration: currentTrack.duration,
          videoId: currentTrack.videoId,
        })
        .then((res) => {
          useMusicStore.setState({
            lyrics: res.winner as LyricsData,
            lyricsAlternatives: res.alternatives,
            lyricsKey: res.key,
            lyricsSweepPending: res.sweepPending,
            lyricsForId: currentTrack.videoId,
          });
        })
        .catch(() => {});
    }
  }, [currentTrack, lyrics.mode, lyricsLoading]);

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const codeRemaining = pairCodeExpiresAt > 0 ? formatTvCountdown(pairCodeExpiresAt - nowTs) : '5:00';
  const reqRemainingSec = pairRequest ? Math.max(0, Math.ceil((pairRequest.expiresAt - nowTs) / 1000)) : 0;
  const showWaitingScreen = !currentTrack && !autoLaunched;
  

  return (
    <div
      className={`am-tv-root relative h-dvh w-screen overflow-hidden bg-[#111317] text-white select-none ${
        !controlsVisible && isPlaying && !pairRequest && !qrOverlayOpen && !needsAudioUnlock
          ? 'np-idle'
          : ''
      } ${remoteLocked ? 'cursor-none pointer-events-none' : ''}`}
      onMouseMove={() => { if (!remoteLocked) showControlsBriefly(3500); }}
      onPointerMove={() => { if (!remoteLocked) showControlsBriefly(3500); }}
      onTouchStart={() => { if (!remoteLocked) showControlsBriefly(3500); }}
    >
      {/* Ultra-lightweight 96x96 fluid mesh backdrop (paused in fullscreen 16:9 video to save RAM/CPU) */}
      <TvFluidBackdrop
        palette={palette}
        isPlaying={isPlaying}
        luminance={getPaletteLuminance(palette)}
        paused={viewMode === 'video' && tvVideoAspect === '16:9'}
      />

      {/* Top-right discreet Reconnecting pill (Screen 11) */}
      {wsStatus === 'reconnecting' && (
        <div className="fixed right-10 top-8 z-50 inline-flex items-center gap-2 rounded-full border border-white/18 bg-black/60 px-3.5 py-1.5 text-[13px] font-semibold text-amber-200 backdrop-blur-md">
          <WifiOff className="h-4 w-4 text-amber-300" strokeWidth={2} />
          <span>Reconectando...</span>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 5 — TV Waiting for Connection (/tv)
         ════════════════════════════════════════════════════════════════ */}
      {showWaitingScreen && (
        <div className="relative z-10 flex h-full w-full flex-col justify-between p-[clamp(36px,4.2vw,48px)]">
          {/* Top-left Logo + Room Name */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--am-accent)] text-white shadow-lg">
                <Disc3 className="h-5 w-5" strokeWidth={2.2} />
              </div>
              <div>
                <p className="text-[20px] font-bold tracking-tight leading-none">Music</p>
                <p className="mt-1 text-[13px] font-medium text-white/60">{roomName}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {connectedCount > 0 && (
                <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-[13px] font-semibold text-[#30d158]">
                  <span className="h-2 w-2 rounded-full bg-[#30d158]" />
                  {connectedCount} {connectedCount === 1 ? 'conectado' : 'conectados'}
                </span>
              )}
              <button
                type="button"
                onClick={handleExitTv}
                data-testid="tv-exit-button"
                className="inline-flex items-center gap-2 rounded-full border border-white/22 bg-white/[0.1] px-4 py-2 text-[13px] font-semibold text-white backdrop-blur-xl transition-colors hover:bg-white/[0.18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Monitor className="h-4 w-4 text-white/85" strokeWidth={2} />
                <span>Salir de TV</span>
              </button>
            </div>
          </div>

          {/* Main 2-column pairing layout */}
          <div className="mx-auto grid w-full max-w-[1160px] grid-cols-[1.15fr_0.85fr] items-center gap-12">
            <div className="space-y-6">
              <div className="space-y-3">
                <h1 className="text-[clamp(36px,4.4vw,54px)] font-extrabold tracking-[-0.03em] leading-[1.06]">
                  Conecta tu celular o PC
                </h1>
                <ol className="space-y-1.5 text-[clamp(15px,1.5vw,19px)] text-white/74">
                  <li>1. Abre Music en tu celular</li>
                  <li>2. Toca Salida de audio → Conectar por /tv</li>
                  <li>3. Escanea el QR o escribe el código</li>
                </ol>
              </div>

              <div className="inline-flex flex-col gap-3 rounded-[24px] border border-white/16 bg-white/[0.08] px-8 py-6 backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.35)]">
                <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/55">
                  Código único de 8 caracteres
                </span>
                <p className="font-mono text-[clamp(34px,4vw,52px)] font-black tracking-[0.16em] text-white tabular-nums">
                  {pairCode ? formatPairCodeClient(pairCode).replace('-', ' - ') : '···· - ····'}
                </p>
                <div className="flex items-center justify-between gap-6 pt-1">
                  <span className="tabular-nums text-[14px] font-medium text-white/62">
                    Expira en {codeRemaining}
                  </span>
                  <button
                    type="button"
                    onClick={handleRegenerateCode}
                    className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/14 px-4 py-2 text-[13px] font-semibold text-white ring-2 ring-white/80 transition-colors hover:bg-white/24 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.2} />
                    <span>Generar nuevo código</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center gap-4">
              {pairUrl ? (
                <QrCanvas value={pairUrl} size={276} />
              ) : (
                <div className="h-[292px] w-[292px] animate-pulse rounded-[20px] bg-white/10" />
              )}
              <p className="text-[14px] font-medium text-white/62">
                Escanea con la cámara de tu teléfono
              </p>
            </div>
          </div>

          <div className="flex justify-center">
            <span className="inline-flex items-center gap-2 text-[14px] font-medium text-white/62">
              <span className="h-2 w-2 rounded-full bg-[#30d158] animate-pulse" />
              <span>Esperando conexión...</span>
            </span>
          </div>
        </div>
      )}

      {/* Auto-launched via Google Cast waiting briefly for first CMD_LOAD_TRACK */}
      {!currentTrack && autoLaunched && (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-4 p-12 text-center">
          <button
            type="button"
            onClick={handleExitTv}
            data-testid="tv-exit-button"
            className="fixed right-10 top-8 inline-flex items-center gap-2 rounded-full border border-white/22 bg-white/[0.1] px-4 py-2 text-[13px] font-semibold text-white backdrop-blur-xl transition-colors hover:bg-white/[0.18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Monitor className="h-4 w-4 text-white/85" strokeWidth={2} />
            <span>Salir de TV</span>
          </button>
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--am-accent)] text-white shadow-xl">
            <Disc3 className="h-8 w-8 animate-spin" style={{ animationDuration: '5s' }} strokeWidth={2} />
          </div>
          <h2 className="text-[28px] font-bold tracking-tight">Conectado con {roomName}</h2>
          <p className="text-[16px] text-white/65">Elige una canción en tu celular o PC para empezar.</p>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 8 — Modo LETRAS en TV (Default) & Video 1:1 (Left slot + Lyrics)
         ════════════════════════════════════════════════════════════════ */}
      {currentTrack && (viewMode === 'lyrics' || (viewMode === 'video' && tvVideoAspect === '1:1')) && (
        <div className={`relative z-10 grid h-full w-full items-center overflow-hidden ${remotePrefs.playerStyle === 'exhale' ? 'grid-cols-[55%_45%]' : 'grid-cols-[38%_62%] gap-[4vw]'} p-[clamp(36px,4.2vw,48px)]`}>
          {remotePrefs.playerStyle === 'exhale' && <><img src={currentTrack.coverHD || currentTrack.cover} alt="" aria-hidden="true" className="pointer-events-none absolute object-cover" style={{ inset: -60, width: 'calc(100% + 120px)', height: 'calc(100% + 120px)', filter: 'blur(62px) saturate(145%) brightness(0.78)' }} /><div className="pointer-events-none absolute inset-0 bg-black/20" /></>}
          <div className="mx-auto flex w-full max-w-[440px] flex-col items-center">
            {viewMode === 'video' ? (
              <div
                id="tv-video-slot"
                data-testid="tv-video-slot"
                className="aspect-square w-full overflow-hidden rounded-[18px] bg-black/50 shadow-[0_28px_72px_rgba(0,0,0,0.5)] ring-1 ring-white/15"
              />
            ) : (
              <div
                className={`aspect-square w-full ${remotePrefs.playerStyle === 'exhale' ? '[mask-image:linear-gradient(to_right,#000_0%,#000_62%,rgba(0,0,0,.45)_84%,transparent_100%)]' : ''}`}
              >
                <MotionArtwork
                  slot="motion-np"
                  isTv
                  artist={currentTrack.artist}
                  title={currentTrack.title}
                  album={currentTrack.album}
                  duration={currentTrack.duration}
                  albumId={currentTrack.albumId}
                  fallbackSrc={currentTrack.coverHD || currentTrack.cover}
                  alt={currentTrack.title}
                  aspect="square"
                  isPlaying={isPlaying}
                  active={viewMode === 'lyrics' && !pairRequest && !qrOverlayOpen}
                  roundedClass="rounded-[18px]"
                  className="h-full w-full shadow-[0_28px_72px_rgba(0,0,0,0.45)]"
                />
              </div>
            )}

            <div className="mt-7 w-full">
              <h1 className="truncate text-[clamp(26px,2.4vw,34px)] font-extrabold tracking-[-0.025em] text-white">
                {currentTrack.title}
              </h1>
              <p className="mt-1 truncate text-[clamp(18px,1.6vw,22px)] font-medium text-white/70">
                {currentTrack.artist}
              </p>

              {/* Thumb-less clean progress bar */}
              <div className="mt-5 h-[5px] w-full overflow-hidden rounded-full bg-white/18">
                <div
                  className="h-full rounded-full bg-white/92 transition-[width] duration-300 ease-linear"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between tabular-nums text-[14px] font-medium text-white/62">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatRemaining(currentTime, duration)}</span>
              </div>
            </div>
          </div>

          <div className={`relative z-10 h-full min-h-0 w-full overflow-hidden ${remotePrefs.playerStyle === 'exhale' ? 'pl-6' : ''}`}>
            <AmllLyricsView
              lyrics={lyrics}
              loading={lyricsLoading}
              currentTime={currentTime}
              isPlaying={isPlaying}
              alternatives={lyricsAlternatives}
              sweepPending={lyricsSweepPending}
              onSelectSource={(id) => void switchLyricsSource(id)}
              onSeek={requestSeek}
              tvMode
            />
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 9 — Modo PORTADA en TV
         ════════════════════════════════════════════════════════════════ */}
      {currentTrack && viewMode === 'cover' && (
        remotePrefs.playerStyle === 'exhale' ? (
        <div className="relative z-10 h-full w-full overflow-hidden bg-[#071310]">
          <img src={currentTrack.coverHD || currentTrack.cover} alt="" aria-hidden="true" className="pointer-events-none absolute object-cover" style={{ inset: -60, width: 'calc(100% + 120px)', height: 'calc(100% + 120px)', filter: 'blur(62px) saturate(145%) brightness(0.78)' }} />
          <img src={currentTrack.coverHD || currentTrack.cover} alt="" aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 h-full w-1/2 object-cover" style={{ objectPosition: 'left center', transform: 'scaleX(-1) scale(1.06)', filter: 'blur(22px) brightness(0.94)', opacity: 0.94 }} />
          <img src={currentTrack.coverHD || currentTrack.cover} alt="" aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 h-full w-1/2 object-cover" style={{ objectPosition: 'right center', transform: 'scaleX(-1) scale(1.06)', filter: 'blur(22px) brightness(0.94)', opacity: 0.94 }} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-black/58 via-black/20 to-transparent" />
          {remotePrefs.showClock && <div className="absolute left-1/2 top-8 -translate-x-1/2 whitespace-nowrap text-[15px] font-semibold text-white/90 [text-shadow:0_1px_12px_rgba(0,0,0,.48)]">{new Date(nowTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {new Date(nowTs).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</div>}
          <div className="absolute inset-y-0 left-1/2 aspect-square h-full -translate-x-1/2">
            <MotionArtwork slot="motion-np" isTv artist={currentTrack.artist} title={currentTrack.title} album={currentTrack.album} duration={currentTrack.duration} albumId={currentTrack.albumId} fallbackSrc={currentTrack.coverHD || currentTrack.cover} alt={currentTrack.title} aspect="square" isPlaying={isPlaying} active={!pairRequest && !qrOverlayOpen} roundedClass="rounded-none" className="h-full w-full" />
          </div>
          <div className="absolute inset-x-0 bottom-[8%] z-10 mx-auto w-[min(540px,72vw)] text-center text-white [text-shadow:0_1px_12px_rgba(0,0,0,.5)]">
            <h1 className="truncate text-[clamp(26px,2.4vw,34px)] font-bold">{currentTrack.title}</h1>
            <p className="truncate text-[clamp(16px,1.6vw,22px)] text-white/75">{currentTrack.artist}{currentTrack.album ? ` — ${currentTrack.album}` : ''}</p>
            <div className="mt-5 h-[5px] overflow-hidden rounded-full bg-white/35"><div className="h-full rounded-full bg-[#b9dce3]" style={{ width: `${pct}%` }} /></div>
            <div className="mt-2 flex justify-between text-[13px] tabular-nums text-white/75"><span>{formatDuration(currentTime)}</span><span>{formatRemaining(currentTime, duration)}</span></div>
            <div className="mt-5 flex items-center justify-center gap-12 text-white"><SkipBack className="h-8 w-8 fill-current" /><span>{isPlaying ? <Pause className="h-11 w-11 fill-current" /> : <Play className="h-11 w-11 fill-current" />}</span><SkipForward className="h-8 w-8 fill-current" /></div>
          </div>
        </div>
        ) : (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center p-[clamp(36px,4.2vw,48px)]">
          <div className="flex w-full max-w-[min(56vh,490px)] flex-col items-center">
            <div
              className="aspect-square w-full"
            >
              <MotionArtwork
                slot="motion-np"
                isTv
                artist={currentTrack.artist}
                title={currentTrack.title}
                album={currentTrack.album}
                duration={currentTrack.duration}
                albumId={currentTrack.albumId}
                fallbackSrc={currentTrack.coverHD || currentTrack.cover}
                alt={currentTrack.title}
                aspect="square"
                isPlaying={isPlaying}
                active={viewMode === 'cover' && !pairRequest && !qrOverlayOpen}
                roundedClass="rounded-[20px]"
                className="h-full w-full shadow-[0_32px_84px_rgba(0,0,0,0.5)]"
              />
            </div>

            <div className="mt-7 w-full text-center">
              <h1 className="truncate text-[clamp(28px,2.8vw,38px)] font-extrabold tracking-[-0.025em] text-white">
                {currentTrack.title}
              </h1>
              <p className="mt-1 truncate text-[clamp(18px,1.8vw,24px)] font-medium text-white/70">
                {currentTrack.artist}
              </p>

              <div className="mt-6 h-[5px] w-full overflow-hidden rounded-full bg-white/18">
                <div
                  className="h-full rounded-full bg-white/92 transition-[width] duration-300 ease-linear"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between tabular-nums text-[14px] font-medium text-white/62">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatRemaining(currentTime, duration)}</span>
              </div>
            </div>
          </div>
        </div>
        )
      )}

      {/* Discreet bottom-left brand watermark during active TV playback */}
      {currentTrack && viewMode !== 'video' && (
        <div className="pointer-events-none fixed bottom-8 left-12 z-20 text-[13px] font-semibold tracking-tight text-white/42">
          Music · {roomName}
        </div>
      )}

      {/* Floating auto-hiding control bar (4s idle on Lyrics/Cover, 3s on Video) */}
      {currentTrack && controlsVisible && !remoteLocked && !pairRequest && !needsAudioUnlock && (
        <Portal>
          <div
            style={{ zIndex: 'var(--z-np-controls)' }}
            className="np-controls fixed inset-x-0 bottom-8 flex justify-center px-10 transition-opacity duration-300"
          >
            {viewMode === 'video' ? (
              <div className="flex w-full max-w-[960px] items-center gap-4 rounded-full border border-white/18 bg-black/76 px-5 py-3 backdrop-blur-xl shadow-[0_18px_50px_rgba(0,0,0,0.55)]">
                <Artwork
                  src={currentTrack.cover}
                  alt={currentTrack.title}
                  rounded="rounded-lg"
                  className="h-11 w-11 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-bold text-white">{currentTrack.title}</p>
                  <p className="truncate text-[13px] text-white/65">{currentTrack.artist}</p>
                  <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-white/20">
                    <div className="h-full bg-white" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-full bg-white/12 p-1">
                  {(['1:1', '16:9'] as TvVideoAspect[]).map((asp) => (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => setTvVideoAspect(asp)}
                      className={`rounded-full px-3 py-1 text-[12px] font-bold transition-colors ${
                        tvVideoAspect === asp
                          ? 'bg-white text-[#111317]'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      {asp}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white ring-2 ring-white/80 hover:bg-white/25"
                >
                  {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('lyrics')}
                  className="shrink-0 rounded-full bg-white px-4 py-2 text-[13px] font-bold text-[#111317] hover:bg-white/90"
                >
                  Volver a Letras
                </button>
                <button
                  type="button"
                  onClick={handleExitTv}
                  aria-label="Salir de TV"
                  data-testid="tv-exit-button"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <Monitor className="h-4 w-4" strokeWidth={2} />
                  <span className="hidden lg:inline">Salir de TV</span>
                </button>
              </div>
            ) : (
            <div className="flex items-center gap-1.5 rounded-full border border-white/18 bg-black/58 px-3 py-2 backdrop-blur-xl shadow-[0_18px_50px_rgba(0,0,0,0.45)]">
              {(
                [
                  { id: 'prev', label: 'Anterior', icon: SkipBack, active: false },
                  { id: 'play', label: isPlaying ? 'Pausar' : 'Reproducir', icon: isPlaying ? Pause : Play, active: false },
                  { id: 'next', label: 'Siguiente', icon: SkipForward, active: false },
                  { id: 'lyrics', label: 'Letras', icon: AlignLeft, active: viewMode === 'lyrics' },
                  { id: 'cover', label: 'Portada', icon: Disc3, active: viewMode === 'cover' },
                  { id: 'video', label: 'Video', icon: Video, active: false },
                  { id: 'queue', label: 'Cola', icon: ListMusic, active: queueOpen },
                  { id: 'qr', label: 'QR / Sala', icon: QrCode, active: qrOverlayOpen },
                  { id: 'exit', label: 'Salir de TV', icon: Monitor, active: false },
                ] as Array<{ id: TvControlId; label: string; icon: typeof Play; active: boolean }>
              ).map((btn) => {
                const Icon = btn.icon;
                const isFocused = focusedControl === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    data-testid={btn.id === 'exit' ? 'tv-exit-button' : undefined}
                    onClick={() => {
                      setFocusedControl(btn.id);
                      switch (btn.id) {
                        case 'prev':
                          skipPrev();
                          break;
                        case 'play':
                          togglePlayPause();
                          break;
                        case 'next':
                          skipNext();
                          break;
                        case 'lyrics':
                          setViewMode('lyrics');
                          break;
                        case 'cover':
                          setViewMode('cover');
                          break;
                        case 'video':
                          setViewMode('video');
                          break;
                        case 'queue':
                          setQueueOpen((v) => !v);
                          break;
                        case 'qr':
                          setQrOverlayOpen((v) => !v);
                          break;
                        case 'exit':
                          handleExitTv();
                          break;
                      }
                    }}
                    aria-label={btn.label}
                    className={`flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                      btn.active
                        ? 'bg-white text-[#111317]'
                        : 'text-white/85 hover:bg-white/15'
                    } ${isFocused ? 'ring-2 ring-white ring-offset-2 ring-offset-black/40' : ''}`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={2} />
                    {['lyrics', 'cover', 'video', 'queue', 'qr', 'exit'].includes(btn.id) && (
                      <span className="hidden lg:inline">{btn.label}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          </div>
        </Portal>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 11 — Queue Drawer on TV (D-pad navigable)
         ════════════════════════════════════════════════════════════════ */}
      {queueOpen && (
        <div className="fixed inset-y-0 right-0 z-40 flex w-[min(420px,42vw)] flex-col border-l border-white/16 bg-[#14161c]/88 p-8 backdrop-blur-xl shadow-[-24px_0_64px_rgba(0,0,0,0.45)]">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-[22px] font-bold tracking-tight">Siguiente</h2>
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              aria-label="Cerrar cola"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="no-scrollbar flex-1 space-y-1.5 overflow-y-auto">
            {queue.map((item, idx) => {
              const active = idx === currentIndex;
              const focused = idx === queueFocusIdx;
              return (
                <button
                  key={`${item.videoId}-${idx}`}
                  type="button"
                  onClick={() => {
                    playQueueAt(idx);
                    setQueueOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${
                    active ? 'bg-white/18' : 'hover:bg-white/10'
                  } ${focused ? 'ring-2 ring-white' : ''}`}
                >
                  <Artwork
                    src={item.cover}
                    alt={item.title}
                    rounded="rounded-lg"
                    className="h-12 w-12 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-white">{item.title}</p>
                    <p className="truncate text-[13px] text-white/62">{item.artist}</p>
                  </div>
                  <span className="tabular-nums text-[12px] text-white/50">{item.durationText}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Room QR Overlay (toggled from TV or Phone) */}
      {qrOverlayOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/72 p-10 backdrop-blur-md"
          onClick={() => setQrOverlayOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center gap-5 rounded-[28px] border border-white/18 bg-[#1a1c22]/95 p-10 text-center shadow-[0_28px_80px_rgba(0,0,0,0.65)]"
          >
            <h2 className="text-[26px] font-bold tracking-tight">{roomName}</h2>
            {pairUrl && <QrCanvas value={pairUrl} size={236} />}
            <p className="font-mono text-[26px] font-black tracking-[0.16em] text-white">
              {pairCode ? formatPairCodeClient(pairCode).replace('-', ' - ') : '···· - ····'}
            </p>
            <p className="tabular-nums text-[13px] text-white/60">
              Expira en {codeRemaining} · {connectedCount}{' '}
              {connectedCount === 1 ? 'dispositivo conectado' : 'dispositivos conectados'}
            </p>
            <button
              type="button"
              onClick={() => setQrOverlayOpen(false)}
              className="rounded-full bg-white px-6 py-2.5 text-[14px] font-bold text-[#111317] ring-2 ring-white"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 6 — Security Approval Modal (manual 8-char code)
         ════════════════════════════════════════════════════════════════ */}
      {pairRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-10 backdrop-blur-md">
          <div className="w-full max-w-[540px] rounded-[28px] border border-white/20 bg-[#1c1d22]/95 p-9 text-center shadow-[0_28px_80px_rgba(0,0,0,0.68)]">
            <h2 className="text-[26px] font-extrabold leading-snug tracking-tight text-white">
              ¿Permitir que «{pairRequest.deviceName}» controle esta TV?
            </h2>
            <p className="mt-2 tabular-nums text-[14px] text-white/60">
              Se rechazará automáticamente en {reqRemainingSec}s si no respondes.
            </p>
            <div className="mt-7 grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => handlePairDecision(false)}
                className={`h-14 rounded-2xl border border-white/18 bg-white/10 text-[16px] font-bold text-white transition-transform ${
                  pairDecisionFocus === 'reject' ? 'scale-[1.03] ring-4 ring-white' : ''
                }`}
              >
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => handlePairDecision(true)}
                className={`h-14 rounded-2xl bg-[var(--am-accent)] text-[16px] font-bold text-white transition-transform ${
                  pairDecisionFocus === 'accept' ? 'scale-[1.03] ring-4 ring-white' : ''
                }`}
              >
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════
          SCREEN 7 — Autoplay Audio Unlock Overlay
         ════════════════════════════════════════════════════════════════ */}
      {needsAudioUnlock && !pairRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-10 backdrop-blur-md">
          <button
            type="button"
            onClick={handleUnlockAudio}
            autoFocus
            className="flex items-center gap-4 rounded-full bg-white px-9 py-5 text-[22px] font-extrabold text-[#111317] shadow-[0_20px_60px_rgba(0,0,0,0.55)] ring-4 ring-white/50 transition-transform hover:scale-105"
          >
            <Play className="h-7 w-7 fill-current" />
            <span>Presiona OK en tu control para activar el audio</span>
          </button>
        </div>
      )}
    </div>
  );
}
