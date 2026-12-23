import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronRight,
  Disc3,
  FastForward,
  Heart,
  Image as ImageIcon,
  Languages,
  Layers,
  ListPlus,
  Minus,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Rewind,
  Share2,
  Shuffle,
  UserRound,
  Video,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  LyricAlternative,
  LyricsGranularity,
  RepeatMode,
  SleepTimerMode,
  Track,
} from '../../types/music';
import { formatDuration, formatRemaining, getTrackArtists } from '../../utils/musicHelpers';
import { getInterpolatedPlaybackTime } from '../../utils/playbackClock';
import { haptic } from '../../utils/haptics';
import { useNavigateToArtistCredit } from '../ArtistLinks';
import { GlassCard } from '../liquid-glass';
import { Portal } from '../Portal';

function granularityLabel(g: LyricsGranularity): string {
  switch (g) {
    case 'syllable':
      return 'Sílaba';
    case 'word':
      return 'Palabra';
    case 'line':
      return 'Línea';
    default:
      return 'Texto';
  }
}

/* ── Single-line smooth marquee for long mobile titles ──────────────────── */
export function MarqueeTitle({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const measure = () => {
      const diff = inner.scrollWidth - outer.clientWidth;
      setOverflow(diff > 6 ? diff + 12 : 0);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(outer);
    return () => ro?.disconnect();
  }, [text]);

  return (
    <div
      ref={outerRef}
      className={`overflow-hidden whitespace-nowrap ${overflow > 0 ? 'am-marquee-fade' : ''}`}
    >
      <span
        ref={innerRef}
        className={`${overflow > 0 ? 'am-marquee-active' : 'inline-block'} ${className}`}
        style={
          overflow > 0
            ? ({
                '--am-marquee-shift': `-${overflow}px`,
                '--am-marquee-dur': `${Math.max(8, Math.min(18, overflow / 18 + 5))}s`,
              } as React.CSSProperties)
            : undefined
        }
      >
        {text}
      </span>
    </div>
  );
}

/* ── Circular ••• button opening Apple-style frosted contextual menu ────── */
export function TrackMoreMenu({
  track,
  isFav,
  videoMode,
  size = 'md',
  lyricsOffsetSec = 0,
  lyricsAlternatives = [],
  activeProviderId = '',
  lyricsSweepPending = false,
  onToggleFavorite,
  onAddToPlaylist,
  onGoToAlbum,
  onGoToArtist,
  onToggleVideo,
  onChangeLyricsOffset,
  onSelectLyricsSource,
  onShareLyrics,
  onCreateStation,
  sleepTimerMode = 'off',
  onSetSleepTimer,
  motionArtEnabled = true,
  onToggleMotionArt,
}: {
  track: Track;
  isFav: boolean;
  videoMode: boolean;
  size?: 'sm' | 'md' | 'lg';
  lyricsOffsetSec?: number;
  lyricsAlternatives?: LyricAlternative[];
  activeProviderId?: string;
  lyricsSweepPending?: boolean;
  onToggleFavorite: () => void;
  onAddToPlaylist: () => void;
  onGoToAlbum: () => void;
  onGoToArtist: () => void;
  onToggleVideo: () => void;
  onChangeLyricsOffset?: (offset: number) => void;
  onSelectLyricsSource?: (providerId: string) => void;
  onShareLyrics?: () => void;
  onCreateStation?: () => void;
  sleepTimerMode?: SleepTimerMode;
  onSetSleepTimer?: (mode: SleepTimerMode) => void;
  motionArtEnabled?: boolean;
  onToggleMotionArt?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [artistsOpen, setArtistsOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top?: number; bottom?: number }>({
    left: 16,
    bottom: 80,
  });
  const goToArtistCredit = useNavigateToArtistCredit();
  const trackArtists = getTrackArtists(track);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setSourcesOpen(false);
      setTimerOpen(false);
      setArtistsOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuW = 248;
      const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW));
      if (size === 'sm') {
        setCoords({
          left,
          top: Math.max(12, Math.min(window.innerHeight - 120, rect.bottom + 8)),
        });
      } else {
        setCoords({
          left,
          bottom: Math.max(12, window.innerHeight - rect.top + 8),
        });
      }
    };
    reposition();
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onEsc, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onEsc, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, size]);

  const dimClass =
    size === 'lg' ? 'h-[30px] w-[30px]' : size === 'sm' ? 'h-[28px] w-[28px]' : 'h-[28px] w-[28px]';

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label="Más opciones"
        aria-expanded={open}
        className={`flex ${dimClass} items-center justify-center rounded-full bg-white/16 text-white transition-colors hover:bg-white/24 active:scale-95`}
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={2.2} />
      </button>

      <Portal>
        <AnimatePresence>
          {open && (
            <motion.div
              ref={menuRef}
              initial={{ opacity: 0, scale: 0.94, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                left: coords.left,
                top: coords.top,
                bottom: coords.bottom,
                zIndex: 'var(--z-popovers)',
                width: 248,
              }}
            >
              <GlassCard
                blur={12}
                tint={0.72}
                className="am-scroll max-h-[calc(100dvh-140px)] overflow-y-auto rounded-[16px] border border-white/16 bg-[#242428]/92 py-1.5 text-white shadow-[0_20px_48px_rgba(0,0,0,0.48)]"
              >
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onToggleFavorite();
              }}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
            >
              <Heart
                className={`h-4 w-4 ${isFav ? 'fill-[#ff455b] text-[#ff455b]' : 'text-white/80'}`}
                strokeWidth={1.9}
              />
              <span>{isFav ? 'Quitar de Favoritos' : 'Marcar como Favorito'}</span>
            </button>

            {onToggleMotionArt && (
              <button
                type="button"
                onClick={() => {
                  onToggleMotionArt();
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
              >
                <span className="flex items-center gap-3">
                  <Disc3 className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                  <span>Carátulas animadas</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    motionArtEnabled ? 'bg-white/22 text-white' : 'bg-white/8 text-white/50'
                  }`}
                >
                  {motionArtEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onAddToPlaylist();
              }}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
            >
              <ListPlus className="h-4 w-4 text-white/80" strokeWidth={1.9} />
              <span>Agregar a playlist</span>
            </button>

            {track.albumId && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onGoToAlbum();
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
              >
                <Disc3 className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                <span>Ir al álbum</span>
              </button>
            )}

            {trackArtists.length === 1 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (trackArtists[0].browseId) {
                    onGoToArtist();
                  } else {
                    void goToArtistCredit(trackArtists[0], true);
                  }
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
              >
                <UserRound className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                <span>Ir al artista</span>
              </button>
            )}

            {trackArtists.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setArtistsOpen((v) => !v)}
                  aria-expanded={artistsOpen}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
                >
                  <span className="flex items-center gap-3">
                    <UserRound className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                    <span>Ir al artista</span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 text-white/55 transition-transform duration-150 ${
                      artistsOpen ? 'rotate-90' : ''
                    }`}
                    strokeWidth={2}
                  />
                </button>
                {artistsOpen && (
                  <div className="space-y-0.5 px-1.5 pb-1.5">
                    {trackArtists.map((credit, idx) => (
                      <button
                        key={`${credit.name}-${credit.browseId ?? idx}`}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          void goToArtistCredit(credit, true);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12.5px] font-medium text-white/85 transition-colors hover:bg-white/12 hover:text-white"
                      >
                        <span className="truncate">{credit.name}</span>
                        <ChevronRight className="h-3 w-3 shrink-0 text-white/45" strokeWidth={2} />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="my-1 h-px bg-white/12" />

            {onCreateStation && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCreateStation();
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
              >
                <Radio className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                <span>Crear estación</span>
              </button>
            )}

            {onShareLyrics && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  haptic(10);
                  onShareLyrics();
                }}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
              >
                <Share2 className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                <span>Compartir letra</span>
              </button>
            )}

            {onSetSleepTimer && (
              <>
                <button
                  type="button"
                  onClick={() => setTimerOpen((v) => !v)}
                  aria-expanded={timerOpen}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
                >
                  <span className="flex items-center gap-3">
                    <Moon
                      className={`h-4 w-4 ${sleepTimerMode !== 'off' ? 'text-[#ff7588]' : 'text-white/80'}`}
                      strokeWidth={1.9}
                    />
                    <span>Temporizador</span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 text-white/55 transition-transform duration-150 ${
                      timerOpen ? 'rotate-90' : ''
                    }`}
                    strokeWidth={2}
                  />
                </button>
                {timerOpen && (
                  <div className="space-y-0.5 px-1.5 pb-1.5">
                    {(
                      [
                        { id: 'off', label: 'Desactivado' },
                        { id: '15', label: '15 minutos' },
                        { id: '30', label: '30 minutos' },
                        { id: '45', label: '45 minutos' },
                        { id: '60', label: '1 hora' },
                        { id: 'end-of-track', label: 'Al terminar esta canción' },
                      ] as Array<{ id: SleepTimerMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSetSleepTimer(opt.id);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                          sleepTimerMode === opt.id
                            ? 'bg-white/18 font-semibold text-white'
                            : 'text-white/78 hover:bg-white/10'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {sleepTimerMode === opt.id && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onToggleVideo();
              }}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors hover:bg-white/12"
            >
              {videoMode ? (
                <>
                  <ImageIcon className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                  <span>Ver portada</span>
                </>
              ) : (
                <>
                  <Video className="h-4 w-4 text-white/80" strokeWidth={1.9} />
                  <span>Ver video</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled
              aria-disabled="true"
              className="flex w-full cursor-not-allowed items-center gap-3 px-3.5 py-2 text-left text-[12.5px] font-medium text-white/40"
            >
              <Languages className="h-4 w-4 text-white/35" strokeWidth={1.9} />
              <span>Traducciones (Próximamente)</span>
            </button>

            {onChangeLyricsOffset && (
              <>
                <div className="my-1 h-px bg-white/12" />
                <div className="flex items-center justify-between gap-2 px-3.5 py-2">
                  <span className="text-[12.5px] font-medium text-white/78">
                    Offset letras
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(lyricsOffsetSec - 0.1)}
                      aria-label="Retrasar letras 0.1 segundos"
                      className="flex h-6 w-6 items-center justify-center rounded-md bg-white/12 text-white transition-colors hover:bg-white/22 active:scale-95"
                    >
                      <Minus className="h-3 w-3" strokeWidth={2.2} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(0)}
                      title="Restablecer a 0.0s"
                      className="min-w-[44px] rounded-md px-1 py-0.5 text-center tabular-nums text-[12px] font-semibold text-white/92 transition-colors hover:bg-white/12"
                    >
                      {lyricsOffsetSec > 0 ? '+' : ''}
                      {lyricsOffsetSec.toFixed(1)}s
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(lyricsOffsetSec + 0.1)}
                      aria-label="Adelantar letras 0.1 segundos"
                      className="flex h-6 w-6 items-center justify-center rounded-md bg-white/12 text-white transition-colors hover:bg-white/22 active:scale-95"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>
              </>
            )}

            {onSelectLyricsSource && (lyricsAlternatives.length > 0 || lyricsSweepPending) && (
              <>
                <div className="my-1 h-px bg-white/12" />
                <button
                  type="button"
                  onClick={() => setSourcesOpen((v) => !v)}
                  aria-expanded={sourcesOpen}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[12.5px] font-medium text-white/86 transition-colors hover:bg-white/12"
                >
                  <span className="flex items-center gap-2.5">
                    <Layers className="h-4 w-4 text-white/75" strokeWidth={1.9} />
                    <span>Fuente de letra</span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] tabular-nums text-white/55">
                    {lyricsAlternatives.length}
                    <ChevronRight
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                        sourcesOpen ? 'rotate-90' : ''
                      }`}
                      strokeWidth={2}
                    />
                  </span>
                </button>

                {sourcesOpen && (
                  <div className="am-scroll max-h-40 overflow-y-auto px-1.5 pb-1.5">
                    {lyricsAlternatives.map((alt, idx) => {
                      const isCurrent = alt.id === activeProviderId;
                      return (
                        <button
                          key={`${alt.id}-${idx}`}
                          type="button"
                          onClick={() => {
                            onSelectLyricsSource(alt.id);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                            isCurrent ? 'bg-white/16 text-white' : 'text-white/80 hover:bg-white/10'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {isCurrent && <Check className="h-3 w-3 shrink-0 text-white" strokeWidth={2.5} />}
                              <span className="truncate text-[12px] font-semibold">{alt.name}</span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-white/58">
                              <span className="rounded bg-white/12 px-1 py-px font-medium text-white/82">
                                {granularityLabel(alt.granularity)}
                              </span>
                              <span className="tabular-nums">{Math.round(alt.matchRatio * 100)}%</span>
                              {alt.hasDuet && <span>Dúo</span>}
                              {alt.hasBg && <span>Coros</span>}
                            </div>
                          </div>
                          <span className="shrink-0 tabular-nums text-[10px] text-white/45">
                            {alt.latencyMs}ms
                          </span>
                        </button>
                      );
                    })}
                    {lyricsSweepPending && (
                      <p className="px-2 py-1 text-[10.5px] text-white/45">
                        Buscando más fuentes...
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
            </GlassCard>
          </motion.div>
        )}
        </AnimatePresence>
      </Portal>
    </div>
  );
}

/* ── Minimalist thumb-less progress bar (5px -> 7.5px on hover/drag, 60fps RAF) ── */
export function MinimalScrubBar({
  currentTime,
  duration,
  isPlaying = true,
  onSeek,
}: {
  currentTime: number;
  duration: number;
  isPlaying?: boolean;
  onSeek: (time: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const remRef = useRef<HTMLSpanElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragTime, setDragTime] = useState<number | null>(null);

  const displayTime = dragging && dragTime !== null ? dragTime : currentTime;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

  useEffect(() => {
    if (dragging) return;
    let rafId = 0;
    const updateDom = (t: number) => {
      const clamped = duration > 0 ? Math.max(0, Math.min(duration, t)) : 0;
      const ratio = duration > 0 ? (clamped / duration) * 100 : 0;
      if (fillRef.current) fillRef.current.style.width = `${ratio.toFixed(2)}%`;
      if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(clamped);
      if (remRef.current) remRef.current.textContent = formatRemaining(clamped, duration);
    };
    updateDom(getInterpolatedPlaybackTime());
    if (!isPlaying || duration <= 0) return;
    const tick = () => {
      updateDom(getInterpolatedPlaybackTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dragging, isPlaying, duration, currentTime]);

  const timeFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setDragTime(timeFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragTime(timeFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const finalTime = timeFromClientX(e.clientX);
    setDragging(false);
    setDragTime(null);
    onSeek(finalTime);
  };

  return (
    <div className="w-full">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Posición de reproducción"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(displayTime)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          setDragging(false);
          setDragTime(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek(Math.min(duration, currentTime + 5));
          if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5));
        }}
        className="group/scrub flex h-5 w-full cursor-pointer items-center touch-none"
      >
        <div
          className={`w-full overflow-hidden rounded-full bg-white/24 transition-[transform] duration-150 ${
            dragging ? 'scale-y-[1.45]' : 'group-hover/scrub:scale-y-[1.4]'
          }`}
          style={{ height: '5px', transformOrigin: 'center' }}
        >
          <div
            ref={fillRef}
            className="h-full rounded-full bg-white/92"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <div className="mt-1 flex justify-between tabular-nums text-[11px] font-medium text-white/62">
        <span ref={elapsedRef}>{formatDuration(displayTime)}</span>
        <span ref={remRef}>{formatRemaining(displayTime, duration)}</span>
      </div>
    </div>
  );
}

/* ── Transport Controls: 5 desktop / 3 mobile, ZERO circle behind Play ─── */
export function PlayerTransport({
  variant,
  isPlaying,
  shuffle,
  repeat,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
}: {
  variant: 'desktop' | 'mobile';
  isPlaying: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
}) {
  if (variant === 'mobile') {
    return (
      <div className="flex w-full items-center justify-center gap-12">
        <button
          type="button"
          onClick={onPrev}
          aria-label="Anterior"
          className="flex h-12 w-12 items-center justify-center text-white transition-transform duration-150 active:scale-90"
        >
          <Rewind className="h-[34px] w-[34px] fill-white" strokeWidth={1.1} />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          className="flex h-14 w-14 items-center justify-center text-white transition-transform duration-150 active:scale-90"
        >
          {isPlaying ? (
            <Pause className="h-[42px] w-[42px] fill-white" strokeWidth={1.2} />
          ) : (
            <Play className="ml-1 h-[42px] w-[42px] fill-white" strokeWidth={1.2} />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Siguiente"
          className="flex h-12 w-12 items-center justify-center text-white transition-transform duration-150 active:scale-90"
        >
          <FastForward className="h-[34px] w-[34px] fill-white" strokeWidth={1.1} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-full items-center justify-between px-1">
      <button
        type="button"
        onClick={onToggleShuffle}
        aria-label={shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
          shuffle ? 'bg-white/20 text-white' : 'text-white/58 hover:text-white'
        }`}
      >
        <Shuffle className="h-[17px] w-[17px]" strokeWidth={2} />
      </button>

      <button
        type="button"
        onClick={onPrev}
        aria-label="Anterior"
        className="flex h-11 w-11 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
      >
        <Rewind className="h-[31px] w-[31px] fill-white" strokeWidth={1.1} />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
        className="flex h-12 w-12 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
      >
        {isPlaying ? (
          <Pause className="h-[38px] w-[38px] fill-white" strokeWidth={1.2} />
        ) : (
          <Play className="ml-0.5 h-[38px] w-[38px] fill-white" strokeWidth={1.2} />
        )}
      </button>

      <button
        type="button"
        onClick={onNext}
        aria-label="Siguiente"
        className="flex h-11 w-11 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
      >
        <FastForward className="h-[31px] w-[31px] fill-white" strokeWidth={1.1} />
      </button>

      <button
        type="button"
        onClick={onCycleRepeat}
        aria-label={`Repetir: ${repeat}`}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
          repeat !== 'off' ? 'bg-white/20 text-white' : 'text-white/58 hover:text-white'
        }`}
      >
        {repeat === 'one' ? (
          <Repeat1 className="h-[17px] w-[17px]" strokeWidth={2.1} />
        ) : (
          <Repeat className="h-[17px] w-[17px]" strokeWidth={2} />
        )}
      </button>
    </div>
  );
}

/* ── Volume Bar with min/max speakers & crisp 11px white circular thumb ─── */
export function PlayerVolumeBar({
  volume,
  isMuted,
  onChange,
  onToggleMute,
}: {
  volume: number;
  isMuted: boolean;
  onChange: (vol: number) => void;
  onToggleMute: () => void;
}) {
  const effVol = isMuted ? 0 : volume;
  const LeftIcon = effVol === 0 ? VolumeX : Volume1;

  return (
    <div className="flex w-full items-center gap-2.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={isMuted || effVol === 0 ? 'Activar sonido' : 'Silenciar'}
        className="flex shrink-0 items-center justify-center text-white/62 transition-colors hover:text-white"
      >
        <LeftIcon className="h-[14px] w-[14px] fill-current" strokeWidth={1.6} />
      </button>

      <div className="relative flex flex-1 items-center">
        <div className="pointer-events-none absolute inset-x-0 h-[4px] overflow-hidden rounded-full bg-white/24">
          <div className="h-full rounded-full bg-white/88" style={{ width: `${effVol}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={effVol}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Volumen"
          className="am-vol-range relative z-10 h-5 w-full"
        />
      </div>

      <button
        type="button"
        onClick={() => onChange(100)}
        aria-label="Volumen máximo"
        className="flex shrink-0 items-center justify-center text-white/62 transition-colors hover:text-white"
      >
        <Volume2 className="h-[16px] w-[16px] fill-current" strokeWidth={1.6} />
      </button>
    </div>
  );
}
