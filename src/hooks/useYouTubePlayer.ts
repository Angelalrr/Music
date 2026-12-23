import { useEffect, useRef } from 'react';
import { useMusicStore } from '../store/useMusicStore';
import { useTasteProfile } from '../store/tasteProfile';
import { api } from '../utils/api';
import { isValidYoutubeVideoId } from '../utils/musicHelpers';
import { syncPlaybackClock } from '../utils/playbackClock';
import {
  cachePlayableVideoId,
  playerController,
  type DirectAudioInstance,
} from '../utils/playerController';
import { useTvStore } from '../store/useTvStore';

interface Candidate {
  videoId: string;
}

// Direct-audio engine: one hidden <audio> element streams from /api/stream/:id.
// The hook keeps its original name and store contract so the rest of the app
// does not change.
export function useYouTubePlayer(opts?: { manageMount?: boolean }) {
  void opts;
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

  masterVolumeRef.current = volume;

  // Stable refs so media callbacks never capture stale closures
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

  // Warm the server-side direct resolution of the next queued track.
  useEffect(() => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    const next = idx >= 0 && idx + 1 < q.length ? q[idx + 1] : null;
    const nextId = next && isValidYoutubeVideoId(next.videoId) ? next.videoId : '';
    if (nextId) {
      void fetch(`/api/resolve/${encodeURIComponent(nextId)}`, { method: 'GET' }).catch(() => {});
    }
  }, [currentTrack]);

  // Failover handler: try alternative videoIds when the direct stream fails
  onErrorRef.current = (_errorCode: number) => {
    if (useTvStore.getState().status === 'connected') return;
    const store = useMusicStore.getState();
    const track = currentTrackRef.current;
    const failedId = store.activeVideoId || track?.videoId || '';

    console.warn(`[audio-player] error videoId=${failedId} title="${track?.title ?? ''}"`);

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
            .map((a: Candidate) => a.videoId)
            .filter((id: string) => isValidYoutubeVideoId(id) && !triedIdsRef.current.has(id));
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

  // Create the single audio element ONCE (StrictMode-safe; never recreated)
  useEffect(() => {
    if (initializedRef.current || playerController.isInitialized()) return;
    initializedRef.current = true;
    playerController.markInitialized();
    if (typeof Audio === 'undefined') return;

    const audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.dataset.chordAudio = 'true';

    const instance = audio as unknown as DirectAudioInstance;
    playerController.attach(instance);

    const st0 = useMusicStore.getState();
    playerController.setVolume(st0.volume, st0.isMuted);

    const onLoadedMetadata = () => {
      const st = useMusicStore.getState();
      const q = playerController.consumeQueuedStart();
      try {
        if (audio.readyState >= 1 && q.startSeconds > 0) {
          const maxSec = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.max(0, audio.duration - 0.25) : q.startSeconds;
          audio.currentTime = Math.min(q.startSeconds, maxSec);
        }
      } catch {
        // Ignore seek-before-ready race
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        st.setProgress(audio.currentTime || 0, audio.duration);
      }
      if (q.autoPlay) {
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    };

    const onPlaying = () => {
      const st = useMusicStore.getState();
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
    };

    const onWaiting = () => {
      useMusicStore.getState().setBuffering(true);
    };

    const onPause = () => {
      if (audio.ended) return;
      if (playerController.isInLoadingLock()) return;
      const st = useMusicStore.getState();
      const cur = playerController.getCurrentTime();
      syncPlaybackClock(cur, false);
      st.setBuffering(false);
      st.setPlaying(false);
    };

    const onEnded = () => {
      const st = useMusicStore.getState();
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
      void queueRef.current;
      void currentIndexRef.current;
      onNextRef.current();
    };

    const onError = () => {
      // MEDIA_ERR_ABORTED (1) happens on normal track switches.
      const code = audio.error?.code ?? 2;
      if (code === 1) return;
      onErrorRef.current(code);
    };

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onWaiting);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    // Resume a pending load if one was queued before the element existed
    const pending = playerController.consumePendingLoad();
    if (pending && isValidYoutubeVideoId(pending.videoId)) {
      playerController.load(pending.videoId, pending.startSeconds, pending.autoPlay);
    } else if (st0.activeVideoId && isValidYoutubeVideoId(st0.activeVideoId)) {
      playerController.load(st0.activeVideoId, 0, st0.isPlaying);
    }

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onWaiting);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      try {
        audio.pause();
      } catch {
        // Ignore
      }
    };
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

  // Poll audio.currentTime every 200ms to anchor { ytTime, perfNow } accurately;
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
