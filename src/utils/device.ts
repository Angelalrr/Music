export type DeviceKind = 'tv' | 'mobile' | 'desktop';
export type DeviceOverride = 'auto' | DeviceKind;

export const DEVICE_OVERRIDE_KEY = 'deviceModeOverride_v2';
const LEGACY_DEVICE_KEYS = ['music-device-mode-v1', 'deviceMode', 'isTv', 'tvMode'] as const;

const TV_UA_RE =
  /Android\s*TV|MiTV|MiBOX|AFT[A-Z]|SmartTV|Tizen|Web0S|webOS|BRAVIA|CrKey|Chromecast|GoogleTV|HbbTV|Leanback|TV\s*Bro|PlayStation|Xbox/i;
const MOBILE_UA_RE = /iPhone|iPod|Android/i;

let legacyMigrated = false;

export interface DeviceDetectInput {
  pathname: string;
  search: string;
  userAgent: string;
  innerWidth: number;
  innerHeight: number;
  maxTouchPoints: number;
  hoverNone: boolean;
  override?: DeviceOverride;
}

/**
 * One-time cleanup of legacy localStorage keys that could trap a desktop PC in /tv mode.
 */
export function migrateLegacyDeviceKeys(): void {
  if (legacyMigrated || typeof window === 'undefined') return;
  legacyMigrated = true;
  try {
    for (const key of LEGACY_DEVICE_KEYS) {
      window.localStorage.removeItem(key);
    }
    if (!window.localStorage.getItem(DEVICE_OVERRIDE_KEY)) {
      window.localStorage.setItem(DEVICE_OVERRIDE_KEY, 'auto');
    }
  } catch {
    // Ignore storage errors
  }
}

export function detectDeviceKind(input: DeviceDetectInput): DeviceKind {
  const params = new URLSearchParams(input.search);
  const path = input.pathname.replace(/\/+$/, '') || '/';
  const modeParam = params.get('mode');

  // Escape hatches always take priority so users are never trapped in /tv
  if (params.get('resetDevice') === '1' || modeParam === 'desktop') {
    return 'desktop';
  }
  if (modeParam === 'mobile') {
    return 'mobile';
  }

  // Explicit TV route or Cast query params
  if (path === '/tv' || modeParam === 'tv' || params.get('cast') === '1') {
    return 'tv';
  }

  // Respect user's manual override when not explicitly escaping or on /tv
  if (input.override && input.override !== 'auto') {
    return input.override;
  }

  // Strict hardware / TV browser UA check ONLY (never use hover:none / maxTouchPoints heuristic)
  if (TV_UA_RE.test(input.userAgent)) {
    return 'tv';
  }

  if (input.innerWidth < 768 || MOBILE_UA_RE.test(input.userAgent)) {
    return 'mobile';
  }

  return 'desktop';
}

export function getDeviceOverride(): DeviceOverride {
  if (typeof window === 'undefined') return 'auto';
  migrateLegacyDeviceKeys();
  try {
    const raw = window.localStorage.getItem(DEVICE_OVERRIDE_KEY);
    if (raw === 'tv' || raw === 'mobile' || raw === 'desktop' || raw === 'auto') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

export function setDeviceOverride(mode: DeviceOverride): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_DEVICE_KEYS) {
      window.localStorage.removeItem(key);
    }
    window.localStorage.setItem(DEVICE_OVERRIDE_KEY, mode);
    window.dispatchEvent(new CustomEvent('music:device-mode', { detail: { mode } }));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Handles URL escape hatches (`?mode=desktop`, `?mode=mobile`, `?resetDevice=1`),
 * resets deviceModeOverride_v2 back to 'auto', and cleans the query string.
 */
export function consumeDeviceEscapeParams(): 'desktop' | 'mobile' | 'reset' | null {
  if (typeof window === 'undefined') return null;
  migrateLegacyDeviceKeys();
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode');
  const resetParam = params.get('resetDevice') === '1';

  let escaped: 'desktop' | 'mobile' | 'reset' | null = null;
  if (resetParam) {
    escaped = 'reset';
  } else if (modeParam === 'desktop') {
    escaped = 'desktop';
  } else if (modeParam === 'mobile') {
    escaped = 'mobile';
  }

  if (!escaped) return null;

  setDeviceOverride('auto');
  params.delete('resetDevice');
  if (modeParam === 'desktop' || modeParam === 'mobile') {
    params.delete('mode');
  }
  const qs = params.toString();
  const nextPath = window.location.pathname === '/tv' ? '/' : window.location.pathname;
  window.history.replaceState({}, '', `${nextPath}${qs ? `?${qs}` : ''}`);
  return escaped;
}

export function getCurrentDeviceKind(): DeviceKind {
  if (typeof window === 'undefined') return 'desktop';
  const hoverNone =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(hover: none)').matches
      : false;
  return detectDeviceKind({
    pathname: window.location.pathname,
    search: window.location.search,
    userAgent: navigator.userAgent || '',
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    maxTouchPoints: typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0,
    hoverNone,
    override: getDeviceOverride(),
  });
}

export function isTvRoute(pathname = typeof window !== 'undefined' ? window.location.pathname : '/'): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/tv';
}

export function getSuggestedDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Mi dispositivo';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'PC Windows';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'Navegador Web';
}
