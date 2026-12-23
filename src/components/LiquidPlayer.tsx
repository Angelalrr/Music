import { useEffect, useRef, useState } from 'react';
import {
  Airplay,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Moon,
  Pause,
  PictureInPicture2,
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
import { useTvStore } from '../store/useTvStore';
import { formatDuration, formatRemaining, formatSleepCountdown } from '../utils/musicHelpers';
import { getInterpolatedPlaybackTime } from '../utils/playbackClock';
import { haptic } from '../utils/haptics';
import { useLyricsPip } from '../hooks/useLyricsPip';
import { AudioOutputPopover } from './AudioOutputPopover';
import { GlassCard } from './liquid-glass';
import { Artwork } from './Artwork';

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
  const nowPlayingTab = useMusicStore((s) => s.nowPlayingTab);
  const sleepTimerMode = useMusicStore((s) => s.sleepTimerMode);
  const sleepTimerEndsAt = useMusicStore((s) => s.sleepTimerEndsAt);

  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const skipNext = useMusicStore((s) => s.skipNext);
  const skipPrev = useMusicStore((s) => s.skipPrev);
  const toggleShuffle = useMusicStore((s) => s.toggleShuffle);
  const cycleRepeat = useMusicStore((s) => s.cycleRepeat);
  const requestSeek = useMusicStore((s) => s.requestSeek);
  const setVolume = useMusicStore((s) => s.setVolume);
  const toggleMute = useMusicStore((s) => s.toggleMute);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);
  const setNowPlayingOpen = useMusicStore((s) => s.setNowPlayingOpen);
  const setNowPlayingTab = useMusicStore((s) => s.setNowPlayingTab);

  const pip = useLyricsPip();
  const tvStatus = useTvStore((s) => s.status);
  const tvRoomName = useTvStore((s) => s.roomName);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';
  const [audioOpen, setAudioOpen] = useState(false);
  const audioWrapRef = useRef<HTMLDivElement | null>(null);
  const [sleepNow, setSleepNow] = useState(() => Date.now());
  const barRef = useRef<HTMLDivElement | null>(null);
  const desktopFillRef = useRef<HTMLDivElement | null>(null);
  const mobileFillRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const remRef = useRef<HTMLSpanElement | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);

  useEffect(() => {
    if (!audioOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (audioWrapRef.current?.contains(target) || target?.closest('[data-audio-output-popover]')) {
        return;
      }
      setAudioOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [audioOpen]);

  useEffect(() => {
    if (sleepTimerMode === 'off' || sleepTimerMode === 'end-of-track' || !sleepTimerEndsAt) return;
    setSleepNow(Date.now());
    const id = window.setInterval(() => setSleepNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, sleepTimerEndsAt]);

  useEffect(() => {
    if (!currentTrack) return;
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
  }, [currentTrack, isPlaying, duration, currentTime]);

  if (!currentTrack || nowPlayingOpen) return null;

  const isFav = favorites.some((t) => t.videoId === currentTrack.videoId);
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const effVol = isMuted ? 0 : volume;

  const handleBarMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverPct(ratio * 100);
    setHoverSec(ratio * duration);
  };

  const handleBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    requestSeek(ratio * duration);
  };

  const VolumeIcon = effVol === 0 ? VolumeX : effVol < 50 ? Volume1 : Volume2;

  const sleepBadgeText =
    sleepTimerMode === 'off'
      ? ''
      : sleepTimerMode === 'end-of-track'
        ? 'Fin'
        : sleepTimerEndsAt
          ? formatSleepCountdown(sleepTimerEndsAt - sleepNow)
          : '';

  return (
    <>
      {/* Desktop centered Liquid Glass capsule (hidden behind fullscreen Now Playing overlay) */}
      <div
        className={`pointer-events-none fixed left-0 right-0 bottom-5 z-40 flex-col items-center gap-2 px-6 md:left-[256px] ${
          nowPlayingOpen ? 'hidden' : 'hidden md:flex'
        }`}
      >
        {tvConnected && (
          <button
            type="button"
            onClick={() => setAudioOpen(true)}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#1f1f24]/82 px-3 py-1 text-[11.5px] font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.34)] backdrop-blur-xl transition-colors hover:bg-[#2a2a32]/90"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#fa243c]" />
            <span>{tvRoomName} · Controlando</span>
          </button>
        )}
        <GlassCard
          blur={14}
          tint={0.74}
          optics={{ borderAlpha: 0.14, dark: { borderAlpha: 0.16, tint: 0.68 } }}
          className="pointer-events-auto flex h-[70px] w-full max-w-[980px] items-center justify-between gap-4 rounded-[22px] border border-black/10 px-4 dark:border-white/[0.14]"
        >
          {/* Left: Transport controls */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label={shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                shuffle
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
              }`}
            >
              <Shuffle className="h-[15px] w-[15px]" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={skipPrev}
              aria-label="Anterior"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
            >
              <SkipBack className="h-[18px] w-[18px] fill-current" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--am-text)] transition-transform duration-150 hover:scale-105 hover:bg-[var(--am-surface-hover)] active:scale-95"
            >
              {isPlaying ? (
                <Pause className="h-[22px] w-[22px] fill-current" strokeWidth={1.6} />
              ) : (
                <Play className="ml-0.5 h-[22px] w-[22px] fill-current" strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={skipNext}
              aria-label="Siguiente"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
            >
              <SkipForward className="h-[18px] w-[18px] fill-current" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label={`Repetir: ${repeat}`}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                repeat !== 'off'
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
              }`}
            >
              {repeat === 'one' ? (
                <Repeat1 className="h-[16px] w-[16px]" strokeWidth={2.1} />
              ) : (
                <Repeat className="h-[15px] w-[15px]" strokeWidth={2} />
              )}
            </button>
          </div>

          {/* Center: LCD Display */}
          <div className="flex h-[52px] min-w-0 flex-1 items-center gap-3 rounded-[13px] border border-[var(--am-border)] bg-[var(--am-lcd)] px-2.5">
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              aria-label="Abrir Reproduciendo ahora"
              className="shrink-0 transition-transform duration-150 hover:scale-105"
            >
              <Artwork
                src={currentTrack.cover}
                alt={currentTrack.title}
                rounded="rounded-[8px]"
                className="h-[38px] w-[38px] shadow-sm"
              />
            </button>

            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <button
                type="button"
                onClick={() => setNowPlayingOpen(true)}
                className="min-w-0 text-center"
              >
                <p className="truncate text-[12.5px] font-semibold leading-tight text-[var(--am-text)]">
                  {currentTrack.title}
                </p>
                <p className="truncate text-[11px] leading-tight text-[var(--am-text-secondary)]">
                  {currentTrack.artist}
                </p>
              </button>

              {/* Progress scrubber with hover timestamp */}
              <div className="mt-1 flex items-center gap-2">
                <span ref={elapsedRef} className="w-8 text-right tabular-nums text-[10px] text-[var(--am-text-tertiary)]">
                  {formatDuration(currentTime)}
                </span>
                <div
                  ref={barRef}
                  role="slider"
                  tabIndex={0}
                  aria-label="Progreso de reproducción"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration || 0)}
                  aria-valuenow={Math.round(currentTime)}
                  onMouseMove={handleBarMove}
                  onMouseLeave={() => setHoverSec(null)}
                  onClick={handleBarClick}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') requestSeek(currentTime + 5);
                    if (e.key === 'ArrowLeft') requestSeek(currentTime - 5);
                  }}
                  className="group/scrub relative flex h-3.5 flex-1 cursor-pointer items-center"
                >
                  {hoverSec !== null && (
                    <span
                      style={{ left: `${hoverPct}%` }}
                      className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 tabular-nums text-[10px] font-medium text-white shadow"
                    >
                      {formatDuration(hoverSec)}
                    </span>
                  )}
                  <div className="h-[3px] w-full overflow-hidden rounded-full bg-black/15 transition-[height] group-hover/scrub:h-[5px] dark:bg-white/15">
                    <div
                      ref={desktopFillRef}
                      className="h-full rounded-full bg-[var(--am-text-secondary)] group-hover/scrub:bg-[var(--am-accent)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                <span ref={remRef} className="w-9 tabular-nums text-[10px] text-[var(--am-text-tertiary)]">
                  {formatRemaining(currentTime, duration)}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Sleep badge, Favorite, Lyrics, PiP, Queue, Volume */}
          <div className="flex shrink-0 items-center gap-1">
            {sleepBadgeText && (
              <span
                title="Temporizador activo"
                className="mr-0.5 inline-flex items-center gap-1 rounded-full bg-[var(--am-accent-soft)] px-2 py-0.5 tabular-nums text-[10.5px] font-semibold text-[var(--am-accent)]"
              >
                <Moon className="h-3 w-3" strokeWidth={2.2} />
                <span>{sleepBadgeText}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                haptic(10);
                toggleFavorite(currentTrack);
              }}
              aria-label={isFav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--am-surface-hover)] ${
                isFav ? 'text-[var(--am-accent)]' : 'text-[var(--am-text-secondary)]'
              }`}
            >
              <Heart className={`h-[16px] w-[16px] ${isFav ? 'fill-current' : ''}`} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (nowPlayingOpen && nowPlayingTab === 'lyrics') setNowPlayingOpen(false);
                else {
                  setNowPlayingTab('lyrics');
                  setNowPlayingOpen(true);
                }
              }}
              aria-label="Letras"
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--am-surface-hover)] ${
                nowPlayingOpen && nowPlayingTab === 'lyrics'
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'text-[var(--am-text-secondary)]'
              }`}
            >
              <MessageSquareQuote className="h-[16px] w-[16px]" strokeWidth={1.9} />
            </button>

            <div ref={audioWrapRef} className="relative">
              <button
                type="button"
                onClick={() => setAudioOpen((v) => !v)}
                aria-label="Salida de audio"
                title="Salida de audio"
                className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--am-surface-hover)] ${
                  audioOpen || tvConnected
                    ? 'text-[var(--am-text)]'
                    : 'text-[var(--am-text-secondary)]'
                }`}
              >
                <Airplay className="h-[16px] w-[16px]" strokeWidth={1.9} />
                {tvConnected && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#fa243c] ring-2 ring-[var(--am-bg)]"
                  />
                )}
              </button>
              <AudioOutputPopover
                open={audioOpen}
                onClose={() => setAudioOpen(false)}
                positionClass="bottom-[calc(100%+16px)] right-0"
                anchorRef={audioWrapRef}
              />
            </div>

            {pip.supported && (
              <button
                type="button"
                onClick={pip.togglePip}
                aria-label="Abrir minirreproductor de letras"
                title="Abrir minirreproductor de letras"
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--am-surface-hover)] ${
                  pip.pipOpen
                    ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                    : 'text-[var(--am-text-secondary)]'
                }`}
              >
                <PictureInPicture2 className="h-[16px] w-[16px]" strokeWidth={1.9} />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (nowPlayingOpen && nowPlayingTab === 'queue') setNowPlayingOpen(false);
                else {
                  setNowPlayingTab('queue');
                  setNowPlayingOpen(true);
                }
              }}
              aria-label="Cola de reproducción"
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-[var(--am-surface-hover)] ${
                nowPlayingOpen && nowPlayingTab === 'queue'
                  ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                  : 'text-[var(--am-text-secondary)]'
              }`}
            >
              <ListMusic className="h-[16px] w-[16px]" strokeWidth={1.9} />
            </button>

            <div className="ml-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]"
              >
                <VolumeIcon className="h-[16px] w-[16px]" strokeWidth={1.9} />
              </button>
              <div className="relative flex w-[76px] items-center">
                <div className="pointer-events-none absolute inset-x-0 h-[3px] overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
                  <div
                    className="h-full bg-[var(--am-text-secondary)]"
                    style={{ width: `${effVol}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={effVol}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label="Volumen"
                  className="am-range relative z-10 h-5 w-full"
                />
              </div>
            </div>
          </div>
        </GlassCard>
      </div>

      {/* Mobile rounded mini-player floating above iOS Tab Bar */}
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
