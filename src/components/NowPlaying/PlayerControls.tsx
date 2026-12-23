import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Image as ImageIcon,
  Languages,
  Layers,
  ListPlus,
  Settings,
  Minus,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Share2,
  SkipBack,
  SkipForward,
  Shuffle,
  UserRound,
  Video,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ShuffleIcon } from '../ShuffleIcon';
import type {
  LyricAlternative,
  LyricsGranularity,
  RepeatMode,
  SleepTimerMode,
  Track,
} from '../../types/music';
import { formatDuration, getTrackArtists } from '../../utils/musicHelpers';
import { getInterpolatedPlaybackTime } from '../../utils/playbackClock';
import { haptic } from '../../utils/haptics';
import { useNavigateToArtistCredit } from '../ArtistLinks';
import { LiquidPopover, getAnchorFromEvent, POP_ITEM, POP_SEP, type PopoverAnchor } from '../ui/LiquidPopover';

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
/* ── Circular ••• button opening Apple-style Liquid Popover ────── */
export function TrackMoreMenu({
  track,
  isFav,
  videoMode,
  shuffleMode = 'off',
  fadeEnabled = false,
  size = 'md',
  appearance = 'default',
  lyricsOffsetSec = 0,
  lyricsAlternatives = [],
  activeProviderId = '',
  lyricsSweepPending = false,
  onToggleFavorite,
  onAddToPlaylist,
  onGoToAlbum,
  onGoToArtist,
  onToggleVideo,
  onCycleShuffle,
  onToggleFade,
  onOpenSettings,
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
  shuffleMode?: 'off' | 'shuffle' | 'smart';
  fadeEnabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  appearance?: 'default' | 'exhale';
  lyricsOffsetSec?: number;
  lyricsAlternatives?: LyricAlternative[];
  activeProviderId?: string;
  lyricsSweepPending?: boolean;
  onToggleFavorite: () => void;
  onAddToPlaylist: () => void;
  onGoToAlbum: () => void;
  onGoToArtist: () => void;
  onToggleVideo: () => void;
  onCycleShuffle?: () => void;
  onToggleFade?: () => void;
  onOpenSettings?: () => void;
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
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [view, setView] = useState<'main' | 'timer' | 'sources' | 'artists'>('main');
  const goToArtistCredit = useNavigateToArtistCredit();
  const trackArtists = getTrackArtists(track);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const close = () => {
    setOpen(false);
    setView('main');
  };

  const run = (fn: () => void) => {
    close();
    fn();
  };

  const dimClass =
    size === 'lg' ? 'h-[42px] w-[42px]' : size === 'sm' ? 'h-[36px] w-[36px]' : 'h-[38px] w-[38px]';

  const SLEEP_OPTS: Array<{ id: SleepTimerMode; label: string }> = [
    { id: 'off', label: 'Desactivado' },
    { id: '15', label: '15 minutos' },
    { id: '30', label: '30 minutos' },
    { id: '45', label: '45 minutos' },
    { id: '60', label: '1 hora' },
    { id: 'end-of-track', label: 'Al terminar esta canción' },
  ];

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        data-liquid-popover-trigger
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            close();
            return;
          }
          setAnchor(getAnchorFromEvent(e.nativeEvent, btnRef.current));
          setView('main');
          setOpen(true);
        }}
        aria-label="Más opciones"
        aria-expanded={open}
        className={`flex ${dimClass} items-center justify-center rounded-full transition-colors active:scale-95 ${appearance === 'exhale' ? 'bg-transparent text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.32)] hover:bg-white/[0.14]' : 'border border-white/[0.22] bg-white/[0.12] text-white backdrop-blur-[16px] hover:bg-white/[0.2]'}`}
      >
        <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={2} />
      </button>

      <LiquidPopover
        open={open}
        onClose={close}
        anchor={anchor}
        triggerRef={btnRef}
        placement="cursor"
        width={248}
        estHeight={460}
        mobileSheet
        role="menu"
      >
        <AnimatePresence mode="wait" initial={false}>
        {view === 'timer' && onSetSleepTimer && (
          <motion.div
            key="timer"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button type="button" className="am-pop-back" onClick={() => setView('main')}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              <span>Volver</span>
            </button>
            <div className={POP_SEP} />
            {SLEEP_OPTS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={sleepTimerMode === opt.id}
                className={POP_ITEM}
                onClick={() => {
                  onSetSleepTimer(opt.id);
                  close();
                }}
              >
                <span>{opt.label}</span>
                {sleepTimerMode === opt.id && (
                  <Check className="am-pop-item-trailing" strokeWidth={2.5} />
                )}
              </button>
            ))}
          </motion.div>
        )}

        {view === 'sources' && onSelectLyricsSource && (
          <motion.div
            key="sources"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button type="button" className="am-pop-back" onClick={() => setView('main')}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              <span>Fuente de letra</span>
            </button>
            <div className={POP_SEP} />
            {lyricsAlternatives.map((alt, idx) => {
              const isCurrent = alt.id === activeProviderId;
              return (
                <button
                  key={`${alt.id}-${idx}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isCurrent}
                  className={POP_ITEM}
                  onClick={() => {
                    onSelectLyricsSource(alt.id);
                    close();
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {isCurrent && <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} />}
                      <span className="truncate text-[12.5px] font-semibold">{alt.name}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--am-text-secondary)]">
                      <span className="rounded bg-[var(--am-surface)] px-1 py-px font-medium">
                        {granularityLabel(alt.granularity)}
                      </span>
                      <span className="tabular-nums">{Math.round(alt.matchRatio * 100)}%</span>
                      {alt.hasDuet && <span>Dúo</span>}
                      {alt.hasBg && <span>Coros</span>}
                    </div>
                  </div>
                  <span className="ml-auto shrink-0 tabular-nums text-[10px] text-[var(--am-text-tertiary)]">
                    {alt.latencyMs}ms
                  </span>
                </button>
              );
            })}
            {lyricsSweepPending && (
              <p className="px-2.5 py-1.5 text-[11px] text-[var(--am-text-tertiary)]">
                Buscando más fuentes...
              </p>
            )}
          </motion.div>
        )}

        {view === 'artists' && (
          <motion.div
            key="artists"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button type="button" className="am-pop-back" onClick={() => setView('main')}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              <span>Ir al artista</span>
            </button>
            <div className={POP_SEP} />
            {trackArtists.map((credit, idx) => (
              <button
                key={`${credit.name}-${credit.browseId ?? idx}`}
                type="button"
                className={POP_ITEM}
                onClick={() => run(() => void goToArtistCredit(credit, true))}
              >
                <UserRound strokeWidth={1.85} />
                <span className="truncate">{credit.name}</span>
                <ChevronRight className="am-pop-item-trailing" strokeWidth={2} />
              </button>
            ))}
          </motion.div>
        )}

        {view === 'main' && (
          <motion.div
            key="main"
            initial={{ opacity: 0, x: -18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={() => run(onToggleFavorite)}
            >
              <Heart
                className={isFav ? 'fill-[var(--am-accent)] text-[var(--am-accent)]' : ''}
                strokeWidth={1.85}
              />
              <span>{isFav ? 'Quitar de Favoritos' : 'Marcar como Favorito'}</span>
            </button>

            {onToggleMotionArt && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(onToggleMotionArt)}
              >
                <Disc3 strokeWidth={1.85} />
                <span>Carátulas animadas</span>
                <span className="am-pop-item-trailing font-semibold">
                  {motionArtEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={() => run(onAddToPlaylist)}
            >
              <ListPlus strokeWidth={1.85} />
              <span>Agregar a playlist</span>
            </button>

            {track.albumId && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(onGoToAlbum)}
              >
                <Disc3 strokeWidth={1.85} />
                <span>Ir al álbum</span>
              </button>
            )}

            {trackArtists.length === 1 && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() =>
                  run(() => {
                    if (trackArtists[0].browseId) onGoToArtist();
                    else void goToArtistCredit(trackArtists[0], true);
                  })
                }
              >
                <UserRound strokeWidth={1.85} />
                <span>Ir al artista</span>
              </button>
            )}

            {trackArtists.length > 1 && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => setView('artists')}
              >
                <UserRound strokeWidth={1.85} />
                <span>Ir al artista</span>
                <ChevronRight className="am-pop-item-trailing" strokeWidth={2} />
              </button>
            )}

            <div className={POP_SEP} />

            {onCreateStation && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(onCreateStation)}
              >
                <Radio className="text-[var(--am-accent)]" strokeWidth={1.85} />
                <span>Crear estación</span>
              </button>
            )}

            {onCycleShuffle && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(onCycleShuffle)}
              >
                <Shuffle strokeWidth={1.85} />
                <span>
                  Smart Shuffle:{' '}
                  {shuffleMode === 'smart'
                    ? 'Activado'
                    : shuffleMode === 'shuffle'
                      ? 'Aleatorio'
                      : 'Desactivado'}
                </span>
              </button>
            )}

            {onShareLyrics && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(() => {
                  haptic(10);
                  onShareLyrics();
                })}
              >
                <Share2 strokeWidth={1.85} />
                <span>Compartir letra</span>
              </button>
            )}

            {onSetSleepTimer && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => setView('timer')}
              >
                <Moon
                  className={sleepTimerMode !== 'off' ? 'text-[var(--am-accent)]' : ''}
                  strokeWidth={1.85}
                />
                <span>Temporizador</span>
                <ChevronRight className="am-pop-item-trailing" strokeWidth={2} />
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={() => run(onToggleVideo)}
            >
              {videoMode ? <ImageIcon strokeWidth={1.85} /> : <Video strokeWidth={1.85} />}
              <span>{videoMode ? 'Ver portada' : 'Ver video'}</span>
            </button>

            {onSelectLyricsSource && (lyricsAlternatives.length > 0 || lyricsSweepPending) && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => setView('sources')}
              >
                <Layers strokeWidth={1.85} />
                <span>Fuente de letra</span>
                <span className="am-pop-item-trailing tabular-nums">
                  {lyricsAlternatives.length}
                  <ChevronRight strokeWidth={2} />
                </span>
              </button>
            )}

            {onToggleFade && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={onToggleFade}
              >
                <Layers strokeWidth={1.85} />
                <span>Transición suave (Fade)</span>
                <span className="am-pop-item-trailing font-semibold">
                  {fadeEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              disabled
              aria-disabled="true"
              className={POP_ITEM}
            >
              <Languages strokeWidth={1.85} />
              <span>Traducciones (Próximamente)</span>
            </button>

            {onChangeLyricsOffset && (
              <>
                <div className={POP_SEP} />
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="text-[12.5px] font-medium text-[var(--am-text-secondary)]">
                    Offset letras
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(lyricsOffsetSec - 0.1)}
                      aria-label="Retrasar letras 0.1 segundos"
                      className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--am-surface)] text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)] active:scale-95"
                    >
                      <Minus className="h-3 w-3" strokeWidth={2.2} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(0)}
                      title="Restablecer a 0.0s"
                      className="min-w-[44px] rounded-md px-1 py-0.5 text-center tabular-nums text-[12px] font-semibold text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
                    >
                      {lyricsOffsetSec > 0 ? '+' : ''}
                      {lyricsOffsetSec.toFixed(1)}s
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricsOffset(lyricsOffsetSec + 0.1)}
                      aria-label="Adelantar letras 0.1 segundos"
                      className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--am-surface)] text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)] active:scale-95"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>
              </>
            )}


            {onOpenSettings && (
              <button
                type="button"
                role="menuitem"
                className={POP_ITEM}
                onClick={() => run(onOpenSettings)}
              >
                <Settings strokeWidth={1.85} />
                <span>Abrir Ajustes</span>
              </button>
            )}
          </motion.div>
        )}
        </AnimatePresence>
      </LiquidPopover>
    </div>
  );
}

/* ── Minimalist hairline progress bar (3px -> 6px on hover/drag, 60fps RAF) ── */
export function MinimalScrubBar({
  currentTime,
  duration,
  isPlaying = true,
  onSeek,
  centerSlot,
  showRemaining = false,
  barStyle = 'default',
  fillColor,
}: {
  currentTime: number;
  duration: number;
  isPlaying?: boolean;
  onSeek: (time: number) => void;
  centerSlot?: React.ReactNode;
  showRemaining?: boolean;
  barStyle?: 'default' | 'exhale';
  fillColor?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const totalRef = useRef<HTMLSpanElement | null>(null);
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
      if (totalRef.current)
        totalRef.current.textContent = showRemaining
          ? `-${formatDuration(Math.max(0, duration - clamped))}`
          : formatDuration(duration);
    };
    updateDom(getInterpolatedPlaybackTime());
    if (!isPlaying || duration <= 0) return;
    const tick = () => {
      updateDom(getInterpolatedPlaybackTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dragging, isPlaying, duration, currentTime, showRemaining]);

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
          className={`w-full overflow-hidden rounded-full transition-[height] duration-150 ${
            barStyle === 'exhale'
              ? dragging
                ? 'h-[7px] bg-white/[0.32]'
                : 'h-[6px] bg-white/[0.24]'
              : dragging
                ? 'h-[6px] bg-white/[0.22]'
                : 'h-[3px] bg-white/[0.22] group-hover/scrub:h-[6px]'
          }`}
        >
          <div
            ref={fillRef}
            className="h-full rounded-full"
            style={{
              width: `${pct}%`,
              background:
                barStyle === 'exhale'
                  ? fillColor || 'rgba(255, 255, 255, 0.9)'
                  : 'rgba(255, 255, 255, 0.92)',
            }}
          />
        </div>
      </div>
      <div className="mt-0.5 flex min-h-[18px] items-center justify-between gap-2 tabular-nums text-[11.5px] font-medium text-white/[0.68]">
        <span ref={elapsedRef}>{formatDuration(displayTime)}</span>
        {centerSlot ? <div className="flex min-w-0 items-center justify-center">{centerSlot}</div> : null}
        <span ref={totalRef}>
          {showRemaining && duration > 0
            ? `-${formatDuration(Math.max(0, duration - displayTime))}`
            : formatDuration(duration)}
        </span>
      </div>
    </div>
  );
}

/* ── Apple Music-style solid filled transport glyphs ───────────────────── */
function BackwardFillIcon({ className = 'h-[30px] w-[30px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 20" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M13.6 1.5c.9-.5 2 .1 2 1.1v14.8c0 1-1.1 1.6-2 1.1L1.3 11.1c-.9-.5-.9-1.7 0-2.2L13.6 1.5z" />
      <path d="M25.6 1.5c.9-.5 2 .1 2 1.1v14.8c0 1-1.1 1.6-2 1.1L13.3 11.1c-.9-.5-.9-1.7 0-2.2l12.3-7.4z" />
    </svg>
  );
}

function ForwardFillIcon({ className = 'h-[30px] w-[30px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 20" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M2.4 1.5c-.9-.5-2 .1-2 1.1v14.8c0 1 1.1 1.6 2 1.1l12.3-7.4c.9-.5.9-1.7 0-2.2L2.4 1.5z" />
      <path d="M14.4 1.5c-.9-.5-2 .1-2 1.1v14.8c0 1 1.1 1.6 2 1.1l12.3-7.4c.9-.5.9-1.7 0-2.2L14.4 1.5z" />
    </svg>
  );
}

function SolidPauseIcon({ className = 'h-[36px] w-[36px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <rect x="4.5" y="3.5" width="5.5" height="17" rx="1.6" />
      <rect x="14" y="3.5" width="5.5" height="17" rx="1.6" />
    </svg>
  );
}

function SolidPlayIcon({ className = 'h-[36px] w-[36px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M6.2 3.8c0-1.1 1.2-1.8 2.2-1.2l12.2 8.2c.8.5.8 1.9 0 2.4L8.4 21.4c-1 .6-2.2-.1-2.2-1.2V3.8z" />
    </svg>
  );
}

/* ── Transport Controls: 5 (Repeat·Prev·Play·Next·Shuffle) or 3 compact ─── */
export function PlayerTransport({
  variant,
  isPlaying,
  shuffle,
  shuffleMode,
  repeat,
  touch = false,
  solid = false,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
}: {
  variant: 'desktop' | 'mobile';
  isPlaying: boolean;
  shuffle: boolean;
  shuffleMode?: 'off' | 'shuffle' | 'smart';
  repeat: RepeatMode;
  touch?: boolean;
  solid?: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
}) {
  if (variant === 'mobile') {
    const shadowStyle: React.CSSProperties | undefined = solid
      ? { filter: 'drop-shadow(0 2px 10px rgba(0,0,0,0.28))' }
      : undefined;
    return (
      <div className={`flex w-full items-center justify-center ${solid ? 'gap-11' : 'gap-10'}`}>
        <button
          type="button"
          onClick={onPrev}
          aria-label="Anterior"
          style={shadowStyle}
          className="flex h-12 w-12 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
        >
          {solid ? (
            <BackwardFillIcon className="h-[24px] w-[32px]" />
          ) : (
            <SkipBack className="h-[26px] w-[26px]" strokeWidth={1.65} />
          )}
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          style={shadowStyle}
          className="flex h-14 w-14 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
        >
          {isPlaying ? (
            solid ? (
              <SolidPauseIcon className="h-[38px] w-[38px]" />
            ) : (
              <Pause className="h-[36px] w-[36px] fill-white" strokeWidth={0} />
            )
          ) : solid ? (
            <SolidPlayIcon className="ml-0.5 h-[36px] w-[36px]" />
          ) : (
            <Play className="ml-0.5 h-[36px] w-[36px] fill-white" strokeWidth={0} />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          aria-label="Siguiente"
          style={shadowStyle}
          className="flex h-12 w-12 items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90"
        >
          {solid ? (
            <ForwardFillIcon className="h-[24px] w-[32px]" />
          ) : (
            <SkipForward className="h-[26px] w-[26px]" strokeWidth={1.65} />
          )}
        </button>
      </div>
    );
  }

  const effectiveShuffle = shuffleMode ?? (shuffle ? 'shuffle' : 'off');
  const sideBtnSize = touch ? 'h-11 w-11' : 'h-9 w-9';
  const skipBtnSize = touch ? 'h-12 w-12' : 'h-11 w-11';
  const playBtnSize = touch ? 'h-14 w-14' : 'h-12 w-12';

  return (
    <div className="flex w-full items-center justify-between">
      {/* 1. Repeat (LEFT — matches reference screenshots, NO pill/circle) */}
      <button
        type="button"
        onClick={onCycleRepeat}
        aria-label={`Repetir: ${repeat}`}
        aria-pressed={repeat !== 'off'}
        className={`relative flex ${sideBtnSize} items-center justify-center transition-colors active:scale-90 ${
          repeat !== 'off'
            ? 'text-[rgba(255,255,255,0.96)]'
            : 'text-[rgba(255,255,255,0.38)] hover:text-white/80'
        }`}
      >
        {repeat === 'one' ? (
          <Repeat1 className="h-[19px] w-[19px]" strokeWidth={1.9} />
        ) : (
          <Repeat className="h-[19px] w-[19px]" strokeWidth={1.8} />
        )}
        {repeat !== 'off' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0.5 left-1/2 flex -translate-x-1/2 gap-[2px]"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="block h-[2.5px] w-[2.5px] rounded-full bg-[rgba(255,255,255,0.9)]"
              />
            ))}
          </span>
        )}
      </button>

      {/* 2. Previous (thin |<) */}
      <button
        type="button"
        onClick={onPrev}
        aria-label="Anterior"
        className={`flex ${skipBtnSize} items-center justify-center text-white/95 transition-transform duration-150 hover:scale-105 active:scale-90`}
      >
        <SkipBack className="h-[26px] w-[26px]" strokeWidth={1.65} />
      </button>

      {/* 3. Play / Pause (solid white, NO circle behind) */}
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
        className={`flex ${playBtnSize} items-center justify-center text-white transition-transform duration-150 hover:scale-105 active:scale-90`}
      >
        {isPlaying ? (
          <Pause className="h-[34px] w-[34px] fill-white" strokeWidth={0} />
        ) : (
          <Play className="ml-0.5 h-[34px] w-[34px] fill-white" strokeWidth={0} />
        )}
      </button>

      {/* 4. Next (thin >|) */}
      <button
        type="button"
        onClick={onNext}
        aria-label="Siguiente"
        className={`flex ${skipBtnSize} items-center justify-center text-white/95 transition-transform duration-150 hover:scale-105 active:scale-90`}
      >
        <SkipForward className="h-[26px] w-[26px]" strokeWidth={1.65} />
      </button>

      {/* 5. Shuffle / Smart Shuffle (RIGHT — matches reference screenshots, NO pill/circle) */}
      <button
        type="button"
        onClick={onToggleShuffle}
        aria-label={
          effectiveShuffle === 'smart'
            ? 'Smart Shuffle activado'
            : effectiveShuffle === 'shuffle'
              ? 'Desactivar aleatorio'
              : 'Activar aleatorio'
        }
        aria-pressed={effectiveShuffle !== 'off'}
        className={`relative flex ${sideBtnSize} items-center justify-center transition-colors active:scale-90 ${
          effectiveShuffle !== 'off'
            ? 'text-[rgba(255,255,255,0.96)]'
            : 'text-[rgba(255,255,255,0.38)] hover:text-white/80'
        }`}
      >
        <ShuffleIcon mode={effectiveShuffle} />
        {effectiveShuffle !== 'off' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0.5 left-1/2 flex -translate-x-1/2 gap-[2px]"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="block h-[2.5px] w-[2.5px] rounded-full bg-[rgba(255,255,255,0.9)]"
              />
            ))}
          </span>
        )}
      </button>
    </div>
  );
}

/* ── Minimalist Volume Bar: thin speaker · 3px line · number 0-100 ──────── */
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
  const effVol = Math.round(isMuted ? 0 : Math.max(0, Math.min(100, volume)));
  const LeftIcon = effVol === 0 ? VolumeX : effVol < 50 ? Volume1 : Volume2;

  return (
    <div className="flex w-full items-center gap-2.5">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={isMuted || effVol === 0 ? 'Activar sonido' : 'Silenciar'}
        className="flex h-6 w-6 shrink-0 items-center justify-center text-white/[0.78] transition-colors hover:text-white"
      >
        <LeftIcon className="h-[16px] w-[16px]" strokeWidth={1.8} />
      </button>

      <div className="group/vol relative flex h-6 flex-1 items-center">
        <div className="pointer-events-none absolute inset-x-0 h-[3px] overflow-hidden rounded-full bg-white/[0.22] transition-[height] duration-150 group-hover/vol:h-[5px]">
          <div className="h-full rounded-full bg-white/[0.92]" style={{ width: `${effVol}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={effVol}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Volumen"
          className="am-vol-hairline relative z-10 h-6 w-full cursor-pointer opacity-0"
        />
      </div>

      <span className="w-[26px] shrink-0 text-right tabular-nums text-[12px] font-medium text-white/[0.72]">
        {effVol}
      </span>
    </div>
  );
}
