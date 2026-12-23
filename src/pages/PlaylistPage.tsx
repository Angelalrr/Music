import { useEffect, useMemo, useState } from 'react';
import { motion, Reorder, useDragControls } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Play,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type { PlaylistDetail, Track } from '../types/music';
import { api } from '../utils/api';
import {
  extractDominantColor,
  formatTotalMinutes,
  resolveCollectionRoute,
  shufflePreserveCurrent,
} from '../utils/musicHelpers';
import { useTileExpand } from '../utils/tileTransition';
import { useMusicStore } from '../store/useMusicStore';
import { ShuffleIcon } from '../components/ShuffleIcon';
import { Artwork } from '../components/Artwork';
import { ArtistLinks } from '../components/ArtistLinks';
import { ExplicitBadge } from '../components/ExplicitBadge';
import { EqualizerBars } from '../components/EqualizerBars';
import { PlaylistCover } from '../components/PlaylistCover';
import { PlaylistFooter } from '../components/PlaylistFooter';
import { MediaCard } from '../components/TrackItems';
import { DetailSkeleton } from '../components/Skeletons';
import { GlassButton } from '../components/liquid-glass';

type SortKey = 'default' | 'title' | 'artist' | 'album' | 'duration';

function DraggablePlaylistRow({
  track,
  showMobileHandle,
  children,
}: {
  track: Track;
  showMobileHandle: boolean;
  children: (dragHandle: React.ReactNode) => React.ReactNode;
}) {
  const dragControls = useDragControls();

  const handle = (
    <button
      type="button"
      aria-label={`Reordenar ${track.title}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragControls.start(e);
      }}
      onClick={(e) => e.stopPropagation()}
      className={`mr-1 h-9 w-[36px] min-w-[36px] shrink-0 cursor-grab place-items-center rounded-md text-[var(--am-text-tertiary)] transition-colors hover:bg-[var(--am-surface)] hover:text-[var(--am-text)] active:cursor-grabbing ${
        showMobileHandle ? 'grid' : 'hidden md:grid md:opacity-45 md:group-hover:opacity-100'
      }`}
      style={{ touchAction: 'none' }}
    >
      <GripVertical className="h-4 w-4" strokeWidth={1.9} />
    </button>
  );

  return (
    <Reorder.Item
      value={track}
      dragListener={false}
      dragControls={dragControls}
      whileDrag={{
        zIndex: 20,
        scale: 1.01,
        boxShadow: '0 10px 30px rgba(0,0,0,0.28)',
      }}
      className="relative bg-[var(--am-bg)]"
      style={{ touchAction: 'pan-y' }}
    >
      {children(handle)}
    </Reorder.Item>
  );
}

interface PlaylistPageProps {
  mode: 'user-playlist' | 'remote-playlist' | 'favorites' | 'library-songs' | 'library-albums' | 'recents';
  id?: string;
}

export function PlaylistPage({ mode, id }: PlaylistPageProps) {
  const [remote, setRemote] = useState<PlaylistDetail | null>(null);
  const [loading, setLoading] = useState(mode === 'remote-playlist');
  const [error, setError] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [sortAsc, setSortAsc] = useState(true);
  const [mobileReordering, setMobileReordering] = useState(false);

  const userPlaylists = useMusicStore((s) => s.userPlaylists);
  const favorites = useMusicStore((s) => s.favorites);
  const librarySongs = useMusicStore((s) => s.librarySongs);
  const libraryAlbums = useMusicStore((s) => s.libraryAlbums);
  const recentTracks = useMusicStore((s) => s.recentTracks);
  const currentId = useMusicStore((s) => s.currentTrack?.videoId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const playTrack = useMusicStore((s) => s.playTrack);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const navigate = useMusicStore((s) => s.navigate);
  const openContextMenu = useMusicStore((s) => s.openContextMenu);
  const openModal = useMusicStore((s) => s.openModal);
  const deletePlaylist = useMusicStore((s) => s.deletePlaylist);
  const reorderPlaylistTracks = useMusicStore((s) => s.reorderPlaylistTracks);
  const expand = useTileExpand();
  const [washRgb, setWashRgb] = useState<[number, number, number] | null>(null);

  // "Canciones que te gustan": tint the top of the page with the cover colour
  const washTrack =
    mode === 'favorites'
      ? favorites.find((t) => t.videoId === currentId) ?? favorites[0]
      : undefined;
  useEffect(() => {
    if (!washTrack?.cover) {
      setWashRgb(null);
      return;
    }
    let alive = true;
    void extractDominantColor(washTrack.cover, washTrack.title || '').then((c) => {
      if (alive) setWashRgb(c);
    });
    return () => {
      alive = false;
    };
  }, [washTrack?.cover, washTrack?.title]);

  useEffect(() => {
    setSortKey('default');
    setSortAsc(true);
    setMobileReordering(false);
    if (mode !== 'remote-playlist' || !id) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .playlist(id, controller.signal)
      .then((res) => {
        setRemote(res.playlist);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar la playlist.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [mode, id]);

  const userPl = mode === 'user-playlist' ? userPlaylists.find((p) => p.id === id) : undefined;

  const rawTracks: Track[] =
    mode === 'favorites'
      ? favorites
      : mode === 'library-songs'
        ? librarySongs
        : mode === 'recents'
          ? recentTracks
          : mode === 'user-playlist'
            ? userPl?.tracks ?? []
            : remote?.tracks ?? [];

  const sortedTracks = useMemo(() => {
    if (sortKey === 'default') return rawTracks;
    const copy = [...rawTracks];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'title') cmp = a.title.localeCompare(b.title);
      else if (sortKey === 'artist') cmp = a.artist.localeCompare(b.artist);
      else if (sortKey === 'album') cmp = (a.album || '').localeCompare(b.album || '');
      else if (sortKey === 'duration') cmp = (a.duration || 0) - (b.duration || 0);
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [rawTracks, sortKey, sortAsc]);

  // Library Albums Grid view
  if (mode === 'library-albums') {
    return (
      <div className="space-y-6 pb-36 pt-1">
        <div className="border-b border-[var(--am-border)] pb-3">
          <h1 className="text-[34px] font-bold tracking-[-0.03em] text-[var(--am-text)]">
            Álbumes
          </h1>
        </div>
        {libraryAlbums.length === 0 ? (
          <div className="py-20 text-center">
            <p className="text-[15px] font-medium text-[var(--am-text-secondary)]">
              Aún no has guardado álbumes en tu biblioteca.
            </p>
            <button
              type="button"
              onClick={() => navigate({ name: 'home' })}
              className="mt-4 rounded-lg bg-[var(--am-accent)] px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-[var(--am-accent-hover)]"
            >
              Explorar música
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
            {libraryAlbums.map((alb, idx) => (
              <MediaCard
                key={`${alb.browseId || alb.title}-${idx}`}
                title={alb.title}
                subtitle={[alb.artist, alb.year].filter(Boolean).join(' · ')}
                cover={alb.cover}
                isExplicit={alb.isExplicit}
                widthClass="w-full"
                onClick={() =>
                  navigate(
                    resolveCollectionRoute(alb.browseId, 'album', {
                      title: alb.title,
                      artist: alb.artist,
                    })
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (loading) return <DetailSkeleton />;

  if (mode === 'user-playlist' && !userPl) {
    return (
      <div className="py-20 text-center">
        <p className="text-[15px] text-[var(--am-text-secondary)]">Esta playlist no existe.</p>
      </div>
    );
  }

  if (mode === 'remote-playlist' && (error || !remote)) {
    return (
      <div className="py-20 text-center">
        <p className="text-[15px] text-[var(--am-text-secondary)]">
          {error || 'Playlist no disponible.'}
        </p>
      </div>
    );
  }

  const title =
    mode === 'favorites'
      ? 'Canciones que te gustan'
      : mode === 'library-songs'
        ? 'Canciones'
        : mode === 'recents'
          ? 'Recientes'
          : mode === 'user-playlist'
            ? userPl!.name
            : remote!.title;

  const subtitle =
    mode === 'favorites'
      ? 'Tus canciones favoritas guardadas'
      : mode === 'library-songs'
        ? 'Tu colección de canciones'
        : mode === 'recents'
          ? 'Escuchadas recientemente'
          : mode === 'user-playlist'
            ? userPl!.description
            : remote!.author;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      if (sortAsc) setSortAsc(false);
      else {
        setSortKey('default');
        setSortAsc(true);
      }
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const canDrag = mode === 'user-playlist' && sortKey === 'default';

  const handlePlayAll = () => {
    if (sortedTracks[0]) playTrack(sortedTracks[0], sortedTracks, 'playlist');
  };

  const handleShuffle = () => {
    if (sortedTracks.length === 0) return;
    const rand = Math.floor(Math.random() * sortedTracks.length);
    const shuffled = shufflePreserveCurrent(sortedTracks, rand);
    playTrack(shuffled[0], shuffled, 'playlist');
  };

  const handleSmartShuffle = () => {
    if (sortedTracks.length === 0) return;
    playTrack(sortedTracks[0], sortedTracks, 'playlist');
    setTimeout(() => {
      void useMusicStore.getState().setShuffleMode('smart');
    }, 0);
  };

  const totalMeta = [
    rawTracks.length > 0 ? `${rawTracks.length} canciones` : '',
    formatTotalMinutes(rawTracks),
  ]
    .filter(Boolean)
    .join(' · ');

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortAsc ? (
      <ArrowUp className="inline h-3 w-3" strokeWidth={2.2} />
    ) : (
      <ArrowDown className="inline h-3 w-3" strokeWidth={2.2} />
    );
  };

  const renderRow = (track: Track, dragHandle?: React.ReactNode) => {
    const active = currentId === track.videoId;
    return (
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          openContextMenu({
            x: e.clientX,
            y: e.clientY,
            track,
            playlistId: mode === 'user-playlist' ? userPl?.id : undefined,
          });
        }}
        className={`group flex h-[56px] items-center gap-3 border-b border-[var(--am-border)] px-2 transition-colors hover:bg-[var(--am-surface-hover)] ${
          active ? 'bg-[var(--am-surface)]' : ''
        }`}
      >
        {dragHandle}

        <button
          type="button"
          onClick={() => (active ? togglePlayPause() : playTrack(track, sortedTracks, 'playlist'))}
          aria-label={active && isPlaying ? `Pausar ${track.title}` : `Reproducir ${track.title}`}
          className="relative shrink-0"
        >
          <Artwork src={track.cover} alt={track.title} rounded="rounded-md" className="h-10 w-10">
            <div
              className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity ${
                active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              {active && isPlaying ? (
                <EqualizerBars playing={true} color="white" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-white" strokeWidth={1.8} />
              )}
            </div>
          </Artwork>
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => (active ? togglePlayPause() : playTrack(track, sortedTracks, 'playlist'))}
            className="flex max-w-full items-center gap-1.5 text-left"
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
          <div className="truncate text-[12px] text-[var(--am-text-secondary)] sm:hidden">
            {track.artist}
          </div>
        </div>

        <div className="hidden w-[22%] min-w-0 truncate text-[13px] text-[var(--am-text-secondary)] sm:block">
          <ArtistLinks track={track} closeNowPlaying={false} linkClassName="hover:text-[var(--am-text)]" />
        </div>

        <div className="hidden w-[22%] min-w-0 truncate text-[13px] text-[var(--am-text-tertiary)] lg:block">
          {track.albumId && track.album ? (
            <button
              type="button"
              onClick={() =>
                navigate(
                  resolveCollectionRoute(track.albumId!, 'album', {
                    title: track.album,
                    artist: track.artist,
                  })
                )
              }
              className="truncate hover:underline"
            >
              {track.album}
            </button>
          ) : (
            track.album || '—'
          )}
        </div>

        <span className="w-11 shrink-0 text-right tabular-nums text-[12.5px] text-[var(--am-text-tertiary)]">
          {track.durationText}
        </span>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openContextMenu({
              x: e.clientX,
              y: e.clientY,
              track,
              playlistId: mode === 'user-playlist' ? userPl?.id : undefined,
            });
          }}
          aria-label={`Opciones para ${track.title}`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--am-text-secondary)] opacity-0 transition-opacity hover:bg-[var(--am-surface)] group-hover:opacity-100 max-md:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    );
  };

  return (
    <motion.div
      ref={expand.ref}
      initial={expand.initial}
      animate={expand.animate}
      transition={expand.transition}
      className="relative isolate space-y-8 pb-36 pt-2"
    >
      {mode === 'favorites' && washRgb && (
        <div
          aria-hidden="true"
          className="am-favorites-wash"
          style={{
            background: `linear-gradient(180deg, rgba(${washRgb[0]},${washRgb[1]},${washRgb[2]},0.42) 0%, rgba(${washRgb[0]},${washRgb[1]},${washRgb[2]},0.16) 42%, rgba(7,19,16,0) 100%), radial-gradient(70% 60% at 18% 0%, rgba(${washRgb[0]},${washRgb[1]},${washRgb[2]},0.38), transparent 72%)`,
            maskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)',
          }}
        />
      )}
      <div className="relative z-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <PlaylistCover
          tracks={rawTracks}
          fallbackCover={mode === 'remote-playlist' ? remote?.coverHD || remote?.cover : undefined}
          title={title}
          variant={mode === 'favorites' ? 'favorites' : 'default'}
          size="header"
          className="h-[220px] w-[220px] shrink-0 shadow-[0_18px_48px_rgba(0,0,0,0.34)] sm:h-[240px] sm:w-[240px]"
        />

        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-tight tracking-[-0.03em] text-[var(--am-text)]">
            {title}
          </h1>
          {subtitle && (
            <p className="max-w-xl text-[14.5px] text-[var(--am-text-secondary)]">{subtitle}</p>
          )}
          {totalMeta && (
            <p className="tabular-nums text-[12.5px] font-medium text-[var(--am-text-tertiary)]">
              {totalMeta}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-3">
            <GlassButton
              type="button"
              material="tinted"
              size="sm"
              disabled={rawTracks.length === 0}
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
              disabled={rawTracks.length === 0}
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
              disabled={rawTracks.length === 0}
              icon={<ShuffleIcon mode="smart" className="h-3.5 w-3.5" />}
              iconPosition="start"
              onClick={handleSmartShuffle}
              className="h-9 rounded-full px-5 text-[13.5px] font-semibold text-[var(--am-accent)]"
            >
              Smart Shuffle ✨
            </GlassButton>

            {mode === 'user-playlist' && userPl && (
              <>
                {canDrag && userPl.tracks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMobileReordering((v) => !v)}
                    aria-pressed={mobileReordering}
                    className={`flex h-9 items-center justify-center rounded-full px-3.5 text-[13px] font-semibold transition-colors md:hidden ${
                      mobileReordering
                        ? 'bg-[var(--am-accent)] text-white'
                        : 'bg-[var(--am-surface)] text-[var(--am-text)] hover:bg-[var(--am-surface-hover)]'
                    }`}
                  >
                    {mobileReordering ? 'Listo' : 'Ordenar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openModal({ type: 'edit-playlist', playlistId: userPl.id })}
                  aria-label="Editar playlist"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--am-surface)] text-[var(--am-text)] hover:bg-[var(--am-surface-hover)]"
                >
                  <Pencil className="h-4 w-4" strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onClick={() => deletePlaylist(userPl.id)}
                  aria-label="Eliminar playlist"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--am-surface)] text-[var(--am-accent)] hover:bg-[var(--am-accent-soft)]"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.9} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Empty state */}
      {rawTracks.length === 0 ? (
        <div className="border-t border-[var(--am-border)] py-16 text-center">
          <p className="text-[14.5px] text-[var(--am-text-secondary)]">
            {mode === 'favorites'
              ? 'Marca canciones con el corazón para verlas aquí.'
              : mode === 'recents'
                ? 'Las canciones que escuches aparecerán aquí.'
                : 'Esta lista todavía no tiene canciones.'}
          </p>
        </div>
      ) : (
        <div>
          {/* Sortable column header */}
          <div className="flex h-9 items-center gap-3 border-b border-[var(--am-border)] px-2 text-[11.5px] font-semibold tracking-[0.01em] text-[var(--am-text-tertiary)]">
            {canDrag && (
              <span
                className={`mr-1 w-[36px] min-w-[36px] shrink-0 ${
                  mobileReordering ? 'block' : 'hidden md:block'
                }`}
              />
            )}
            <span className="w-10 shrink-0" />
            <button
              type="button"
              onClick={() => toggleSort('title')}
              className="flex-1 text-left hover:text-[var(--am-text)]"
            >
              Canción {renderSortIcon('title')}
            </button>
            <button
              type="button"
              onClick={() => toggleSort('artist')}
              className="hidden w-[22%] text-left hover:text-[var(--am-text)] sm:block"
            >
              Artista {renderSortIcon('artist')}
            </button>
            <button
              type="button"
              onClick={() => toggleSort('album')}
              className="hidden w-[22%] text-left hover:text-[var(--am-text)] lg:block"
            >
              Álbum {renderSortIcon('album')}
            </button>
            <button
              type="button"
              onClick={() => toggleSort('duration')}
              className="w-11 shrink-0 text-right hover:text-[var(--am-text)]"
            >
              Tiempo {renderSortIcon('duration')}
            </button>
            <span className="w-7 shrink-0" />
          </div>

          {canDrag && userPl ? (
            <Reorder.Group
              axis="y"
              values={userPl.tracks}
              onReorder={(next) => reorderPlaylistTracks(userPl.id, next)}
              style={{ overscrollBehaviorY: 'contain' }}
            >
              {(() => {
                const seen = new Map<string, number>();
                return userPl.tracks.map((track) => {
                  const base = track.videoId || `${track.artist}|${track.title}`;
                  const occ = seen.get(base) ?? 0;
                  seen.set(base, occ + 1);
                  const key = occ === 0 ? base : `${base}__${occ}`;
                  return (
                    <DraggablePlaylistRow
                      key={key}
                      track={track}
                      showMobileHandle={mobileReordering}
                    >
                      {(dragHandle) => renderRow(track, dragHandle)}
                    </DraggablePlaylistRow>
                  );
                });
              })()}
            </Reorder.Group>
          ) : (
            <div>
              {(() => {
                const seen = new Map<string, number>();
                return sortedTracks.map((track) => {
                  const base = track.videoId || `${track.artist}|${track.title}`;
                  const occ = seen.get(base) ?? 0;
                  seen.set(base, occ + 1);
                  const key = occ === 0 ? base : `${base}__${occ}`;
                  return <div key={key}>{renderRow(track)}</div>;
                });
              })()}
            </div>
          )}

          {(mode === 'user-playlist' || mode === 'favorites') && rawTracks.length >= 1 && (
            <PlaylistFooter
              tracks={rawTracks}
              mode={mode}
              playlistId={mode === 'user-playlist' ? userPl?.id : undefined}
            />
          )}
        </div>
      )}
      </div>
    </motion.div>
  );
}
