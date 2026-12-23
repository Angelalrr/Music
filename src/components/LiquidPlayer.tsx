import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ListMusic,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { ShuffleIcon } from './ShuffleIcon';
import { useTvStore } from '../store/useTvStore';
import { formatDuration, formatRemaining } from '../utils/musicHelpers';
import { getInterpolatedPlaybackTime } from '../utils/playbackClock';
import { haptic } from '../utils/haptics';
import { useLyricsPip } from '../hooks/useLyricsPip';
import { AudioOutputPopover } from './AudioOutputPopover';
import { GlassCard } from './liquid-glass';
import { Artwork } from './Artwork';
import { QueuePanel } from './QueuePanel';
import { PlayerMoreMenu } from './PlayerMoreMenu';
import { resolveCollectionRoute } from '../utils/musicHelpers';

export function LiquidPlayer() {
  const currentTrack = useMusicStore((s) => s.currentTrack);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const currentTime = useMusicStore((s) => s.currentTime);
  const duration = useMusicStore((s) => s.duration);
  const shuffle = useMusicStore((s) => s.shuffle);
  const repeat = useMusicStore((s) => s.repeat);
  const volume = useMusicStore((s) => s.volume);
  const isMuted = useMusicStore((s) => s.isMuted);
  const favorites = useMusicStore((s) => s.favorites);
  const nowPlayingOpen = useMusicStore((s) => s.nowPlayingOpen);
  const videoMode = useMusicStore((s) => s.videoMode);
  const sleepTimerMode = useMusicStore((s) => s.sleepTimerMode);

  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const shuffleMode = useMusicStore((s) => s.shuffleMode);
  const cycleShuffleMode = useMusicStore((s) => s.cycleShuffleMode);
  const cycleRepeat = useMusicStore((s) => s.cycleRepeat);
  const requestSeek = useMusicStore((s) => s.requestSeek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const toggleMute = useMusicStore((s) => s.toggleMute);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);
  const setNowPlayingOpen = useMusicStore((s) => s.setNowPlayingOpen);
  const setNowPlayingTab = useMusicStore((s) => s.setNowPlayingTab);
  const setVideoMode = useMusicStore((s) => s.setVideoMode);
  const setSleepTimer = useMusicStore((s) => s.setSleepTimer);
  const openModal = useMusicStore((s) => s.openModal);
  const navigate = useMusicStore((s) => s.navigate);

  const pip = useLyricsPip();
  const tvStatus = useTvStore((s) => s.status);
  const tvRoomName = useTvStore((s) => s.roomName);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';

  // Desktop floating capsule state
  const [audioOpen, setAudioOpen] = useState(false);
  const [audioAnchor, setAudioAnchor] = useState<{ x: number; y: number } | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [scrubHover, setScrubHover] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [volOpen, setVolOpen] = useState(false);
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const scrubHotRef = useRef<HTMLDivElement | null>(null);
  const volWrapRef = useRef<HTMLDivElement | null>(null);
  const volTrackRef = useRef<HTMLDivElement | null>(null);
  const volDraggingRef = useRef(false);
  const volCloseTimerRef = useRef<number | null>(null);
  const dragTimeRef = useRef(0);

  // DOM refs painted at 60fps without React re-renders
  const desktopFillRef = useRef<HTMLDivElement | null>(null);
  const mobileFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const remRef = useRef<HTMLSpanElement | null>(null);

  const scrubActive = scrubHover || scrubbing;
  const effectiveVol = isMuted ? 0 : volume;
  const VolumeIcon = effectiveVol === 0 ? VolumeX : effectiveVol < 50 ? Volume1 : Volume2;

  // Close audio output popover on outside click
  useEffect(() => {
    if (!audioOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (capsuleRef.current?.contains(target) || target?.closest('[data-audio-output-popover]')) {
        return;
      }
      setAudioOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [audioOpen]);

  // Close the volume pill when clicking/tapping anywhere outside its zone
  useEffect(() => {
    if (!volOpen) return;
    const onDown = (e: PointerEvent) => {
      if (volWrapRef.current?.contains(e.target as Node)) return;
      setVolOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [volOpen]);

  // Cleanup volume hover timer
  useEffect(() => {
    return () => {
      if (volCloseTimerRef.current) window.clearTimeout(volCloseTimerRef.current);
    };
  }, []);

  // 60fps progress painting (desktop + mobile micro bar)
  useEffect(() => {
    if (!currentTrack || scrubbing) return;
    let rafId = 0;
    const paint = (t: number) => {
      const clamped = duration > 0 ? Math.max(0, Math.min(duration, t)) : 0;
      const ratio = duration > 0 ? (clamped / duration) * 100 : 0;
      const w = `${ratio.toFixed(2)}%`;
      if (desktopFillRef.current) desktopFillRef.current.style.width = w;
      if (mobileFillRef.current) mobileFillRef.current.style.width = w;
      if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(clamped);
      if (remRef.current) remRef.current.textContent = formatRemaining(clamped, duration);
    };
    paint(getInterpolatedPlaybackTime());
    if (!isPlaying || duration <= 0) return;
    const tick = () => {
      paint(getInterpolatedPlaybackTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [currentTrack, isPlaying, duration, currentTime, scrubbing]);

  if (!currentTrack || nowPlayingOpen) return null;

  const isFav = favorites.some((t) => t.videoId === currentTrack.videoId);
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  /* ── Progress scrubbing (hover blurs LCD content, bar grows to 7px) ── */
  const scrubTimeFromX = (clientX: number) => {
    const rect = scrubHotRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const paintScrubDom = (t: number) => {
    dragTimeRef.current = t;
    const clamped = duration > 0 ? Math.max(0, Math.min(duration, t)) : 0;
    const ratio = duration > 0 ? clamped / duration : 0;
    if (desktopFillRef.current) desktopFillRef.current.style.width = `${(ratio * 100).toFixed(2)}%`;
    if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(clamped);
    if (remRef.current) remRef.current.textContent = formatRemaining(clamped, duration);
  };

  const handleScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(true);
    paintScrubDom(scrubTimeFromX(e.clientX));
  };

  const handleScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    paintScrubDom(scrubTimeFromX(e.clientX));
  };

  const handleScrubUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    const target = scrubTimeFromX(e.clientX);
    setScrubbing(false);
    requestSeek(target);
  };

  /* ── Volume pill (hover / click speaker, auto-hides after 350ms) ── */
  const openVolume = () => {
    if (volCloseTimerRef.current) {
      window.clearTimeout(volCloseTimerRef.current);
      volCloseTimerRef.current = null;
    }
    setVolOpen(true);
  };

  const scheduleCloseVolume = () => {
    if (volCloseTimerRef.current) window.clearTimeout(volCloseTimerRef.current);
    volCloseTimerRef.current = window.setTimeout(() => {
      volCloseTimerRef.current = null;
      if (!volDraggingRef.current) setVolOpen(false);
    }, 350);
  };

  const volumeFromX = (clientX: number) => {
    const rect = volTrackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * 100);
  };

  const handleVolDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    volDraggingRef.current = true;
    setVolume(volumeFromX(e.clientX));
  };

  const handleVolMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!volDraggingRef.current) return;
    setVolume(volumeFromX(e.clientX));
  };

  const handleVolUp = () => {
    volDraggingRef.current = false;
  };

  const ctrlBtn =
    'flex h-8 w-8 items-center justify-center rounded-full text-[var(--pl-icon)] transition-colors hover:bg-[var(--pl-hover)] hover:text-[var(--pl-icon-hover)]';
  const stateCtrlBtn =
    'flex h-8 w-8 items-center justify-center rounded-full text-[var(--pl-icon)] transition-colors hover:text-[var(--pl-icon-hover)]';

  return (
    <>
      {/* ════════════════════════════════════════════════════════════════
          DESKTOP — Apple Music-style floating Liquid Glass capsule
         ════════════════════════════════════════════════════════════════ */}
      <div
        className={`pointer-events-none fixed bottom-4 left-[256px] right-0 z-[120] hidden px-6 md:block ${
          nowPlayingOpen ? 'md:hidden' : ''
        }`}
      >
        <div
          ref={capsuleRef}
          className="pointer-events-auto relative mx-auto h-[58px] w-full max-w-[760px]"
        >
          {tvConnected && (
            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const inside =
                  e.detail > 0 &&
                  e.clientX >= rect.left && e.clientX <= rect.right &&
                  e.clientY >= rect.top && e.clientY <= rect.bottom;
                setAudioAnchor(inside ? { x: e.clientX, y: e.clientY } : { x: rect.right, y: rect.top });
                setAudioOpen(true);
              }}
              className="pointer-events-auto absolute -top-9 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[#1f1f24]/82 px-3 py-1 text-[11.5px] font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.34)] backdrop-blur-xl transition-colors hover:bg-[#2a2a32]/90"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--am-accent)]" />
              <span>{tvRoomName} · Controlando</span>
            </button>
          )}

          <div className="am-player-capsule absolute inset-0 flex items-center overflow-hidden rounded-full">
            {/* 1. LEFT — transport controls */}
            <div className="flex h-full shrink-0 items-center gap-0.5 pl-[18px] pr-1">
              <button
                type="button"
                onClick={cycleShuffleMode}
                aria-label={
                  shuffleMode === 'off'
                    ? 'Aleatorio desactivado'
                    : shuffleMode === 'shuffle'
                      ? 'Aleatorio activado'
                      : 'Smart Shuffle activado'
                }
                aria-pressed={shuffleMode !== 'off'}
                className={`${stateCtrlBtn} ${
                  shuffleMode !== 'off'
                    ? 'text-[#64D2FF]'
                    : 'text-black/42 dark:text-white/48'
                }`}
              >
                <ShuffleIcon mode={shuffleMode} />
              </button>

              <button type="button" onClick={skipPrev} aria-label="Anterior" className={ctrlBtn}>
                <SkipBack className="h-[17px] w-[17px] fill-current" strokeWidth={1.4} />
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  togglePlayPause();
                }}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--pl-text)] transition-transform duration-150 hover:scale-105 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-[19px] w-[19px] fill-current" strokeWidth={1.5} />
                ) : (
                  <Play className="ml-0.5 h-[19px] w-[19px] fill-current" strokeWidth={1.5} />
                )}
              </button>

              <button type="button" onClick={skipNext} aria-label="Siguiente" className={ctrlBtn}>
                <SkipForward className="h-[17px] w-[17px] fill-current" strokeWidth={1.4} />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repetir: ${repeat}`}
                aria-pressed={repeat !== 'off'}
                className={`relative ${stateCtrlBtn} ${
                  repeat !== 'off'
                    ? 'text-[#64D2FF]'
                    : 'text-black/42 dark:text-white/48'
                }`}
              >
                {repeat !== 'off' && (
                  <span className="pointer-events-none absolute bottom-0.5 left-1/2 flex -translate-x-1/2 gap-[2px]">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="block h-[2.5px] w-[2.5px] rounded-full bg-[#64D2FF]" />
                    ))}
                  </span>
                )}
                {repeat === 'one' ? (
                  <Repeat1 className="h-[16px] w-[16px]" strokeWidth={2.1} />
                ) : (
                  <Repeat className="h-[15px] w-[15px]" strokeWidth={2} />
                )}
              </button>
            </div>

            {/* 2. CENTER — LCD track block + bottom progress */}
            <div className="relative h-full min-w-0 flex-1">
              <div
                className={`flex h-full items-center gap-2.5 pl-1 pr-1 transition-[filter,opacity] duration-200 ${
                  scrubActive ? 'pointer-events-none opacity-[0.76] blur-[4.5px] brightness-[0.84]' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setNowPlayingOpen(true)}
                  aria-label="Abrir Reproduciendo ahora"
                  className="group relative shrink-0 transition-transform duration-150 hover:scale-105"
                >
                  <Artwork
                    src={currentTrack.cover}
                    alt={currentTrack.title}
                    rounded="rounded-[6px]"
                    className="h-[38px] w-[38px] shadow-sm"
                  />
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[6px] bg-black/42 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    <Maximize2 className="h-[18px] w-[18px] text-white" strokeWidth={2.2} />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setNowPlayingOpen(true)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[13.5px] font-semibold leading-tight text-[var(--pl-text)]">
                    {currentTrack.title}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] leading-tight text-[var(--pl-text-2)]">
                    {currentTrack.artist}
                    {currentTrack.album ? ` — ${currentTrack.album}` : ''}
                  </p>
                </button>

                <PlayerMoreMenu
                  track={currentTrack}
                  isFav={isFav}
                  videoMode={videoMode}
                  buttonRef={moreBtnRef}
                  sleepTimerMode={sleepTimerMode}
                  shuffleMode={shuffleMode}
                  onCycleShuffle={cycleShuffleMode}
                  onOpenSettings={() => openModal({ type: 'settings' })}
                  onSetSleepTimer={setSleepTimer}
                  pipSupported={pip.supported}
                  pipOpen={pip.pipOpen}
                  onTogglePip={pip.togglePip}
                  onOpenLyrics={() => {
                    setNowPlayingTab('lyrics');
                    setNowPlayingOpen(true);
                  }}
                  onOpenAudioOutput={(anchor) => {
                    setAudioAnchor(anchor ?? null);
                    setAudioOpen(true);
                  }}
                  onToggleFavorite={() => toggleFavorite(currentTrack)}
                  onAddToPlaylist={() => openModal({ type: 'add-to-playlist', track: currentTrack })}
                  onToggleVideoMode={() => {
                    if (videoMode) {
                      setVideoMode(false);
                    } else {
                      setNowPlayingTab('none');
                      setVideoMode(true);
                      setNowPlayingOpen(true);
                    }
                  }}
                  onGoToAlbum={() => {
                    if (currentTrack.albumId) {
                      navigate(
                        resolveCollectionRoute(currentTrack.albumId, 'album', {
                          title: currentTrack.album,
                          artist: currentTrack.artist,
                        })
                      );
                    }
                  }}
                />
              </div>

              {/* Scrub overlay timestamps (elapsed / remaining) */}
              {scrubActive && (
                <div className="pointer-events-none absolute inset-x-3 bottom-[17px] flex items-center justify-between text-[11.5px] font-bold tabular-nums text-[var(--pl-time)]">
                  <span ref={elapsedRef}>{formatDuration(currentTime)}</span>
                  <span ref={remRef}>{formatRemaining(currentTime, duration)}</span>
                </div>
              )}

              {/* Progress bar + hover/drag hot zone */}
              <div
                ref={scrubHotRef}
                role="slider"
                tabIndex={0}
                aria-label="Progreso de reproducción"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration || 0)}
                aria-valuenow={Math.round(scrubbing ? dragTimeRef.current : currentTime)}
                onPointerEnter={() => setScrubHover(true)}
                onPointerLeave={() => {
                  if (!scrubbing) setScrubHover(false);
                }}
                onPointerDown={handleScrubDown}
                onPointerMove={handleScrubMove}
                onPointerUp={handleScrubUp}
                onPointerCancel={handleScrubUp}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') requestSeek(currentTime + 5);
                  if (e.key === 'ArrowLeft') requestSeek(currentTime - 5);
                }}
                className="absolute inset-x-3 bottom-0 z-10 flex h-[24px] cursor-pointer touch-none items-end pb-[5px]"
              >
                <div
                  className={`w-full overflow-hidden rounded-full transition-[height] duration-150 ${
                    scrubActive ? 'h-[7px]' : 'h-[3px]'
                  }`}
                  style={{ background: 'var(--pl-track)' }}
                >
                  <div
                    ref={desktopFillRef}
                    className="h-full rounded-full transition-colors duration-150"
                    style={{
                      width: `${pct}%`,
                      background: scrubActive ? 'var(--pl-fill-active)' : 'var(--pl-fill)',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 3. RIGHT — ONLY queue + volume icons */}
            <div className="flex h-full shrink-0 items-center gap-0.5 pl-1 pr-[14px]">
              <button
                type="button"
                onClick={() => setQueueOpen((v) => !v)}
                aria-label="Cola de reproducción"
                aria-pressed={queueOpen}
                className={`${ctrlBtn} ${queueOpen ? 'bg-[var(--pl-hover)] text-[var(--pl-icon-active)]' : ''}`}
              >
                <ListMusic className="h-[17px] w-[17px]" strokeWidth={1.9} />
              </button>

              <div
                ref={volWrapRef}
                className="relative flex h-full items-center"
                onPointerEnter={openVolume}
                onPointerLeave={scheduleCloseVolume}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (volOpen) {
                      haptic(8);
                      toggleMute();
                    } else {
                      openVolume();
                    }
                  }}
                  aria-label={isMuted ? 'Activar sonido' : 'Volumen'}
                  aria-expanded={volOpen}
                  className={ctrlBtn}
                >
                  <VolumeIcon className="h-[17px] w-[17px]" strokeWidth={1.9} />
                </button>

                <AnimatePresence>
                {volOpen && (
                  <motion.div
                    data-testid="volume-pill"
                    initial={{ opacity: 0, scale: 0.82, x: 10 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.86, x: 8, transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] } }}
                    transition={{ type: 'spring', stiffness: 480, damping: 34, mass: 0.78 }}
                    style={{ transformOrigin: '100% 50%', willChange: 'transform, opacity' }}
                    className="absolute right-0 top-1/2 z-20 flex h-12 w-44 items-center gap-2.5 rounded-full border border-white/[0.14] bg-[#242426]/92 pl-4 pr-2.5 shadow-[0_18px_44px_rgba(0,0,0,0.46)] backdrop-blur-[28px]"
                  >
                    <div
                      ref={volTrackRef}
                      role="slider"
                      tabIndex={0}
                      aria-label="Volumen"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(effectiveVol)}
                      onPointerDown={handleVolDown}
                      onPointerMove={handleVolMove}
                      onPointerUp={handleVolUp}
                      onPointerCancel={handleVolUp}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight') setVolume(Math.min(100, effectiveVol + 5));
                        if (e.key === 'ArrowLeft') setVolume(Math.max(0, effectiveVol - 5));
                      }}
                      className="relative flex h-7 flex-1 cursor-pointer touch-none items-center"
                    >
                      <div className="h-[7px] w-full overflow-hidden rounded-full bg-white/25">
                        <div
                          className="h-full rounded-full bg-white"
                          style={{ width: `${effectiveVol}%` }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(8);
                        toggleMute();
                      }}
                      aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
                    >
                      <VolumeIcon className="h-[17px] w-[17px]" strokeWidth={1.9} />
                    </button>
                  </motion.div>
                )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          <AudioOutputPopover
            open={audioOpen}
            onClose={() => setAudioOpen(false)}
            anchor={audioAnchor}
            anchorRef={moreBtnRef}
          />
        </div>
      </div>

      {/* Desktop floating "Siguiente" panel */}
      <QueuePanel open={queueOpen} onClose={() => setQueueOpen(false)} />

      {/* ════════════════════════════════════════════════════════════════
          MOBILE — rounded mini-player floating above the iOS Tab Bar
         ════════════════════════════════════════════════════════════════ */}
      <div
        className={`fixed inset-x-3 bottom-[calc(64px+env(safe-area-inset-bottom,0px)+8px)] z-40 md:hidden ${
          nowPlayingOpen ? 'hidden' : ''
        }`}
      >
        <GlassCard
          blur={14}
          tint={0.76}
          optics={{ borderAlpha: 0.14, dark: { borderAlpha: 0.16, tint: 0.68 } }}
          className="relative overflow-hidden rounded-[18px] border border-black/10 dark:border-white/[0.14]"
        >
          <div className="flex h-[56px] items-center gap-3 px-2.5">
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <Artwork
                src={currentTrack.cover}
                alt={currentTrack.title}
                rounded="rounded-[8px]"
                className="h-10 w-10 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold leading-tight text-[var(--am-text)]">
                  {currentTrack.title}
                </p>
                <p className="truncate text-[11.5px] leading-tight text-[var(--am-text-secondary)]">
                  {currentTrack.artist}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  togglePlayPause();
                }}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--am-text)]"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" strokeWidth={1.6} />
                ) : (
                  <Play className="ml-0.5 h-5 w-5 fill-current" strokeWidth={1.6} />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  skipNext();
                }}
                aria-label="Siguiente"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--am-text)]"
              >
                <SkipForward className="h-5 w-5 fill-current" strokeWidth={1.6} />
              </button>
            </div>
          </div>
          {/* Micro bottom progress bar */}
          <div className="h-[2px] w-full bg-black/10 dark:bg-white/10">
            <div
              ref={mobileFillRef}
              className="h-full bg-[var(--am-accent)]"
              style={{ width: `${pct}%` }}
            />
          </div>
        </GlassCard>
      </div>
    </>
  );
}
