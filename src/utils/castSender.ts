export const CAST_APP_ID = '5CB45E5A';
export const CAST_NAMESPACE = 'urn:x-cast:com.url.cast';

export type CastEnvironmentStatus = 'available' | 'iframe' | 'insecure' | 'unsupported';

interface CastSessionLike {
  getCastDevice?: () => { friendlyName?: string };
  sendMessage?: (namespace: string, message: unknown) => Promise<void> | void;
  endSession?: (stopCasting: boolean) => void;
}

interface CastContextLike {
  setOptions: (opts: { receiverApplicationId: string; autoJoinPolicy?: string }) => void;
  requestSession: () => Promise<void>;
  getCurrentSession: () => CastSessionLike | null;
  endCurrentSession: (stopCasting: boolean) => void;
  addEventListener?: (type: string, listener: (evt: unknown) => void) => void;
  getCastState?: () => string;
}

declare global {
  interface Window {
    __musicCastAvailable?: boolean;
    cast?: {
      framework?: {
        CastContext?: {
          getInstance: () => CastContextLike;
        };
        CastContextEventType?: {
          CAST_STATE_CHANGED?: string;
        };
      };
    };
    chrome?: {
      cast?: {
        isAvailable?: boolean;
        AutoJoinPolicy?: {
          ORIGIN_SCOPED?: string;
        };
      };
    };
  }
}

let castConfigured = false;
let castStateListenerBound = false;

export interface ActiveCastSessionHandle {
  deviceName: string;
  sendUrl: (fullTvUrl: string) => Promise<void>;
}

/**
 * Safely checks whether the Google Cast sender framework is loaded and initializes
 * options with DeMille/url-cast-receiver (5CB45E5A, MIT, $0).
 */
export function initCastFramework(): boolean {
  if (typeof window === 'undefined') return false;
  const hasFramework = Boolean(
    window.cast?.framework?.CastContext &&
      (window.__musicCastAvailable || window.chrome?.cast?.isAvailable)
  );
  if (!hasFramework) return false;

  try {
    const ctx = window.cast!.framework!.CastContext!.getInstance();
    if (!castConfigured) {
      ctx.setOptions({
        receiverApplicationId: CAST_APP_ID,
        autoJoinPolicy: window.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED ?? 'origin_scoped',
      });
      castConfigured = true;
    }
    if (!castStateListenerBound && typeof ctx.addEventListener === 'function') {
      const eventType = window.cast?.framework?.CastContextEventType?.CAST_STATE_CHANGED;
      if (eventType) {
        ctx.addEventListener(eventType, () => {
          try {
            window.dispatchEvent(
              new CustomEvent('music:cast-ready', { detail: { available: true } })
            );
          } catch {
            // Silent fallback
          }
        });
        castStateListenerBound = true;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function isCastFrameworkAvailable(): boolean {
  return initCastFramework();
}

export function isInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isSecureOriginForCast(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  if (protocol === 'https:') return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  return false;
}

export function getCastEnvironmentStatus(): CastEnvironmentStatus {
  if (typeof window === 'undefined') return 'unsupported';
  if (isInIframe()) return 'iframe';
  if (!isSecureOriginForCast()) return 'insecure';
  if (initCastFramework()) return 'available';
  return 'unsupported';
}

export function extractCastErrorCode(err: unknown): string {
  if (!err) return 'unknown';
  if (typeof err === 'string') return err.toLowerCase();
  if (typeof err === 'object') {
    const rec = err as { code?: unknown; name?: unknown; message?: unknown };
    if (typeof rec.code === 'string' && rec.code.trim()) {
      return rec.code.trim().toLowerCase();
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      const msg = rec.message.trim().toLowerCase();
      if (msg.includes('cancel')) return 'cancel';
      if (msg.includes('receiver_unavailable')) return 'receiver_unavailable';
      if (msg.includes('timeout')) return 'timeout';
      if (msg.includes('session_error')) return 'session_error';
      if (msg.includes('extension_not_compatible')) return 'extension_not_compatible';
      return msg;
    }
  }
  return 'unknown';
}

export function getCastErrorMessage(code: string): string {
  switch (code) {
    case 'cancel':
      return '';
    case 'receiver_unavailable':
      return 'No se encontraron TVs. Verifica que el PC y el Xiaomi TV Stick estén en el mismo Wi-Fi.';
    case 'timeout':
      return 'Se agotó el tiempo buscando dispositivos Cast. Intenta de nuevo o usa Conectar por /tv.';
    case 'extension_not_compatible':
    case 'extension_missing':
    case 'not_supported':
      return 'Tu navegador no soporta Google Cast directo. Usa Chrome/Edge o Conectar por /tv con código/QR.';
    case 'session_error':
    case 'channel_error':
      return 'No se pudo abrir la sesión de Cast en la TV. Intenta de nuevo o usa Conectar por /tv.';
    default:
      return 'No se pudo conectar por Google Cast. Puedes usar Conectar por /tv con código o QR.';
  }
}

/**
 * Invokes Google Cast `requestSession()` SYNCHRONOUSLY inside the user click handler.
 * CRITICAL: Never put any `await` (like fetch('/api/tv/room')) before calling this,
 * otherwise Chrome desktop drops the user-gesture activation and silently suppresses
 * the native Cast device picker.
 *
 * IMPORTANT: Never call endCurrentSession() after sending `{ type: 'loc', url }`,
 * because the Chromecast receiver must stay open while /tv is running.
 */
export function requestCastSessionSync(): Promise<ActiveCastSessionHandle> {
  if (!initCastFramework()) {
    return Promise.reject({ code: 'not_supported', message: 'Google Cast no disponible.' });
  }
  const ctx = window.cast!.framework!.CastContext!.getInstance();
  // Synchronous call to preserve Chrome user activation gesture
  return ctx.requestSession().then(() => {
    const session = ctx.getCurrentSession();
    if (!session) {
      throw { code: 'session_error', message: 'No se estableció conexión con el dispositivo Cast.' };
    }
    const deviceName = session.getCastDevice?.()?.friendlyName?.trim() || 'TV Cast';
    return {
      deviceName,
      sendUrl: async (fullTvUrl: string) => {
        if (typeof session.sendMessage === 'function') {
          await session.sendMessage(CAST_NAMESPACE, { type: 'loc', url: fullTvUrl });
        }
      },
    };
  });
}

export function endCastSession(): void {
  if (!initCastFramework()) return;
  try {
    window.cast!.framework!.CastContext!.getInstance().endCurrentSession(true);
  } catch {
    // Silent cleanup
  }
}
