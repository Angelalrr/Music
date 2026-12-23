import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import {
  Airplay,
  GripVertical,
  ListMusic,
  MessageSquareQuote,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  X,
} from 'lucide-react';
import type { Track } from '../types/music';
import { useMusicStore } from '../store/useMusicStore';
import {
  extractArtworkPalette,
  formatSleepCountdown,
  getPaletteLuminance,
  resolveCollectionRoute,
} from '../utils/musicHelpers';
import { haptic } from '../utils/haptics';
import { useLyricsPip } from '../hooks/useLyricsPip';
import { useTvStore } from '../store/useTvStore';
import { useMotionArtworkStore } from '../store/useMotionArtworkStore';
import { AudioOutputPopover } from './AudioOutputPopover';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { MotionArtwork } from './MotionArtwork';
import { ExplicitBadge } from './ExplicitBadge';
import { FluidMeshBackground } from './NowPlaying/FluidMeshBackground';
import { AmllLyricsView } from './NowPlaying/AmllLyricsView';
import {
  MarqueeTitle,
  MinimalScrubBar,
  PlayerTransport,
  PlayerVolumeBar,
  TrackMoreMenu,
} from './NowPlaying/PlayerControls';

function useIsMobile(breakpoint = 767): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= breakpoint : false
  );

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpoint]);

  return isMobile;
}

interface DraggableQueueRowProps {
  item: Track;
  idx: number;
  isActive: boolean;
  onPlay: () => void;
  onRemove: () => void;
}

function DraggableQueueRow({ item, idx, isActive, onPlay, onRemove }: DraggableQueueRowProps) {
  const rowDragControls = useDragControls();
  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={rowDragControls}
      whileDrag={{
        scale: 1.015,
        zIndex: 30,
        backgroundColor: 'rgba(255, 255, 255, 0.16)',
        boxShadow: '0 14px 32px rgba(0, 0, 0, 0.42)',
      }}
      data-testid={`queue-row-${idx}`}
      className={`group relative flex items-center gap-1.5 rounded-[12px] py-1.5 pl-0.5 pr-2 touch-pan-y transition-colors hover:bg-white/10 ${
        isActive ? 'bg-white/14' : ''
      }`}
    >
      {/* Dedicated isolated drag handle column — ONLY this button starts drag */}
      <button
        type="button"
        aria-label={`Arrastrar ${item.title} para reordenar`}
        data-testid={`queue-handle-${idx}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          haptic(8);
          rowDragControls.start(e);
        }}
        className="grid h-[44px] w-[38px] min-w-[38px] shrink-0 cursor-grab place-items-center rounded-[9px] text-white/45 transition-colors hover:bg-white/10 hover:text-white/85 active:cursor-grabbing max-md:text-white/65 touch-none select-none"
      >
        <GripVertical className="h-[18px] w-[18px]" strokeWidth={1.9} />
      </button>

      <button
        type="button"
        onClick={onPlay}
        className="flex min-w-0 flex-1 items-center gap-3 text-left touch-pan-y"
      >
        <Artwork
          src={item.cover}
          alt={item.title}
          rounded="rounded-[7px]"
          className="h-11 w-11 shrink-0 shadow-sm"
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[14px] font-semibold tracking-[-0.01em] ${
              isActive ? 'text-white' : 'text-white/92'
            }`}
          >
            {item.title}
          </p>
          <p className="truncate text-[12.5px] text-white/60">{item.artist}</p>
        </div>
      </button>

      <span className="tabular-nums text-[11.5px] text-white/48">
        {item.durationText}
      </span>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label={`Quitar ${item.title} de la cola`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/45 opacity-0 transition-opacity hover:bg-white/16 hover:text-white group-hover:opacity-100 max-md:opacity-100"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2.2} />
      </button>
    </Reorder.Item>
  );
}

export function NowPlayingOverlay() {
  const open = useMusicStore((s) => s.nowPlayingOpen);
  const tab = useMusicStore((s) => s.nowPlayingTab);
  const videoMode = useMusicStore((s) => s.videoMode);
  const currentTrack = useMusicStore((s) => s.currentTrack);
  const queue = useMusicStore((s) => s.queue);
  const currentIndex = useMusicStore((s) => s.currentIndex);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const currentTime = useMusicStore((s) => s.currentTime);
  const duration = useMusicStore((s) => s.duration);
  const shuffle = useMusicStore((s) => s.shuffle);
  const repeat = useMusicStore((s) => s.repeat);
  const volume = useMusicStore((s) => s.volume);
  const isMuted = useMusicStore((s) => s.isMuted);
  const favorites = useMusicStore((s) => s.favorites);
  const lyrics = useMusicStore((s) => s.lyrics);
  const lyricsLoading = useMusicStore((s) => s.lyricsLoading);
  const lyricsOffsetSec = useMusicStore((s) => s.lyricsOffsetSec);
  const lyricsKey = useMusicStore((s) => s.lyricsKey);
  const lyricsAlternatives = useMusicStore((s) => s.lyricsAlternatives);
  const lyricsSweepPending = useMusicStore((s) => s.lyricsSweepPending);
  const sleepTimerMode = useMusicStore((s) => s.sleepTimerMode);
  const sleepTimerEndsAt = useMusicStore((s) => s.sleepTimerEndsAt);
  const lyricShareMode = useMusicStore((s) => s.lyricShareMode);
  const selectedLyricIndices = useMusicStore((s) => s.selectedLyricIndices);

  const setOpen = useMusicStore((s) => s.setNowPlayingOpen);
  const setTab = useMusicStore((s) => s.setNowPlayingTab);
  const setVideoMode = useMusicStore((s) => s.setVideoMode);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const toggleShuffle = useMusicStore((s) => s.toggleShuffle);
  const cycleRepeat = useMusicStore((s) => s.cycleRepeat);
  const setSleepTimer = useMusicStore((s) => s.setSleepTimer);
  const createStation = useMusicStore((s) => s.createStation);
  const setLyricShareMode = useMusicStore((s) => s.setLyricShareMode);
  const toggleSelectedLyricIndex = useMusicStore((s) => s.toggleSelectedLyricIndex);
  const clearSelectedLyrics = useMusicStore((s) => s.clearSelectedLyrics);
  const requestSeek = useMusicStore((s) => s.requestSeek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const toggleMute = useMusicStore((s) => s.toggleMute);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);
  const openModal = useMusicStore((s) => s.openModal);
  const navigate = useMusicStore((s) => s.navigate);
  const playQueueAt = useMusicStore((s) => s.playQueueAt);
  const removeFromQueue = useMusicStore((s) => s.removeFromQueue);
  const reorderQueue = useMusicStore((s) => s.reorderQueue);
  const setLyricsOffsetSec = useMusicStore((s) => s.setLyricsOffsetSec);
  const switchLyricsSource = useMusicStore((s) => s.switchLyricsSource);
  const pollLyricsAlternatives = useMusicStore((s) => s.pollLyricsAlternatives);
  const showToast = useMusicStore((s) => s.showToast);

  const isMobile = useIsMobile(767);
  const dragControls = useDragControls();
  const pip = useLyricsPip();
  const tvStatus = useTvStore((s) => s.status);
  const tvRoomName = useTvStore((s) => s.roomName);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';
  const motionArtEnabled = useMotionArtworkStore((s) => s.enabled);
  const toggleMotionArt = useMotionArtworkStore((s) => s.toggleEnabled);
  const [sleepNow, setSleepNow] = useState(() => Date.now());
  const [artSwipeX, setArtSwipeX] = useState(0);
  const artPointerRef = useRef<{ x: number; y: number; t: number; active: boolean }>({
    x: 0,
    y: 0,
    t: 0,
    active: false,
  });

  const [palette, setPalette] = useState<Array<[number, number, number]>>([
    [76, 128, 102],
    [136, 152, 82],
    [54, 112, 134],
    [98, 116, 94],
  ]);
  const [airplayOpen, setAirplayOpen] = useState(false);
  const [mobileControlsPeek, setMobileControlsPeek] = useState(false);
  const peekTimerRef = useRef<number | null>(null);
  const airplayWrapRef = useRef<HTMLDivElement | null>(null);

  // Extract 4-quadrant luminous palette for FluidMeshBackground + mobile scrim
  useEffect(() => {
    if (!currentTrack) return;
    let alive = true;
    void extractArtworkPalette(currentTrack.cover, currentTrack.title).then((pal) => {
      if (alive) setPalette(pal);
    });
    return () => {
      alive = false;
    };
  }, [currentTrack?.videoId, currentTrack?.cover, currentTrack?.title]);

  // Close AirPlay popover on outside click (allow clicks inside portaled popover)
  useEffect(() => {
    if (!airplayOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (airplayWrapRef.current?.contains(target) || target?.closest('[data-audio-output-popover]')) {
        return;
      }
      setAirplayOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [airplayOpen]);

  // Mobile hardware back button exits video mode before leaving Now Playing
  useEffect(() => {
    if (!isMobile || !open || !videoMode) return;
    const marker = { musicVideoMode: true };
    try {
      window.history.pushState(marker, '');
    } catch {
      // Ignore history errors
    }
    const onPop = () => {
      if (useMusicStore.getState().videoMode) {
        useMusicStore.getState().setVideoMode(false);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, [isMobile, open, videoMode]);

  // Cleanup peek timer
  useEffect(() => {
    return () => {
      if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    };
  }, []);

  // Poll background Stage 2 lyrics sweep alternatives while pending (max 3 polls)
  useEffect(() => {
    if (!lyricsSweepPending || !lyricsKey) return;
    let polls = 0;
    const id = window.setInterval(() => {
      polls += 1;
      void pollLyricsAlternatives(lyricsKey);
      if (polls >= 3) window.clearInterval(id);
    }, 2400);
    return () => window.clearInterval(id);
  }, [lyricsSweepPending, lyricsKey, pollLyricsAlternatives]);

  // Live 1s Sleep Timer countdown display
  useEffect(() => {
    if (sleepTimerMode === 'off' || sleepTimerMode === 'end-of-track' || !sleepTimerEndsAt) return;
    setSleepNow(Date.now());
    const id = window.setInterval(() => setSleepNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, sleepTimerEndsAt]);

  const sleepBadgeText =
    sleepTimerMode === 'off'
      ? ''
      : sleepTimerMode === 'end-of-track'
        ? 'Fin de pista'
        : sleepTimerEndsAt
          ? formatSleepCountdown(sleepTimerEndsAt - sleepNow)
          : '';

  const handleEnterShareMode = (initialIdx?: number) => {
    if (lyrics.mode === 'empty' || lyrics.lines.length === 0) {
      showToast({ message: 'No hay letra disponible para compartir' });
      return;
    }
    setTab('lyrics');
    setLyricShareMode(true);
    if (typeof initialIdx === 'number' && initialIdx >= 0 && initialIdx < lyrics.lines.length) {
      toggleSelectedLyricIndex(initialIdx);
    }
  };

  const handleCreateShareCard = () => {
    if (!currentTrack || selectedLyricIndices.length === 0) return;
    const picked = selectedLyricIndices
      .map((i) => lyrics.lines[i]?.text?.trim() || lyrics.lines[i]?.bgVocals?.text?.trim() || '')
      .filter(Boolean);
    if (picked.length === 0) {
      showToast({ message: 'Selecciona al menos una línea con texto' });
      return;
    }
    clearSelectedLyrics();
    openModal({
      type: 'share-lyrics',
      lines: picked,
      track: currentTrack,
      palette,
    });
  };

  const handleArtPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (videoMode) return;
    artPointerRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), active: true };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleArtPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!artPointerRef.current.active) return;
    const dx = e.clientX - artPointerRef.current.x;
    const dy = e.clientY - artPointerRef.current.y;
    if (Math.abs(dx) > Math.abs(dy) * 0.85) {
      setArtSwipeX(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handleArtPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!artPointerRef.current.active) return;
    const dx = e.clientX - artPointerRef.current.x;
    const dt = Math.max(1, Date.now() - artPointerRef.current.t);
    const velocity = Math.abs(dx) / dt;
    artPointerRef.current.active = false;
    setArtSwipeX(0);

    if (dx <= -80 || (dx <= -45 && velocity > 0.45)) {
      haptic(12);
      skipNext();
    } else if (dx >= 80 || (dx >= 45 && velocity > 0.45)) {
      haptic(12);
      skipPrev();
    }
  };

  const handleToggleLyrics = () => {
    haptic(8);
    setAirplayOpen(false);
    setTab(tab === 'lyrics' ? 'none' : 'lyrics');
  };

  const handleToggleQueue = () => {
    setAirplayOpen(false);
    setTab(tab === 'queue' ? 'none' : 'queue');
  };

  const handleAirplayClick = () => {
    // Trigger native playback target picker when browser supports it
    const media = document.querySelector('video, audio') as
      | (HTMLMediaElement & { webkitShowPlaybackTargetPicker?: () => void })
      | null;
    if (media && typeof media.webkitShowPlaybackTargetPicker === 'function') {
      try {
        media.webkitShowPlaybackTargetPicker();
        return;
      } catch {
        // Fall through to subtle popover
      }
    }
    setAirplayOpen((v) => !v);
  };

  const handleMobileLyricsTap = () => {
    setMobileControlsPeek(true);
    if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    peekTimerRef.current = window.setTimeout(() => {
      setMobileControlsPeek(false);
    }, 3200);
  };

  const handleGrabberClick = () => {
    if (isMobile && tab !== 'none') {
      setTab('none');
      return;
    }
    setOpen(false);
  };

  const handleCloseDragEnd = (_: unknown, info: { offset: { y: number }; velocity: { y: number } }) => {
    if (info.offset.y > 95 || info.velocity.y > 460) {
      if (isMobile && tab !== 'none') {
        setTab('none');
      } else {
        setOpen(false);
      }
    }
  };

  const isFav = currentTrack ? favorites.some((t) => t.videoId === currentTrack.videoId) : false;
  const hasSidePanel = tab === 'lyrics' || tab === 'queue';

  // Rich mobile scrim color derived from bottom-weighted palette tones
  const scrimRgb = palette[2] ?? palette[0] ?? [48, 36, 32];
  const scrimBase = `rgb(${Math.max(18, Math.round(scrimRgb[0] * 0.62))}, ${Math.max(18, Math.round(scrimRgb[1] * 0.62))}, ${Math.max(20, Math.round(scrimRgb[2] * 0.62))})`;
  const scrimMid = `rgba(${Math.max(18, Math.round(scrimRgb[0] * 0.62))}, ${Math.max(18, Math.round(scrimRgb[1] * 0.62))}, ${Math.max(20, Math.round(scrimRgb[2] * 0.62))}, 0.72)`;

  const moreMenuProps = currentTrack
    ? {
        track: currentTrack,
        isFav,
        videoMode,
        onToggleFavorite: () => {
          haptic(10);
          toggleFavorite(currentTrack);
        },
        onAddToPlaylist: () => openModal({ type: 'add-to-playlist', track: currentTrack }),
        onGoToAlbum: () => {
          if (currentTrack.albumId) {
            setOpen(false);
            navigate(
              resolveCollectionRoute(currentTrack.albumId, 'album', {
                title: currentTrack.album,
                artist: currentTrack.artist,
              })
            );
          }
        },
        onGoToArtist: () => {
          if (currentTrack.artistId) {
            setOpen(false);
            navigate(resolveCollectionRoute(currentTrack.artistId, 'artist'));
          }
        },
        onToggleVideo: () => setVideoMode(!videoMode),
        lyricsOffsetSec,
        lyricsAlternatives,
        activeProviderId: lyrics.providerId ?? '',
        lyricsSweepPending,
        onChangeLyricsOffset: setLyricsOffsetSec,
        onSelectLyricsSource: (id: string) => void switchLyricsSource(id),
        onShareLyrics: () => handleEnterShareMode(),
        onCreateStation: () => void createStation({ track: currentTrack }),
        sleepTimerMode,
        onSetSleepTimer: setSleepTimer,
        motionArtEnabled,
        onToggleMotionArt: toggleMotionArt,
      }
    : null;

  const renderQueuePanel = (compact = false) => (
    <div
      data-no-np-dismiss="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      className={`flex h-full min-h-0 flex-col ${compact ? 'px-3 pb-24 pt-2' : 'py-[9vh] pr-2'}`}
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-2">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[16px] font-bold tracking-[-0.015em] text-white">Siguiente</h3>
          <span className="tabular-nums text-[12px] font-medium text-white/55">
            {queue.length} {queue.length === 1 ? 'pista' : 'pistas'}
          </span>
        </div>
      </div>

      <div
        data-testid="queue-scroll-container"
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="no-scrollbar flex-1 overflow-y-auto overscroll-y-contain touch-pan-y"
      >
        <Reorder.Group axis="y" values={queue} onReorder={reorderQueue} className="space-y-1">
          {queue.map((item, idx) => (
            <DraggableQueueRow
              key={item.queueUid || `${item.videoId || `${item.artist}|${item.title}`}-${idx}`}
              item={item}
              idx={idx}
              isActive={idx === currentIndex}
              onPlay={() => playQueueAt(idx)}
              onRemove={() => removeFromQueue(idx)}
            />
          ))}
        </Reorder.Group>
      </div>
    </div>
  );

  const renderAirplayPopover = (positionClass: string) => (
    <AudioOutputPopover
      open={airplayOpen}
      onClose={() => setAirplayOpen(false)}
      positionClass={positionClass}
      anchorRef={airplayWrapRef}
    />
  );

  const renderCornerToggle = (
    active: boolean,
    label: string,
    onClick: () => void,
    icon: 'lyrics' | 'queue'
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-[background-color,color,transform] duration-200 active:scale-92 ${
        active
          ? 'bg-white/88 text-[#1d1d1f] shadow-[0_4px_14px_rgba(0,0,0,0.22)]'
          : 'bg-transparent text-white/62 hover:bg-white/10 hover:text-white'
      }`}
    >
      {icon === 'lyrics' ? (
        <MessageSquareQuote className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.9} />
      ) : (
        <ListMusic className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.9} />
      )}
    </button>
  );

  return (
    <AnimatePresence>
      {open && currentTrack && moreMenuProps && (
        <motion.div
          key="now-playing-amll"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 295, damping: 34 }}
          drag="y"
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.45 }}
          onDragEnd={handleCloseDragEnd}
          role="dialog"
          aria-modal="true"
          aria-label="Reproduciendo ahora"
          style={{ zIndex: 'var(--z-np)' }}
          className="am-np-root fixed inset-0 h-[100dvh] w-screen overflow-hidden bg-[#1a1c20] text-white"
        >
          {/* AMLL-style Fluid Animated Canvas Backdrop with adaptive dark scrim */}
          <FluidMeshBackground
            palette={palette}
            isPlaying={isPlaying}
            luminance={getPaletteLuminance(palette)}
          />

          {/* Top Translucent Grabber (drag down or click to close / return) */}
          <button
            type="button"
            onClick={handleGrabberClick}
            onPointerDown={(e) => dragControls.start(e)}
            aria-label={isMobile && tab !== 'none' ? 'Volver a portada' : 'Minimizar reproductor'}
            style={{ zIndex: 'var(--z-np-controls)' }}
            className="absolute left-1/2 top-0 flex h-8 w-28 -translate-x-1/2 cursor-grab items-center justify-center active:cursor-grabbing touch-none"
          >
            <span className="block h-[4.5px] w-[38px] rounded-full bg-white/38 transition-colors hover:bg-white/60" />
          </button>

          {/* ════════════════════════════════════════════════════════════════
              DESKTOP / LANDSCAPE (Panels A & B)
             ════════════════════════════════════════════════════════════════ */}
          {!isMobile && (
            <div className="relative z-10 flex h-full w-full flex-col">
              <div
                className={`flex min-h-0 flex-1 items-center ${
                  hasSidePanel
                    ? 'grid grid-cols-[minmax(320px,42%)_1fr] gap-[4vw] px-[6.5vw]'
                    : 'justify-center px-8'
                }`}
              >
                {/* Left (Panel A) OR Centered (Panel B) Artwork + Controls */}
                <motion.div
                  layout
                  transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                  className={`flex w-full flex-col items-center ${
                    hasSidePanel
                      ? 'mx-auto max-w-[376px]'
                      : 'mx-auto max-w-[min(44vh,430px)]'
                  }`}
                >
                  {/* Square Artwork (with MotionArtwork) or 1:1 Video slot */}
                  {videoMode ? (
                    <div className="flex w-full flex-col gap-2">
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setVideoMode(false)}
                          className="rounded-full bg-white/14 px-3 py-1 text-[11.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/24"
                        >
                          Volver a portada
                        </button>
                      </div>
                      <div
                        id="video-slot"
                        data-testid="desktop-video-slot"
                        className="aspect-square w-full overflow-hidden rounded-[12px] bg-black/45 shadow-[0_20px_52px_rgba(0,0,0,0.34)] ring-1 ring-white/15"
                      />
                    </div>
                  ) : (
                    <motion.div
                      layout
                      animate={{ scale: isPlaying ? 1 : 0.92 }}
                      transition={{ type: 'spring', stiffness: 250, damping: 24 }}
                      className="aspect-square w-full"
                    >
                      <MotionArtwork
                        slot="motion-np"
                        artist={currentTrack.artist}
                        title={currentTrack.title}
                        album={currentTrack.album}
                        duration={currentTrack.duration}
                        albumId={currentTrack.albumId}
                        fallbackSrc={currentTrack.coverHD || currentTrack.cover}
                        alt={currentTrack.title}
                        aspect="square"
                        isPlaying={isPlaying}
                        active={open && !videoMode}
                        roundedClass="rounded-[12px]"
                        className="h-full w-full shadow-[0_20px_52px_rgba(0,0,0,0.32)]"
                      />
                    </motion.div>
                  )}

                  {/* Metadata row + single circular ••• button */}
                  <div className="mt-5 flex w-full items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <h2 className="truncate text-[16px] font-bold leading-snug tracking-[-0.015em] text-white">
                          {currentTrack.title}
                        </h2>
                        {currentTrack.isExplicit && <ExplicitBadge />}
                      </div>
                      <ArtistLinks
                        track={currentTrack}
                        className="text-[14px] font-medium leading-snug text-white/70"
                        linkClassName="hover:text-white"
                      />
                    </div>
                    <TrackMoreMenu {...moreMenuProps} size="md" />
                  </div>

                  {/* Minimalist thumb-less progress bar */}
                  <div className="mt-3.5 w-full">
                    <MinimalScrubBar
                      currentTime={currentTime}
                      duration={duration}
                      isPlaying={isPlaying}
                      onSeek={requestSeek}
                    />
                  </div>

                  {/* 5 Transport controls — zero circle behind Play/Pause */}
                  <div className="mt-3 w-full">
                    <PlayerTransport
                      variant="desktop"
                      isPlaying={isPlaying}
                      shuffle={shuffle}
                      repeat={repeat}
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
                      onToggleShuffle={toggleShuffle}
                      onCycleRepeat={cycleRepeat}
                    />
                  </div>

                  {/* Volume bar with min/max speaker icons + 11px white thumb */}
                  <div className="mt-4 w-full px-1">
                    <PlayerVolumeBar
                      volume={volume}
                      isMuted={isMuted}
                      onChange={setVolume}
                      onToggleMute={toggleMute}
                    />
                  </div>

                  {/* Discreet active Sleep Timer badge */}
                  {sleepBadgeText && (
                    <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-semibold text-white/80 tabular-nums">
                      <Moon className="h-3 w-3 text-[#ff7588]" strokeWidth={2.2} />
                      <span>{sleepBadgeText}</span>
                    </div>
                  )}
                </motion.div>

                {/* Right Column (Panel A only): AMLL Lyrics OR Queue */}
                <AnimatePresence mode="wait" initial={false}>
                  {hasSidePanel && (
                    <motion.div
                      key={tab}
                      initial={{ opacity: 0, x: 14 }}
                      animate={{ opacity: 1, x: 0, transition: { duration: 0.16, ease: 'easeOut' } }}
                      exit={{ opacity: 0, transition: { duration: 0.08, ease: 'easeIn' } }}
                      className="h-full min-h-0 w-full overflow-hidden"
                    >
                      {tab === 'lyrics' ? (
                        <AmllLyricsView
                          lyrics={lyrics}
                          loading={lyricsLoading}
                          currentTime={currentTime}
                          isPlaying={isPlaying}
                          lyricsOffsetSec={lyricsOffsetSec}
                          alternatives={lyricsAlternatives}
                          sweepPending={lyricsSweepPending}
                          onSelectSource={(id) => void switchLyricsSource(id)}
                          onSeek={requestSeek}
                          selectionMode={lyricShareMode}
                          selectedIndices={selectedLyricIndices}
                          onStartShareSelection={handleEnterShareMode}
                          onToggleSelectLine={toggleSelectedLyricIndex}
                          onCancelShareSelection={clearSelectedLyrics}
                          onCreateShareCard={handleCreateShareCard}
                        />
                      ) : (
                        renderQueuePanel(false)
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Bottom corner icons (AirPlay bottom-left; PiP, Lyrics & Queue bottom-right) */}
              <div
                style={{ zIndex: 'var(--z-np-controls)' }}
                className="pointer-events-none absolute inset-x-0 bottom-5 flex items-center justify-between px-7"
              >
                <div ref={airplayWrapRef} className="pointer-events-auto relative">
                  <button
                    type="button"
                    onClick={handleAirplayClick}
                    aria-label="Salida de audio"
                    className={`relative flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-colors ${
                      airplayOpen
                        ? 'bg-white/20 text-white'
                        : tvConnected
                          ? 'text-white hover:bg-white/10'
                          : 'text-white/62 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Airplay className="h-[18px] w-[18px]" strokeWidth={1.9} />
                    {tvConnected && (
                      <span
                        aria-hidden="true"
                        className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#fa243c] ring-2 ring-black/40"
                      />
                    )}
                  </button>
                  {renderAirplayPopover('bottom-[calc(100%+10px)] left-0')}
                </div>

                <div className="pointer-events-auto flex items-center gap-2">
                  {pip.supported && (
                    <button
                      type="button"
                      onClick={pip.togglePip}
                      aria-label="Abrir minirreproductor de letras"
                      title="Abrir minirreproductor de letras"
                      className={`flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-colors active:scale-92 ${
                        pip.pipOpen
                          ? 'bg-white/88 text-[#1d1d1f] shadow-[0_4px_14px_rgba(0,0,0,0.22)]'
                          : 'bg-transparent text-white/62 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <PictureInPicture2 className="h-[18px] w-[18px]" strokeWidth={pip.pipOpen ? 2.2 : 1.9} />
                    </button>
                  )}
                  {renderCornerToggle(tab === 'lyrics', 'Mostrar u ocultar letras', handleToggleLyrics, 'lyrics')}
                  {renderCornerToggle(tab === 'queue', 'Mostrar u ocultar cola', handleToggleQueue, 'queue')}
                </div>
              </div>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              MOBILE < 768px (Panels C & D)
             ════════════════════════════════════════════════════════════════ */}
          {isMobile && (
            <AnimatePresence mode="wait" initial={false}>
              {!hasSidePanel ? (
                /* PANEL C — Full-Bleed Artwork Player */
                <motion.div
                  key="mobile-fullbleed"
                  initial={{ opacity: 0.7 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  className="relative z-10 flex h-full w-full flex-col justify-end overflow-hidden"
                  style={{ backgroundColor: scrimBase }}
                >
                  {/* Full-bleed edge-to-edge top cover (~60dvh) with native horizontal swipe Next/Prev */}
                  <div
                    onPointerDown={handleArtPointerDown}
                    onPointerMove={handleArtPointerMove}
                    onPointerUp={handleArtPointerUp}
                    onPointerCancel={handleArtPointerUp}
                    className="absolute inset-x-0 top-0 h-[64dvh] w-full overflow-hidden touch-pan-y"
                  >
                    {videoMode ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-6 pt-10 pb-4">
                        <div className="flex w-full max-w-[min(calc(100vw-48px),44dvh)] justify-end">
                          <button
                            type="button"
                            onClick={() => setVideoMode(false)}
                            className="rounded-full bg-white/16 px-3 py-1 text-[11.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/26"
                          >
                            Volver a portada
                          </button>
                        </div>
                        <div
                          id="video-slot"
                          data-testid="mobile-video-slot"
                          className="aspect-square w-full max-w-[min(calc(100vw-48px),44dvh)] overflow-hidden rounded-[12px] bg-black/55 shadow-[0_20px_52px_rgba(0,0,0,0.42)] ring-1 ring-white/15"
                        />
                      </div>
                    ) : (
                      <div
                        className="h-full w-full transition-transform duration-200 ease-out"
                        style={{
                          transform:
                            artSwipeX !== 0
                              ? `translate3d(${artSwipeX}px, 0, 0) rotate(${(artSwipeX * 0.03).toFixed(2)}deg)`
                              : 'translate3d(0, 0, 0)',
                          opacity: artSwipeX !== 0 ? Math.max(0.68, 1 - Math.abs(artSwipeX) / 280) : 1,
                        }}
                      >
                        <MotionArtwork
                          slot="motion-np"
                          artist={currentTrack.artist}
                          title={currentTrack.title}
                          album={currentTrack.album}
                          duration={currentTrack.duration}
                          albumId={currentTrack.albumId}
                          fallbackSrc={currentTrack.coverHD || currentTrack.cover}
                          alt={currentTrack.title}
                          aspect="vertical"
                          isPlaying={isPlaying}
                          active={open && !videoMode}
                          roundedClass="rounded-none"
                          className="h-full w-full"
                          imgClassName="object-top"
                        />
                      </div>
                    )}

                    {/* Seamless downward blend into dominant cover tone */}
                    {!videoMode && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background: `linear-gradient(to bottom, rgba(0,0,0,0.18) 0%, transparent 18%, transparent 40%, ${scrimMid} 68%, ${scrimBase} 92%)`,
                        }}
                      />
                    )}
                  </div>

                  {/* Subtle lower atmosphere blur bridge */}
                  {!videoMode && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-[44dvh]"
                      style={{
                        background: `linear-gradient(to bottom, transparent 0%, ${scrimMid} 24%, ${scrimBase} 48%)`,
                        backdropFilter: 'blur(18px)',
                        WebkitBackdropFilter: 'blur(18px)',
                        maskImage: 'linear-gradient(to bottom, transparent 0%, #000 32%)',
                        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 32%)',
                      }}
                    />
                  )}

                  {/* Bottom controls stack */}
                  <div
                    style={{ zIndex: 'var(--z-np-controls)' }}
                    className="relative flex w-full flex-col px-6 pb-[max(26px,env(safe-area-inset-bottom))]"
                  >
                    {/* Title (single-line marquee if long) + Artist + circular ••• */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <MarqueeTitle
                          text={currentTrack.title}
                          className="text-[19px] font-bold leading-snug tracking-[-0.02em] text-white"
                        />
                        <ArtistLinks
                          track={currentTrack}
                          className="text-[15px] font-medium leading-snug text-white/72"
                          linkClassName="hover:text-white"
                        />
                      </div>
                      <TrackMoreMenu {...moreMenuProps} size="lg" />
                    </div>

                    {/* Thumb-less progress bar */}
                    <div className="mt-4 w-full">
                      <MinimalScrubBar
                        currentTime={currentTime}
                        duration={duration}
                        isPlaying={isPlaying}
                        onSeek={requestSeek}
                      />
                    </div>

                    {/* ONLY 3 large centered controls: Prev, Play/Pause (NO circle), Next */}
                    <div className="mt-5 w-full">
                      <PlayerTransport
                        variant="mobile"
                        isPlaying={isPlaying}
                        shuffle={shuffle}
                        repeat={repeat}
                        onTogglePlay={() => {
                          haptic(10);
                          togglePlayPause();
                        }}
                        onPrev={() => {
                          haptic(10);
                          skipPrev();
                        }}
                        onNext={() => {
                          haptic(10);
                          skipNext();
                        }}
                        onToggleShuffle={toggleShuffle}
                        onCycleRepeat={cycleRepeat}
                      />
                    </div>

                    {tvConnected && (
                      <div className="mt-3 flex justify-center">
                        <button
                          type="button"
                          onClick={handleAirplayClick}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/16 bg-white/14 px-3 py-1 text-[11.5px] font-semibold text-white backdrop-blur-md"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-[#fa243c]" />
                          <span>{tvRoomName} · Controlando</span>
                        </button>
                      </div>
                    )}

                    {sleepBadgeText && (
                      <div className="mt-3 flex justify-center">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/14 px-2.5 py-0.5 text-[11px] font-semibold text-white/85 tabular-nums">
                          <Moon className="h-3 w-3 text-[#ff7588]" strokeWidth={2.2} />
                          <span>{sleepBadgeText}</span>
                        </span>
                      </div>
                    )}

                    {/* 3 Secondary icons spread left / center / right */}
                    <div className="mt-5 flex w-full items-center justify-around px-2">
                      {renderCornerToggle(false, 'Ver letras', handleToggleLyrics, 'lyrics')}

                      <div ref={airplayWrapRef} className="relative">
                        <button
                          type="button"
                          onClick={handleAirplayClick}
                          aria-label="Salida de audio"
                          className={`relative flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-colors hover:text-white active:scale-92 ${
                            tvConnected ? 'text-white' : 'text-white/68'
                          }`}
                        >
                          <Airplay className="h-[19px] w-[19px]" strokeWidth={1.9} />
                          {tvConnected && (
                            <span
                              aria-hidden="true"
                              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#fa243c] ring-2 ring-black/40"
                            />
                          )}
                        </button>
                        {renderAirplayPopover('bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2')}
                      </div>

                      {renderCornerToggle(false, 'Ver cola de reproducción', handleToggleQueue, 'queue')}
                    </div>

                    {/* Bottom volume bar */}
                    <div className="mt-4 w-full">
                      <PlayerVolumeBar
                        volume={volume}
                        isMuted={isMuted}
                        onChange={setVolume}
                        onToggleMute={toggleMute}
                      />
                    </div>
                  </div>
                </motion.div>
              ) : (
                /* PANEL D — Mobile Immersive Lyrics / Queue with Compact Mini-Header */
                <motion.div
                  key="mobile-immersive"
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 18 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 32 }}
                  className="relative z-10 flex h-full w-full flex-col pt-7"
                >
                  {/* Compact fixed mini-header (tap to return OR drag down to dismiss) */}
                  <div
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
                      dragControls.start(e);
                    }}
                    className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-1 touch-none"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setTab('none')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setTab('none');
                        }
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus:outline-none"
                    >
                      <Artwork
                        src={currentTrack.cover}
                        alt={currentTrack.title}
                        rounded="rounded-[7px]"
                        loading="eager"
                        className="h-[46px] w-[46px] shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.28)]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-bold leading-snug tracking-[-0.015em] text-white">
                          {currentTrack.title}
                        </p>
                        <ArtistLinks
                          track={currentTrack}
                          className="text-[13px] font-medium leading-snug text-white/68"
                          linkClassName="hover:text-white"
                        />
                      </div>
                    </div>
                    <div data-no-drag="true">
                      <TrackMoreMenu {...moreMenuProps} size="sm" />
                    </div>
                  </div>

                  {/* Full-height Lyrics or Queue */}
                  <div className="min-h-0 flex-1 overflow-hidden">
                    {tab === 'lyrics' ? (
                      <AmllLyricsView
                        lyrics={lyrics}
                        loading={lyricsLoading}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        lyricsOffsetSec={lyricsOffsetSec}
                        alternatives={lyricsAlternatives}
                        sweepPending={lyricsSweepPending}
                        onSelectSource={(id) => void switchLyricsSource(id)}
                        compact
                        onSeek={requestSeek}
                        onBackgroundTap={handleMobileLyricsTap}
                        selectionMode={lyricShareMode}
                        selectedIndices={selectedLyricIndices}
                        onStartShareSelection={handleEnterShareMode}
                        onToggleSelectLine={toggleSelectedLyricIndex}
                        onCancelShareSelection={clearSelectedLyrics}
                        onCreateShareCard={handleCreateShareCard}
                      />
                    ) : (
                      renderQueuePanel(true)
                    )}
                  </div>

                  {/* Subtle bottom bar (no heavy Play/Pause/Volume unless tapped) */}
                  <div className="relative z-20 flex shrink-0 items-center justify-between px-7 pb-[max(20px,env(safe-area-inset-bottom))] pt-2">
                    <div ref={airplayWrapRef} className="relative">
                      <button
                        type="button"
                        onClick={handleAirplayClick}
                        aria-label="Salida de audio"
                        className={`relative flex h-[34px] w-[34px] items-center justify-center rounded-[8px] transition-colors hover:text-white ${
                          tvConnected ? 'text-white' : 'text-white/65'
                        }`}
                      >
                        <Airplay className="h-[18px] w-[18px]" strokeWidth={1.9} />
                        {tvConnected && (
                          <span
                            aria-hidden="true"
                            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#fa243c] ring-2 ring-black/40"
                          />
                        )}
                      </button>
                      {renderAirplayPopover('bottom-[calc(100%+10px)] left-0')}
                    </div>

                    <AnimatePresence>
                      {mobileControlsPeek && (
                        <motion.button
                          initial={{ opacity: 0, scale: 0.85 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.85 }}
                          transition={{ duration: 0.16 }}
                          type="button"
                          onClick={togglePlayPause}
                          aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                          className="flex h-10 w-10 items-center justify-center text-white"
                        >
                          {isPlaying ? (
                            <Pause className="h-7 w-7 fill-white" strokeWidth={1.3} />
                          ) : (
                            <Play className="ml-0.5 h-7 w-7 fill-white" strokeWidth={1.3} />
                          )}
                        </motion.button>
                      )}
                    </AnimatePresence>

                    <div className="flex items-center gap-2">
                      {renderCornerToggle(tab === 'lyrics', 'Mostrar u ocultar letras', handleToggleLyrics, 'lyrics')}
                      {renderCornerToggle(tab === 'queue', 'Mostrar u ocultar cola', handleToggleQueue, 'queue')}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
