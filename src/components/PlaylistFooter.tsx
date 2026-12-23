import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import type { Track } from '../types/music';
import { api } from '../utils/api';
import {
  collectPlaylistArtists,
  formatPlaylistDuration,
  isValidYoutubeVideoId,
  type PlaylistArtistEntry,
} from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { haptic } from '../utils/haptics';
import { Artwork } from './Artwork';
import { ArtistAvatar } from './ArtistAvatar';
import { ExplicitBadge } from './ExplicitBadge';
import { useNavigateToArtistCredit } from './ArtistLinks';

interface PlaylistFooterProps {
  tracks: Track[];
  mode: 'user-playlist' | 'favorites';
  playlistId?: string;
}

const artistAvatarCache = new Map<string, { browseId?: string; avatarUrl: string }>();

function normArtistKey(name: string): string {
  return (name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function PlaylistFooter({ tracks, mode, playlistId }: PlaylistFooterProps) {
  const playTrack = useMusicStore((s) => s.playTrack);
  const addTrackToPlaylist = useMusicStore((s) => s.addTrackToPlaylist);
  const removeTrackFromPlaylist = useMusicStore((s) => s.removeTrackFromPlaylist);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);
  const showToast = useMusicStore((s) => s.showToast);
  const goToArtist = useNavigateToArtistCredit();

  const artists = useMemo(() => collectPlaylistArtists(tracks, 12), [tracks]);
  const summaryText = useMemo(() => formatPlaylistDuration(tracks), [tracks]);

  const [artistAvatars, setArtistAvatars] = useState<
    Record<string, { browseId?: string; avatarUrl: string }>
  >({});
  const [avatarsLoading, setAvatarsLoading] = useState(false);
  const [recs, setRecs] = useState<Track[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const recAbortRef = useRef<AbortController | null>(null);

  // Hydrate REAL circular artist portraits in one batched request (YouTube Music + Deezer fallback)
  useEffect(() => {
    if (artists.length === 0) return;
    const controller = new AbortController();

    const cachedBatch: Record<string, { browseId?: string; avatarUrl: string }> = {};
    const pending: Array<{ name: string; browseId?: string }> = [];

    for (const a of artists) {
      const k = normArtistKey(a.name);
      const cached = (a.browseId && artistAvatarCache.get(a.browseId)) || artistAvatarCache.get(k);
      if (cached) {
        cachedBatch[k] = cached;
        if (a.browseId) cachedBatch[a.browseId] = cached;
      } else {
        pending.push({ name: a.name, browseId: a.browseId });
      }
    }

    if (Object.keys(cachedBatch).length > 0) {
      setArtistAvatars((prev) => ({ ...prev, ...cachedBatch }));
    }

    if (pending.length === 0) {
      setAvatarsLoading(false);
      return () => controller.abort();
    }

    setAvatarsLoading(true);
    api
      .artistAvatars(pending, controller.signal)
      .then((map) => {
        if (controller.signal.aborted) return;
        for (const [k, val] of Object.entries(map)) {
          artistAvatarCache.set(k, val);
        }
        setArtistAvatars((prev) => ({ ...prev, ...map }));
        setAvatarsLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvatarsLoading(false);
      });

    return () => controller.abort();
  }, [artists]);

  const seedIds = useMemo(() => {
    const valid = tracks.map((t) => t.videoId).filter((id) => isValidYoutubeVideoId(id));
    if (valid.length <= 3) return valid;
    // Rotate picks slightly when user hits Actualizar
    const offset = (refreshTick * 2) % valid.length;
    const out: string[] = [];
    for (let i = 0; i < valid.length && out.length < 3; i += 1) {
      const candidate = valid[(offset + i) % valid.length];
      if (!out.includes(candidate)) out.push(candidate);
    }
    return out;
  }, [tracks, refreshTick]);

  const excludeKey = useMemo(
    () =>
      tracks
        .map((t) => t.videoId)
        .filter(Boolean)
        .join(','),
    [tracks]
  );

  const seedKey = seedIds.join(',');

  // Fetch recommendations when seeds or refresh tick change
  useEffect(() => {
    if (seedIds.length === 0) {
      setRecs([]);
      return;
    }
    if (recAbortRef.current) recAbortRef.current.abort();
    const controller = new AbortController();
    recAbortRef.current = controller;

    setRecsLoading(true);
    const excludeList = excludeKey ? excludeKey.split(',') : [];
    api
      .playlistRecommendations(seedIds, excludeList, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setRecs(res.tracks);
        setRecsLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setRecsLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, refreshTick]);

  // Filter out tracks already added to playlist immediately
  const visibleRecs = useMemo(() => {
    const existing = new Set(tracks.map((t) => t.videoId));
    return recs.filter((t) => !existing.has(t.videoId)).slice(0, 10);
  }, [recs, tracks]);

  const handleAddTrack = (track: Track) => {
    haptic(10);
    if (mode === 'user-playlist' && playlistId) {
      addTrackToPlaylist(playlistId, track);
      showToast({
        message: `Agregada "${track.title}"`,
        actionLabel: 'Deshacer',
        onAction: () => removeTrackFromPlaylist(playlistId, track.videoId),
      });
    } else if (mode === 'favorites') {
      toggleFavorite(track);
      showToast({
        message: `Agregada "${track.title}" a Favoritos`,
        actionLabel: 'Deshacer',
        onAction: () => toggleFavorite(track),
      });
    }
  };

  if (tracks.length === 0) return null;

  return (
    <section className="mt-10 border-t border-[var(--am-border)] pt-8">
      {/* End of playlist summary */}
      <div className="mb-10 text-center">
        <p className="text-[13px] font-semibold tracking-[0.01em] text-[var(--am-text-secondary)]">
          Fin de la playlist
        </p>
        <p className="mt-1 tabular-nums text-[12.5px] font-medium text-[var(--am-text-tertiary)]">
          {summaryText}
        </p>
      </div>

      {/* Artists in this playlist */}
      {artists.length > 0 && (
        <div className="mb-10 space-y-3.5">
          <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Artistas en esta playlist
          </h2>
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2">
            {artists.map((ar: PlaylistArtistEntry) => {
              const key = normArtistKey(ar.name);
              const resolved = (ar.browseId && artistAvatars[ar.browseId]) || artistAvatars[key];
              const targetBrowseId = resolved?.browseId || ar.browseId;
              return (
                <button
                  key={`${ar.name}-${ar.browseId ?? 'lookup'}`}
                  type="button"
                  onClick={() => void goToArtist({ name: ar.name, browseId: targetBrowseId }, false)}
                  className="group flex w-[92px] shrink-0 flex-col items-center gap-2 text-center"
                >
                  <div className="transition-transform duration-150 group-hover:scale-[1.04]">
                    <ArtistAvatar
                      name={ar.name}
                      src={resolved?.avatarUrl}
                      loading={avatarsLoading && !resolved}
                      sizeClass="h-[80px] w-[80px]"
                    />
                  </div>
                  <span className="line-clamp-2 w-full text-[12.5px] font-medium leading-tight text-[var(--am-text)] group-hover:text-[var(--am-accent)]">
                    {ar.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Recommended songs */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
            Canciones recomendadas
          </h2>
          <button
            type="button"
            disabled={recsLoading}
            onClick={() => {
              haptic(8);
              setRefreshTick((t) => t + 1);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--am-surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)] disabled:opacity-55"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${recsLoading ? 'animate-spin text-[var(--am-accent)]' : ''}`}
              strokeWidth={2.2}
            />
            <span>Actualizar</span>
          </button>
        </div>

        {recsLoading && visibleRecs.length === 0 ? (
          <div className="flex items-center gap-2 py-8 text-[13px] text-[var(--am-text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--am-accent)]" strokeWidth={2} />
            <span>Buscando canciones similares...</span>
          </div>
        ) : visibleRecs.length === 0 ? (
          <p className="py-6 text-[13.5px] text-[var(--am-text-secondary)]">
            No hay nuevas recomendaciones por ahora. Pulsa Actualizar para probar con otras pistas.
          </p>
        ) : (
          <div className="divide-y divide-[var(--am-border)]">
            {visibleRecs.map((track) => (
              <div
                key={track.videoId}
                className="group flex h-[60px] items-center gap-3 px-1 transition-colors hover:bg-[var(--am-surface-hover)]"
              >
                <button
                  type="button"
                  onClick={() => playTrack(track, visibleRecs, 'playlist')}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <Artwork
                    src={track.cover}
                    alt={track.title}
                    rounded="rounded-[7px]"
                    className="h-11 w-11 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[14px] font-medium text-[var(--am-text)]">
                        {track.title}
                      </span>
                      {track.isExplicit && <ExplicitBadge />}
                    </div>
                    <p className="truncate text-[12px] text-[var(--am-text-secondary)]">
                      {track.artist}
                    </p>
                  </div>
                </button>

                <span className="hidden w-11 shrink-0 text-right tabular-nums text-[12px] text-[var(--am-text-tertiary)] sm:block">
                  {track.durationText}
                </span>

                <button
                  type="button"
                  aria-label={`Agregar ${track.title}`}
                  onClick={() => handleAddTrack(track)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[var(--am-accent)] shadow-[0_2px_8px_rgba(0,0,0,0.08)] backdrop-blur-md transition-colors duration-150 hover:border-transparent hover:bg-[var(--am-accent)] hover:text-white active:scale-95 dark:border-white/15 dark:bg-white/10 dark:text-[var(--am-accent)] dark:hover:bg-[var(--am-accent)] dark:hover:text-white"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.4} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
