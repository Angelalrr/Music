import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, MoreHorizontal, Play, Plus, Shuffle } from 'lucide-react';
import type { AlbumDetail } from '../types/music';
import { api } from '../utils/api';
import { extractDominantColor, shufflePreserveCurrent } from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { ShuffleIcon } from '../components/ShuffleIcon';
import { ExplicitBadge } from '../components/ExplicitBadge';
import { EqualizerBars } from '../components/EqualizerBars';
import { DetailSkeleton } from '../components/Skeletons';
import { GlassButton } from '../components/liquid-glass';
import { MotionArtwork } from '../components/MotionArtwork';
import { useTileExpand } from '../utils/tileTransition';

export function AlbumPage({
  albumId,
  albumTitle,
  albumArtist,
}: {
  albumId: string;
  albumTitle?: string;
  albumArtist?: string;
}) {
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [haloRgb, setHaloRgb] = useState<[number, number, number]>([110, 42, 54]);
  const [expandedDesc, setExpandedDesc] = useState(false);

  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const currentId = useMusicStore((s) => s.currentTrack?.videoId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const openContextMenu = useMusicStore((s) => s.openContextMenu);
  const toggleLibraryAlbum = useMusicStore((s) => s.toggleLibraryAlbum);
  const libraryAlbums = useMusicStore((s) => s.libraryAlbums);
  const nowPlayingOpen = useMusicStore((s) => s.nowPlayingOpen);
  const expand = useTileExpand();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setExpandedDesc(false);
    api
      .album(
        albumId,
        { title: albumTitle, artist: albumArtist },
        controller.signal
      )
      .then((res) => {
        setAlbum(res.album);
        setLoading(false);
        void extractDominantColor(res.album.cover, res.album.title).then(setHaloRgb);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar el álbum.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [albumId, albumTitle, albumArtist]);

  if (loading) return <DetailSkeleton />;

  if (error || !album) {
    return (
      <div className="py-20 text-center">
        <p className="text-[15px] font-medium text-[var(--am-text-secondary)]">
          {error || 'Álbum no disponible.'}
        </p>
      </div>
    );
  }

  const saved = libraryAlbums.some((a) => a.browseId === album.browseId);

  const handlePlayAll = () => {
    if (album.tracks[0]) playTrack(album.tracks[0], album.tracks, 'album');
  };

  const handleShuffle = () => {
    if (album.tracks.length === 0) return;
    const rand = Math.floor(Math.random() * album.tracks.length);
    const shuffled = shufflePreserveCurrent(album.tracks, rand);
    playTrack(shuffled[0], shuffled, 'album');
  };

  const handleSmartShuffle = () => {
    if (album.tracks.length === 0) return;
    playTrack(album.tracks[0], album.tracks, 'album');
    setTimeout(() => {
      void useMusicStore.getState().setShuffleMode('smart');
    }, 0);
  };

  return (
    <motion.div
      ref={expand.ref}
      initial={expand.initial}
      animate={expand.animate}
      transition={expand.transition}
      className="relative space-y-8 pb-36 pt-2"
    >
      {/* Subtle ambient cover halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-8 -top-10 h-[340px] opacity-28 blur-3xl dark:opacity-34"
        style={{
          background: `radial-gradient(ellipse at 22% 45%, rgb(${haloRgb[0]},${haloRgb[1]},${haloRgb[2]}), transparent 68%)`,
        }}
      />

      {/* Album header */}
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end">
        <MotionArtwork
          slot="motion-album"
          artist={album.artist}
          title={album.tracks[0]?.title || album.title}
          album={album.title}
          duration={album.tracks[0]?.duration}
          albumId={album.browseId}
          fallbackSrc={album.coverHD || album.cover}
          alt={album.title}
          aspect="square"
          isPlaying={!nowPlayingOpen}
          active={!nowPlayingOpen}
          roundedClass="rounded-[12px]"
          className="h-[220px] w-[220px] shrink-0 shadow-[0_18px_48px_rgba(0,0,0,0.36)] sm:h-[248px] sm:w-[248px]"
        />

        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-tight tracking-[-0.03em] text-[var(--am-text)]">
            {album.title}
          </h1>

          <div>
            {album.artistId ? (
              <button
                type="button"
                onClick={() => navigate({ name: 'artist', id: album.artistId! })}
                className="text-[19px] font-medium text-[var(--am-accent)] hover:underline"
              >
                {album.artist}
              </button>
            ) : (
              <p className="text-[19px] font-medium text-[var(--am-accent)]">{album.artist}</p>
            )}
          </div>

          <p className="tabular-nums text-[12.5px] font-medium text-[var(--am-text-secondary)]">
            {[
              album.type,
              album.year,
              album.trackCount > 0 ? `${album.trackCount} canciones` : '',
              album.totalDurationText,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>

          {album.description && (
            <div className="max-w-xl pt-1">
              <p
                className={`text-[13px] leading-relaxed text-[var(--am-text-secondary)] ${
                  expandedDesc ? '' : 'line-clamp-2'
                }`}
              >
                {album.description}
              </p>
              {album.description.length > 130 && (
                <button
                  type="button"
                  onClick={() => setExpandedDesc((v) => !v)}
                  className="mt-0.5 text-[12px] font-semibold text-[var(--am-accent)] hover:underline"
                >
                  {expandedDesc ? 'Menos' : 'Más'}
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-3">
            <GlassButton
              type="button"
              material="tinted"
              size="sm"
              icon={<Play className="h-3.5 w-3.5 fill-white" strokeWidth={2} />}
              iconPosition="start"
              onClick={handlePlayAll}
              className="h-9 rounded-full bg-[var(--am-accent)] px-5 text-[13.5px] font-semibold text-white hover:bg-[var(--am-accent-hover)]"
            >
              Reproducir
            </GlassButton>
            <GlassButton
              type="button"
              material="clear"
              size="sm"
              icon={<Shuffle className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2.2} />}
              iconPosition="start"
              onClick={handleShuffle}
              className="h-9 rounded-full px-5 text-[13.5px] font-semibold text-[var(--am-accent)]"
            >
              Aleatoria
            </GlassButton>
            <GlassButton
              type="button"
              material="clear"
              size="sm"
              icon={<ShuffleIcon mode="smart" className="h-3.5 w-3.5" />}
              iconPosition="start"
              onClick={handleSmartShuffle}
              className="h-9 rounded-full px-5 text-[13.5px] font-semibold text-[var(--am-accent)]"
            >
              Smart Shuffle ✨
            </GlassButton>
            <button
              type="button"
              onClick={() => toggleLibraryAlbum(album)}
              aria-label={saved ? 'Quitar álbum de biblioteca' : 'Guardar álbum en biblioteca'}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--am-surface)] text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
            >
              {saved ? (
                <Check className="h-4 w-4 text-[var(--am-accent)]" strokeWidth={2.4} />
              ) : (
                <Plus className="h-4 w-4" strokeWidth={2.2} />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Numbered table without repeated thumbnails */}
      <div className="border-t border-[var(--am-border)]">
        {album.tracks.map((track, idx) => {
          const active = currentId === track.videoId;
          return (
            <div
              key={`${track.videoId}-${idx}`}
              onContextMenu={(e) => {
                e.preventDefault();
                openContextMenu({ x: e.clientX, y: e.clientY, track });
              }}
              className={`group flex h-[48px] items-center gap-4 border-b border-[var(--am-border)] px-3 transition-colors hover:bg-[var(--am-surface-hover)] ${
                active ? 'bg-[var(--am-surface)]' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => (active ? togglePlayPause() : playTrack(track, album.tracks, 'album'))}
                aria-label={active && isPlaying ? `Pausar ${track.title}` : `Reproducir ${track.title}`}
                className="flex w-7 shrink-0 items-center justify-center tabular-nums text-[13.5px] text-[var(--am-text-tertiary)]"
              >
                {active && isPlaying ? (
                  <EqualizerBars playing={true} color="accent" />
                ) : (
                  <>
                    <span className="group-hover:hidden">{idx + 1}</span>
                    <Play
                      className="hidden h-3.5 w-3.5 fill-[var(--am-accent)] text-[var(--am-accent)] group-hover:block"
                      strokeWidth={1.8}
                    />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => (active ? togglePlayPause() : playTrack(track, album.tracks, 'album'))}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <span
                  className={`truncate text-[14px] font-medium ${
                    active ? 'text-[var(--am-accent)]' : 'text-[var(--am-text)]'
                  }`}
                >
                  {track.title}
                </span>
                {track.isExplicit && <ExplicitBadge />}
              </button>

              <span className="tabular-nums text-[12.5px] text-[var(--am-text-tertiary)]">
                {track.durationText}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openContextMenu({ x: e.clientX, y: e.clientY, track });
                }}
                aria-label={`Opciones para ${track.title}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--am-text-secondary)] opacity-0 transition-opacity hover:bg-[var(--am-surface)] group-hover:opacity-100 max-md:opacity-100"
              >
                <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
