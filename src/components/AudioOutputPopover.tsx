import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Cast,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Power,
  QrCode,
  Smartphone,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LiquidPopover, type PopoverAnchor } from './ui/LiquidPopover';
import { useTvStore, type TvVideoAspect, type TvViewMode } from '../store/useTvStore';
import { useMusicStore } from '../store/useMusicStore';
import {
  getCastEnvironmentStatus,
  initCastFramework,
  isCastFrameworkAvailable,
} from '../utils/castSender';
import { extractPairTokenFromQrText, formatPairCodeClient } from '../utils/tvHelpers';
import { haptic } from '../utils/haptics';
import { Artwork } from './Artwork';

interface AudioOutputPopoverProps {
  open: boolean;
  onClose: () => void;
  positionClass?: string;
  anchorRef?: React.RefObject<HTMLElement | null>;
  anchor?: PopoverAnchor | null;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

function getBarcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
  return typeof w.BarcodeDetector === 'function' ? w.BarcodeDetector : null;
}

function HeroVolume({
  value,
  muted,
  onChange,
  onToggleMute,
  label,
}: {
  value: number;
  muted: boolean;
  onChange: (v: number) => void;
  onToggleMute: () => void;
  label: string;
}) {
  const eff = Math.round(muted ? 0 : Math.max(0, Math.min(100, value)));
  const Icon = eff === 0 ? VolumeX : eff < 50 ? Volume1 : Volume2;
  return (
    <div className="mt-3 flex items-center gap-2.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Activar sonido' : 'Silenciar'}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ex-text-2)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]"
      >
        <Icon className="h-4 w-4" strokeWidth={1.9} />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        value={eff}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="am-range h-4 flex-1"
        style={{ accentColor: 'var(--am-accent)' }}
      />
      <span className="w-9 shrink-0 text-right tabular-nums text-[11.5px] font-semibold text-[var(--ex-text-2)]">
        {eff}%
      </span>
    </div>
  );
}

/**
 * Exhale Connect — Output Picker.
 * Hero card on top (the device you are on, carrying the cover, live state and
 * its own volume slider) and the other devices as a quiet list underneath.
 * On mobile it opens as a Brina Glass bottom sheet.
 */
export function AudioOutputPopover({
  open,
  onClose,
  anchorRef,
  anchor,
}: AudioOutputPopoverProps) {
  const [view, setView] = useState<'main' | 'pair'>('main');
  const [codeInput, setCodeInput] = useState('');
  const [castAvailable, setCastAvailable] = useState(() => isCastFrameworkAvailable());
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerHint, setScannerHint] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const status = useTvStore((s) => s.status);
  const roomName = useTvStore((s) => s.roomName);
  const tvState = useTvStore((s) => s.tvState);
  const savedTvs = useTvStore((s) => s.savedTvs);
  const waitingApproval = useTvStore((s) => s.waitingApproval);
  const pendingCodeError = useTvStore((s) => s.pendingCodeError);
  const castLaunching = useTvStore((s) => s.castLaunching);
  const error = useTvStore((s) => s.error);

  const startGoogleCast = useTvStore((s) => s.startGoogleCast);
  const pairByManualCode = useTvStore((s) => s.pairByManualCode);
  const pairByQrToken = useTvStore((s) => s.pairByQrToken);
  const connectToRoom = useTvStore((s) => s.connectToRoom);
  const forgetSavedTv = useTvStore((s) => s.forgetSavedTv);
  const cancelPendingApproval = useTvStore((s) => s.cancelPendingApproval);
  const sendCommand = useTvStore((s) => s.sendCommand);
  const renameRoom = useTvStore((s) => s.renameRoom);
  const disconnectAndCloseRoom = useTvStore((s) => s.disconnectAndCloseRoom);
  const clearError = useTvStore((s) => s.clearError);

  const currentTrack = useMusicStore((s) => s.currentTrack);
  const queue = useMusicStore((s) => s.queue);
  const currentTime = useMusicStore((s) => s.currentTime);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const volume = useMusicStore((s) => s.volume);
  const isMuted = useMusicStore((s) => s.isMuted);
  const setVolume = useMusicStore((s) => s.setVolume);
  const toggleMute = useMusicStore((s) => s.toggleMute);
  const resumeFromTv = useMusicStore((s) => s.resumeFromTv);
  const showToast = useMusicStore((s) => s.showToast);

  const isConnected = status === 'connected' || status === 'reconnecting';

  useEffect(() => {
    const syncCast = () => {
      initCastFramework();
      setCastAvailable(isCastFrameworkAvailable());
    };
    syncCast();
    window.addEventListener('music:cast-ready', syncCast);
    return () => window.removeEventListener('music:cast-ready', syncCast);
  }, []);

  useEffect(() => {
    if (open) {
      initCastFramework();
      setCastAvailable(isCastFrameworkAvailable());
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setView('main');
      setEditingName(false);
      stopScanner();
      return;
    }
    setNameDraft(roomName);
  }, [open, roomName]);

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  const stopScanner = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScannerOpen(false);
    setScannerHint('');
  };

  const buildHandoff = () => ({
    track: currentTrack,
    queue,
    currentTime,
    isPlaying,
  });

  const handleOpenScanner = async () => {
    const Detector = getBarcodeDetector();
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setScannerHint('Usa la cámara nativa de tu teléfono para escanear el código QR de la TV.');
      setScannerOpen(true);
      return;
    }

    setScannerHint('');
    setScannerOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new Detector({ formats: ['qr_code'] });
      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        detector
          .detect(video)
          .then((codes) => {
            for (const c of codes) {
              const token = extractPairTokenFromQrText(c.rawValue || '');
              if (token) {
                stopScanner();
                void pairByQrToken(token, buildHandoff()).then((ok) => {
                  if (ok) {
                    showToast({ message: 'Conectado a la TV' });
                    onClose();
                  }
                });
                return;
              }
            }
          })
          .catch(() => {});
      }, 350);
    } catch {
      setScannerHint('No se pudo abrir la cámara. Usa la cámara nativa del teléfono para escanear el QR.');
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    haptic(10);
    const ok = await pairByManualCode(codeInput, buildHandoff());
    if (ok) {
      setCodeInput('');
      showToast({ message: 'TV conectada' });
      onClose();
    }
  };

  const handleCastClick = () => {
    if (castLaunching) return;
    haptic(10);

    const envStatus = getCastEnvironmentStatus();
    if (envStatus === 'iframe' || envStatus === 'insecure') {
      showToast({
        message:
          'Para transmitir a tu TV desde PC, abre esta app en Chrome o Edge con HTTPS. También puedes usar Conectar por /tv con código o QR.',
      });
      return;
    }

    if (envStatus === 'unsupported') {
      showToast({
        message:
          'Tu navegador no soporta Google Cast directo. Usa Chrome/Edge o Conectar por /tv con código/QR.',
      });
      return;
    }

    // Synchronous call right inside onClick preserves Chrome's user gesture
    void startGoogleCast(buildHandoff()).then((res) => {
      if (res.ok) {
        onClose();
      } else if (res.code && res.code !== 'cancel' && res.message) {
        showToast({ message: res.message });
      }
    });
  };

  const handleModeChange = (mode: TvViewMode) => {
    haptic(8);
    sendCommand({ type: 'CMD_SET_VIDEO_MODE', mode });
  };

  const tvVol = tvState?.volume ?? 80;
  const tvQrOpen = Boolean(tvState?.qrOpen);
  const tvVideoAspect: TvVideoAspect = tvState?.videoAspect === '16:9' ? '16:9' : '1:1';
  const tvMotionArt = Boolean(tvState?.motionArtEnabled);
  const tvPageUrl = typeof window !== 'undefined' ? `${window.location.origin}/tv` : '/tv';

  const rowBtn =
    'flex w-full items-center gap-3 rounded-[14px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--am-surface-hover)]';

  const heroCover = (
    <Artwork
      src={currentTrack?.cover}
      alt={currentTrack?.title ?? 'Portada'}
      rounded="rounded-[12px]"
      className="h-[58px] w-[58px] shrink-0 shadow-[0_10px_24px_rgba(0,0,0,0.32)]"
    />
  );

  const popoverContent = (
    <div className="am-audio-output">
      {isConnected ? (
        /* ── HERO CARD: connected TV ─────────────────────────────────── */
        <div className="space-y-2.5 pb-1">
          <div
            className="ex-rim rounded-[18px] border border-[var(--ex-border)] p-3"
            style={{
              background:
                'linear-gradient(160deg, rgba(230,194,122,0.16) 0%, rgba(48,168,132,0.12) 55%, rgba(13,33,27,0.10) 100%)',
            }}
          >
            <div className="flex items-start gap-3">
              {heroCover}
              <div className="min-w-0 flex-1">
                {editingName ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void renameRoom(nameDraft);
                      setEditingName(false);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={nameDraft}
                      maxLength={40}
                      autoFocus
                      onChange={(e) => setNameDraft(e.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-lg border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-2 text-[12.5px] font-semibold text-[var(--ex-text)] focus:border-[var(--am-accent)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Guardar nombre"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--am-accent)] text-white"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[14px] font-bold text-[var(--ex-text)]">{roomName}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(roomName);
                        setEditingName(true);
                      }}
                      aria-label="Renombrar TV"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--ex-text-3)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]"
                    >
                      <Pencil className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </div>
                )}
                <p className="mt-0.5 truncate text-[12px] text-[var(--ex-text-2)]">
                  {currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : 'Sin reproducción'}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-[11.5px] font-medium">
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full"
                    style={{
                      background: status === 'connected' ? 'var(--ex-emerald-2)' : '#e6c27a',
                    }}
                  />
                  <span style={{ color: status === 'connected' ? 'var(--ex-emerald-2)' : 'var(--ex-gold)' }}>
                    {status === 'connected' ? '● Conectado' : 'Reconectando...'}
                  </span>
                </p>
              </div>
              <Tv className="h-4 w-4 shrink-0 text-[var(--ex-gold)]" strokeWidth={1.9} />
            </div>

            <HeroVolume
              value={tvVol}
              muted={tvVol === 0}
              label="Volumen de la TV"
              onChange={(v) => sendCommand({ type: 'CMD_SET_VOLUME', volume: v })}
              onToggleMute={() =>
                sendCommand({ type: 'CMD_SET_VOLUME', volume: tvVol > 0 ? 0 : 75 })
              }
            />
          </div>

          {/* TV view controls */}
          <div
            role="group"
            aria-label="Vista en TV"
            className="grid grid-cols-3 gap-1 rounded-full border border-[var(--ex-border)] bg-[var(--am-surface)] p-1"
          >
            {(
              [
                { id: 'lyrics', label: 'Letras' },
                { id: 'cover', label: 'Portada' },
                { id: 'video', label: 'Video' },
              ] as Array<{ id: TvViewMode; label: string }>
            ).map((opt) => {
              const active = (tvState?.mode ?? 'lyrics') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleModeChange(opt.id)}
                  aria-pressed={active}
                  className={`rounded-full px-2 py-1.5 text-[12px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--am-accent)] text-white shadow-sm'
                      : 'text-[var(--ex-text-2)] hover:text-[var(--ex-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {(tvState?.mode ?? 'lyrics') === 'video' && (
            <div className="flex items-center justify-between gap-2 rounded-[14px] bg-[var(--am-surface)] px-3 py-2">
              <span className="text-[12.5px] font-medium text-[var(--ex-text-2)]">Formato de video</span>
              <div className="grid grid-cols-2 gap-1 rounded-full bg-[var(--am-surface-hover)] p-0.5">
                {(['1:1', '16:9'] as TvVideoAspect[]).map((asp) => (
                  <button
                    key={asp}
                    type="button"
                    onClick={() => {
                      haptic(8);
                      sendCommand({ type: 'CMD_SET_VIDEO_ASPECT', aspect: asp });
                    }}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      tvVideoAspect === asp
                        ? 'bg-[var(--am-accent)] text-white'
                        : 'text-[var(--ex-text-2)] hover:text-[var(--ex-text)]'
                    }`}
                  >
                    {asp}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              haptic(8);
              sendCommand({ type: 'CMD_SET_MOTION_ART', enabled: !tvMotionArt });
            }}
            className={`${rowBtn} justify-between text-[13px] font-medium text-[var(--ex-text)]`}
          >
            <span>Carátulas animadas en TV</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                tvMotionArt
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'bg-[var(--am-surface)] text-[var(--ex-text-3)]'
              }`}
            >
              {tvMotionArt ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => sendCommand({ type: 'CMD_SHOW_QR', open: !tvQrOpen })}
            className={`${rowBtn} justify-between text-[13px] font-medium text-[var(--ex-text)]`}
          >
            <span className="flex items-center gap-2.5">
              <QrCode className="h-4 w-4 text-[var(--ex-text-2)]" strokeWidth={1.9} />
              <span>Mostrar QR de la sala</span>
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                tvQrOpen
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'bg-[var(--am-surface)] text-[var(--ex-text-3)]'
              }`}
            >
              {tvQrOpen ? 'Visible' : 'Oculto'}
            </span>
          </button>

          <div className="mx-2 h-px bg-[var(--am-border)]" />

          <button
            type="button"
            onClick={() => {
              haptic(10);
              resumeFromTv();
              onClose();
            }}
            className={`${rowBtn} text-[13px] font-medium text-[var(--ex-text)]`}
          >
            <Smartphone className="h-4 w-4 text-[var(--ex-text-2)]" strokeWidth={1.9} />
            <span>Retomar en este dispositivo</span>
          </button>

          <button
            type="button"
            onClick={() => {
              haptic(12);
              void disconnectAndCloseRoom();
              showToast({ message: 'Sala de TV cerrada' });
              onClose();
            }}
            className={`${rowBtn} text-[13px] font-medium text-[#ff8a94] hover:bg-[rgba(255,105,120,0.10)]`}
          >
            <Power className="h-4 w-4" strokeWidth={2} />
            <span>Desconectar y cerrar sala</span>
          </button>
        </div>
      ) : view === 'pair' ? (
        /* ── Conectar por /tv ─────────────────────────────────────────── */
        <div className="space-y-2.5 pb-1">
          <div className="flex items-center gap-1.5 px-1">
            <button
              type="button"
              onClick={() => {
                cancelPendingApproval();
                clearError();
                stopScanner();
                setView('main');
              }}
              className="flex h-8 items-center gap-0.5 rounded-full px-1.5 text-[12.5px] font-medium text-[var(--ex-text-2)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              <span>Volver</span>
            </button>
            <h4 className="text-[14px] font-bold text-[var(--ex-text)]">Conectar por /tv</h4>
          </div>

          {savedTvs.length > 0 && (
            <div className="space-y-1">
              <p className="px-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ex-text-3)]">
                TVs guardadas
              </p>
              {savedTvs.slice(0, 3).map((tv) => (
                <div
                  key={tv.roomId}
                  className="flex items-center justify-between gap-2 rounded-[14px] bg-[var(--am-surface)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Tv className="h-4 w-4 shrink-0 text-[var(--ex-gold)]" strokeWidth={1.9} />
                    <span className="truncate text-[12.5px] font-semibold text-[var(--ex-text)]">
                      {tv.roomName}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        connectToRoom({
                          roomId: tv.roomId,
                          roomName: tv.roomName,
                          deviceToken: tv.deviceToken,
                        });
                        onClose();
                      }}
                      className="rounded-full bg-[var(--am-accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--am-accent-hover)]"
                    >
                      Conectar
                    </button>
                    <button
                      type="button"
                      onClick={() => forgetSavedTv(tv.roomId)}
                      aria-label={`Olvidar ${tv.roomName}`}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ex-text-3)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handlePairSubmit} className="space-y-2 rounded-[16px] bg-[var(--am-surface)] p-3">
            <label
              htmlFor="tv-pair-code-input"
              className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--ex-text-3)]"
            >
              Código único (8 caracteres · vence en 5 min)
            </label>
            <div className="flex gap-1.5">
              <input
                id="tv-pair-code-input"
                type="text"
                value={codeInput}
                disabled={waitingApproval}
                onChange={(e) => {
                  clearError();
                  setCodeInput(formatPairCodeClient(e.target.value));
                }}
                placeholder="K7M9-P4X2"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-3 text-center font-mono text-[15px] font-bold tracking-[0.14em] text-[var(--ex-text)] placeholder:text-[var(--ex-text-3)] focus:border-[var(--am-accent)] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={waitingApproval || codeInput.replace(/[^A-Z0-9]/gi, '').length < 8}
                className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-[var(--am-accent)] px-3.5 text-[12.5px] font-semibold text-white transition-opacity hover:bg-[var(--am-accent-hover)] disabled:opacity-45"
              >
                Conectar
              </button>
            </div>

            {waitingApproval && (
              <div className="flex items-center gap-2 pt-0.5 text-[12px] text-[var(--ex-text-2)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--am-accent)]" strokeWidth={2.2} />
                <span>Esperando aprobación en la TV...</span>
              </div>
            )}

            {(pendingCodeError || error) && (
              <p className="text-[11.5px] text-[#ff8a94]">{pendingCodeError || error}</p>
            )}
          </form>

          {scannerOpen ? (
            <div className="space-y-2 rounded-[16px] bg-[var(--am-surface)] p-2">
              {!scannerHint ? (
                <video ref={videoRef} playsInline muted className="aspect-square w-full rounded-xl object-cover" />
              ) : (
                <p className="px-1 py-2 text-center text-[12px] text-[var(--ex-text-2)]">{scannerHint}</p>
              )}
              <button
                type="button"
                onClick={stopScanner}
                className="flex h-9 w-full items-center justify-center rounded-lg bg-[var(--am-surface-hover)] text-[12px] font-semibold text-[var(--ex-text)]"
              >
                Cerrar escáner
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleOpenScanner()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-[14px] border border-[var(--ex-border)] bg-[var(--am-surface)] text-[12.5px] font-semibold text-[var(--ex-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
            >
              <Camera className="h-4 w-4" strokeWidth={1.9} />
              <span>Escanear QR</span>
            </button>
          )}

          <p className="px-1 pt-0.5 text-[11px] leading-snug text-[var(--ex-text-3)]">
            En tu Xiaomi TV Stick abre:{' '}
            <span className="font-mono text-[var(--ex-text-2)]">{tvPageUrl}</span>{' '}
            <span className="whitespace-nowrap">(recomendado en TV Bro).</span>
          </p>
        </div>
      ) : (
        /* ── HERO CARD: this device + other devices ─────────────────── */
        <div>
          <p className="px-2 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ex-text-3)]">
            Exhale Connect
          </p>

          <div
            className="ex-rim rounded-[18px] border border-[var(--ex-border)] p-3"
            style={{
              background:
                'linear-gradient(160deg, rgba(230,194,122,0.18) 0%, rgba(48,168,132,0.13) 55%, rgba(13,33,27,0.10) 100%)',
            }}
          >
            <div className="flex items-center gap-3">
              {heroCover}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-bold text-[var(--ex-text)]">
                  Este dispositivo
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--ex-text-2)]">
                  {currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : 'Sin reproducción'}
                </p>
                <p
                  className="mt-1 flex items-center gap-1.5 text-[11.5px] font-medium"
                  style={{ color: isPlaying ? 'var(--ex-emerald-2)' : 'var(--ex-text-3)' }}
                >
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full"
                    style={{ background: isPlaying ? 'var(--ex-emerald-2)' : 'var(--ex-text-3)' }}
                  />
                  {isPlaying ? '● Reproduciendo' : '● En pausa'}
                </p>
              </div>
              <Check className="h-4 w-4 shrink-0 text-[var(--am-accent)]" strokeWidth={2.6} />
            </div>

            <HeroVolume
              value={volume}
              muted={isMuted}
              label="Volumen de este dispositivo"
              onChange={(v) => setVolume(v)}
              onToggleMute={() => toggleMute()}
            />
          </div>

          <p className="px-2 pb-1 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--ex-text-3)]">
            Otros dispositivos
          </p>

          <button
            type="button"
            disabled={castLaunching}
            onClick={handleCastClick}
            className={`${rowBtn} disabled:cursor-not-allowed disabled:opacity-55`}
          >
            {castLaunching ? (
              <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin text-[var(--am-accent)]" strokeWidth={2} />
            ) : (
              <Cast className="h-[18px] w-[18px] shrink-0 text-[var(--ex-gold)]" strokeWidth={1.9} />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-[var(--ex-text)]">Transmitir a TV</p>
              <p className="text-[11.5px] text-[var(--ex-text-2)]">
                {(() => {
                  const env = getCastEnvironmentStatus();
                  if (castAvailable && env === 'available') {
                    return 'Xiaomi TV Stick / Chromecast';
                  }
                  if (env === 'iframe' || env === 'insecure') {
                    return 'Requiere Chrome o Edge con HTTPS';
                  }
                  return 'Chrome / Edge o usa /tv abajo';
                })()}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              clearError();
              setView('pair');
            }}
            className={rowBtn}
          >
            <Tv className="h-[18px] w-[18px] shrink-0 text-[var(--ex-gold)]" strokeWidth={1.9} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-[var(--ex-text)]">Conectar por /tv</p>
              <p className="text-[11.5px] text-[var(--ex-text-2)]">Código único o escanear QR</p>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ex-text-3)]" strokeWidth={2} />
          </button>

          {error && <p className="mt-1 px-3 text-[11.5px] text-[#ff8a94]">{error}</p>}
        </div>
      )}
    </div>
  );

  return (
    <LiquidPopover
      open={open}
      onClose={onClose}
      triggerRef={anchorRef}
      anchor={anchor}
      placement="cursor"
      width={340}
      estHeight={420}
      mobileSheet
      role="dialog"
      testId="audio-output-popover"
      className="am-audio-output"
      dataAttrs={{ 'data-audio-output-popover': 'true' }}
    >
      {popoverContent}
    </LiquidPopover>
  );
}
