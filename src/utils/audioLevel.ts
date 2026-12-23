import { playerController } from './playerController';

// Lazy singleton Web Audio analyser for same-origin direct audio streams.
// Returns smoothed bass/loudness in [0, 1], or -1 when unavailable/unsafe (e.g. CORS).
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let source: MediaElementAudioSourceNode | null = null;
let attachedEl: HTMLAudioElement | null = null;
let freqData: Uint8Array<ArrayBuffer> | null = null;
let attachFailed = false;
let smoothBody = 0.4;
let smoothLevel = 0.4;
let lastReadMs = 0;

function isSameOriginStream(el: HTMLAudioElement): boolean {
  const src = el.currentSrc || el.src || '';
  if (!src) return false;
  if (src.startsWith('/')) return true;
  try {
    const parsed = new URL(src, window.location.href);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

export function ensureAudioAnalyser(): boolean {
  if (typeof window === 'undefined' || attachFailed) return false;
  const raw = playerController.getInstance();
  if (!(raw instanceof HTMLAudioElement)) return false;
  if (!isSameOriginStream(raw)) return false;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;

  if (attachedEl === raw && analyser && ctx) {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  }

  try {
    if (!ctx) ctx = new AudioCtx();
    if (!source) {
      source = ctx.createMediaElementSource(raw);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      attachedEl = raw;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  } catch {
    attachFailed = true;
    return false;
  }
}

/**
 * Mirrors Exhale's SoundLevel envelope from ImmersiveLyrics.kt:
 * quick attack (0.07s), slow release (0.34s), rolling 1.5s baseline.
 */
export function sampleBassLevel(): number {
  if (!analyser || !freqData || !ctx || ctx.state !== 'running') return -1;
  const now = performance.now();
  const dt = lastReadMs > 0 ? Math.min(0.05, Math.max(0.001, (now - lastReadMs) / 1000)) : 1 / 60;
  lastReadMs = now;

  analyser.getByteFrequencyData(freqData);
  // Low-end bins (~20-260Hz) drive gentle wave swell
  const bins = Math.min(10, freqData.length);
  let sum = 0;
  for (let i = 0; i < bins; i += 1) sum += freqData[i];
  const loud = Math.min(1, sum / (bins * 255));

  smoothBody += (loud - smoothBody) * (1 - Math.exp(-dt / 1.5));
  const target = Math.max(
    0,
    Math.min(1, 0.3 + 0.36 * smoothBody + 1.5 * Math.max(0, loud - smoothBody))
  );
  const tau = target > smoothLevel ? 0.07 : 0.34;
  smoothLevel += (target - smoothLevel) * (1 - Math.exp(-dt / tau));
  return smoothLevel;
}
