import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ListMusic,
  MessageSquareQuote,
  Music2,
  PictureInPicture2,
  Shrink,
  Smartphone,
  Sparkles,
  Star,
  Tv,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';
import { useTvStore } from '../../store/useTvStore';
import { useLyricsPip } from '../../hooks/useLyricsPip';
import { haptic } from '../../utils/haptics';
import { formatDuration, getPaletteLuminance } from '../../utils/musicHelpers';
import { computeBestPartSec } from '../../utils/bestPart';
import {
  formatNpClock,
  type NpClockFormat,
} from '../../utils/npModes';
import { MotionArtwork } from '../MotionArtwork';
import { ExplicitBadge } from '../ExplicitBadge';
import { AudioOutputPopover } from '../AudioOutputPopover';
import { getAnchorFromEvent, type PopoverAnchor } from '../ui/LiquidPopover';
import {
  MinimalScrubBar,
  PlayerTransport,
  TrackMoreMenu,
} from './PlayerControls';

interface FullBleedModeProps {
  palette: Array<[number, number, number]>;
  showClock: boolean;
  clockFormat: NpClockFormat;
  moreMenuProps: React.ComponentProps<typeof TrackMoreMenu>;
  renderLyricsContent: (compact?: boolean) => React.ReactNode;
  renderQueueContent: (compact?: boolean) => React.ReactNode;
  renderArtistAlbumLine: (textClass: string) => React.ReactNode;
  onDismiss: () => void;
  onSelectLyrics: () => void;
  onCloseLyrics: () => void;
  onToggleImmersive: () => void;
}

const CAPSULE_STYLE: React.CSSProperties = {
  background: 'rgba(16, 20, 22, 0.56)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  backdropFilter: 'blur(24px)',
  WebkitBackdropFilter: 'blur(24px)',
  borderRadius: 999,
  height: 42,
  padding: 3,
  gap: 3,
};

const CIRCLE_BTN =
  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-200 active:scale-95';

/** Blend the cover's dominant color softly toward white for the pastel progress bar fill. */
function buildPastelAccent(palette: Array<[number, number, number]>): string {
  const c = palette[0] ?? [160, 195, 225];
  const r = Math.round(c[0] * 0.48 + 255 * 0.52);
  const g = Math.round(c[1] * 0.48 + 255 * 0.52);
  const b = Math.round(c[2] * 0.48 + 255 * 0.52);
  return `rgb(${r}, ${g}, ${b})`;
}

function useIsNarrow(breakpoint = 768): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  );
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < breakpoint);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [breakpoint]);
  return narrow;
}

function useNpClock(showClock: boolean, format: NpClockFormat) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!showClock) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, [showClock]);
  return showClock ? formatNpClock(now, format) : '';
}

/** Thin volume bar: minimal speaker on the left, maximum speaker on the right. */
function BleedVolumeBar({ compact = false }: { compact?: boolean }) {
  const volume = useMusicStore((s) => s.volume);
  const isMuted = useMusicStore((s) => s.isMuted);
  const setVolume = useMusicStore((s) => s.setVolume);
  const toggleMute = useMusicStore((s) => s.toggleMute);
  const eff = Math.round(isMuted ? 0 : Math.max(0, Math.min(100, volume)));
  const LeftIcon = eff === 0 ? VolumeX : Volume1;
  return (
    <div className={`flex w-full items-center ${compact ? 'gap-2' : 'gap-2.5'}`}>
      <button
        type="button"
        onClick={toggleMute}
        aria-label={isMuted || eff === 0 ? 'Activar sonido' : 'Silenciar'}
        className="flex h-7 w-7 shrink-0 items-center justify-center text-white/75 transition-colors hover:text-white"
      >
        <LeftIcon className="h-[15px] w-[15px]" strokeWidth={1.9} />
      </button>
      <div className="group/vol relative flex h-6 flex-1 items-center">
        <div className="pointer-events-none absolute inset-x-0 h-[4px] rounded-full bg-white/[0.24]">
          <div className="relative h-full rounded-full bg-white/[0.92]" style={{ width: `${eff}%` }}>
            {eff > 0 && <span className="absolute -right-[5px] -top-[3px] h-[10px] w-[10px] rounded-full bg-white" />}
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={eff}
          onChange={(e) => setVolume(Number(e.target.value))}
          aria-label="Volumen"
          className="am-vol-hairline relative z-10 h-6 w-full cursor-pointer opacity-0"
        />
      </div>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center text-white/75" aria-hidden="true">
        <Volume2 className="h-[15px] w-[15px]" strokeWidth={1.9} />
      </span>
    </div>
  );
}

function BestPartPill({
  onClick,
  compact = false,
}: {
  onClick: () => void;
  compact?: boolean;
}) {
  const [pulse, setPulse] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );
  return (
    <motion.button
      type="button"
      data-testid="np-best-part"
      onClick={() => {
        haptic(12);
        onClick();
        setPulse(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setPulse(false), 750);
      }}
      animate={
        pulse
          ? { scale: [1, 1.1, 1], backgroundColor: 'rgba(255,255,255,0.14)' }
          : { scale: 1, backgroundColor: 'rgba(0,0,0,0.28)' }
      }
      transition={{ duration: 0.5, ease: 'easeOut' }}
      aria-label="Saltar a Best Part"
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold text-white shadow-[0_6px_20px_rgba(0,0,0,0.22)] ${
        compact ? 'h-[26px] px-2.5 text-[11.5px]' : 'h-[28px] px-2.5 text-[11.5px]'
      }`}
      style={{
        borderRadius: 999,
        background: 'rgba(0,0,0,0.28)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: '1px solid rgba(255,255,255,0.14)',
      }}
    >
      <Music2 className="h-[13px] w-[13px]" strokeWidth={2.1} />
        <span>Best Part</span>
    </motion.button>
  );
}

/**
 * Full-screen blurred backdrop built strictly from the current album cover —
 * NEVER uses --ex-bg (#071310) so both halves carry the cover's real colors.
 */
function CoverBlurredBackdrop({ cover, luma }: { cover: string; luma: number }) {
  // Subtle scrim only when artwork is very bright/white
  const scrimAlpha = luma > 155 ? 0.24 : luma > 120 ? 0.14 : 0.08;
  return (
    <>
      <img
        src={cover}
        alt=""
        aria-hidden="true"
        data-testid="np-fullbleed-backdrop"
        className="pointer-events-none absolute object-cover"
        style={{
          inset: -40,
          width: 'calc(100% + 80px)',
          height: 'calc(100% + 80px)',
          filter: 'blur(60px) saturate(145%) brightness(0.78)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: `rgba(0, 0, 0, ${scrimAlpha.toFixed(2)})` }}
      />
    </>
  );
}

export function FullBleedMode({
  palette,
  showClock,
  clockFormat,
  moreMenuProps,
  renderLyricsContent,
  renderQueueContent,
  renderArtistAlbumLine,
  onDismiss,
  onSelectLyrics,
  onCloseLyrics,
  onToggleImmersive,
}: FullBleedModeProps) {
  const narrow = useIsNarrow(768);
  const track = useMusicStore((s) => s.currentTrack);
  const tab = useMusicStore((s) => s.nowPlayingTab);
  const setTab = useMusicStore((s) => s.setNowPlayingTab);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const currentTime = useMusicStore((s) => s.currentTime);
  const duration = useMusicStore((s) => s.duration);
  const lyrics = useMusicStore((s) => s.lyrics);
  const requestSeek = useMusicStore((s) => s.requestSeek);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const showToast = useMusicStore((s) => s.showToast);
  const tvStatus = useTvStore((s) => s.status);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';

  const pip = useLyricsPip();
  const [airplayOpen, setAirplayOpen] = useState(false);
  const [audioAnchor, setAudioAnchor] = useState<PopoverAnchor | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const clockText = useNpClock(showClock, clockFormat);
  const [clockTime, ...clockDateParts] = clockText.split(' ');
  const clockDate = clockDateParts.join(' ');

  useEffect(() => {
    if (!airplayOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        outputRef.current?.contains(target) ||
        target?.closest('[data-audio-output-popover]')
      ) {
        return;
      }
      setAirplayOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [airplayOpen]);

  const bestPartSec = useMemo(
    () => computeBestPartSec(lyrics, duration),
    [lyrics, duration]
  );
  const [bestPartDismissed, setBestPartDismissed] = useState(false);
  const previousBestPartState = useRef({ time: currentTime, sec: bestPartSec, track: track?.videoId ?? '' });
  useEffect(() => {
    const previous = previousBestPartState.current;
    if (
      previous.track !== (track?.videoId ?? '') ||
      previous.sec !== bestPartSec ||
      (previous.time >= bestPartSec - 1 && currentTime < bestPartSec - 1)
    ) setBestPartDismissed(false);
    previousBestPartState.current = { time: currentTime, sec: bestPartSec, track: track?.videoId ?? '' };
  }, [currentTime, bestPartSec, track?.videoId]);
  const pastelFill = useMemo(() => buildPastelAccent(palette), [palette]);
  const luma = useMemo(() => getPaletteLuminance(palette), [palette]);

  if (!track) return null;

  const cover = track.coverHD || track.cover;
  const panelOpen = tab === 'lyrics' || tab === 'queue';
  const isFav = moreMenuProps.isFav;

  const handleBestPart = () => {
    setBestPartDismissed(true);
    requestSeek(bestPartSec);
    showToast({
      message: `Saltando a Best Part (${formatDuration(Math.round(bestPartSec))})`,
    });
  };

  const handleOutputClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    haptic(8);
    if (airplayOpen) {
      setAirplayOpen(false);
      return;
    }
    setAudioAnchor(getAnchorFromEvent(e.nativeEvent, e.currentTarget));
    setAirplayOpen(true);
  };

  const handleToggleTab = (target: 'lyrics' | 'queue') => {
    haptic(8);
    setAirplayOpen(false);
    if (target === tab) {
      if (target === 'lyrics') onSelectLyrics();
      else onCloseLyrics();
      return;
    }
    if (target === 'lyrics') { onSelectLyrics(); return; }
    setTab(target);
  };

  const artNode = (
    <MotionArtwork
      slot="motion-np"
      artist={track.artist}
      title={track.title}
      album={track.album}
      duration={track.duration}
      albumId={track.albumId}
      fallbackSrc={cover}
      alt={track.title}
      aspect="square"
      isPlaying={isPlaying}
      active
      roundedClass="rounded-none"
      className="h-full w-full"
    />
  );

  const renderMetadata = (compact: boolean) => (
    <motion.div layout="position" layoutId="np-meta" transition={{ type: 'spring', stiffness: 320, damping: 30, mass: 0.85 }} className="relative flex items-end justify-between gap-3">
      <div className="min-w-0 flex-1 pb-0.5">
        <div className="flex min-w-0 items-center gap-2">
          {compact ? (
            <h2 className="truncate text-[21px] font-bold leading-tight tracking-[-0.02em] text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.38)]">
              {track.title}
            </h2>
          ) : (
            <h2 className="truncate text-[25px] font-bold leading-tight tracking-[-0.02em] text-white [text-shadow:0_2px_16px_rgba(0,0,0,0.45)]">
              {track.title}
            </h2>
          )}
          {track.isExplicit && <ExplicitBadge />}
        </div>
        {renderArtistAlbumLine(
          `mt-0.5 truncate ${compact ? 'text-[14px]' : 'text-[15px]'} font-medium text-white/[0.82] [text-shadow:0_1px_10px_rgba(0,0,0,0.36)]`
        )}
      </div>
      <div className="np-peripheral-controls relative flex shrink-0 items-center gap-2 pb-0.5">
        <AnimatePresence initial={false}>
          {bestPartSec > 0 && !bestPartDismissed && currentTime < bestPartSec - 1 && (
            <motion.div
              key="best-part"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
              className={`absolute right-0 ${compact ? '-top-[34px]' : '-top-[38px]'}`}
            >
              <BestPartPill onClick={handleBestPart} compact={compact} />
            </motion.div>
          )}
        </AnimatePresence>
        <button
          type="button"
          onClick={() => {
            haptic(10);
            moreMenuProps.onToggleFavorite();
          }}
          aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          aria-pressed={isFav}
          className={`flex items-center justify-center rounded-full bg-transparent text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.32)] transition-colors hover:bg-white/[0.14] active:scale-95 ${
            compact ? 'h-[36px] w-[36px]' : 'h-[38px] w-[38px]'
          }`}
        >
          <Star
            className={`h-[17px] w-[17px] ${isFav ? 'fill-white text-white' : 'text-white/95'}`}
            strokeWidth={1.9}
          />
        </button>
      <TrackMoreMenu {...moreMenuProps} size={compact ? 'sm' : 'md'} appearance="exhale" />
      </div>
    </motion.div>
  );

  const renderScrub = () => (
    <motion.div layout layoutId="np-progress">
    <MinimalScrubBar
      currentTime={currentTime}
      duration={duration}
      isPlaying={isPlaying}
      onSeek={requestSeek}
      showRemaining
      barStyle="exhale"
      fillColor={pastelFill}
    />
    </motion.div>
  );

  const renderAnimatedPanel = (compact: boolean) => (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tab === 'queue' ? 'queue' : 'lyrics'}
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
        className="h-full min-h-0 w-full"
      >
        {tab === 'queue' ? renderQueueContent(compact) : renderLyricsContent(compact)}
      </motion.div>
    </AnimatePresence>
  );

  const renderTransport = () => (
    <motion.div layout layoutId="np-transport">
    <PlayerTransport
      variant="mobile"
      solid
      isPlaying={isPlaying}
      shuffle={false}
      shuffleMode="off"
      repeat="off"
      onTogglePlay={() => {
        haptic(10);
        togglePlayPause();
      }}
      onPrev={() => {
        haptic(8);
        skipPrev();
      }}
      onNext={() => {
        haptic(8);
        skipNext();
      }}
      onToggleShuffle={() => undefined}
      onCycleRepeat={() => undefined}
    />
    </motion.div>
  );

  /* Icon-only bottom-left capsule: Device/TV (Exhale Connect) + PiP */
  const renderCapsuleLeft = () => (
    <div
      data-testid="np-fullbleed-capsule-left"
      className="np-peripheral-controls flex items-center"
      style={CAPSULE_STYLE}
    >
      <button
        type="button"
        onClick={handleOutputClick}
        aria-label={tvConnected ? 'Salida de audio: TV conectada' : 'Salida de audio: Este dispositivo'}
        title="Exhale Connect · Salida de audio"
        className={`relative ${CIRCLE_BTN} text-white/90 hover:bg-white/12 hover:text-white`}
      >
        {tvConnected ? (
          <Tv className="h-[18px] w-[18px]" strokeWidth={1.9} />
        ) : (
          <Smartphone className="h-[18px] w-[18px]" strokeWidth={1.9} />
        )}
        {tvConnected && (
          <span
            aria-hidden="true"
            className="absolute right-[7px] top-[7px] h-[6px] w-[6px] rounded-full bg-[#30d158] shadow-[0_0_8px_rgba(48,209,88,0.85)]"
          />
        )}
      </button>
      <button
        type="button"
        onClick={() => {
          if (pip.supported) pip.togglePip();
        }}
        aria-label="Mini-player (PiP)"
        title="Mini-player (PiP)"
        disabled={!pip.supported}
        className={`${CIRCLE_BTN} text-white/88 hover:bg-white/12 hover:text-white disabled:opacity-45 ${
          pip.pipOpen ? 'bg-white/[0.2] text-white' : ''
        }`}
      >
        <PictureInPicture2 className="h-[18px] w-[18px]" strokeWidth={1.9} />
      </button>
    </div>
  );

  const renderCapsuleRight = (activeTab: 'lyrics' | 'queue' | 'none', withCollapse: boolean) => (
    <motion.div
      layout
      layoutId="ex-cap-r"
      data-testid="np-fullbleed-capsule-right"
      className="np-peripheral-controls flex items-center"
      style={CAPSULE_STYLE}
    >
      <button
        type="button"
        onClick={onSelectLyrics}
        aria-label="Letras"
        aria-pressed={activeTab === 'lyrics'}
        title="Letras"
        className={`relative ${CIRCLE_BTN} ${
          activeTab === 'lyrics'
            ? 'text-[#1d1d1f]'
            : 'text-white/88 hover:bg-white/12 hover:text-white'
        }`}
      >
        {activeTab === 'lyrics' && <motion.span layoutId="ex-cap-pill" className="absolute inset-0 rounded-full bg-white shadow-[0_4px_14px_rgba(0,0,0,0.28)]" />}
        <MessageSquareQuote
          className="relative z-10 h-[18px] w-[18px]"
          strokeWidth={activeTab === 'lyrics' ? 2.2 : 1.9}
        />
      </button>
      <button
        type="button"
        onClick={onToggleImmersive}
        aria-label="Abrir Exhale Immersive"
        title="Exhale Immersive"
        className={`${CIRCLE_BTN} text-white/88 hover:bg-white/12 hover:text-white`}
      >
        <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.9} />
      </button>
      <button
        type="button"
        onClick={() => handleToggleTab('queue')}
        aria-label="Cola de reproducción"
        aria-pressed={activeTab === 'queue'}
        title="Siguiente"
        className={`relative ${CIRCLE_BTN} ${
          activeTab === 'queue'
            ? 'text-[#1d1d1f]'
            : 'text-white/88 hover:bg-white/12 hover:text-white'
        }`}
      >
        {activeTab === 'queue' && <motion.span layoutId="ex-cap-pill" className="absolute inset-0 rounded-full bg-white shadow-[0_4px_14px_rgba(0,0,0,0.28)]" />}
        <ListMusic
          className="relative z-10 h-[18px] w-[18px]"
          strokeWidth={activeTab === 'queue' ? 2.2 : 1.9}
        />
      </button>
    </motion.div>
  );

  const audioPopover = (
    <AudioOutputPopover
      open={airplayOpen}
      onClose={() => setAirplayOpen(false)}
      anchor={audioAnchor}
      anchorRef={outputRef}
    />
  );

  /* Global grabber centered strictly at the middle of the ENTIRE viewport (left: 50%) */
  const renderGlobalGrabber = (centerClock: boolean) => (
    <div
      data-testid="np-fullbleed-grabber"
      className="pointer-events-none absolute left-1/2 top-0 z-30 flex -translate-x-1/2 flex-col items-center pt-2.5"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar reproductor"
        className="np-peripheral-controls pointer-events-auto flex h-5 w-24 cursor-grab items-center justify-center active:cursor-grabbing"
      >
        <span className="block h-[4px] w-[44px] rounded-full bg-white/50 shadow-[0_1px_6px_rgba(0,0,0,0.35)]" />
      </button>
      {centerClock && showClock && (
        <motion.div layout="position" layoutId="ex-clock" transition={{ type: 'spring', stiffness: 320, damping: 30, mass: 0.85 }} className="np-controls mt-[14px] flex items-center gap-3 whitespace-nowrap text-[clamp(20px,2vw,26px)] font-bold tracking-[-0.02em] text-white/[0.92] [text-shadow:0_2px_12px_rgba(0,0,0,0.3)]">
          <span>{clockTime}</span><span>{clockDate}</span>
        </motion.div>
      )}
    </div>
  );

  /* ════════════ NARROW (phone < 768px) ════════════ */
  if (narrow) {
    if (!panelOpen) {
      return (
        <div className="absolute inset-0 overflow-hidden">
          <CoverBlurredBackdrop cover={cover} luma={luma} />
          <motion.div layout layoutId="np-cover" className="absolute inset-0">{artNode}</motion.div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/38 via-black/14 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-full"
            style={{
              background:
                'linear-gradient(to top, rgba(0,0,0,0.58) 0%, rgba(0,0,0,0.24) 30%, transparent 52%)',
            }}
          />
          {renderGlobalGrabber(true)}
          <div className="absolute inset-x-0 bottom-0 z-20 px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-10">
            {renderMetadata(true)}
            <div className="np-controls mt-3">{renderScrub()}</div>
            <div className="np-controls mt-2.5">{renderTransport()}</div>
            <div className="np-controls mt-2">
              <BleedVolumeBar compact />
            </div>
            <div className="mt-3.5 flex items-center justify-between gap-2">
              <motion.div layout layoutId="ex-cap-l" ref={outputRef}>{renderCapsuleLeft()}</motion.div>
              {renderCapsuleRight('none', false)}
            </div>
          </div>
          {audioPopover}
        </div>
      );
    }

    // Narrow — State B: blurred cover base + mini header + lyrics + controls
    return (
      <div className="absolute inset-0 flex flex-col overflow-hidden">
        <CoverBlurredBackdrop cover={cover} luma={luma} />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to bottom, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.18) 50%, rgba(0,0,0,0.48) 100%)',
          }}
        />
        <div className="np-controls relative z-10 flex shrink-0 items-center gap-3 px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onCloseLyrics}
            aria-label="Volver a portada"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.18] bg-white/[0.12] text-white backdrop-blur-xl active:scale-95"
          >
            <Shrink className="h-[17px] w-[17px]" strokeWidth={1.9} />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <img
              src={cover}
              alt=""
              className="h-[42px] w-[42px] shrink-0 rounded-[9px] object-cover shadow-[0_6px_16px_rgba(0,0,0,0.35)]"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold leading-tight text-white">
                {track.title}
              </p>
              <p className="truncate text-[12.5px] font-medium text-white/70">{track.artist}</p>
            </div>
          </div>
          {showClock && (
            <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums text-white/85">
              {clockText}
            </span>
          )}
        </div>
        <div className="relative z-10 min-h-0 flex-1 overflow-hidden px-2 pb-2">
          {renderAnimatedPanel(true)}
        </div>
        <div className="relative z-10 w-full shrink-0 px-5 pb-[max(14px,env(safe-area-inset-bottom))] pt-1">
          <div className="np-controls">{renderScrub()}</div>
          <div className="np-controls mt-1.5">{renderTransport()}</div>
          <div className="np-controls mt-2">
            <BleedVolumeBar compact />
          </div>
          <div className="mt-2.5 flex items-center justify-center">
            {renderCapsuleRight(tab === 'queue' ? 'queue' : 'lyrics', true)}
          </div>
        </div>
        {audioPopover}
      </div>
    );
  }

  /* ════════════ WIDE (PC / Tablet) — State A Centered (Sabrina reference) ════════════ */
  if (!panelOpen) {
    return (
      <div className="absolute inset-0 overflow-hidden">
        {/* Full-screen blurred cover base so zero black sidebars ever appear */}
        <CoverBlurredBackdrop cover={cover} luma={luma} />

        {/* One blurred 3-panel strip keeps both mirrors pixel-aligned to the cover. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-0 z-0 flex h-full -translate-x-1/2"
          style={{
            ['--cover-size' as string]: '100dvh',
            width: 'calc(var(--cover-size) * 3)',
            filter: 'blur(22px) brightness(0.95) saturate(112%)',
          }}
        >
          <img src={cover} alt="" className="h-full w-[var(--cover-size)] shrink-0 object-cover" style={{ transform: 'scaleX(-1)' }} />
          <img src={cover} alt="" className="h-full w-[var(--cover-size)] shrink-0 object-cover" />
          <img src={cover} alt="" className="h-full w-[var(--cover-size)] shrink-0 object-cover" style={{ transform: 'scaleX(-1)' }} />
        </div>

        {/* Centered 100%-height square cover blending softly into mirrored wings */}
        <motion.div
          layout="position"
          layoutId="np-cover"
          className="absolute inset-y-0 left-1/2 h-full -translate-x-1/2"
          style={{
            ['--cover-size' as string]: '100dvh',
            width: 'var(--cover-size)',
            WebkitMaskImage: 'linear-gradient(to right, transparent 0%, #000 7%, #000 93%, transparent 100%)',
            maskImage: 'linear-gradient(to right, transparent 0%, #000 7%, #000 93%, transparent 100%)',
          }}
        >
          {artNode}
        </motion.div>

        {/* Soft scrim ONLY in the bottom third for white text contrast */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to top, rgba(0,0,0,0.56) 0%, rgba(0,0,0,0.20) 26%, transparent 46%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28"
          style={{
            background: 'linear-gradient(to bottom, rgba(0,0,0,0.28), transparent)',
          }}
        />

        {renderGlobalGrabber(true)}

        {/* Centered bottom control block */}
        <div className="absolute inset-x-0 bottom-0 z-20 mx-auto w-full max-w-[min(640px,88vw)] px-6 pb-[42px]">
          {renderMetadata(false)}
          <div className="np-controls mt-4">{renderScrub()}</div>
          <div className="np-controls mt-2">{renderTransport()}</div>
          <div className="np-controls mt-1.5">
            <BleedVolumeBar />
          </div>
        </div>

        {/* Bottom capsules */}
        <motion.div layout layoutId="ex-cap-l" ref={outputRef} className="absolute bottom-[22px] left-6 z-30">
          {renderCapsuleLeft()}
        </motion.div>
        <div className="absolute bottom-[22px] right-6 z-30">{renderCapsuleRight('none', false)}</div>
        {audioPopover}
      </div>
    );
  }

  /* ════════════ WIDE (PC / Tablet) — State B Split (GTAVI reference) ════════════ */
  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* 1. Single full-screen blurred cover background behind BOTH halves */}
      <CoverBlurredBackdrop cover={cover} luma={luma} />

      {/* 2. Left cover melting like smoke toward the right (ZERO hard 50% line) */}
      <motion.div
        layout
        layoutId="np-cover"
        className="pointer-events-none absolute left-0 top-0 h-full overflow-hidden"
        style={{
          width: '55%',
          WebkitMaskImage:
            'linear-gradient(to right, #000 0%, #000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)',
          maskImage:
            'linear-gradient(to right, #000 0%, #000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)',
        }}
      >
        {artNode}
      </motion.div>

      {/* Subtle bottom-third scrim ONLY so white text stays crisp over bright artwork */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, rgba(0,0,0,0.56) 0%, rgba(0,0,0,0.20) 26%, transparent 46%)',
        }}
      />

      {/* 3. Grabber centered in the exact middle of the ENTIRE viewport */}
      {renderGlobalGrabber(false)}

      {/* Clock & date at top-right corner */}
      {showClock && (
        <motion.div
          layout="position"
          layoutId="ex-clock"
          data-testid="np-fullbleed-clock-topright"
          className="np-controls pointer-events-none absolute z-30 whitespace-nowrap text-[14.5px] font-semibold tracking-wide text-white/[0.92] [text-shadow:0_1px_12px_rgba(0,0,0,0.45)]"
          style={{ top: 22, right: 28 }}
        >
          {clockText}
        </motion.div>
      )}

      {/* 4. Left controls column */}
      <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-20 flex w-1/2 flex-col justify-end pb-[74px]">
        <div className="pointer-events-auto mx-auto w-full max-w-[560px] px-8">
          {renderMetadata(false)}
          <div className="np-controls mt-4">{renderScrub()}</div>
          <div className="np-controls mt-2">{renderTransport()}</div>
          <div className="np-controls mt-1.5">
            <BleedVolumeBar />
          </div>
        </div>
      </div>

      {/* 5. Right lyrics / queue panel floating directly over blurred cover colors */}
      <div
        className="absolute bottom-0 right-0 top-0 z-10 flex flex-col"
        style={{
          left: '50%',
          padding: '64px 56px 96px 36px',
        }}
      >
        <div className="h-full min-h-0 w-full">
          {renderAnimatedPanel(false)}
        </div>
      </div>

      {/* 6. Bottom capsules */}
      <motion.div layout layoutId="ex-cap-l" ref={outputRef} className="absolute bottom-5 left-6 z-30">
        {renderCapsuleLeft()}
      </motion.div>
      <div className="absolute bottom-5 right-6 z-30">
        {renderCapsuleRight(tab === 'queue' ? 'queue' : 'lyrics', true)}
      </div>
      {audioPopover}
    </div>
  );
}
