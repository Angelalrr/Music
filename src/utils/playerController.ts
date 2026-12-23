import { isValidYoutubeVideoId } from './musicHelpers';

export interface YTPlayerInstance {
  loadVideoById: (id: string, startSeconds?: number) => void;
  cueVideoById: (id: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getIframe: () => HTMLIFrameElement;
}

const winnerCache = new Map<string, string>();
let playerInstance: YTPlayerInstance | null = null;
let ready = false;
let initialized = false;
let userPaused = false;
let loadingLockUntil = 0;
let pendingVideoId: string | null = null;
let pendingStartSec = 0;
let pendingAutoPlay = false;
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
    return ready && playerInstance !== null;
  },
  attach(instance: YTPlayerInstance): void {
    playerInstance = instance;
    ready = true;
  },
  detachForUnready(): void {
    ready = false;
  },
  getInstance(): YTPlayerInstance | null {
    return playerInstance;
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
  load(videoId: string, startSeconds = 0, autoPlay = true): boolean {
    if (!isValidYoutubeVideoId(videoId)) return false;
    this.cancelVolumeAnimation();
    userPaused = !autoPlay;
    loadingLockUntil = Date.now() + 2500;
    if (!ready || !playerInstance) {
      pendingVideoId = videoId;
      pendingStartSec = startSeconds;
      pendingAutoPlay = autoPlay;
      return true;
    }
    try {
      if (autoPlay) {
        playerInstance.loadVideoById(videoId, startSeconds);
      } else {
        playerInstance.cueVideoById(videoId, startSeconds);
      }
      return true;
    } catch {
      return false;
    }
  },
  play(): void {
    userPaused = false;
    if (!ready || !playerInstance) return;
    try {
      playerInstance.playVideo();
    } catch {
      // Ignore transient API error
    }
  },
  pause(): void {
    this.cancelVolumeAnimation();
    userPaused = true;
    if (!ready || !playerInstance) return;
    try {
      playerInstance.pauseVideo();
    } catch {
      // Ignore transient API error
    }
  },
  seek(seconds: number): void {
    if (!ready || !playerInstance) return;
    const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    try {
      playerInstance.seekTo(safe, true);
    } catch {
      // Ignore transient API error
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
    if (isMuted || !ready || !playerInstance || durationMs <= 0) {
      this.setVolume(toVol, isMuted);
      onDone?.();
      return;
    }
    const start = performance.now();
    const safeFrom = Math.max(0, Math.min(100, fromVol));
    const safeTo = Math.max(0, Math.min(100, toVol));
    volumeAnimating = true;

    const applyRaw = (vol: number) => {
      if (!ready || !playerInstance) return;
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      try {
        playerInstance.setVolume(clamped);
        if (clamped === 0) playerInstance.mute();
        else playerInstance.unMute();
      } catch {
        // Ignore transient YT API error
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
    if (!ready || !playerInstance) return;
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    try {
      playerInstance.setVolume(clamped);
      if (isMuted || clamped === 0) playerInstance.mute();
      else playerInstance.unMute();
    } catch {
      // Ignore
    }
  },
  getCurrentTime(): number {
    if (!ready || !playerInstance) return 0;
    try {
      const t = playerInstance.getCurrentTime();
      return Number.isFinite(t) && t >= 0 ? t : 0;
    } catch {
      return 0;
    }
  },
  getDuration(): number {
    if (!ready || !playerInstance) return 0;
    try {
      const d = playerInstance.getDuration();
      return Number.isFinite(d) && d > 0 ? d : 0;
    } catch {
      return 0;
    }
  },
};
