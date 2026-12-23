import { useEffect, useRef } from 'react';
import { useMusicStore } from '../store/useMusicStore';
import { useTasteProfile } from '../store/tasteProfile';
import { api } from '../utils/api';
import { isValidYoutubeVideoId } from '../utils/musicHelpers';
import { syncPlaybackClock } from '../utils/playbackClock';
import {
  cachePlayableVideoId,
  playerController,
  type YTPlayerInstance,
} from '../utils/playerController';
import { useTvStore } from '../store/useTvStore';
import { useMotionArtworkStore } from '../store/useMotionArtworkStore';
import { isRectVisibleInViewport } from '../utils/motionArtworkHelpers';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          width?: number | string;
          height?: number | string;
          videoId?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      resolve();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

function getOrCreateMount(): HTMLElement {
  let mount = document.getElementById('yt-mount');
  if (!mount) {
    mount = document.createElement('div');
    mount.id = 'yt-mount';
    const inner = document.createElement('div');
    inner.id = 'yt-player-host';
    mount.appendChild(inner);
    document.body.appendChild(mount);
  } else if (!document.getElementById('yt-player-host')) {
    const inner = document.createElement('div');
    inner.id = 'yt-player-host';
    mount.appendChild(inner);
  }
  return mount;
}

function applyIframeAttributes(player: YTPlayerInstance | null): void {
  if (!player) return;
  try {
    const iframe = player.getIframe();
    if (!iframe) return;
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
  } catch {
    // Ignore cross-origin sandbox restriction
  }
}

export function useYouTubePlayer(opts?: { manageMount?: boolean }) {
  const manageMount = opts?.manageMount !== false;
  const initializedRef = useRef(false);
  const triedIdsRef = useRef<Set<string>>(new Set());
  const candidatesRef = useRef<string[]>([]);
  const failoverInFlightRef = useRef(false);
  const lastTrackKeyRef = useRef<string>('');
  const consecutiveSkipsRef = useRef(0);
  const masterVolumeRef = useRef(80);
  const fadeOutStartedForIdRef = useRef<string>('');
  const fadeInDoneForIdRef = useRef<string>('');
  const sleepStopTriggeredRef = useRef(false);

  const currentTrack = useMusicStore((s) => s.currentTrack);
  const volume = useMusicStore((s) => s.volume);
  const isMuted = useMusicStore((s) => s.isMuted);
  const videoMode = useMusicStore((s) => s.videoMode);
  const nowPlayingOpen = useMusicStore((s) => s.nowPlayingOpen);
  const nowPlayingTab = useMusicStore((s) => s.nowPlayingTab);
  const modalOpen = useMusicStore((s) => Boolean(s.modal));

  masterVolumeRef.current = volume;

  // Stable refs so YT.Player callbacks never capture stale closures
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

  const onNextRef = useRef(() => {
    useMusicStore.getState().skipNext();
  });
  onNextRef.current = () => useMusicStore.getState().skipNext();

  const queueRef = useRef(useMusicStore.getState().queue);
  const currentIndexRef = useRef(useMusicStore.getState().currentIndex);
  const completedPlayForKeyRef = useRef('');

  useEffect(() => {
    return useMusicStore.subscribe((state) => {
      queueRef.current = state.queue;
      currentIndexRef.current = state.currentIndex;
    });
  }, []);

  const onErrorRef = useRef<(code: number) => void>(() => {});

  // Reset per-track failover state when the active track identity changes
  useEffect(() => {
    const key = currentTrack ? `${currentTrack.artist}|${currentTrack.title}|${currentTrack.videoId}` : '';
    if (key !== lastTrackKeyRef.current) {
      lastTrackKeyRef.current = key;
      triedIdsRef.current = new Set();
      candidatesRef.current = [];
      failoverInFlightRef.current = false;
      fadeOutStartedForIdRef.current = '';
      fadeInDoneForIdRef.current = '';
      sleepStopTriggeredRef.current = false;
      completedPlayForKeyRef.current = '';
      if (currentTrack?.videoId && isValidYoutubeVideoId(currentTrack.videoId)) {
        triedIdsRef.current.add(currentTrack.videoId);
      }
    }
  }, [currentTrack]);

  // Keep imperative failover handler up to date via ref
  onErrorRef.current = (errorCode: number) => {
    if (useTvStore.getState().status === 'connected') return;
    const store = useMusicStore.getState();
    const track = currentTrackRef.current;
    const failedId = store.activeVideoId || track?.videoId || '';

    console.warn(`[yt-player] error code=${errorCode} videoId=${failedId} title="${track?.title ?? ''}"`);

    if (errorCode === 153) {
      store.setBuffering(false);
      store.setPlaying(false);
      store.showToast({
        message: 'Error 153: abre la app en una pestaña nueva para que YouTube reciba el Referer',
        actionLabel: 'Abrir en nueva pestaña',
        actionUrl: window.location.href,
      });
      return;
    }

    if (!track || failoverInFlightRef.current) return;
    if (failedId) triedIdsRef.current.add(failedId);

    const tryNextCandidate = async () => {
      failoverInFlightRef.current = true;
      store.setBuffering(true);
      store.setPlaying(true);

      try {
        // 1. Drain already-fetched candidates first (up to 5 attempts)
        let nextId = candidatesRef.current.find(
          (id) => isValidYoutubeVideoId(id) && !triedIdsRef.current.has(id)
        );

        // 2. If none left locally, query /api/resolve-alt for up to 6 unique 11-char IDs
        if (!nextId && triedIdsRef.current.size <= 5) {
          const excludeArr = Array.from(triedIdsRef.current);
          const res = await api.resolveAlt(track.artist, track.title, excludeArr);
          const fresh = res.alternatives
            .map((a) => a.videoId)
            .filter((id) => isValidYoutubeVideoId(id) && !triedIdsRef.current.has(id));
          candidatesRef.current = [...candidatesRef.current, ...fresh];
          nextId = fresh[0];
        }

        // Bail if user switched songs while resolving
        if (currentTrackRef.current?.title !== track.title || currentTrackRef.current?.artist !== track.artist) {
          return;
        }

        if (nextId && triedIdsRef.current.size <= 6) {
          triedIdsRef.current.add(nextId);
          useMusicStore.getState().overrideActiveVideoId(nextId);
          playerController.load(nextId, 0, true);
          return;
        }

        // 3. All candidates exhausted -> skip silently with discreet toast (bounded to avoid infinite loops)
        if (store.queue.length > 1 && consecutiveSkipsRef.current < 3) {
          consecutiveSkipsRef.current += 1;
          store.showToast({
            message: `Se omitió "${track.title}" al no encontrar una fuente disponible`,
          });
          onNextRef.current();
        } else {
          store.setBuffering(false);
          store.setPlaying(false);
          store.showToast({
            message: 'No se encontró una versión reproducible para esta pista.',
          });
        }
      } catch {
        if (store.queue.length > 1 && consecutiveSkipsRef.current < 3) {
          consecutiveSkipsRef.current += 1;
          onNextRef.current();
        } else {
          store.setBuffering(false);
          store.setPlaying(false);
        }
      } finally {
        failoverInFlightRef.current = false;
      }
    };

    void tryNextCandidate();
  };

  // Mount singleton YouTube player ONCE (StrictMode-safe; never destroyed on re-renders)
  useEffect(() => {
    if (initializedRef.current || playerController.isInitialized()) return;
    initializedRef.current = true;
    playerController.markInitialized();
    getOrCreateMount();

    void loadYouTubeIframeAPI().then(() => {
      if (!window.YT?.Player || playerController.getInstance()) return;
      const host = document.getElementById('yt-player-host');
      if (!host) return;

      const playerVars: Record<string, number | string> = {
        autoplay: 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        enablejsapi: 1,
      };
      if (window.location.protocol.startsWith('http')) {
        playerVars.origin = window.location.origin;
      }

      const instance = new window.YT.Player(host, {
        width: '100%',
        height: '100%',
        playerVars,
        events: {
          onReady: (e) => {
            playerController.attach(e.target);
            applyIframeAttributes(e.target);

            const st = useMusicStore.getState();
            playerController.setVolume(st.volume, st.isMuted);

            const pending = playerController.consumePendingLoad();
            if (pending && isValidYoutubeVideoId(pending.videoId)) {
              playerController.load(pending.videoId, pending.startSeconds, pending.autoPlay);
            } else if (st.activeVideoId && isValidYoutubeVideoId(st.activeVideoId)) {
              playerController.load(st.activeVideoId, 0, st.isPlaying);
            }
          },
          onStateChange: (e) => {
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;
            const st = useMusicStore.getState();
            const code = e.data;

            if (code === YTState.PLAYING) {
              consecutiveSkipsRef.current = 0;
              failoverInFlightRef.current = false;
              playerController.setUserPaused(false);
              st.setBuffering(false);
              st.setPlaying(true);

              const track = currentTrackRef.current;
              const liveId = st.activeVideoId;
              if (track && liveId && isValidYoutubeVideoId(liveId)) {
                cachePlayableVideoId(track.artist, track.title, liveId);
              }

              const cur = playerController.getCurrentTime();
              const dur = playerController.getDuration();
              syncPlaybackClock(cur, true);
              if (dur > 0) st.setProgress(cur, dur);

              // Smooth Fade-in from 0 -> masterVolume over ~1.8s when starting a track
              const fadeKey = liveId || track?.videoId || '';
              if (
                fadeKey &&
                st.fadeEnabled &&
                !st.isMuted &&
                cur < 2.2 &&
                fadeInDoneForIdRef.current !== fadeKey
              ) {
                fadeInDoneForIdRef.current = fadeKey;
                playerController.animateVolume(0, masterVolumeRef.current, 1800, st.isMuted);
              } else if (!playerController.isAnimatingVolume()) {
                playerController.setVolume(masterVolumeRef.current, st.isMuted);
              }
              return;
            }

            if (code === YTState.BUFFERING) {
              // Keep UI visually playing while buffering so playback never looks paused
              st.setBuffering(true);
              return;
            }

            if (code === YTState.PAUSED || code === YTState.UNSTARTED) {
              // Ignore spurious transient PAUSED / UNSTARTED events during load lock or non-user pause
              if (playerController.isInLoadingLock()) {
                return;
              }
              if (code === YTState.UNSTARTED && !playerController.isUserPaused()) {
                return;
              }
              if (!playerController.isUserPaused()) {
                // Only honor pause if player truly stopped outside loading lock
                const cur = playerController.getCurrentTime();
                syncPlaybackClock(cur, false);
                st.setBuffering(false);
                st.setPlaying(false);
                return;
              }
              const cur = playerController.getCurrentTime();
              syncPlaybackClock(cur, false);
              st.setBuffering(false);
              st.setPlaying(false);
              return;
            }

            if (code === YTState.ENDED) {
              const liveTrack = currentTrackRef.current;
              const liveKey = liveTrack
                ? liveTrack.queueUid || liveTrack.videoId || `${liveTrack.artist}|${liveTrack.title}`
                : '';
              if (liveTrack && liveKey && completedPlayForKeyRef.current !== liveKey) {
                completedPlayForKeyRef.current = liveKey;
                useTasteProfile.getState().recordCompletedPlay(liveTrack);
              }
              syncPlaybackClock(0, false);
              st.setBuffering(false);
              // Read live store order via ref so manual queue reorders are ALWAYS respected
              void queueRef.current;
              void currentIndexRef.current;
              onNextRef.current();
            }
          },
          onError: (e) => {
            const code = Number(e.data);
            if ([2, 5, 100, 101, 150, 153].includes(code)) {
              onErrorRef.current(code);
            } else {
              console.warn(`[yt-player] unhandled error code=${code}`);
            }
          },
        },
      });

      applyIframeAttributes(instance);
    });
  }, []);

  // Sync volume & mute imperatively only when user adjusts volume/mute (skip local audio when TV controls playback)
  useEffect(() => {
    if (useTvStore.getState().status === 'connected') {
      playerController.setVolume(0, true);
      return;
    }
    playerController.cancelVolumeAnimation();
    playerController.setVolume(volume, isMuted);
  }, [volume, isMuted]);

  // Poll ytPlayer.getCurrentTime() every 200ms to anchor { ytTime, perfNow } accurately;
  // also orchestrate smooth track fade-out & Sleep Timer final fade-out.
  useEffect(() => {
    let ticks = 0;
    const timer = window.setInterval(() => {
      const st = useMusicStore.getState();

      // Sleep timer check (runs even during quiet parts)
      if (st.sleepTimerMode !== 'off' && !sleepStopTriggeredRef.current) {
        if (st.sleepTimerMode !== 'end-of-track' && st.sleepTimerEndsAt !== null) {
          const remainingMs = st.sleepTimerEndsAt - Date.now();
          if (remainingMs <= 5000) {
            sleepStopTriggeredRef.current = true;
            const fadeDur = Math.max(400, Math.min(5000, remainingMs));
            playerController.animateVolume(masterVolumeRef.current, 0, fadeDur, st.isMuted, () => {
              playerController.pause();
              const live = useMusicStore.getState();
              live.setPlaying(false);
              live.clearSleepTimer();
              playerController.setVolume(masterVolumeRef.current, live.isMuted);
              live.showToast({ message: 'Reproducción detenida por el temporizador' });
              sleepStopTriggeredRef.current = false;
            });
            return;
          }
        }
      }

      if (useTvStore.getState().status === 'connected') return;
      if (!playerController.isReady() || !st.isPlaying) return;
      const cur = playerController.getCurrentTime();
      const dur = playerController.getDuration();
      syncPlaybackClock(cur, true);

      // End-of-track Sleep Timer: fade out during last 3s and pause cleanly before next track
      if (
        st.sleepTimerMode === 'end-of-track' &&
        !sleepStopTriggeredRef.current &&
        dur > 8 &&
        dur - cur <= 3.0
      ) {
        sleepStopTriggeredRef.current = true;
        const fadeDur = Math.max(400, Math.round((dur - cur) * 1000));
        playerController.animateVolume(masterVolumeRef.current, 0, fadeDur, st.isMuted, () => {
          playerController.pause();
          const live = useMusicStore.getState();
          live.setPlaying(false);
          live.clearSleepTimer();
          playerController.setVolume(masterVolumeRef.current, live.isMuted);
          live.showToast({ message: 'Reproducción detenida por el temporizador' });
          sleepStopTriggeredRef.current = false;
        });
        return;
      }

      // Smooth cross-track fade-out in last 2.8s down to ~10% of masterVolume
      const activeKey = st.activeVideoId || st.currentTrack?.videoId || '';
      if (
        st.fadeEnabled &&
        !st.isMuted &&
        st.repeat !== 'one' &&
        activeKey &&
        dur > 15 &&
        dur - cur <= 2.8 &&
        dur - cur > 0.2 &&
        fadeOutStartedForIdRef.current !== activeKey &&
        !sleepStopTriggeredRef.current
      ) {
        fadeOutStartedForIdRef.current = activeKey;
        const targetLow = Math.max(0, Math.round(masterVolumeRef.current * 0.1));
        const fadeMs = Math.max(600, Math.round((dur - cur) * 1000));
        playerController.animateVolume(masterVolumeRef.current, targetLow, fadeMs, st.isMuted);
      }

      // Record completed play (+2 first / +3 repeat) once track reaches >=30s or >=75%
      const liveTrack = currentTrackRef.current;
      if (liveTrack) {
        const playKey = liveTrack.queueUid || liveTrack.videoId || `${liveTrack.artist}|${liveTrack.title}`;
        if (
          playKey &&
          completedPlayForKeyRef.current !== playKey &&
          (cur >= 30 || (dur > 10 && cur / dur >= 0.75))
        ) {
          completedPlayForKeyRef.current = playKey;
          useTasteProfile.getState().recordCompletedPlay(liveTrack);
        }
      }

      ticks += 1;
      if (ticks % 5 === 0) {
        st.setProgress(cur, dur > 0 ? dur : undefined);
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, []);

  // On tab visibility change, NEVER pause — only resync clock to live player time
  useEffect(() => {
    const onVisibilityChange = () => {
      if (useTvStore.getState().status === 'connected') return;
      if (document.visibilityState === 'visible' && playerController.isReady()) {
        const st = useMusicStore.getState();
        const cur = playerController.getCurrentTime();
        const dur = playerController.getDuration();
        syncPlaybackClock(cur, st.isPlaying);
        if (dur > 0) st.setProgress(cur, dur);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Reposition indestructible #yt-mount without ever detaching or reloading the iframe
  useEffect(() => {
    if (!manageMount) return;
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

    const mobileSubPanelOpen =
      typeof window !== 'undefined' && window.innerWidth <= 960 && nowPlayingTab !== 'none';

    if (!videoMode || !nowPlayingOpen || modalOpen || mobileSubPanelOpen) {
      // Park #yt-mount FIRST before releasing activeVisualSlot so two decoders never overlap
      parkHidden();
      if (!videoMode && useMotionArtworkStore.getState().activeVisualSlot === 'yt-video') {
        useMotionArtworkStore.getState().setActiveVisualSlot('none');
      }
      return;
    }

    // Claim exclusive yt-video decoder slot FIRST so MotionArtwork unmounts & destroys HLS/video
    useMotionArtworkStore.getState().setActiveVisualSlot('yt-video');

    let rafId = 0;
    let cancelled = false;
    const syncToSlot = () => {
      if (cancelled) return;
      if (typeof window !== 'undefined' && window.innerWidth <= 960 && useMusicStore.getState().nowPlayingTab !== 'none') {
        parkHidden();
        return;
      }
      const slot = document.getElementById('video-slot');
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
      mount.style.clipPath = 'inset(0 round 12px)';
      mount.style.borderRadius = '12px';
      mount.style.boxShadow = '0 24px 60px rgba(0,0,0,0.48)';
      mount.style.zIndex = 'var(--z-yt-video)';
    };

    const scheduleSync = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncToSlot);
    };

    // Wait 1 animation frame before revealing #yt-mount so MotionArtwork releases its hardware decoder first
    const revealRaf = requestAnimationFrame(() => {
      scheduleSync();
    });

    const settleTimers = [
      window.setTimeout(scheduleSync, 60),
      window.setTimeout(scheduleSync, 240),
      window.setTimeout(scheduleSync, 460),
    ];

    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, true);
    window.addEventListener('transitionend', scheduleSync, true);

    const slot = document.getElementById('video-slot');
    const ro = slot && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
    if (ro && slot) ro.observe(slot);

    return () => {
      cancelled = true;
      cancelAnimationFrame(revealRaf);
      cancelAnimationFrame(rafId);
      settleTimers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
      window.removeEventListener('transitionend', scheduleSync, true);
      ro?.disconnect();
    };
  }, [manageMount, videoMode, nowPlayingOpen, nowPlayingTab, modalOpen]);

  // Complete Media Session API integration (direct imperative calls)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (!currentTrack) {
      navigator.mediaSession.metadata = null;
      return;
    }

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Music',
        artwork: currentTrack.cover
          ? [
              { src: currentTrack.cover, sizes: '544x544', type: 'image/jpeg' },
              ...(currentTrack.coverHD
                ? [{ src: currentTrack.coverHD, sizes: '1200x1200', type: 'image/jpeg' }]
                : []),
            ]
          : [],
      });
    } catch {
      // Ignore unsupported metadata
    }

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler | null]> = [
      [
        'play',
        () => {
          playerController.play();
          useMusicStore.getState().setPlaying(true);
        },
      ],
      [
        'pause',
        () => {
          playerController.pause();
          useMusicStore.getState().setPlaying(false);
        },
      ],
      ['previoustrack', () => useMusicStore.getState().skipPrev()],
      ['nexttrack', () => useMusicStore.getState().skipNext()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') {
            useMusicStore.getState().requestSeek(details.seekTime);
          }
        },
      ],
    ];

    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action
      }
    }
  }, [currentTrack]);
}
