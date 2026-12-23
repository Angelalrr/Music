import { Fragment, useMemo, useRef } from 'react';
import type { Track } from '../types/music';
import { api } from '../utils/api';
import { getTrackArtists } from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';

interface ArtistLinksProps {
  track: Pick<Track, 'artist' | 'artistId' | 'artists'>;
  className?: string;
  linkClassName?: string;
  closeNowPlaying?: boolean;
}

const resolvedArtistCache = new Map<string, string>();

export function useNavigateToArtistCredit() {
  const navigate = useMusicStore((s) => s.navigate);
  const setNowPlayingOpen = useMusicStore((s) => s.setNowPlayingOpen);
  const showToast = useMusicStore((s) => s.showToast);
  const resolvingRef = useRef(false);

  return async (credit: { name: string; browseId?: string }, closeNowPlaying = true) => {
    const cleanName = credit.name.trim();
    if (!cleanName) return;

    if (closeNowPlaying) {
      // Closing Now Playing smoothly keeps YouTube audio playing untouched
      // and parks #yt-mount offscreen automatically via useYouTubePlayer effect.
      setNowPlayingOpen(false);
    }

    if (credit.browseId) {
      navigate({ name: 'artist', id: credit.browseId });
      return;
    }

    const cacheKey = cleanName.toLowerCase();
    const cached = resolvedArtistCache.get(cacheKey);
    if (cached) {
      navigate({ name: 'artist', id: cached });
      return;
    }

    if (resolvingRef.current) return;
    resolvingRef.current = true;
    try {
      const res = await api.search(cleanName, 'artists');
      const norm = cleanName.toLowerCase();
      const exact = res.artists.find((a) => a.name.toLowerCase().trim() === norm);
      const picked = exact ?? res.artists[0];
      if (picked?.browseId) {
        resolvedArtistCache.set(cacheKey, picked.browseId);
        navigate({ name: 'artist', id: picked.browseId });
      } else {
        navigate({ name: 'explore', query: cleanName, filter: 'artists' });
      }
    } catch {
      showToast({ message: `No se pudo abrir el perfil de ${cleanName}` });
    } finally {
      resolvingRef.current = false;
    }
  };
}

export function ArtistLinks({
  track,
  className = '',
  linkClassName = '',
  closeNowPlaying = true,
}: ArtistLinksProps) {
  const credits = useMemo(() => getTrackArtists(track), [track.artist, track.artistId, track.artists]);
  const goToArtist = useNavigateToArtistCredit();

  if (credits.length === 0) return null;

  return (
    <span className={`block min-w-0 truncate ${className}`}>
      {credits.map((credit, idx) => (
        <Fragment key={`${credit.name}-${credit.browseId ?? idx}`}>
          {idx > 0 && <span aria-hidden="true">, </span>}
          <button
            type="button"
            data-no-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void goToArtist(credit, closeNowPlaying);
            }}
            className={`inline max-w-full cursor-pointer border-0 bg-transparent p-0 text-left align-baseline font-inherit text-inherit transition-colors hover:underline focus:outline-none ${linkClassName}`}
          >
            {credit.name}
          </button>
        </Fragment>
      ))}
    </span>
  );
}
