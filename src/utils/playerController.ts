import { isValidYoutubeVideoId } from './musicHelpers';

// Direct-audio playback engine: drives a single hidden <audio> element that
// streams from /api/stream/:videoId (same-origin Range proxy). No YouTube
// iframe or external player API is used.
export interface DirectAudioInstance {
  src: string;
  currentTime: number;
  duration: number;
  readyState: number;
  volume: number;
  muted: boolean;
  paused: boolean;
  preload: string;
  play: () => Promise<void>;
  pause: () => void;
  load: () => void;
}

const winnerCache = new Map<string, string>();
let audioEl: DirectAudioInstance | null = null;
let ready = false;
let initialized = false;
let userPaused = false;
let loadingLockUntil = 0;
let pendingVideoId: string | null = null;
let pendingStartSec = 0;
let pendingAutoPlay = false;
let queuedStartSec: number | null = null;
let queuedAutoPlay = false;
let currentVideoId = '';
let volumeRafId: number | null = null;
let volumeAnimating = false;

export function getTrackCacheKey(artist: string, title: string): string {
  return `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

export function getCachedPlayableVideoId(artist: string, title: string): string | undefined {
  const hit = winnerCache.get(getTrackCacheKey(artist, title));
  return isValidYoutubeVideoId(hit) ? hit : undefined;
}

export function cachePlayableVideoId(artist: string, title: string, videoId: string): void {
  if (!isValidYoutubeVideoId(videoId)) return;
  winnerCache.set(getTrackCacheKey(artist, title), videoId);
}

export const playerController = {
  isInitialized(): boolean {
    return initialized;
  },
  markInitialized(): void {
    initialized = true;
  },
  isReady(): boolean {
    return ready && audioEl !== null;
  },
  attach(instance: DirectAudioInstance): void {
    audioEl = instance;
    ready = true;
  },
  detachForUnready(): void {
    ready = false;
  },
  getInstance(): DirectAudioInstance | null {
    return audioEl;
  },
  getCurrentVideoId(): string {
    return currentVideoId;
  },
  setUserPaused(val: boolean): void {
    userPaused = val;
  },
  isUserPaused(): boolean {
    return userPaused;
  },
  setLoadingLock(durationMs = 2500): void {
    loadingLockUntil = Date.now() + durationMs;
  },
  isInLoadingLock(): boolean {
    return Date.now() < loadingLockUntil;
  },
  consumePendingLoad(): { videoId: string; startSeconds: number; autoPlay: boolean } | null {
    if (!pendingVideoId) return null;
    const out = { videoId: pendingVideoId, startSeconds: pendingStartSec, autoPlay: pendingAutoPlay };
    pendingVideoId = null;
    pendingStartSec = 0;
    pendingAutoPlay = false;
    return out;
  },
  // Seek/autoplay requested before metadata arrives is applied on loadedmetadata.
  consumeQueuedStart(): { startSeconds: number; autoPlay: boolean } {
    if (queuedStartSec === null) return { startSeconds: 0, autoPlay: queuedAutoPlay };
    const out = { startSeconds: queuedStartSec, autoPlay: queuedAutoPlay };
    queuedStartSec = null;
    return out;
  },
  load(videoId: string, startSeconds = 0, autoPlay = true): boolean {
    if (!isValidYoutubeVideoId(videoId)) return false;
    this.cancelVolumeAnimation();
    userPaused = !autoPlay;
    loadingLockUntil = Date.now() + 2500;
    if (!ready || !audioEl) {
      pendingVideoId = videoId;
      pendingStartSec = startSeconds;
      pendingAutoPlay = autoPlay;
      return true;
    }
    try {
      if (currentVideoId === videoId && !audioEl.paused && Math.abs((audioEl.currentTime || 0) - startSeconds) < 0.5) {
        // Same track already streaming at this spot: do not restart it.
        if (autoPlay) void audioEl.play().catch(() => {});
        return true;
      }
      currentVideoId = videoId;
      queuedStartSec = Math.max(0, Number.isFinite(startSeconds) ? startSeconds : 0);
      queuedAutoPlay = autoPlay;
      audioEl.pause();
      audioEl.src = `/api/stream/${encodeURIComponent(videoId)}`;
      audioEl.load();
      return true;
    } catch {
      return false;
    }
  },
  play(): void {
    userPaused = false;
    if (!ready || !audioEl) return;
    try {
      if (!audioEl.src && currentVideoId) {
        queuedAutoPlay = true;
        audioEl.src = `/api/stream/${encodeURIComponent(currentVideoId)}`;
        audioEl.load();
        return;
      }
      const p = audioEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore transient media error
    }
  },
  pause(): void {
    this.cancelVolumeAnimation();
    userPaused = true;
    queuedAutoPlay = false;
    if (!ready || !audioEl) return;
    try {
      audioEl.pause();
    } catch {
      // Ignore transient media error
    }
  },
  seek(seconds: number): void {
    if (!ready || !audioEl) return;
    const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    try {
      if (audioEl.readyState < 1) {
        queuedStartSec = safe;
        return;
      }
      audioEl.currentTime = safe;
    } catch {
      // Ignore transient media error
    }
  },
  cancelVolumeAnimation(): void {
    if (volumeRafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(volumeRafId);
      }
      volumeRafId = null;
    }
    volumeAnimating = false;
  },
  isAnimatingVolume(): boolean {
    return volumeAnimating;
  },
  animateVolume(
    fromVol: number,
    toVol: number,
    durationMs: number,
    isMuted: boolean,
    onDone?: () => void
  ): void {
    this.cancelVolumeAnimation();
    if (isMuted || !ready || !audioEl || durationMs <= 0) {
      this.setVolume(toVol, isMuted);
      onDone?.();
      return;
    }
    const start = performance.now();
    const safeFrom = Math.max(0, Math.min(100, fromVol));
    const safeTo = Math.max(0, Math.min(100, toVol));
    volumeAnimating = true;

    const applyRaw = (vol: number) => {
      if (!ready || !audioEl) return;
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      try {
        audioEl.volume = clamped / 100;
        audioEl.muted = clamped === 0;
      } catch {
        // Ignore transient media error
      }
    };

    applyRaw(safeFrom);

    const step = (now: number) => {
      if (!volumeAnimating) return;
      const elapsed = now - start;
      const t = Math.max(0, Math.min(1, elapsed / durationMs));
      const eased = t * t * (3 - 2 * t);
      applyRaw(safeFrom + (safeTo - safeFrom) * eased);
      if (t >= 1) {
        volumeRafId = null;
        volumeAnimating = false;
        onDone?.();
        return;
      }
      volumeRafId = requestAnimationFrame(step);
    };

    volumeRafId = requestAnimationFrame(step);
  },
  setVolume(vol: number, isMuted: boolean): void {
    if (!ready || !audioEl) return;
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    try {
      audioEl.volume = clamped / 100;
      audioEl.muted = Boolean(isMuted) || clamped === 0;
    } catch {
      // Ignore
    }
  },
  getCurrentTime(): number {
    if (!ready || !audioEl) return 0;
    try {
      const t = audioEl.currentTime;
      return Number.isFinite(t) && t >= 0 ? t : 0;
    } catch {
      return 0;
    }
  },
  getDuration(): number {
    if (!ready || !audioEl) return 0;
    try {
      const d = audioEl.duration;
      return Number.isFinite(d) && d > 0 ? d : 0;
    } catch {
      return 0;
    }
  },
};
