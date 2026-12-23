import { useEffect, useState } from 'react';
import { Play, Radio } from 'lucide-react';
import type { ArtistDetail } from '../types/music';
import { api } from '../utils/api';
import { resolveCollectionRoute } from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { HorizontalCarousel } from '../components/HorizontalCarousel';
import { CompactTrackRow, MediaCard } from '../components/TrackItems';
import { DetailSkeleton } from '../components/Skeletons';
import { GlassButton } from '../components/liquid-glass';

export function ArtistPage({ artistId }: { artistId: string }) {
  const [artist, setArtist] = useState<ArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const createStation = useMusicStore((s) => s.createStation);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .artist(artistId, controller.signal)
      .then((res) => {
        setArtist(res.artist);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar el artista.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [artistId]);

  if (loading) return <DetailSkeleton />;

  if (error || !artist) {
    return (
      <div className="py-20 text-center">
        <p className="text-[15px] font-medium text-[var(--am-text-secondary)]">
          {error || 'Artista no disponible.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-10 pb-36">
      {/* Panoramic cinematic banner */}
      <div className="relative -mx-4 -mt-[52px] h-[300px] overflow-hidden sm:-mx-6 sm:h-[360px] lg:-mx-8 lg:h-[400px]">
        {artist.banner ? (
          <img
            src={artist.banner}
            alt={artist.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-neutral-700 to-neutral-900" />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#1f1f1f] via-black/35 to-black/15"
        />

        <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 px-4 pb-6 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              if (artist.topSongs[0]) playTrack(artist.topSongs[0], artist.topSongs, 'artist');
            }}
            aria-label={`Reproducir ${artist.name}`}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--am-accent)] text-white shadow-xl transition-transform duration-150 hover:scale-105 hover:bg-[var(--am-accent-hover)]"
          >
            <Play className="ml-0.5 h-5 w-5 fill-white" strokeWidth={1.8} />
          </button>

          <div className="min-w-0 flex-1 text-white">
            <h1 className="truncate text-[clamp(2rem,4.5vw,2.9rem)] font-extrabold leading-none tracking-[-0.035em]">
              {artist.name}
            </h1>
            {artist.subscribers && (
              <p className="mt-1.5 text-[13.5px] font-medium text-white/75">
                {artist.subscribers}
              </p>
            )}
          </div>

          <GlassButton
            type="button"
            material="clear"
            size="sm"
            tint={0.28}
            icon={<Radio className="h-3.5 w-3.5" strokeWidth={2} />}
            iconPosition="start"
            onClick={() => {
              void createStation({
                artistId: artist.browseId,
                artistName: artist.name,
                topTracks: artist.topSongs,
              });
            }}
            className="shrink-0 bg-white/15 text-white hover:bg-white/25"
          >
            <span className="max-sm:hidden">Crear estación</span>
            <span className="sm:hidden">Estación</span>
          </GlassButton>
        </div>
      </div>

      {/* Popular songs matrix */}
      {artist.topSongs.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Canciones populares
          </h2>
          <div className="grid grid-cols-1 gap-x-8 gap-y-0.5 md:grid-cols-2">
            {artist.topSongs.slice(0, 10).map((track, idx) => (
              <CompactTrackRow
                key={`${track.videoId || `${track.artist}|${track.title}`}-${idx}`}
                track={track}
                contextQueue={artist.topSongs}
                startRadio={true}
              />
            ))}
          </div>
        </section>
      )}

      {/* Albums carousel */}
      {artist.albums.length > 0 && (
        <HorizontalCarousel title="Álbumes" gapClass="gap-4">
          {artist.albums.map((alb, idx) => (
            <MediaCard
              key={`${alb.browseId || alb.title}-${idx}`}
              title={alb.title}
              subtitle={alb.year || alb.type}
              cover={alb.cover}
              isExplicit={alb.isExplicit}
              onClick={() =>
                navigate(
                  resolveCollectionRoute(alb.browseId, 'album', {
                    title: alb.title,
                    artist: alb.artist || artist.name,
                  })
                )
              }
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* Singles & EPs */}
      {artist.singles.length > 0 && (
        <HorizontalCarousel title="Sencillos y EP" gapClass="gap-4">
          {artist.singles.map((alb, idx) => (
            <MediaCard
              key={`${alb.browseId || alb.title}-${idx}`}
              title={alb.title}
              subtitle={alb.year || 'Sencillo'}
              cover={alb.cover}
              isExplicit={alb.isExplicit}
              onClick={() =>
                navigate(
                  resolveCollectionRoute(alb.browseId, 'album', {
                    title: alb.title,
                    artist: alb.artist || artist.name,
                  })
                )
              }
            />
          ))}
        </HorizontalCarousel>
      )}

      {/* Bio */}
      {artist.description && (
        <section className="max-w-3xl space-y-2 border-t border-[var(--am-border)] pt-6">
          <h2 className="text-[17px] font-bold text-[var(--am-text)]">Acerca de {artist.name}</h2>
          <p className="text-[13.5px] leading-relaxed text-[var(--am-text-secondary)]">
            {artist.description}
          </p>
        </section>
      )}
    </div>
  );
}
