// High-precision playback clock anchored to { ytTime, perfNow } samples from YouTube Player
// polled every 200ms so rAF lyric sweeps calculate exact millisecond position smoothly.

let ytTime = 0;
let perfNow = 0;
let playing = false;

export function syncPlaybackClock(currentTimeSec: number, isPlaying: boolean): void {
  if (Number.isFinite(currentTimeSec) && currentTimeSec >= 0) {
    ytTime = currentTimeSec;
  }
  perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
  playing = isPlaying;
}

export function getInterpolatedPlaybackTime(): number {
  if (!playing) return ytTime;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const deltaSec = Math.max(0, (now - perfNow) / 1000);
  return ytTime + Math.min(deltaSec, 0.45);
}

export function getInterpolatedPlaybackTimeMs(): number {
  if (!playing) return ytTime * 1000;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const deltaMs = Math.max(0, Math.min(450, now - perfNow));
  return ytTime * 1000 + deltaMs;
}
