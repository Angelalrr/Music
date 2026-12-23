import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, Reorder, useDragControls } from 'framer-motion';
import {
  ChevronDown,
  GripVertical,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Moon,
  PictureInPicture2,
  Smartphone,
  Sparkles,
  Tv,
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
import { getAnchorFromEvent, isPopoverOpen, type PopoverAnchor } from './ui/LiquidPopover';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { MotionArtwork } from './MotionArtwork';
import { ExplicitBadge } from './ExplicitBadge';
import { FluidMeshBackground } from './NowPlaying/FluidMeshBackground';
import { FullBleedMode } from './NowPlaying/FullBleedMode';
import { ImmersiveLyricsView } from './NowPlaying/ImmersiveLyricsView';
import { AmllLyricsView } from './NowPlaying/AmllLyricsView';
import {
  NP_SETTINGS_EVENT,
  readNpSettings,
  writeNpSettings,
  type ImmersiveTypeStyle,
  type NpMode,
  type NpSettings,
} from '../utils/npModes';
import {
  MarqueeTitle,
  MinimalScrubBar,
  PlayerTransport,
  PlayerVolumeBar,
  TrackMoreMenu,
} from './NowPlaying/PlayerControls';

type NpLayout = 'desktop' | 'tablet-land' | 'tablet-port' | 'phone-port' | 'phone-land';

function computeNpLayout(w: number, h: number): NpLayout {
  if (h < 500) return 'phone-land';
  if (w < 600) return 'phone-port';
  if (w < 1000) return 'tablet-port';
  if (w <= 1366) return 'tablet-land';
  return 'desktop';
}

function useNowPlayingLayout(): NpLayout {
  const [layout, setLayout] = useState<NpLayout>(() =>
    typeof window !== 'undefined' ? computeNpLayout(window.innerWidth, window.innerHeight) : 'desktop'
  );

  useEffect(() => {
    const update = () => {
      const next = computeNpLayout(window.innerWidth, window.innerHeight);
      setLayout((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return layout;
}

const GLASS_CIRCLE_CLASS =
  'flex shrink-0 items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.12] text-white backdrop-blur-[16px] transition-colors hover:bg-white/[0.2] active:scale-95';

const GLASS_PILL_STYLE: React.CSSProperties = {
  background: 'rgba(255, 255, 255, 0.12)',
  border: '1px solid rgba(255, 255, 255, 0.22)',
  backdropFilter: 'blur(20px)',
  WebkitBackdropFilter: 'blur(20px)',
};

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
      <button
        type="button"
        aria-label={`Arrastrar ${item.title} para reordenar`}
        data-testid={`queue-handle-${idx}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          haptic(8);
          rowDragControls.start(e);
        }}
        className="grid h-[44px] w-[36px] min-w-[36px] shrink-0 cursor-grab place-items-center rounded-[9px] text-white/45 transition-colors hover:bg-white/10 hover:text-white/85 active:cursor-grabbing max-md:text-white/65 touch-none select-none"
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
          <p className="truncate text-[12.5px] text-white/60">
            {item.artist}
            {item.isSmartRec ? ' · ✨ Smart Shuffle' : ''}
          </p>
        </div>
      </button>

      <span className="tabular-nums text-[11.5px] text-white/48">{item.durationText}</span>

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
  const shuffleMode = useMusicStore((s) => s.shuffleMode);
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
  const fadeEnabled = useMusicStore((s) => s.fadeEnabled);
  const modalOpen = useMusicStore((s) => Boolean(s.modal));
  const contextMenuOpen = useMusicStore((s) => Boolean(s.contextMenu));

  const setOpen = useMusicStore((s) => s.setNowPlayingOpen);
  const setTab = useMusicStore((s) => s.setNowPlayingTab);
  const setVideoMode = useMusicStore((s) => s.setVideoMode);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const cycleShuffleMode = useMusicStore((s) => s.cycleShuffleMode);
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
  const toggleFadeEnabled = useMusicStore((s) => s.toggleFadeEnabled);
  const openModal = useMusicStore((s) => s.openModal);
  const navigate = useMusicStore((s) => s.navigate);
  const playQueueAt = useMusicStore((s) => s.playQueueAt);
  const removeFromQueue = useMusicStore((s) => s.removeFromQueue);
  const reorderQueue = useMusicStore((s) => s.reorderQueue);
  const setLyricsOffsetSec = useMusicStore((s) => s.setLyricsOffsetSec);
  const switchLyricsSource = useMusicStore((s) => s.switchLyricsSource);
  const pollLyricsAlternatives = useMusicStore((s) => s.pollLyricsAlternatives);
  const showToast = useMusicStore((s) => s.showToast);

  const layout = useNowPlayingLayout();
  const dragControls = useDragControls();
  const pip = useLyricsPip();
  const tvStatus = useTvStore((s) => s.status);
  const sendTvCommand = useTvStore((s) => s.sendCommand);
  const tvRoomName = useTvStore((s) => s.roomName);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';
  const motionArtEnabled = useMotionArtworkStore((s) => s.enabled);
  const motionProviderOrder = useMotionArtworkStore((s) => s.providerOrder);
  const motionAspectOrder = useMotionArtworkStore((s) => s.aspectOrder);
  const tvVideoAspect = useMotionArtworkStore((s) => s.tvVideoAspect);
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
    [118, 82, 46],
    [146, 102, 52],
    [68, 44, 28],
    [98, 68, 40],
  ]);
  const [airplayOpen, setAirplayOpen] = useState(false);
  const [audioAnchor, setAudioAnchor] = useState<PopoverAnchor | null>(null);
  const [npIdle, setNpIdle] = useState(false);
  const [npSettings, setNpSettings] = useState<NpSettings>(() => readNpSettings());
  const [immersiveOpen, setImmersiveOpen] = useState(false);

  const updateNpSettings = (patch: Partial<NpSettings>) => {
    writeNpSettings(patch);
    setNpSettings((prev) => ({ ...prev, ...patch }));
    window.dispatchEvent(new CustomEvent(NP_SETTINGS_EVENT, { detail: patch }));
  };

  useEffect(() => {
    const onSettings = () => {
      const next = readNpSettings();
      setNpSettings(next);
      if (next.playerStyle === 'normal') setImmersiveOpen(false);
      setAirplayOpen(false);
    };
    window.addEventListener(NP_SETTINGS_EVENT, onSettings);
    return () => window.removeEventListener(NP_SETTINGS_EVENT, onSettings);
  }, []);

  useEffect(() => {
    if (!tvConnected) return;
    sendTvCommand({
      type: 'CMD_SYNC_PREFS',
      prefs: {
        playerStyle: npSettings.playerStyle,
        lyricsOpen: tab === 'lyrics',
        immersiveOpen,
        showQueue: tab === 'queue',
        showClock: npSettings.showClock,
        immersiveParticles: npSettings.wavesEnabled,
        motionArtEnabled,
        motionAspectOrder,
        motionProviderOrder,
        videoAspect: tvVideoAspect,
        lyricsSource: lyrics.mode,
        lyricsOffset: lyricsOffsetSec,
        shuffleMode,
        repeat,
        volume: isMuted ? 0 : volume,
        fade: fadeEnabled,
        sleepTimer: sleepTimerMode,
      },
    });
  }, [tvConnected, sendTvCommand, npSettings, tab, immersiveOpen, motionArtEnabled, motionAspectOrder, motionProviderOrder, tvVideoAspect, lyrics.mode, lyricsOffsetSec, shuffleMode, repeat, isMuted, volume, fadeEnabled, sleepTimerMode]);

  const [npBgMode, setNpBgMode] = useState<'fluid' | 'tinted'>(
    () =>
      (typeof window !== 'undefined' && (localStorage.getItem('am-np-bg') as 'fluid' | 'tinted')) ||
      'fluid'
  );
  const outputWrapRef = useRef<HTMLDivElement | null>(null);

  /* ── Idle immersion: auto-hide controls + cursor after inactivity ── */
  useEffect(() => {
    if (!open || !isPlaying || modalOpen || contextMenuOpen || airplayOpen) {
      setNpIdle(false);
      return;
    }
    let timer: number | null = null;
    let pointerDown = false;
    const delay = 3500;

    const focusedInInput = () => {
      const ae = document.activeElement as HTMLElement | null;
      if (!ae) return false;
      const tag = ae.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        ae.isContentEditable === true
      );
    };

    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const st = useMusicStore.getState();
        if (
          !st.isPlaying ||
          st.modal ||
          st.contextMenu ||
          isPopoverOpen() ||
          pointerDown ||
          focusedInInput()
        ) {
          if (useMusicStore.getState().isPlaying && !useMusicStore.getState().modal) schedule();
          return;
        }
        setNpIdle(true);
      }, delay);
    };

    const wake = () => {
      setNpIdle(false);
      schedule();
    };
    const onDown = () => {
      pointerDown = true;
      wake();
    };
    const onUp = () => {
      pointerDown = false;
      wake();
    };

    schedule();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('mousemove', wake, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('mousedown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('mouseup', onUp, { passive: true });
    window.addEventListener('touchstart', wake, { passive: true });
    window.addEventListener('touchmove', wake, { passive: true });
    window.addEventListener('keydown', wake, { passive: true });
    window.addEventListener('wheel', wake, { passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchstart', wake);
      window.removeEventListener('touchmove', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('wheel', wake);
    };
  }, [open, isPlaying, modalOpen, contextMenuOpen, airplayOpen, layout]);

  const isSideBySide = layout === 'desktop' || layout === 'tablet-land';
  const isPhonePort = layout === 'phone-port';
  const isPhoneLand = layout === 'phone-land';
  const isTabletPort = layout === 'tablet-port';
  // On desktop/tablet-land right panel is always shown (defaulting to 'lyrics' when tab === 'none')
  const rightPanelTab: 'lyrics' | 'queue' = tab === 'queue' ? 'queue' : 'lyrics';
  // On tablet-port always show lyrics/queue (defaulting to 'lyrics'). On phone-port show Layout 3 when tab !== 'none'.
  const showStackedLayout3 = (isTabletPort || isPhonePort || isPhoneLand) && tab !== 'none';
  const stackedTab: 'lyrics' | 'queue' = tab === 'queue' ? 'queue' : 'lyrics';

  useEffect(() => {
    const handler = (e: Event) => setNpBgMode((e as CustomEvent).detail as 'fluid' | 'tinted');
    window.addEventListener('am:np-bg', handler);
    return () => window.removeEventListener('am:np-bg', handler);
  }, []);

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

  useEffect(() => {
    if (!airplayOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        outputWrapRef.current?.contains(target) ||
        target?.closest('[data-audio-output-popover]')
      ) {
        return;
      }
      setAirplayOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [airplayOpen]);

  useEffect(() => {
    if (!(isPhonePort || isPhoneLand) || !open || !videoMode) return;
    try {
      window.history.pushState({ musicVideoMode: true }, '');
    } catch {
      // ignore
    }
    const onPop = () => {
      if (useMusicStore.getState().videoMode) {
        useMusicStore.getState().setVideoMode(false);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isPhonePort, isPhoneLand, open, videoMode]);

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

  const outputLabel = tvConnected && tvRoomName ? tvRoomName : 'Este dispositivo';
  const isFav = currentTrack ? favorites.some((t) => t.videoId === currentTrack.videoId) : false;

  const handleEnterShareMode = (initialIdx?: number) => {
    if (lyrics.mode === 'empty' || lyrics.lines.length === 0) {
      showToast({ message: 'No hay letra disponible para compartir' });
      return;
    }
    setImmersiveOpen(false);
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

  const closeLyricsView = () => {
    setImmersiveOpen(false);
    setTab('none');
  };

  const handleToggleDockTab = (target: 'lyrics' | 'queue') => {
    haptic(8);
    setAirplayOpen(false);
    setImmersiveOpen(false);
    if (target === 'lyrics') {
      if (tab === 'lyrics') {
        closeLyricsView();
        return;
      }
    } else if (tab === 'queue') {
      closeLyricsView();
      return;
    }
    if (isSideBySide) {
      setTab(target);
      return;
    }
    if (isPhonePort) {
      setTab(tab === target ? 'none' : target);
      return;
    }
    // tablet-port / phone-land
    setTab(target);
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

  const handleDismiss = () => {
    haptic(8);
    setAirplayOpen(false);
    setOpen(false);
  };

  const handleCloseDragEnd = (_: unknown, info: { offset: { y: number }; velocity: { y: number } }) => {
    if (info.offset.y > 95 || info.velocity.y > 460) {
      if (isPhonePort && tab !== 'none') {
        closeLyricsView();
      } else {
        setOpen(false);
      }
    }
  };

  const handleGoToAlbum = () => {
    if (!currentTrack?.albumId) return;
    setOpen(false);
    navigate(
      resolveCollectionRoute(currentTrack.albumId, 'album', {
        title: currentTrack.album,
        artist: currentTrack.artist,
      })
    );
  };

  const effectiveNpMode: NpMode = videoMode || npSettings.playerStyle === 'normal'
    ? 'normal'
    : immersiveOpen
      ? 'immersive'
      : 'fullbleed';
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
        onGoToAlbum: handleGoToAlbum,
        onGoToArtist: () => {
          if (currentTrack.artistId) {
            setOpen(false);
            navigate(resolveCollectionRoute(currentTrack.artistId, 'artist'));
          }
        },
        onToggleVideo: () => setVideoMode(!videoMode),
        shuffleMode,
        onCycleShuffle: cycleShuffleMode,
        fadeEnabled,
        onToggleFade: toggleFadeEnabled,
        onOpenSettings: () => openModal({ type: 'settings' }),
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

  // Center info slot under progress bar: REAL metadata ONLY (never fake SQ AAC 259!)
  const realCenterSlot =
    currentTrack && (sleepBadgeText || currentTrack.isSmartRec || videoMode || currentTrack.isExplicit) ? (
      <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-white/75">
        {currentTrack.isExplicit && <ExplicitBadge />}
        {videoMode && (
          <span className="rounded-full border border-white/16 bg-white/10 px-2 py-[1px]">Video</span>
        )}
        {currentTrack.isSmartRec && (
          <span className="inline-flex items-center gap-1 rounded-full border border-white/16 bg-white/10 px-2 py-[1px]">
            <Sparkles className="h-2.5 w-2.5" strokeWidth={2.2} />
            Smart Shuffle
          </span>
        )}
        {sleepBadgeText && (
          <span className="inline-flex items-center gap-1 rounded-full border border-white/16 bg-white/10 px-2 py-[1px] tabular-nums">
            <Moon className="h-2.5 w-2.5 text-[#ff7588]" strokeWidth={2.2} />
            {sleepBadgeText}
          </span>
        )}
      </div>
    ) : null;

  const renderActionButtons = (size: 'sm' | 'md' | 'lg') => {
    const dim = size === 'lg' ? 'h-[42px] w-[42px]' : size === 'sm' ? 'h-[36px] w-[36px]' : 'h-[38px] w-[38px]';
    return (
      <motion.div layout="position" layoutId="np-actions" transition={{ type: 'spring', stiffness: 320, damping: 30, mass: 0.85 }} className="np-peripheral-controls flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (!currentTrack) return;
            haptic(10);
            toggleFavorite(currentTrack);
          }}
          aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          aria-pressed={isFav}
          className={`${GLASS_CIRCLE_CLASS} ${dim}`}
        >
          <Heart
            className={`h-[17px] w-[17px] transition-colors ${
              isFav ? 'fill-white text-white' : 'text-white/92'
            }`}
            strokeWidth={1.9}
          />
        </button>
        {moreMenuProps && <TrackMoreMenu {...moreMenuProps} size={size} />}
      </motion.div>
    );
  };

  const renderCloseChevron = (small = false) => (
    <button
      type="button"
      onClick={handleDismiss}
      aria-label="Cerrar reproductor"
      style={{ zIndex: 'var(--z-np-controls)' }}
      className={`np-peripheral-controls ${GLASS_CIRCLE_CLASS} fixed ${
        small ? 'left-3 top-3 h-[34px] w-[34px]' : 'left-5 top-5 h-[38px] w-[38px]'
      }`}
    >
      <ChevronDown className={small ? 'h-[18px] w-[18px]' : 'h-[20px] w-[20px]'} strokeWidth={2} />
    </button>
  );

  const renderQueuePanel = (compact = false) => (
    <div
      data-no-np-dismiss="true"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      className={`flex h-full min-h-0 flex-col ${compact ? 'px-4 py-2' : 'py-[6vh] pr-2'}`}
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-2">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[18px] font-bold tracking-[-0.015em] text-white">Siguiente</h3>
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

  const renderBottomDock = (
    activeTab: 'lyrics' | 'queue' | 'none',
    heightClass = 'h-[58px]'
  ) => (
    <div className={`np-peripheral-controls flex ${heightClass} w-full items-center justify-between`}>
      <motion.div layout layoutId="np-dock-l" ref={outputWrapRef} style={GLASS_PILL_STYLE} className="relative flex h-full items-center rounded-full px-1">
      <button type="button" onClick={handleOutputClick} aria-label={`Salida de audio: ${outputLabel}`} className="flex h-[44px] w-[48px] shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10">
        {tvConnected ? <Tv className="h-[19px] w-[19px]" /> : <Smartphone className="h-[19px] w-[19px]" />}
      </button>
      <button type="button" onClick={() => pip.supported && pip.togglePip()} aria-label="Mini-player (PiP)" className={`flex h-[44px] w-[48px] shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10 ${pip.pipOpen ? 'bg-white/15' : ''}`}>
        <PictureInPicture2 className="h-[19px] w-[19px]" />
      </button>
      </motion.div>
      <motion.div layout layoutId="np-dock-r" style={GLASS_PILL_STYLE} className="relative flex h-full items-center rounded-full px-1">
      <button
        type="button"
        onClick={() => handleToggleDockTab('lyrics')}
        aria-label="Letras"
        aria-pressed={activeTab === 'lyrics'}
        className={`relative flex h-[44px] w-[56px] shrink-0 items-center justify-center rounded-full transition-[color,transform] duration-200 active:scale-95 ${
          activeTab === 'lyrics'
            ? 'text-[#1d1d1f]'
            : 'text-white/80 hover:bg-white/10 hover:text-white'
        }`}
      >
        {activeTab === 'lyrics' && <motion.span layoutId="np-dock-pill" className="absolute inset-0 rounded-full bg-white/[0.94] shadow-[0_4px_14px_rgba(0,0,0,0.22)]" />}
        <MessageSquareQuote className="relative z-10 h-[19px] w-[19px]" strokeWidth={activeTab === 'lyrics' ? 2.2 : 1.9} />
      </button>

      <button
        type="button"
        onClick={() => handleToggleDockTab('queue')}
        aria-label="Cola de reproducción"
        aria-pressed={activeTab === 'queue'}
        className={`relative flex h-[44px] w-[56px] shrink-0 items-center justify-center rounded-full transition-[color,transform] duration-200 active:scale-95 ${
          activeTab === 'queue'
            ? 'text-[#1d1d1f]'
            : 'text-white/80 hover:bg-white/10 hover:text-white'
        }`}
      >
        {activeTab === 'queue' && <motion.span layoutId="np-dock-pill" className="absolute inset-0 rounded-full bg-white/[0.94] shadow-[0_4px_14px_rgba(0,0,0,0.22)]" />}
        <ListMusic className="relative z-10 h-[19px] w-[19px]" strokeWidth={activeTab === 'queue' ? 2.2 : 1.9} />
      </button>
      </motion.div>
      <AudioOutputPopover
        open={airplayOpen}
        onClose={() => setAirplayOpen(false)}
        anchor={audioAnchor}
        anchorRef={outputWrapRef}
      />
    </div>
  );

  const renderArtworkBlock = (roundedClass: string, className: string, aspect: 'square' | 'vertical' = 'square') => {
    if (!currentTrack) return null;
    if (videoMode) {
      return (
        <div className={`flex flex-col gap-1.5 ${className}`}>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setVideoMode(false)}
              className="rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/24"
            >
              Volver a portada
            </button>
          </div>
          <div
            id="video-slot"
            data-testid="np-video-slot"
            className={`aspect-square w-full overflow-hidden ${roundedClass} bg-black/45 shadow-[0_20px_52px_rgba(0,0,0,0.38)] ring-1 ring-white/15`}
          />
        </div>
      );
    }
    return (
      <motion.div
        layout
        layoutId="np-cover"
        onPointerDown={handleArtPointerDown}
        onPointerMove={handleArtPointerMove}
        onPointerUp={handleArtPointerUp}
        onPointerCancel={handleArtPointerUp}
        className={`relative touch-pan-y select-none ${className}`}
      >
        <motion.div
          animate={{
            scale: 1,
            x: artSwipeX,
            rotate: artSwipeX !== 0 ? artSwipeX * 0.025 : 0,
          }}
          transition={
            artSwipeX !== 0
              ? { duration: 0 }
              : { type: 'spring', stiffness: 260, damping: 24 }
          }
          className="h-full w-full"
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
            aspect={aspect}
            isPlaying={isPlaying}
            active={open && !videoMode}
            roundedClass={roundedClass}
            className="h-full w-full shadow-[0_24px_60px_rgba(0,0,0,0.38)]"
          />
        </motion.div>
      </motion.div>
    );
  };

  const renderArtistAlbumLine = (textClass: string) => {
    if (!currentTrack) return null;
    return (
      <div className={`flex min-w-0 items-center truncate ${textClass}`}>
        <ArtistLinks
          track={currentTrack}
          className="truncate"
          linkClassName="hover:text-white"
        />
        {currentTrack.album ? (
          <>
            <span className="mx-1.5 shrink-0 opacity-60">—</span>
            {currentTrack.albumId ? (
              <button
                type="button"
                onClick={handleGoToAlbum}
                className="truncate transition-colors hover:text-white hover:underline"
              >
                {currentTrack.album}
              </button>
            ) : (
              <span className="truncate">{currentTrack.album}</span>
            )}
          </>
        ) : null}
      </div>
    );
  };

  const renderLyricsOrQueueContent = (
    activeTab: 'lyrics' | 'queue',
    compact = false,
    variant: 'default' | 'fullbleed' = 'default'
  ) => {
    if (activeTab === 'queue') return renderQueuePanel(compact);
    return (
      <AmllLyricsView
        lyrics={lyrics}
        loading={lyricsLoading}
        currentTime={currentTime}
        isPlaying={isPlaying}
        lyricsOffsetSec={lyricsOffsetSec}
        alternatives={lyricsAlternatives}
        sweepPending={lyricsSweepPending}
        onSelectSource={(id) => void switchLyricsSource(id)}
        compact={compact}
        variant={variant}
        onSeek={requestSeek}
        selectionMode={lyricShareMode}
        selectedIndices={selectedLyricIndices}
        onStartShareSelection={handleEnterShareMode}
        onToggleSelectLine={toggleSelectedLyricIndex}
        onCancelShareSelection={clearSelectedLyrics}
        onCreateShareCard={handleCreateShareCard}
      />
    );
  };

  return (
    <AnimatePresence>
      {open && currentTrack && moreMenuProps && (
        <motion.div
          key="now-playing-root"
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
          data-np-layout={layout}
          style={{ zIndex: 'var(--z-np)' }}
          className={`am-np-root fixed inset-0 h-[100dvh] w-screen overflow-hidden bg-[#071310] text-white ${npIdle ? 'np-idle' : ''}`}
        >
          {/* Background: fluid canvas OR soft tinted gradient (Normal mode only) */}
          {effectiveNpMode === 'normal' &&
            (npBgMode === 'fluid' ? (
              <FluidMeshBackground
                palette={palette}
                isPlaying={isPlaying}
                luminance={getPaletteLuminance(palette)}
              />
            ) : (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `radial-gradient(120% 90% at 50% 30%, rgba(${(palette[0] ?? [118, 82, 46]).join(',')},0.65), rgba(${(palette[2] ?? [68, 44, 28]).join(',')},0.35) 55%, #071310 100%)`,
                }}
              />
            ))}

          {/* Subtle readability vignette (Normal mode only) */}
          {effectiveNpMode === 'normal' && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/28"
            />
          )}

          {/* Mode transitions keep the direct audio element mounted while views crossfade. */}
          <LayoutGroup id="now-playing-shared">
          <AnimatePresence initial={false}>
          {/* ════════════════════════════════════════════════════════════════
              Exhale Full-Bleed — Captures 1 & 2 (State A full cover / State B split)
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'fullbleed' && moreMenuProps && (
            <motion.div key="fullbleed-mode" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }} className="absolute inset-0">
            <FullBleedMode
              palette={palette}
              showClock={npSettings.showClock}
              clockFormat={npSettings.clockFormat}
              moreMenuProps={moreMenuProps}
              renderLyricsContent={(compact) => renderLyricsOrQueueContent('lyrics', compact, 'fullbleed')}
              renderQueueContent={(compact) => renderLyricsOrQueueContent('queue', compact)}
              renderArtistAlbumLine={renderArtistAlbumLine}
              onDismiss={handleDismiss}
              onToggleImmersive={() => { setTab('lyrics'); setImmersiveOpen(true); }}
              onSelectLyrics={() => {
                if (tab === 'lyrics') {
                  closeLyricsView();
                } else {
                  setTab('lyrics');
                  setImmersiveOpen(false);
                }
              }}
              onCloseLyrics={closeLyricsView}
            />
            </motion.div>
          )}

          {/* ════════════════════════════════════════════════════════════════
              Exhale Immersive — hollow clock + flying words + edge beams + particles
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'immersive' && (
            <motion.div key="immersive-mode" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }} className="absolute inset-0">
            <ImmersiveLyricsView
              palette={palette}
              showClock={npSettings.showClock}
              wavesEnabled={npSettings.wavesEnabled}
              typeStyle={npSettings.typeStyle}
              clockFormat={npSettings.clockFormat}
              renderQueueContent={(compact) => renderLyricsOrQueueContent('queue', compact)}
              onDismiss={handleDismiss}
              onExitToNormal={closeLyricsView}
              onToggleClock={() => updateNpSettings({ showClock: !npSettings.showClock })}
              onToggleWaves={() => updateNpSettings({ wavesEnabled: !npSettings.wavesEnabled })}
              onChangeTypeStyle={(style: ImmersiveTypeStyle) => updateNpSettings({ typeStyle: style })}
            />
            </motion.div>
          )}
          {/* ════════════════════════════════════════════════════════════════
              NORMAL — LAYOUTS 1 & 2 — Desktop Wide (>1366px) & Tablet Landscape (1000-1366px)
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'normal' && (
          <motion.div key="normal-mode" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }} className="absolute inset-0">
          {isTabletPort && tab === 'none' && (
            <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }} className="relative z-10 mx-auto flex h-full w-full max-w-[720px] flex-col justify-center px-10 py-8">
              {renderCloseChevron(false)}
              <div className="mx-auto w-full max-w-[min(520px,62dvh)]">
                {renderArtworkBlock('rounded-[16px]', 'aspect-square w-full')}
                <motion.div layout="position" layoutId="np-meta" transition={{ type: 'spring', stiffness: 320, damping: 30, mass: 0.85 }} className="mt-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <MarqueeTitle text={currentTrack.title} className="text-[22px] font-bold text-white" />
                    {renderArtistAlbumLine('text-[15px] font-medium text-white/75')}
                  </div>
                  {renderActionButtons('md')}
                </motion.div>
                <motion.div layout layoutId="np-progress" className="np-controls mt-3"><MinimalScrubBar currentTime={currentTime} duration={duration} isPlaying={isPlaying} onSeek={requestSeek} centerSlot={realCenterSlot} /></motion.div>
                <motion.div layout layoutId="np-transport" className="mt-2"><PlayerTransport variant="desktop" touch isPlaying={isPlaying} shuffle={shuffle} shuffleMode={shuffleMode} repeat={repeat} onTogglePlay={togglePlayPause} onPrev={skipPrev} onNext={skipNext} onToggleShuffle={cycleShuffleMode} onCycleRepeat={cycleRepeat} /></motion.div>
                <motion.div layout layoutId="np-volume" className="np-controls mt-2"><PlayerVolumeBar volume={volume} isMuted={isMuted} onChange={setVolume} onToggleMute={toggleMute} /></motion.div>
                <div className="np-controls mt-3">{renderBottomDock('none', 'h-[54px]')}</div>
              </div>
            </motion.div>
          )}
          {effectiveNpMode === 'normal' && isSideBySide && (
            <>
              {renderCloseChevron(false)}

              <motion.div
                layout
                transition={{ type: 'spring', stiffness: 250, damping: 28 }}
                className={`relative z-10 mx-auto grid h-full w-full items-center transition-[grid-template-columns,gap] duration-300 ${
                  tab === 'none'
                    ? 'max-w-[1340px] grid-cols-1 px-[56px] py-[36px]'
                    : layout === 'desktop'
                      ? 'max-w-[1340px] grid-cols-[minmax(320px,42%)_1fr] gap-[clamp(48px,6vw,96px)] px-[56px] py-[36px]'
                      : 'max-w-[1280px] grid-cols-[minmax(280px,42%)_1fr] gap-[clamp(28px,4vw,56px)] px-[40px] py-[24px]'
                }`}
              >
                {/* Left Column */}
                <div
                  className={`mx-auto flex w-full flex-col justify-center ${
                    `${tab === 'none' ? 'max-w-[min(520px,64vh)]' : layout === 'desktop' ? 'max-w-[440px]' : 'max-w-[min(360px,46vh)]'} ${tab === 'none' ? 'col-start-1 justify-self-center' : ''}`
                  }`}
                >
                  {renderArtworkBlock('rounded-[14px]', 'aspect-square w-full')}

                  {/* Metadata + ♡ + ••• */}
                  <div
                    className={`flex w-full items-center justify-between gap-3 ${
                      layout === 'desktop' ? 'mt-5' : 'mt-3.5'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <h2
                        className={`truncate font-bold leading-snug tracking-[-0.02em] text-white ${
                          layout === 'desktop' ? 'text-[22px]' : 'text-[19px]'
                        }`}
                      >
                        {currentTrack.title}
                      </h2>
                      {renderArtistAlbumLine(
                        layout === 'desktop'
                          ? 'text-[14px] font-medium text-white/[0.72]'
                          : 'text-[13px] font-medium text-white/[0.72]'
                      )}
                    </div>
                    {renderActionButtons('md')}
                  </div>

                  {/* Hairline Scrub Bar */}
                  <div className={`np-controls ${layout === 'desktop' ? 'mt-4 w-full' : 'mt-3 w-full'}`}>
                    <MinimalScrubBar
                      currentTime={currentTime}
                      duration={duration}
                      isPlaying={isPlaying}
                      onSeek={requestSeek}
                      centerSlot={realCenterSlot}
                    />
                  </div>

                  {/* 5 Thin Transport Controls (Repeat · Prev · Pause · Next · Shuffle) */}
                  <div className={`np-controls ${layout === 'desktop' ? 'mt-3 w-full' : 'mt-2 w-full'}`}>
                    <PlayerTransport
                      variant="desktop"
                      isPlaying={isPlaying}
                      shuffle={shuffle}
                      shuffleMode={shuffleMode}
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
                      onToggleShuffle={cycleShuffleMode}
                      onCycleRepeat={cycleRepeat}
                    />
                  </div>

                  {/* Bottom Row: volume */}
                  <div
                    className={`np-controls flex w-full items-center gap-3 ${
                      layout === 'desktop' ? 'mt-4' : 'mt-3'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <PlayerVolumeBar
                        volume={volume}
                        isMuted={isMuted}
                        onChange={setVolume}
                        onToggleMute={toggleMute}
                      />
                    </div>
                  </div>
                </div>

                {/* Right Column: Lyrics or Up next */}
                <AnimatePresence initial={false}>
                {tab !== 'none' && <motion.div key="normal-lyrics-panel" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }} className="h-full min-h-0 w-full overflow-hidden pb-14 pt-4">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={rightPanelTab}
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0, transition: { duration: 0.18, ease: 'easeOut' } }}
                      exit={{ opacity: 0, transition: { duration: 0.1, ease: 'easeIn' } }}
                      className="h-full min-h-0 w-full"
                    >
                      {renderLyricsOrQueueContent(rightPanelTab, false)}
                    </motion.div>
                  </AnimatePresence>
                </motion.div>}
                </AnimatePresence>
              </motion.div>

              <div ref={outputWrapRef} style={{ zIndex: 'var(--z-np-controls)', ...GLASS_PILL_STYLE }} className="np-peripheral-controls fixed bottom-6 left-7 flex h-[46px] items-center rounded-full px-1">
                <button type="button" onClick={handleOutputClick} aria-label={`Salida de audio: ${outputLabel}`} className="flex h-10 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10">
                  {tvConnected ? <Tv className="h-[18px] w-[18px]" /> : <Smartphone className="h-[18px] w-[18px]" />}
                </button>
                <button type="button" onClick={() => pip.supported && pip.togglePip()} aria-label="Mini-player (PiP)" className={`flex h-10 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10 ${pip.pipOpen ? 'bg-white/15' : ''}`}>
                  <PictureInPicture2 className="h-[18px] w-[18px]" />
                </button>
                <AudioOutputPopover open={airplayOpen} onClose={() => setAirplayOpen(false)} anchor={audioAnchor} anchorRef={outputWrapRef} />
              </div>

              {/* Bottom-Right Fixed Segmented Pill: Letras | Siguiente */}
              <div
                style={{ zIndex: 'var(--z-np-controls)' }}
                className="np-peripheral-controls fixed bottom-6 right-7 flex items-center gap-2"
              >
                <div
                  role="tablist"
                  aria-label="Vista lateral"
                  style={GLASS_PILL_STYLE}
                  className="flex items-center rounded-full p-1 shadow-[0_12px_32px_rgba(0,0,0,0.28)]"
                >
                  {(
                    [
                      { id: 'lyrics', label: 'Letras' },
                      { id: 'queue', label: 'Cola' },
                    ] as const
                  ).map((opt) => {
                    const active = tab !== 'none' && rightPanelTab === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => handleToggleDockTab(opt.id)}
                        className={`flex h-[38px] w-[44px] items-center justify-center rounded-full transition-[background-color,color] duration-200 ${
                          active
                            ? 'bg-white/[0.95] font-semibold text-[#1d1d1f] shadow-[0_2px_10px_rgba(0,0,0,0.18)]'
                            : 'font-medium text-white/90 hover:text-white'
                        }`}
                        aria-label={opt.label}
                        title={opt.label}
                      >
                        {opt.id === 'lyrics' ? <MessageSquareQuote className="h-[18px] w-[18px]" /> : <ListMusic className="h-[18px] w-[18px]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              LAYOUT 3 — Tablet Portrait (600-999px) & Phone Portrait with Lyrics/Queue
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'normal' && showStackedLayout3 && (
            <>
              {isPhonePort ? (
                <button
                  type="button"
                  onClick={closeLyricsView}
                  onPointerDown={(e) => dragControls.start(e)}
                  aria-label="Volver a portada"
                  style={{ zIndex: 'var(--z-np-controls)' }}
                  className="np-peripheral-controls absolute left-1/2 top-0 flex h-8 w-28 -translate-x-1/2 cursor-grab items-center justify-center active:cursor-grabbing touch-none"
                >
                  <span className="block h-[4.5px] w-[38px] rounded-full bg-white/[0.36]" />
                </button>
              ) : (
                renderCloseChevron(false)
              )}

              <div className="relative z-10 flex h-full w-full flex-col">
                {/* Compact Header: 52×52 mini cover + Title/Artist + ♡/••• */}
                <div
                  className={`flex shrink-0 items-center justify-between gap-3 ${
                    isPhonePort ? 'px-5 pb-2 pt-9' : 'px-8 pb-3 pl-[72px] pt-5'
                  }`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isPhonePort) closeLyricsView();
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && isPhonePort) {
                        e.preventDefault();
                        closeLyricsView();
                      }
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 text-left"
                  >
                    <Artwork
                      src={currentTrack.cover}
                      alt={currentTrack.title}
                      rounded="rounded-[8px]"
                      loading="eager"
                      className="h-[52px] w-[52px] shrink-0 shadow-[0_10px_24px_rgba(0,0,0,0.32)]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px] font-bold leading-snug tracking-[-0.015em] text-white">
                        {currentTrack.title}
                      </p>
                      <ArtistLinks
                        track={currentTrack}
                        className="text-[13.5px] font-medium text-white/[0.7]"
                        linkClassName="hover:text-white"
                      />
                    </div>
                  </div>
                  {renderActionButtons('sm')}
                </div>

                {/* Center: Full-width Lyrics or Queue */}
                <div className="min-h-0 flex-1 overflow-hidden px-4">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div key={stackedTab} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.24, ease: [0.32, 0.72, 0, 1] }} className="h-full min-h-0">
                      {renderLyricsOrQueueContent(stackedTab, isPhonePort)}
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Bottom Controls Centered (max-w-560px) */}
                <div
                  className={`mx-auto w-full max-w-[560px] shrink-0 px-6 ${
                    isPhonePort ? 'pb-[max(18px,env(safe-area-inset-bottom))] pt-2' : 'pb-7 pt-3'
                  }`}
                >
                  <div className="np-controls">
                    <MinimalScrubBar
                      currentTime={currentTime}
                      duration={duration}
                      isPlaying={isPlaying}
                      onSeek={requestSeek}
                      centerSlot={realCenterSlot}
                    />
                  </div>

                  <div className="np-controls mt-2.5">
                    <PlayerTransport
                      variant="desktop"
                      touch={isPhonePort}
                      isPlaying={isPlaying}
                      shuffle={shuffle}
                      shuffleMode={shuffleMode}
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
                      onToggleShuffle={cycleShuffleMode}
                      onCycleRepeat={cycleRepeat}
                    />
                  </div>

                  <div className="np-controls mt-3">
                    <PlayerVolumeBar
                      volume={volume}
                      isMuted={isMuted}
                      onChange={setVolume}
                      onToggleMute={toggleMute}
                    />
                  </div>

                  <div className="np-controls mt-3.5">{renderBottomDock(stackedTab, 'h-[56px]')}</div>
                </div>
              </div>
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              LAYOUT 4 — Phone Portrait (<600px, height >= 500px, Artwork view)
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'normal' && isPhonePort && tab === 'none' && (
            <>
              {/* Centered horizontal grabber (NO ⌄ button) */}
              <button
                type="button"
                onClick={handleDismiss}
                onPointerDown={(e) => dragControls.start(e)}
                aria-label="Minimizar reproductor"
                style={{ zIndex: 'var(--z-np-controls)' }}
                className="np-peripheral-controls absolute left-1/2 top-0 flex h-9 w-28 -translate-x-1/2 cursor-grab items-center justify-center active:cursor-grabbing touch-none"
              >
                <span className="block h-[4.5px] w-[38px] rounded-full bg-white/[0.36]" />
              </button>

              <div className="relative z-10 flex h-full w-full flex-col justify-between px-6 pb-[max(20px,env(safe-area-inset-bottom))] pt-10">
                {/* Large Centered Square Artwork */}
                <div className="flex min-h-0 flex-1 items-center justify-center py-2">
                  {renderArtworkBlock(
                    'rounded-[16px]',
                    'aspect-square w-full max-w-[min(400px,46dvh)]'
                  )}
                </div>

                {/* Metadata + Controls + Dock */}
                <div className="w-full shrink-0 pt-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <MarqueeTitle
                        text={currentTrack.title}
                        className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-white"
                      />
                      <ArtistLinks
                        track={currentTrack}
                        className="mt-0.5 text-[16px] font-medium text-white/[0.72]"
                        linkClassName="hover:text-white"
                      />
                    </div>
                    {renderActionButtons('lg')}
                  </div>

                  <div className="np-controls mt-4">
                    <MinimalScrubBar
                      currentTime={currentTime}
                      duration={duration}
                      isPlaying={isPlaying}
                      onSeek={requestSeek}
                      centerSlot={realCenterSlot}
                    />
                  </div>

                  <div className="mt-3">
                    <PlayerTransport
                      variant="desktop"
                      touch
                      isPlaying={isPlaying}
                      shuffle={shuffle}
                      shuffleMode={shuffleMode}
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
                      onToggleShuffle={cycleShuffleMode}
                      onCycleRepeat={cycleRepeat}
                    />
                  </div>

                  <div className="np-controls mt-3.5">
                    <PlayerVolumeBar
                      volume={volume}
                      isMuted={isMuted}
                      onChange={setVolume}
                      onToggleMute={toggleMute}
                    />
                  </div>

                  <div className="np-controls mt-4">{renderBottomDock('none', 'h-[58px]')}</div>
                </div>
              </div>
            </>
          )}

          {/* ════════════════════════════════════════════════════════════════
              LAYOUT 5 — Phone Landscape (height < 500px, ZERO scroll)
             ════════════════════════════════════════════════════════════════ */}
          {effectiveNpMode === 'normal' && isPhoneLand && tab === 'none' && (
            <>
              {renderCloseChevron(true)}

              <div className="relative z-10 grid h-[100dvh] w-full grid-cols-[auto_1fr] items-center gap-6 overflow-hidden px-5 py-3.5">
                {/* Left: Square Artwork fitted to viewport height */}
                <div className="flex h-full items-center justify-center">
                  {renderArtworkBlock(
                    'rounded-[14px]',
                    'h-[calc(100dvh-28px)] w-auto aspect-square'
                  )}
                </div>

                {/* Right: Compact vertically centered controls (ONLY 3 transport buttons) */}
                <div className="flex h-full min-w-0 flex-col justify-center gap-2 pr-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-[19px] font-bold leading-snug tracking-[-0.02em] text-white">
                        {currentTrack.title}
                      </h2>
                      <ArtistLinks
                        track={currentTrack}
                        className="text-[13.5px] font-medium text-white/[0.72]"
                        linkClassName="hover:text-white"
                      />
                    </div>
                    {renderActionButtons('sm')}
                  </div>

                  <div className="np-controls">
                    <MinimalScrubBar
                      currentTime={currentTime}
                      duration={duration}
                      isPlaying={isPlaying}
                      onSeek={requestSeek}
                      centerSlot={realCenterSlot}
                    />
                  </div>

                  <div className="np-controls">
                  <PlayerTransport
                    variant="mobile"
                    isPlaying={isPlaying}
                    shuffle={shuffle}
                    shuffleMode={shuffleMode}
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
                    onToggleShuffle={cycleShuffleMode}
                    onCycleRepeat={cycleRepeat}
                  />
                  </div>

                  <div className="np-controls">
                    <PlayerVolumeBar
                      volume={volume}
                      isMuted={isMuted}
                      onChange={setVolume}
                      onToggleMute={toggleMute}
                    />
                  </div>

                  <div className="np-controls pt-1">{renderBottomDock(tab === 'none' ? 'none' : tab, 'h-[50px]')}</div>
                </div>
              </div>
            </>
          )}
          </motion.div>
          )}
          </AnimatePresence>
          </LayoutGroup>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
