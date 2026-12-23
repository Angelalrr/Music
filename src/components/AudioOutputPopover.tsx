import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera,
  Cast,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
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
import { GlassCard } from './liquid-glass';
import { Portal } from './Portal';
import { useTvStore, type TvVideoAspect, type TvViewMode } from '../store/useTvStore';
import { useMusicStore } from '../store/useMusicStore';
import {
  getCastEnvironmentStatus,
  initCastFramework,
  isCastFrameworkAvailable,
} from '../utils/castSender';
import { extractPairTokenFromQrText, formatPairCodeClient } from '../utils/tvHelpers';
import { haptic } from '../utils/haptics';

interface AudioOutputPopoverProps {
  open: boolean;
  onClose: () => void;
  positionClass?: string;
  anchorRef?: React.RefObject<HTMLElement | null>;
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

export function AudioOutputPopover({
  open,
  onClose,
  positionClass = 'bottom-[calc(100%+10px)] left-0',
  anchorRef,
}: AudioOutputPopoverProps) {
  const [view, setView] = useState<'main' | 'pair'>('main');
  const [codeInput, setCodeInput] = useState('');
  const [castAvailable, setCastAvailable] = useState(() => isCastFrameworkAvailable());
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerHint, setScannerHint] = useState('');
  const [coords, setCoords] = useState<{ left: number; top?: number; bottom?: number } | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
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
    if (!open || !anchorRef) {
      setCoords(null);
      return;
    }
    const reposition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popW = Math.min(308, window.innerWidth - 24);
      let left = rect.left;
      if (positionClass.includes('right-0')) {
        left = rect.right - popW;
      } else if (positionClass.includes('left-1/2')) {
        left = rect.left + rect.width / 2 - popW / 2;
      }
      left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));
      if (positionClass.includes('top-')) {
        const top = Math.max(12, Math.min(window.innerHeight - 160, rect.bottom + 8));
        setCoords({ left, top });
      } else {
        const bottom = Math.max(12, window.innerHeight - rect.top + 12);
        setCoords({ left, bottom });
      }
    };
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, anchorRef, positionClass]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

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
          'Para transmitir a tu TV desde PC, abre la app en una pestaña nueva con HTTPS (Chrome o Edge).',
        actionLabel: 'Abrir en nueva pestaña',
        actionUrl: window.location.href,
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
  const VolumeIcon = tvVol === 0 ? VolumeX : tvVol < 50 ? Volume1 : Volume2;
  const tvPageUrl = typeof window !== 'undefined' ? `${window.location.origin}/tv` : '/tv';

  const usePortal = Boolean(anchorRef);
  const popoverContent = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          data-audio-output-popover="true"
          initial={{ opacity: 0, y: 8, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.95 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          onClick={(e) => e.stopPropagation()}
          style={
            usePortal && coords
              ? {
                  position: 'fixed',
                  left: coords.left,
                  ...(coords.top !== undefined ? { top: coords.top } : { bottom: coords.bottom }),
                  zIndex: 'var(--z-popovers)',
                }
              : { zIndex: 'var(--z-popovers)' }
          }
          className={`${usePortal ? '' : `absolute ${positionClass}`} w-[308px] max-w-[calc(100vw-24px)]`}
        >
          <GlassCard
            blur={14}
            tint={0.8}
            optics={{ borderAlpha: 0.14, dark: { borderAlpha: 0.16, tint: 0.78 } }}
            className="rounded-[18px] border border-white/16 bg-[#202024]/92 p-2.5 text-white shadow-[0_22px_54px_rgba(0,0,0,0.52)]"
          >
            {/* ════════════════════════════════════════════════════════════
                SCREEN 3 — Connected to a TV
               ════════════════════════════════════════════════════════════ */}
            {isConnected ? (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2 px-1.5 pt-0.5">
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
                          className="h-7 min-w-0 flex-1 rounded-lg border border-white/20 bg-white/10 px-2 text-[12.5px] font-semibold text-white focus:border-[#fa243c] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Guardar nombre"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#fa243c] text-white"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-bold text-white">
                          Transmitiendo a {roomName}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setNameDraft(roomName);
                            setEditingName(true);
                          }}
                          aria-label="Renombrar TV"
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/50 hover:bg-white/12 hover:text-white"
                        >
                          <Pencil className="h-3 w-3" strokeWidth={2} />
                        </button>
                      </div>
                    )}
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px]">
                      <span
                        className={`inline-block h-1.5 w-1.5 rounded-full ${
                          status === 'connected' ? 'bg-[#30d158]' : 'bg-amber-400'
                        }`}
                      />
                      <span className={status === 'connected' ? 'text-[#30d158]' : 'text-amber-300'}>
                        {status === 'connected' ? 'Conectado' : 'Reconectando...'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Segmented Liquid Glass Control: Letras | Portada | Video */}
                <div
                  role="group"
                  aria-label="Vista en TV"
                  className="grid grid-cols-3 gap-1 rounded-full border border-white/12 bg-white/[0.08] p-1"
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
                        className={`rounded-full px-2 py-1 text-[12px] font-semibold transition-colors ${
                          active
                            ? 'bg-white text-[#1d1d1f] shadow-sm'
                            : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Video aspect toggle on TV (1:1 default vs 16:9 fullscreen) */}
                {(tvState?.mode ?? 'lyrics') === 'video' && (
                  <div className="flex items-center justify-between gap-2 rounded-[12px] bg-white/[0.07] px-2.5 py-2">
                    <span className="text-[12px] font-medium text-white/75">Formato de video</span>
                    <div className="grid grid-cols-2 gap-1 rounded-full bg-white/10 p-0.5">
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
                              ? 'bg-white text-[#1d1d1f]'
                              : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {asp}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Independent TV Motion Artwork toggle (OFF by default for 1 GB RAM sticks) */}
                <button
                  type="button"
                  onClick={() => {
                    haptic(8);
                    sendCommand({ type: 'CMD_SET_MOTION_ART', enabled: !tvMotionArt });
                  }}
                  className="flex w-full items-center justify-between rounded-[11px] px-2.5 py-2 text-left text-[13px] font-medium text-white/88 transition-colors hover:bg-white/10"
                >
                  <span>Carátulas animadas en TV</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      tvMotionArt ? 'bg-[#30d158]/20 text-[#30d158]' : 'bg-white/10 text-white/55'
                    }`}
                  >
                    {tvMotionArt ? 'ON' : 'OFF'}
                  </span>
                </button>

                {/* TV Volume Slider */}
                <div className="rounded-[12px] bg-white/[0.07] px-2.5 py-2">
                  <div className="mb-1 flex items-center justify-between text-[11.5px] text-white/65">
                    <span>Volumen de la TV</span>
                    <span className="tabular-nums font-semibold text-white/90">{tvVol}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => sendCommand({ type: 'CMD_SET_VOLUME', volume: tvVol > 0 ? 0 : 75 })}
                      aria-label={tvVol === 0 ? 'Activar sonido de TV' : 'Silenciar TV'}
                      className="text-white/75 hover:text-white"
                    >
                      <VolumeIcon className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={tvVol}
                      onChange={(e) => sendCommand({ type: 'CMD_SET_VOLUME', volume: Number(e.target.value) })}
                      aria-label="Volumen de la TV"
                      className="am-range h-4 flex-1"
                    />
                    <Volume2 className="h-3.5 w-3.5 text-white/45" strokeWidth={2} />
                  </div>
                </div>

                {/* Show QR on TV */}
                <button
                  type="button"
                  onClick={() => sendCommand({ type: 'CMD_SHOW_QR', open: !tvQrOpen })}
                  className="flex w-full items-center justify-between rounded-[11px] px-2.5 py-2 text-left text-[13px] font-medium text-white/88 transition-colors hover:bg-white/10"
                >
                  <span className="flex items-center gap-2.5">
                    <QrCode className="h-4 w-4 text-white/75" strokeWidth={1.9} />
                    <span>Mostrar QR de la sala</span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      tvQrOpen ? 'bg-[#30d158]/20 text-[#30d158]' : 'bg-white/10 text-white/55'
                    }`}
                  >
                    {tvQrOpen ? 'Visible' : 'Oculto'}
                  </span>
                </button>

                <div className="h-px bg-white/10" />

                <button
                  type="button"
                  onClick={() => {
                    haptic(10);
                    resumeFromTv();
                    onClose();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-left text-[13px] font-medium text-white transition-colors hover:bg-white/12"
                >
                  <Smartphone className="h-4 w-4 text-white/85" strokeWidth={1.9} />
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
                  className="flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-left text-[13px] font-medium text-[#ff6978] transition-colors hover:bg-[#fa243c]/16"
                >
                  <Power className="h-4 w-4" strokeWidth={2} />
                  <span>Desconectar y cerrar sala</span>
                </button>
              </div>
            ) : view === 'pair' ? (
              /* ════════════════════════════════════════════════════════════
                 SCREEN 2 — Sub-panel Conectar por /tv
                 ════════════════════════════════════════════════════════════ */
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      cancelPendingApproval();
                      clearError();
                      stopScanner();
                      setView('main');
                    }}
                    className="flex h-7 items-center gap-0.5 rounded-full px-1.5 text-[12.5px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={2} />
                    <span>Volver</span>
                  </button>
                  <h4 className="text-[13.5px] font-bold text-white">Conectar por /tv</h4>
                </div>

                {/* Saved TVs */}
                {savedTvs.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-white/45">
                      TVs guardadas
                    </p>
                    {savedTvs.slice(0, 3).map((tv) => (
                      <div
                        key={tv.roomId}
                        className="flex items-center justify-between gap-2 rounded-[11px] bg-white/[0.07] px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Tv className="h-4 w-4 shrink-0 text-white/75" strokeWidth={1.9} />
                          <span className="truncate text-[12.5px] font-semibold text-white">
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
                            className="rounded-full bg-[#fa243c] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#e51f35]"
                          >
                            Conectar
                          </button>
                          <button
                            type="button"
                            onClick={() => forgetSavedTv(tv.roomId)}
                            aria-label={`Olvidar ${tv.roomName}`}
                            className="flex h-6 w-6 items-center justify-center rounded-full text-white/45 hover:bg-white/12 hover:text-white"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 8-char manual pairing code */}
                <form onSubmit={handlePairSubmit} className="space-y-2 rounded-[12px] bg-white/[0.06] p-2.5">
                  <label
                    htmlFor="tv-pair-code-input"
                    className="block text-[11px] font-semibold uppercase tracking-[0.05em] text-white/55"
                  >
                    Código único (8 caracteres)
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
                      className="h-10 min-w-0 flex-1 rounded-xl border border-white/16 bg-black/30 px-3 text-center font-mono text-[15px] font-bold tracking-[0.14em] text-white placeholder:text-white/25 focus:border-[#fa243c] focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={waitingApproval || codeInput.replace(/[^A-Z0-9]/gi, '').length < 8}
                      className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-[#fa243c] px-3.5 text-[12.5px] font-semibold text-white transition-opacity hover:bg-[#e51f35] disabled:opacity-45"
                    >
                      Conectar
                    </button>
                  </div>

                  {waitingApproval && (
                    <div className="flex items-center gap-2 pt-0.5 text-[12px] text-white/80">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#fa243c]" strokeWidth={2.2} />
                      <span>Esperando aprobación en la TV...</span>
                    </div>
                  )}

                  {(pendingCodeError || error) && (
                    <p className="text-[11.5px] text-[#ff7588]">{pendingCodeError || error}</p>
                  )}
                </form>

                {/* Scan QR */}
                {scannerOpen ? (
                  <div className="space-y-2 rounded-[12px] bg-black/50 p-2">
                    {!scannerHint ? (
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="aspect-square w-full rounded-xl object-cover"
                      />
                    ) : (
                      <p className="px-1 py-2 text-center text-[12px] text-white/75">{scannerHint}</p>
                    )}
                    <button
                      type="button"
                      onClick={stopScanner}
                      className="flex h-8 w-full items-center justify-center rounded-lg bg-white/12 text-[12px] font-semibold text-white hover:bg-white/20"
                    >
                      Cerrar escáner
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleOpenScanner()}
                    className="flex h-9 w-full items-center justify-center gap-2 rounded-[11px] border border-white/14 bg-white/[0.08] text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
                  >
                    <Camera className="h-4 w-4 text-white/85" strokeWidth={1.9} />
                    <span>Escanear QR</span>
                  </button>
                )}

                <p className="px-1 pt-0.5 text-[11px] leading-snug text-white/48">
                  En tu Xiaomi TV Stick abre:{' '}
                  <span className="font-mono text-white/72">{tvPageUrl}</span>{' '}
                  <span className="whitespace-nowrap">(recomendado en TV Bro).</span>
                </p>
              </div>
            ) : (
              /* ════════════════════════════════════════════════════════════
                 SCREEN 1 — Default Salida de audio (disconnected)
                 ════════════════════════════════════════════════════════════ */
              <div>
                <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-white/50">
                  Salida de audio
                </p>

                <button
                  type="button"
                  onClick={onClose}
                  className="flex w-full items-center justify-between gap-2.5 rounded-[11px] bg-white/12 px-2.5 py-2 text-left text-[13px] font-semibold text-white"
                >
                  <span className="flex items-center gap-2.5">
                    <Volume2 className="h-4 w-4 text-white" strokeWidth={2} />
                    <span>Este dispositivo</span>
                  </span>
                  <Check className="h-4 w-4 text-[#fa243c]" strokeWidth={2.6} />
                </button>

                <div className="my-1.5 h-px bg-white/10" />

                <button
                  type="button"
                  disabled={castLaunching}
                  onClick={handleCastClick}
                  className="flex w-full items-start gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {castLaunching ? (
                    <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-white/80" strokeWidth={2} />
                  ) : (
                    <Cast className="mt-0.5 h-4 w-4 shrink-0 text-white/85" strokeWidth={1.9} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white">Transmitir a TV</p>
                    <p className="text-[11px] text-white/55">
                      {(() => {
                        const env = getCastEnvironmentStatus();
                        if (castAvailable && env === 'available') {
                          return 'Buscar Xiaomi TV Stick / Chromecast';
                        }
                        if (env === 'iframe' || env === 'insecure') {
                          return 'Requiere pestaña nueva con HTTPS';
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
                  className="flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-colors hover:bg-white/10"
                >
                  <Tv className="h-4 w-4 shrink-0 text-white/85" strokeWidth={1.9} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white">Conectar por /tv</p>
                    <p className="text-[11px] text-white/55">Código único o escanear QR</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-white/40" strokeWidth={2} />
                </button>

                {error && (
                  <p className="mt-1 px-2.5 text-[11px] text-[#ff7588]">{error}</p>
                )}

                <div className="my-1.5 h-px bg-white/10" />

                <a
                  href={typeof window !== 'undefined' ? window.location.href : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className="flex items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-[12.5px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <ExternalLink className="h-4 w-4" strokeWidth={1.9} />
                  <span>Abrir en nueva pestaña</span>
                </a>
              </div>
            )}
          </GlassCard>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return usePortal ? <Portal>{popoverContent}</Portal> : popoverContent;
}
