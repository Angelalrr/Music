import { useEffect, useState } from 'react';
import { Clock, Play } from 'lucide-react';
import type { CategoryTileItem, SearchData, SearchFilter } from '../types/music';
import { api } from '../utils/api';
import { resolveCollectionRoute } from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { useSearchQuery } from '../store/useSearchQuery';
import { Artwork } from '../components/Artwork';
import { CategoryTile } from '../components/CategoryTile';
import { ExplicitBadge } from '../components/ExplicitBadge';
import { HorizontalCarousel } from '../components/HorizontalCarousel';
import { CompactTrackRow, MediaCard } from '../components/TrackItems';
import { SearchSkeleton } from '../components/Skeletons';
import { RichSearchAutocomplete } from '../components/RichSearchAutocomplete';
import { GlassButtonGroup, GlassButtonGroupItem } from '../components/liquid-glass';

let cachedCategories: CategoryTileItem[] | null = null;

const FILTERS: Array<{ id: SearchFilter; label: string }> = [
  { id: 'all', label: 'Todo' },
  { id: 'songs', label: 'Canciones' },
  { id: 'albums', label: 'Álbumes' },
  { id: 'artists', label: 'Artistas' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'videos', label: 'Videos' },
];

export function SearchPage({
  initialQuery = '',
  initialFilter = 'all',
}: {
  initialQuery?: string;
  initialFilter?: SearchFilter;
}) {
  const queryInput = useSearchQuery((s) => s.query);
  const setQueryInput = useSearchQuery((s) => s.setQuery);
  const [filter, setFilter] = useState<SearchFilter>(initialFilter);
  const [data, setData] = useState<SearchData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<CategoryTileItem[]>(cachedCategories ?? []);
  const [categoriesLoading, setCategoriesLoading] = useState(!cachedCategories);

  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const recentSearches = useMusicStore((s) => s.recentSearches);
  const addRecentSearch = useMusicStore((s) => s.addRecentSearch);
  const clearRecentSearches = useMusicStore((s) => s.clearRecentSearches);

  useEffect(() => {
    setQueryInput(initialQuery);
  }, [initialQuery, setQueryInput]);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  // Fetch Browse Categories with unique real artist/album photographs
  useEffect(() => {
    if (cachedCategories && cachedCategories.length > 0) {
      setCategories(cachedCategories);
      setCategoriesLoading(false);
      return;
    }
    const controller = new AbortController();
    setCategoriesLoading(true);
    api
      .categories(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.categories && res.categories.length > 0) {
          cachedCategories = res.categories;
          setCategories(res.categories);
        }
        setCategoriesLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategoriesLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const q = initialQuery.trim();
    if (!q) {
      setData(null);
      setLoading(false);
      setError('');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .search(q, filter, controller.signal)
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Error al buscar.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [initialQuery, filter]);

  const runSearch = (q: string, nextFilter: SearchFilter = 'all') => {
    const clean = q.trim();
    if (!clean) {
      navigate({ name: 'explore', query: '', filter: 'all' });
      return;
    }
    addRecentSearch(clean);
    navigate({ name: 'explore', query: clean, filter: nextFilter });
  };

  return (
    <div className="space-y-6 pb-36 pt-1">
      <div className="border-b border-[var(--am-border)] pb-3">
        <h1 className="text-[34px] font-bold leading-tight tracking-[-0.03em] text-[var(--am-text)]">
          {initialQuery ? 'Resultados' : 'Buscar'}
        </h1>

        {/* Mobile rich search autocomplete */}
        <div className="mt-3 md:hidden">
          <RichSearchAutocomplete
            variant="mobile"
            query={queryInput}
            onQueryChange={setQueryInput}
            onSubmitSearch={(val) => runSearch(val, filter)}
            onClear={() => {
              setQueryInput('');
              navigate({ name: 'explore', query: '', filter: 'all' });
            }}
            placeholder="Artistas, canciones y álbumes"
          />
        </div>
      </div>

      {/* Empty explore state */}
      {!initialQuery.trim() && (
        <div className="space-y-8">
          {/* Desktop centered search bar above Browse Categories (synced live with sidebar) */}
          <div className="mx-auto hidden w-full max-w-[620px] md:block">
            <RichSearchAutocomplete
              variant="hero"
              query={queryInput}
              onQueryChange={setQueryInput}
              onSubmitSearch={(val) => runSearch(val, filter)}
              onClear={() => {
                setQueryInput('');
                navigate({ name: 'explore', query: '', filter: 'all' });
              }}
              placeholder="Buscar"
            />
          </div>

          {recentSearches.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-[var(--am-text)]">
                  Búsquedas recientes
                </h2>
                <button
                  type="button"
                  onClick={clearRecentSearches}
                  className="text-[13px] font-medium text-[var(--am-accent)] hover:underline"
                >
                  Borrar
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => runSearch(item)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--am-surface)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
                  >
                    <Clock className="h-3.5 w-3.5 text-[var(--am-text-tertiary)]" strokeWidth={2} />
                    <span>{item}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3.5">
            <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
              Explorar categorías
            </h2>
            {categoriesLoading && categories.length === 0 ? (
              <div className="am-category-grid">
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div
                    key={`cat-skel-${idx}`}
                    className="aspect-[16/10] w-full animate-pulse rounded-[12px] bg-[var(--am-surface)]"
                  />
                ))}
              </div>
            ) : (
              <div className="am-category-grid">
                {categories.map((cat) => (
                  <CategoryTile
                    key={cat.id}
                    category={cat}
                    onClick={() => runSearch(cat.query)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Active Search */}
      {initialQuery.trim() && (
        <div className="space-y-6">
          {/* Interactive Filter Pills */}
          <div className="no-scrollbar overflow-x-auto pb-1">
            <GlassButtonGroup aria-label="Filtrar resultados" material="clear" size="sm" className="w-fit">
              {FILTERS.map((f) => {
                const active = filter === f.id;
                return (
                  <GlassButtonGroupItem
                    key={f.id}
                    aria-pressed={active}
                    onClick={() => setFilter(f.id)}
                    className={`whitespace-nowrap px-3.5 text-[12.5px] font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--am-accent)] text-white'
                        : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
                    }`}
                  >
                    {f.label}
                  </GlassButtonGroupItem>
                );
              })}
            </GlassButtonGroup>
          </div>

          {loading && <SearchSkeleton />}

          {!loading && error && (
            <p className="py-10 text-center text-[14px] text-[var(--am-accent)]">{error}</p>
          )}

          {!loading && !error && data && (
            <>
              {/* Filter = All (Classic Apple Music layout) */}
              {filter === 'all' && (
                <div className="space-y-10">
                  {(data.topResult || data.songs.length > 0) && (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_1fr]">
                      {data.topResult && (
                        <section className="space-y-3">
                          <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
                            Resultado principal
                          </h2>
                          <div className="group relative rounded-2xl bg-[var(--am-surface)] p-5 transition-colors hover:bg-[var(--am-surface-hover)]">
                            <button
                              type="button"
                              onClick={() => {
                                if (data.topResult?.kind === 'artist') {
                                  navigate({ name: 'artist', id: data.topResult.item.browseId });
                                } else if (data.topResult?.kind === 'song') {
                                  playTrack(data.topResult.item, data.songs, 'search');
                                }
                              }}
                              className="block w-full text-left"
                            >
                              <Artwork
                                src={data.topResult.item.cover}
                                alt={
                                  data.topResult.kind === 'artist'
                                    ? data.topResult.item.name
                                    : data.topResult.item.title
                                }
                                circle={data.topResult.kind === 'artist'}
                                rounded="rounded-xl"
                                className="h-[104px] w-[104px] shadow-lg"
                              />
                              <div className="mt-4 flex items-center gap-1.5 pr-14">
                                <p className="truncate text-[22px] font-bold tracking-[-0.025em] text-[var(--am-text)]">
                                  {data.topResult.kind === 'artist'
                                    ? data.topResult.item.name
                                    : data.topResult.item.title}
                                </p>
                                {data.topResult.kind === 'song' && data.topResult.item.isExplicit && (
                                  <ExplicitBadge />
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[13.5px] text-[var(--am-text-secondary)]">
                                {data.topResult.kind === 'artist'
                                  ? data.topResult.item.subscribers || 'Artista'
                                  : `Canción · ${data.topResult.item.artist}`}
                              </p>
                            </button>

                            <button
                              type="button"
                              aria-label="Reproducir resultado principal"
                              onClick={() => {
                                if (data.topResult?.kind === 'song') {
                                  playTrack(data.topResult.item, data.songs, 'search');
                                } else if (data.songs[0]) {
                                  playTrack(data.songs[0], data.songs, 'search');
                                }
                              }}
                              className="absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--am-accent)] text-white shadow-lg transition-transform duration-150 hover:scale-105 hover:bg-[var(--am-accent-hover)]"
                            >
                              <Play className="ml-0.5 h-5 w-5 fill-white" strokeWidth={1.8} />
                            </button>
                          </div>
                        </section>
                      )}

                      {data.songs.length > 0 && (
                        <section className="min-w-0 space-y-3">
                          <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
                            Canciones
                          </h2>
                          <div className="space-y-0.5">
                            {data.songs.slice(0, 5).map((track, idx) => (
                              <CompactTrackRow
                                key={`${track.videoId || track.title}-${idx}`}
                                track={track}
                                contextQueue={data.songs}
                                startRadio={true}
                                eagerArtwork={true}
                              />
                            ))}
                          </div>
                        </section>
                      )}
                    </div>
                  )}

                  {data.artists.length > 0 && (
                    <HorizontalCarousel title="Artistas" gapClass="gap-4">
                      {data.artists.map((ar, idx) => (
                        <MediaCard
                          key={`${ar.browseId || ar.name}-${idx}`}
                          title={ar.name}
                          subtitle={ar.subscribers || 'Artista'}
                          cover={ar.cover}
                          circle={true}
                          widthClass="w-[152px] sm:w-[164px]"
                          onClick={() => navigate({ name: 'artist', id: ar.browseId })}
                        />
                      ))}
                    </HorizontalCarousel>
                  )}

                  {data.albums.length > 0 && (
                    <HorizontalCarousel title="Álbumes" gapClass="gap-4">
                      {data.albums.map((alb, idx) => (
                        <MediaCard
                          key={`${alb.browseId || alb.title}-${idx}`}
                          title={alb.title}
                          subtitle={[alb.artist, alb.year].filter(Boolean).join(' · ') || alb.type}
                          cover={alb.cover}
                          isExplicit={alb.isExplicit}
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
                    </HorizontalCarousel>
                  )}

                  {data.playlists.length > 0 && (
                    <HorizontalCarousel title="Playlists" gapClass="gap-4">
                      {data.playlists.map((pl, idx) => (
                        <MediaCard
                          key={`${pl.playlistId || pl.title}-${idx}`}
                          title={pl.title}
                          subtitle={pl.author}
                          cover={pl.cover}
                          onClick={() =>
                            navigate(
                              resolveCollectionRoute(pl.playlistId, 'playlist', {
                                title: pl.title,
                                artist: pl.author,
                              })
                            )
                          }
                        />
                      ))}
                    </HorizontalCarousel>
                  )}

                  {data.songs.length === 0 &&
                    data.albums.length === 0 &&
                    data.artists.length === 0 &&
                    data.playlists.length === 0 && (
                      <p className="py-16 text-center text-[14px] text-[var(--am-text-secondary)]">
                        No se encontraron resultados para “{initialQuery}”.
                      </p>
                    )}
                </div>
              )}

              {/* Filter = Songs */}
              {filter === 'songs' && (
                <div className="space-y-0.5">
                  {data.songs.map((track, idx) => (
                    <CompactTrackRow
                      key={`${track.videoId || track.title}-${idx}`}
                      track={track}
                      contextQueue={data.songs}
                      startRadio={true}
                    />
                  ))}
                  {data.songs.length === 0 && (
                    <p className="py-16 text-center text-[14px] text-[var(--am-text-secondary)]">
                      Sin canciones para “{initialQuery}”.
                    </p>
                  )}
                </div>
              )}

              {/* Filter = Videos */}
              {filter === 'videos' && (
                <div className="space-y-0.5">
                  {data.videos.map((track, idx) => (
                    <CompactTrackRow
                      key={`${track.videoId || `${track.artist}|${track.title}`}-${idx}`}
                      track={track}
                      contextQueue={data.videos}
                      startRadio={true}
                    />
                  ))}
                  {data.videos.length === 0 && (
                    <p className="py-16 text-center text-[14px] text-[var(--am-text-secondary)]">
                      Sin videos para “{initialQuery}”.
                    </p>
                  )}
                </div>
              )}

              {/* Filter = Albums */}
              {filter === 'albums' && (
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
                  {data.albums.map((alb, idx) => (
                    <MediaCard
                      key={`${alb.browseId || alb.title}-${idx}`}
                      title={alb.title}
                      subtitle={[alb.artist, alb.year].filter(Boolean).join(' · ') || alb.type}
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

              {/* Filter = Artists */}
              {filter === 'artists' && (
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
                  {data.artists.map((ar, idx) => (
                    <MediaCard
                      key={`${ar.browseId || ar.name}-${idx}`}
                      title={ar.name}
                      subtitle={ar.subscribers || 'Artista'}
                      cover={ar.cover}
                      circle={true}
                      widthClass="w-full"
                      onClick={() => navigate(resolveCollectionRoute(ar.browseId, 'artist'))}
                    />
                  ))}
                </div>
              )}

              {/* Filter = Playlists */}
              {filter === 'playlists' && (
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
                  {data.playlists.map((pl, idx) => (
                    <MediaCard
                      key={`${pl.playlistId || pl.title}-${idx}`}
                      title={pl.title}
                      subtitle={pl.author}
                      cover={pl.cover}
                      widthClass="w-full"
                      onClick={() =>
                        navigate(
                          resolveCollectionRoute(pl.playlistId, 'playlist', {
                            title: pl.title,
                            artist: pl.author,
                          })
                        )
                      }
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
