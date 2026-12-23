/**
 * Subtle tactile feedback helper for supported mobile browsers (Android Chrome).
 * Respects `prefers-reduced-motion: reduce` and fails silently where unsupported.
 */
export function haptic(ms = 10): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate(Math.max(4, Math.min(40, Math.round(ms))));
  } catch {
    // Ignore vibration permission or platform restrictions
  }
}
