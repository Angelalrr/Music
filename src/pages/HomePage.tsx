import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Globe,
  Play,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  EditorialPick,
  HomeMixCard,
  PersonalizedHomeData,
  Track,
} from '../types/music';
import { api } from '../utils/api';
import { extractDominantColor, resolveCollectionRoute } from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { COUNTRY_NAMES, isSupportedCountry, useTasteProfile } from '../store/tasteProfile';
import { Artwork } from '../components/Artwork';
import { ArtistAvatar } from '../components/ArtistAvatar';
import { useNavigateToArtistCredit } from '../components/ArtistLinks';
import { HorizontalCarousel } from '../components/HorizontalCarousel';
import { CompactTrackRow, MediaCard } from '../components/TrackItems';
import { HomeSkeleton } from '../components/Skeletons';

const COLD_START_GENRES = [
  'Pop',
  'Reggaetón',
  'Rock',
  'R&B',
  'Electrónica',
  'Hip-Hop',
  'Indie',
  'Salsa',
];

function EditorialCard({ pick, onOpen }: { pick: EditorialPick; onOpen: () => void }) {
  const [rgb, setRgb] = useState<[number, number, number]>([64, 52, 60]);

  useEffect(() => {
    let active = true;
    void extractDominantColor(pick.cover, pick.title).then((c) => {
      if (active) setRgb(c);
    });
    return () => {
      active = false;
    };
  }, [pick.cover, pick.title]);

  const bandBg = `linear-gradient(180deg, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.0) 0%, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.88) 42%, rgba(${Math.round(rgb[0] * 0.72)},${Math.round(rgb[1] * 0.72)},${Math.round(rgb[2] * 0.72)},0.98) 100%)`;

  return (
    <div className="group w-[264px] shrink-0">
      <p className="mb-1.5 truncate text-[10.5px] font-semibold tracking-[0.04em] text-[var(--am-text-tertiary)]">
        {pick.label}
      </p>
      <button
        type="button"
        onClick={onOpen}
        className="relative block h-[316px] w-[264px] overflow-hidden rounded-[12px] text-left shadow-[0_10px_28px_rgba(0,0,0,0.28)] ring-1 ring-inset ring-white/[0.08] transition-transform duration-200 hover:scale-[1.012]"
      >
        <Artwork
          src={pick.cover || pick.coverHD}
          alt={pick.title}
          rounded="rounded-none"
          loading="eager"
          className="h-full w-full"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[56%]"
          style={{ background: bandBg }}
        />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 text-white">
          <div className="min-w-0">
            <p className="truncate text-[16px] font-semibold leading-snug tracking-[-0.015em]">
              {pick.title}
            </p>
            <p className="mt-0.5 truncate text-[13px] text-white/80">
              {pick.subtitle}
            </p>
          </div>
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/22 text-white backdrop-blur-md transition-transform duration-150 group-hover:scale-105 group-hover:bg-[var(--am-accent)]"
          >
            <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
          </span>
        </div>
      </button>
    </div>
  );
}

function MixCard({ mix, onPlay }: { mix: HomeMixCard; onPlay: () => void }) {
  const bg = `linear-gradient(135deg, ${mix.gradient[0]} 0%, ${mix.gradient[1]} 100%)`;
  const hasQuad = mix.covers.length >= 4;

  return (
    <div className="group w-[196px] shrink-0 sm:w-[210px]">
      <button
        type="button"
        onClick={onPlay}
        className="block w-full text-left focus-visible:outline-[var(--am-accent)]"
      >
        <div
          style={{ background: bg }}
          className="relative aspect-square w-full overflow-hidden rounded-[12px] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.22)] transition-transform duration-200 group-hover:scale-[1.015]"
        >
          {hasQuad ? (
            <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-[8px] shadow-md">
              {mix.covers.slice(0, 4).map((src, i) => (
                <Artwork
                  key={`${mix.id}-c-${i}`}
                  src={src}
                  alt={mix.title}
                  rounded="rounded-[4px]"
                  className="h-full w-full"
                />
              ))}
            </div>
          ) : mix.covers[0] ? (
            <Artwork
              src={mix.covers[0]}
              alt={mix.title}
              rounded="rounded-[8px]"
              className="h-full w-full shadow-md"
            />
          ) : null}

          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent"
          />
          <span className="absolute bottom-2.5 left-3 right-12 truncate text-[14px] font-bold tracking-[-0.015em] text-white drop-shadow">
            {mix.title}
          </span>
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/24 text-white backdrop-blur-md transition-transform duration-150 group-hover:scale-105 group-hover:bg-[var(--am-accent)]"
          >
            <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
          </span>
        </div>
        <div className="mt-2 min-w-0">
          <p className="truncate text-[13.5px] font-semibold leading-snug text-[var(--am-text)] group-hover:underline">
            {mix.title}
          </p>
          <p className="truncate text-[12.5px] leading-snug text-[var(--am-text-secondary)]">
            {mix.subtitle}
          </p>
        </div>
      </button>
    </div>
  );
}

function HitsMatrix({
  title,
  tracks,
}: {
  title: string;
  tracks: Track[];
}) {
  if (tracks.length === 0) return null;

  const columns: Track[][] = [];
  for (let i = 0; i < tracks.length; i += 4) {
    columns.push(tracks.slice(i, i + 4));
  }

  return (
    <HorizontalCarousel title={title} gapClass="gap-5">
      {columns.map((col, ci) => (
        <div key={ci} className="w-[300px] shrink-0 space-y-1 sm:w-[340px]">
          {col.map((track, ri) => (
            <CompactTrackRow
              key={`${track.videoId || track.title}-${ci}-${ri}`}
              track={track}
              contextQueue={tracks}
              origin="home"
            />
          ))}
        </div>
      ))}
    </HorizontalCarousel>
  );
}

export function HomePage() {
  const [data, setData] = useState<PersonalizedHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [genreDraft, setGenreDraft] = useState<string[]>([]);

  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const recentTracks = useMusicStore((s) => s.recentTracks);
  const recentSearches = useMusicStore((s) => s.recentSearches);
  const favorites = useMusicStore((s) => s.favorites);
  const goToArtist = useNavigateToArtistCredit();

  const countryOverride = useTasteProfile((s) => s.countryOverride);
  const detectedCountry = useTasteProfile((s) => s.detectedCountry);
  const lastGeoCheckTs = useTasteProfile((s) => s.lastGeoCheckTs);
  const preferredGenres = useTasteProfile((s) => s.preferredGenres);
  const coldStartDismissed = useTasteProfile((s) => s.coldStartDismissed);
  const setDetectedCountry = useTasteProfile((s) => s.setDetectedCountry);
  const setPreferredGenres = useTasteProfile((s) => s.setPreferredGenres);
  const dismissColdStart = useTasteProfile((s) => s.dismissColdStart);
  const buildSnapshot = useTasteProfile((s) => s.buildSnapshot);

  const effectiveCountry = countryOverride ?? detectedCountry;

  // Detect country via lightweight IP endpoint once per 24h when no manual override is set
  useEffect(() => {
    if (countryOverride) return;
    if (Date.now() - lastGeoCheckTs < 24 * 60 * 60 * 1000 && lastGeoCheckTs > 0) return;
    const ctrl = new AbortController();
    api
      .geo(ctrl.signal)
      .then((res) => {
        if (res.country && isSupportedCountry(res.country)) {
          setDetectedCountry(res.country);
        }
      })
      .catch(() => {
        // Silent fallback to timezone detection
      });
    return () => ctrl.abort();
  }, [countryOverride, lastGeoCheckTs, setDetectedCountry]);

  const load = useCallback(
    (forceRefresh = false, signal?: AbortSignal) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const snapshot = buildSnapshot({ recentSearches, favorites });
      api
        .personalizedHome({ ...snapshot, favorites: favorites.slice(0, 20), forceRefresh }, signal)
        .then((res) => {
          setData(res);
          setLoading(false);
          setRefreshing(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'No se pudo cargar el catálogo.');
          setLoading(false);
          setRefreshing(false);
        });
    },
    [buildSnapshot, favorites, recentSearches]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(false, controller.signal);
    return () => controller.abort();
    // Re-fetch when country or explicit preferred genres change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCountry, preferredGenres.join(',')]);

  const toggleDraftGenre = (g: string) => {
    setGenreDraft((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : prev.length < 3 ? [...prev, g] : prev
    );
  };

  if (loading && !data) return <HomeSkeleton />;

  if (error && !data) {
    return (
      <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
        <AlertCircle className="mb-3 h-9 w-9 text-[var(--am-accent)]" strokeWidth={1.6} />
        <h2 className="text-lg font-bold text-[var(--am-text)]">No se pudo cargar Inicio</h2>
        <p className="mt-1 max-w-sm text-[13.5px] text-[var(--am-text-secondary)]">
          {error || 'Intenta nuevamente en unos segundos.'}
        </p>
        <button
          type="button"
          onClick={() => load(true)}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--am-accent)] px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-[var(--am-accent-hover)]"
        >
          <RotateCcw className="h-4 w-4" strokeWidth={2} />
          Reintentar
        </button>
      </div>
    );
  }

  if (!data) return null;

  const countryLabel = data.countryName || COUNTRY_NAMES[effectiveCountry] || 'Perú';
  const showColdStartBanner =
    data.isColdStart && !coldStartDismissed && preferredGenres.length === 0;

  return (
    <div className="space-y-10 pb-36 pt-1">
      <div className="flex items-end justify-between gap-3 border-b border-[var(--am-border)] pb-3">
        <div className="min-w-0">
          <h1 className="truncate text-[32px] font-bold leading-tight tracking-[-0.03em] text-[var(--am-text)] sm:text-[34px]">
            {data.greeting || 'Inicio'}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--am-text-secondary)]">
            <Globe className="h-3.5 w-3.5 text-[var(--am-text-tertiary)]" strokeWidth={1.9} />
            <span>{countryLabel}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => load(true)}
          disabled={refreshing}
          aria-label="Actualizar recomendaciones"
          title="Actualizar recomendaciones"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--am-border)] bg-[var(--am-surface)] text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? 'animate-spin text-[var(--am-accent)]' : ''}`}
            strokeWidth={2}
          />
        </button>
      </div>

      {/* Optional dismissible Cold Start 3-genre picker */}
      {showColdStartBanner && (
        <section
          aria-label="Personalizar inicio"
          className="rounded-2xl border border-[var(--am-border)] bg-[var(--am-surface)] p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-[var(--am-text)]">
                Afina tu Inicio en segundos
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--am-text-secondary)]">
                Elige hasta 3 géneros favoritos para personalizar tus recomendaciones desde hoy.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissColdStart}
              aria-label="Ocultar sugerencia de géneros"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--am-text-tertiary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {COLD_START_GENRES.map((genre) => {
              const active = genreDraft.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleDraftGenre(genre)}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--am-accent)] text-white'
                      : 'border border-[var(--am-border)] bg-[var(--am-bg)] text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
          {genreDraft.length > 0 && (
            <div className="mt-3.5">
              <button
                type="button"
                onClick={() => setPreferredGenres(genreDraft)}
                className="rounded-lg bg-[var(--am-accent)] px-4 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
              >
                Guardar preferencias ({genreDraft.length}/3)
              </button>
            </div>
          )}
        </section>
      )}

      {/* Selecciones principales */}
      {data.picks.length > 0 && (
        <HorizontalCarousel title="Selecciones principales" gapClass="gap-4">
          {data.picks.map((pick, idx) => (
            <EditorialCard
              key={`${pick.id || pick.targetId}-${idx}`}
              pick={pick}
              onOpen={() => {
                if (pick.kind === 'track' && pick.track) {
                  playTrack(pick.track, [pick.track], 'home');
                } else if (pick.kind === 'album') {
                  navigate(
                    resolveCollectionRoute(pick.targetId, 'album', {
                      title: pick.title,
                      artist: pick.subtitle,
                    })
                  );
                } else if (pick.kind === 'playlist') {
                  navigate(
                    resolveCollectionRoute(pick.targetId, 'playlist', {
                      title: pick.title,
                      artist: pick.subtitle,
                    })
                  );
                }
              }}
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* 2. Selecciones rápidas para ti (4×3 matrix) */}
      <HitsMatrix title="Selecciones rápidas para ti" tracks={data.quickPicks} />

      {/* 3. Vuelve a escuchar / En bucle (if >= 2 played) */}
      {data.onRepeat.length >= 2 && (
        <HorizontalCarousel title="En bucle" gapClass="gap-4">
          {data.onRepeat.map((t, idx) => (
            <MediaCard
              key={`rep-${t.videoId}-${idx}`}
              title={t.title}
              subtitle={t.artist}
              cover={t.cover}
              isExplicit={t.isExplicit}
              onClick={() => playTrack(t, data.onRepeat, 'home')}
              onPlayClick={() => playTrack(t, data.onRepeat, 'home')}
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* 4. Artistas recomendados para ti (circular real portraits) */}
      {data.recommendedArtists && data.recommendedArtists.length > 0 && (
        <HorizontalCarousel title="Artistas recomendados para ti" gapClass="gap-5">
          {data.recommendedArtists.map((ar, idx) => (
            <button
              key={`rec-ar-${ar.browseId || ar.name}-${idx}`}
              type="button"
              onClick={() => void goToArtist({ name: ar.name, browseId: ar.browseId }, false)}
              className="group flex w-[138px] shrink-0 flex-col items-center gap-2.5 text-center sm:w-[152px]"
            >
              <div className="transition-transform duration-150 group-hover:scale-[1.03]">
                <ArtistAvatar
                  name={ar.name}
                  src={ar.cover}
                  sizeClass="h-[138px] w-[138px] sm:h-[152px] sm:w-[152px]"
                />
              </div>
              <div className="min-w-0 w-full">
                <p className="truncate text-[13.5px] font-semibold leading-snug text-[var(--am-text)] group-hover:underline">
                  {ar.name}
                </p>
                <p className="truncate text-[12px] text-[var(--am-text-secondary)]">
                  {ar.subscribers || 'Artista'}
                </p>
              </div>
            </button>
          ))}
        </HorizontalCarousel>
      )}

      {/* 5. Álbumes recomendados para ti (real MPREb_ albums) */}
      {data.recommendedAlbums && data.recommendedAlbums.length > 0 && (
        <HorizontalCarousel title="Álbumes recomendados para ti" gapClass="gap-4">
          {data.recommendedAlbums.map((alb, idx) => (
            <MediaCard
              key={`rec-alb-${alb.browseId || alb.title}-${idx}`}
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

      {/* 6. Hecho para ti (Personal Mixes) */}
      {data.mixes.length > 0 && (
        <HorizontalCarousel title="Hecho para ti" gapClass="gap-4">
          {data.mixes.map((mix) => (
            <MixCard
              key={mix.id}
              mix={mix}
              onPlay={() => {
                if (mix.tracks[0]) {
                  playTrack(mix.tracks[0], mix.tracks, 'mix');
                }
              }}
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* 7. Porque escuchaste a {Artista Top} */}
      {data.becauseOfArtist && data.becauseOfArtist.tracks.length > 0 && (
        <HorizontalCarousel
          title={`Porque escuchaste a ${data.becauseOfArtist.artistName}`}
          gapClass="gap-4"
        >
          {data.becauseOfArtist.tracks.map((t, idx) => (
            <MediaCard
              key={`because-${t.videoId}-${idx}`}
              title={t.title}
              subtitle={t.artist}
              cover={t.cover}
              isExplicit={t.isExplicit}
              onClick={() => playTrack(t, data.becauseOfArtist!.tracks, 'home')}
              onPlayClick={() => playTrack(t, data.becauseOfArtist!.tracks, 'home')}
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* 8. Éxitos en {País} */}
      <HitsMatrix title={`Éxitos en ${countryLabel}`} tracks={data.countryHits} />

      {/* 9. Nuevos lanzamientos (hide exact duplicates already shown in Álbumes recomendados) */}
      {(() => {
        const shownIds = new Set(
          (data.recommendedAlbums ?? []).map((a) => a.browseId || `${a.artist}|${a.title}`)
        );
        const distinctReleases = data.newReleases.filter(
          (a) => !shownIds.has(a.browseId || `${a.artist}|${a.title}`)
        );
        if (distinctReleases.length === 0) return null;
        return (
          <HorizontalCarousel title="Nuevos lanzamientos" gapClass="gap-4">
            {distinctReleases.map((alb, idx) => (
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
        );
      })()}

      {/* Tendencias globales */}
      <HitsMatrix title="Tendencias globales" tracks={data.globalTrending} />

      {/* Playlists para ti */}
      {data.editorialPlaylists.length > 0 && (
        <HorizontalCarousel title="Playlists para ti" gapClass="gap-4">
          {data.editorialPlaylists.map((pl, idx) => (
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

      {/* Escuchado recientemente */}
      {recentTracks.length > 0 && (
        <HorizontalCarousel title="Escuchado recientemente" gapClass="gap-4">
          {recentTracks.slice(0, 12).map((t, idx) => (
            <MediaCard
              key={`${t.videoId || `${t.artist}|${t.title}`}-${idx}`}
              title={t.title}
              subtitle={t.artist}
              cover={t.cover}
              isExplicit={t.isExplicit}
              onClick={() => playTrack(t, recentTracks, 'home')}
              onPlayClick={() => playTrack(t, recentTracks, 'home')}
            />
          ))}
        </HorizontalCarousel>
      )}
    </div>
  );
}
