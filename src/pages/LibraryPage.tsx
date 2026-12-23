import { useMemo, useState } from 'react';
import { ChevronRight, Clock, Music2, Plus, Sparkles, Upload } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { collectPlaylistArtists, resolveCollectionRoute } from '../utils/musicHelpers';
import { haptic } from '../utils/haptics';
import { PlaylistCover } from '../components/PlaylistCover';
import { CompactTrackRow, MediaCard } from '../components/TrackItems';
import { Artwork } from '../components/Artwork';
import { useNavigateToArtistCredit } from '../components/ArtistLinks';
import { captureTileOrigin } from '../utils/tileTransition';
import { GlassButton, GlassCard } from '../components/liquid-glass';

type LibraryFilter = 'all' | 'playlists' | 'albums' | 'artists' | 'recents';

const FILTER_OPTIONS: Array<{ id: LibraryFilter; label: string }> = [
  { id: 'all', label: 'Todo' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'artists', label: 'Artistas' },
  { id: 'recents', label: 'Recientes' },
];

export function LibraryPage() {
  const [filter, setFilter] = useState<LibraryFilter>('all');

  const favorites = useMusicStore((s) => s.favorites);
  const userPlaylists = useMusicStore((s) => s.userPlaylists);
  const libraryAlbums = useMusicStore((s) => s.libraryAlbums);
  const librarySongs = useMusicStore((s) => s.librarySongs);
  const recentTracks = useMusicStore((s) => s.recentTracks);
  const geminiAvailable = useMusicStore((s) => s.geminiAvailable);
  const navigate = useMusicStore((s) => s.navigate);
  const openModal = useMusicStore((s) => s.openModal);
  const theme = useMusicStore((s) => s.theme);
  const goToArtist = useNavigateToArtistCredit();
  const isDark = theme === 'dark';

  const savedArtists = useMemo(() => {
    const combined = [
      ...favorites,
      ...librarySongs,
      ...recentTracks,
      ...userPlaylists.flatMap((pl) => pl.tracks),
    ];
    return collectPlaylistArtists(combined, 18);
  }, [favorites, librarySongs, recentTracks, userPlaylists]);

  const favCountLabel =
    favorites.length === 1 ? '1 canción' : `${favorites.length} canciones`;

  const showPlaylists = filter === 'all' || filter === 'playlists';
  const showAlbums = filter === 'all' || filter === 'albums';
  const showArtists = filter === 'all' || filter === 'artists';
  const showRecents = filter === 'all' || filter === 'recents';

  return (
    <div className="space-y-7 pb-36 pt-1">
      <div className="border-b border-[var(--am-border)] pb-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[34px] font-bold leading-tight tracking-[-0.03em] text-[var(--am-text)]">
            Biblioteca
          </h1>

          <div className="flex items-center gap-2">
            {geminiAvailable && (
              <GlassButton
                type="button"
                material="clear"
                size="sm"
                icon={<Sparkles className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2} />}
                iconPosition="start"
                onClick={() => openModal({ type: 'ai-playlist' })}
                className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold text-[var(--am-accent)] md:hidden"
              >
                Playlist IA
              </GlassButton>
            )}
            <GlassButton
              type="button"
              material="clear"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2.4} />}
              iconPosition="start"
              onClick={() => {
                haptic(8);
                openModal({ type: 'create-playlist' });
              }}
              className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold text-[var(--am-accent)]"
            >
              Nueva playlist
            </GlassButton>
            <GlassButton
              type="button"
              material="clear"
              size="sm"
              icon={<Upload className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2.4} />}
              iconPosition="start"
              onClick={() => {
                haptic(8);
                openModal({ type: 'import-playlist' });
              }}
              className="h-8 rounded-full px-3.5 text-[12.5px] font-semibold text-[var(--am-accent)]"
            >
              Importar playlist
            </GlassButton>
          </div>
        </div>

        {/* Filter pills */}
        <div className="no-scrollbar mt-3.5 flex gap-2 overflow-x-auto pb-0.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  haptic(6);
                  setFilter(opt.id);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--am-accent)] text-white shadow-[0_2px_10px_rgba(250,36,60,0.28)]'
                    : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixed non-deletable "Canciones que te gustan" pinned card */}
      {(filter === 'all' || filter === 'playlists') && (
        <section>
          <button
            type="button"
            onClick={(e) => {
              captureTileOrigin(e.currentTarget);
              navigate({ name: 'favorites' });
            }}
            className="group ex-rim flex w-full items-center gap-4 rounded-[18px] border border-[var(--ex-border)] bg-[var(--am-surface)] p-3 text-left transition-colors duration-150 hover:bg-[var(--am-surface-hover)] active:scale-[0.99] sm:max-w-[440px]"
          >
            <PlaylistCover
              tracks={favorites}
              title="Canciones que te gustan"
              variant="favorites"
              size="card"
              className="h-[72px] w-[72px] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[16px] font-bold tracking-[-0.015em] text-[var(--am-text)]">
                  Canciones que te gustan
                </p>
              </div>
              <p className="mt-0.5 tabular-nums text-[13px] font-medium text-[var(--am-text-secondary)]">
                {favCountLabel}
              </p>
            </div>
            <ChevronRight
              className="mr-1 h-5 w-5 shrink-0 text-[var(--am-text-tertiary)] transition-transform group-hover:translate-x-0.5"
              strokeWidth={2}
            />
          </button>
        </section>
      )}

      {/* Playlists section + CTA */}
      {showPlaylists && (
        <section className="space-y-3.5">
          <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Tus playlists
          </h2>

          {userPlaylists.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                openModal({ type: 'create-playlist' });
              }}
              className="block w-full text-left sm:max-w-[440px]"
            >
              <GlassCard
                blur={12}
                tint={isDark ? 0.78 : 0.88}
                optics={{
                  tintColor: isDark ? '#242428' : '#ffffff',
                  borderAlpha: isDark ? 0.16 : 0.14,
                  dark: { tintColor: isDark ? '#242428' : '#ffffff', borderAlpha: isDark ? 0.16 : 0.14, tint: isDark ? 0.78 : 0.88 },
                }}
                className="flex items-center gap-4 rounded-2xl border border-black/10 p-4 transition-transform duration-150 hover:scale-[1.01] active:scale-[0.99] dark:border-white/[0.14]"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--am-accent-soft)] text-[var(--am-accent)]">
                  <Plus className="h-6 w-6" strokeWidth={2.2} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold tracking-[-0.015em] text-[var(--am-text)]">
                    Crear tu playlist
                  </p>
                  <p className="text-[12.5px] text-[var(--am-text-secondary)]">
                    Organiza tus canciones favoritas
                  </p>
                </div>
              </GlassCard>
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {userPlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={(e) => {
                    captureTileOrigin(e.currentTarget);
                    navigate({ name: 'user-playlist', id: pl.id });
                  }}
                  className="group min-w-0 text-left"
                >
                  <PlaylistCover
                    tracks={pl.tracks}
                    title={pl.name}
                    size="card"
                    className="w-full shadow-[0_8px_24px_rgba(0,0,0,0.18)] transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                  <p className="mt-2 truncate text-[13.5px] font-semibold text-[var(--am-text)]">
                    {pl.name}
                  </p>
                  <p className="truncate tabular-nums text-[12px] text-[var(--am-text-secondary)]">
                    {pl.tracks.length === 1 ? '1 canción' : `${pl.tracks.length} canciones`}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Quick shortcut rows on Todo */}
      {filter === 'all' && (
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:max-w-[680px]">
          <button
            type="button"
            onClick={() => navigate({ name: 'library-songs' })}
            className="flex items-center gap-3 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--am-surface-hover)]"
          >
            <Music2 className="h-5 w-5 shrink-0 text-[var(--am-accent)]" strokeWidth={1.9} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-[var(--am-text)]">Canciones</p>
              <p className="tabular-nums text-[12px] text-[var(--am-text-secondary)]">
                {librarySongs.length}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--am-text-tertiary)]" strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'recents' })}
            className="flex items-center gap-3 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--am-surface-hover)]"
          >
            <Clock className="h-5 w-5 shrink-0 text-[var(--am-accent)]" strokeWidth={1.9} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-[var(--am-text)]">Recientes</p>
              <p className="tabular-nums text-[12px] text-[var(--am-text-secondary)]">
                {recentTracks.length}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-[var(--am-text-tertiary)]" strokeWidth={2} />
          </button>
        </section>
      )}

      {/* Albums */}
      {showAlbums && (libraryAlbums.length > 0 || filter === 'albums') && (
        <section className="space-y-3.5">
          <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Álbumes guardados
          </h2>
          {libraryAlbums.length === 0 ? (
            <p className="py-6 text-[14px] text-[var(--am-text-secondary)]">
              Aún no has guardado álbumes en tu biblioteca.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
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
        </section>
      )}

      {/* Artists */}
      {showArtists && (savedArtists.length > 0 || filter === 'artists') && (
        <section className="space-y-3.5">
          <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Artistas
          </h2>
          {savedArtists.length === 0 ? (
            <p className="py-6 text-[14px] text-[var(--am-text-secondary)]">
              Escucha o guarda canciones para ver tus artistas aquí.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6">
              {savedArtists.map((ar) => (
                <button
                  key={`${ar.name}-${ar.browseId ?? 'lookup'}`}
                  type="button"
                  onClick={() => void goToArtist({ name: ar.name, browseId: ar.browseId }, false)}
                  className="group flex flex-col items-center gap-2 text-center"
                >
                  <Artwork
                    src={ar.fallbackCover}
                    alt={ar.name}
                    circle={true}
                    className="aspect-square w-full max-w-[120px] transition-transform duration-150 group-hover:scale-[1.03]"
                  />
                  <span className="line-clamp-2 w-full text-[13px] font-medium leading-tight text-[var(--am-text)] group-hover:text-[var(--am-accent)]">
                    {ar.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Recents */}
      {showRecents && (recentTracks.length > 0 || filter === 'recents') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
              Recientes
            </h2>
            {recentTracks.length > 6 && filter === 'all' && (
              <button
                type="button"
                onClick={() => setFilter('recents')}
                className="text-[13px] font-semibold text-[var(--am-accent)] hover:underline"
              >
                Ver todo
              </button>
            )}
          </div>
          {recentTracks.length === 0 ? (
            <p className="py-6 text-[14px] text-[var(--am-text-secondary)]">
              Las canciones que escuches aparecerán aquí.
            </p>
          ) : (
            <div className="space-y-0.5">
              {(filter === 'recents' ? recentTracks : recentTracks.slice(0, 6)).map((track, idx) => (
                <CompactTrackRow
                  key={`${track.videoId || track.title}-${idx}`}
                  track={track}
                  contextQueue={recentTracks}
                  startRadio={false}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
