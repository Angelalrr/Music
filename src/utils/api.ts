import type {
  AlbumDetail,
  ArtistDetail,
  CategoryTileItem,
  CountryCode,
  HomeData,
  LyricAlternative,
  LyricsAggregatedResponse,
  LyricsProviderStatus,
  PersonalizedHomeData,
  PlaylistDetail,
  ResolvedArtistAvatarItem,
  SearchData,
  SearchFilter,
  TasteSnapshot,
  Track,
} from '../types/music';
import type { MotionArtworkApiResponse } from './motionArtworkHelpers';

interface ApiOk {
  ok: true;
}
interface ApiErr {
  ok: false;
  error: string;
}

async function apiGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const data = (await res.json()) as (T & ApiOk) | ApiErr;
  if (!res.ok || !data.ok) {
    throw new Error((data as ApiErr).error || `Error ${res.status}`);
  }
  return data;
}

export const api = {
  health(signal?: AbortSignal) {
    return apiGet<{ ready: boolean; gemini: boolean; error: string | null }>('/api/health', signal);
  },

  geo(signal?: AbortSignal) {
    return apiGet<{ country: CountryCode | null; source: string }>('/api/geo', signal);
  },

  home(signal?: AbortSignal) {
    return apiGet<HomeData>('/api/home', signal);
  },

  async personalizedHome(
    payload: TasteSnapshot & { favorites?: Track[]; forceRefresh?: boolean },
    signal?: AbortSignal
  ): Promise<PersonalizedHomeData> {
    const res = await fetch('/api/home/personalized', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    const data = (await res.json()) as (PersonalizedHomeData & ApiOk) | ApiErr;
    if (!res.ok || !data.ok) {
      throw new Error((data as ApiErr).error || `Error ${res.status}`);
    }
    return data;
  },

  suggest(q: string, signal?: AbortSignal) {
    return apiGet<{ suggestions: string[] }>(`/api/suggest?q=${encodeURIComponent(q)}`, signal);
  },

  search(q: string, filter: SearchFilter = 'all', signal?: AbortSignal) {
    return apiGet<SearchData>(
      `/api/search?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
      signal
    );
  },

  album(
    id: string,
    opts?: { title?: string; artist?: string; type?: string },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (opts?.title) qs.set('title', opts.title);
    if (opts?.artist) qs.set('artist', opts.artist);
    if (opts?.type) qs.set('type', opts.type);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiGet<{ album: AlbumDetail }>(`/api/album/${encodeURIComponent(id)}${suffix}`, signal);
  },

  artist(id: string, signal?: AbortSignal) {
    return apiGet<{ artist: ArtistDetail }>(`/api/artist/${encodeURIComponent(id)}`, signal);
  },

  playlist(id: string, signal?: AbortSignal) {
    return apiGet<{ playlist: PlaylistDetail }>(`/api/playlist/${encodeURIComponent(id)}`, signal);
  },

  watch(videoId: string, signal?: AbortSignal) {
    return apiGet<{ queue: Track[]; lyricsTab?: string }>(
      `/api/watch/${encodeURIComponent(videoId)}`,
      signal
    );
  },

  categories(signal?: AbortSignal) {
    return apiGet<{ categories: CategoryTileItem[] }>('/api/categories', signal);
  },

  async artistAvatars(
    artists: Array<{ name: string; browseId?: string }>,
    signal?: AbortSignal
  ): Promise<Record<string, ResolvedArtistAvatarItem>> {
    const res = await fetch('/api/artists/avatars', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ artists }),
      signal,
    });
    const data = (await res.json()) as
      | { ok: true; avatars: Record<string, ResolvedArtistAvatarItem> }
      | ApiErr;
    if (!res.ok || !data.ok) {
      throw new Error((data as ApiErr).error || `Error ${res.status}`);
    }
    return data.avatars;
  },

  playlistRecommendations(seeds: string[], exclude: string[] = [], signal?: AbortSignal) {
    const qs = new URLSearchParams();
    qs.set('seeds', seeds.slice(0, 3).join(','));
    if (exclude.length > 0) qs.set('exclude', exclude.slice(0, 80).join(','));
    return apiGet<{ tracks: Track[] }>(`/api/playlist-recommendations?${qs.toString()}`, signal);
  },

  async smartRecommendations(input: {
    contextType: 'playlist' | 'album';
    contextTitle: string;
    contextArtists: { name: string; browseId?: string }[];
    contextTrackIds: string[];
    userTopArtists: { name: string; browseId?: string }[];
    userTopTrackIds: string[];
    favoriteIds: string[];
    preferredGenres: string[];
    country: string;
    excludeIds: string[];
    limit: number;
  }, signal?: AbortSignal) {
    const res = await fetch('/api/recommendations/smart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const txt = await res.text();
      console.error('smartRecommendations non-JSON', res.url, res.status, txt.slice(0, 200));
      throw new Error(`Respuesta no JSON (${res.status})`);
    }
    const data = (await res.json()) as any;
    if (!res.ok || !data.ok) throw new Error((data as { error?: string }).error || `Error ${res.status}`);
    return data as { ok: true; tracks: Track[]; stats: Record<string, number> };
  },

  lyrics(
    params: {
      artist: string;
      title: string;
      album?: string;
      duration?: number;
      videoId?: string;
      provider?: string;
      disabled?: string[];
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams({
      artist: params.artist,
      title: params.title,
    });
    if (params.album) qs.set('album', params.album);
    if (params.duration) qs.set('duration', String(params.duration));
    if (params.videoId) qs.set('videoId', params.videoId);
    if (params.provider) qs.set('provider', params.provider);
    if (params.disabled && params.disabled.length > 0) {
      qs.set('disabled', params.disabled.join(','));
    }
    return apiGet<LyricsAggregatedResponse>(`/api/lyrics?${qs.toString()}`, signal);
  },

  lyricsAlternatives(key: string, signal?: AbortSignal) {
    return apiGet<{ alternatives: LyricAlternative[]; sweepPending: boolean }>(
      `/api/lyrics/alternatives?key=${encodeURIComponent(key)}`,
      signal
    );
  },

  lyricsProviders(signal?: AbortSignal) {
    return apiGet<{ providers: LyricsProviderStatus[] }>('/api/lyrics/providers', signal);
  },

  async testLyricsProvider(id: string, signal?: AbortSignal) {
    const res = await fetch(`/api/lyrics/providers/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      signal,
    });
    const data = (await res.json()) as
      | {
          ok: true;
          result: {
            id: string;
            ok: boolean;
            latencyMs: number;
            mode?: string;
            granularity?: string;
            error?: string;
          };
        }
      | ApiErr;
    if (!res.ok || !data.ok) {
      throw new Error((data as ApiErr).error || 'Error probando proveedor.');
    }
    return data.result;
  },

  resolveTrack(artist: string, title: string, signal?: AbortSignal) {
    const qs = new URLSearchParams({ artist, title });
    return apiGet<{
      videoId: string;
      alternatives: Array<{ videoId: string; title: string; artist: string }>;
    }>(`/api/resolve-track?${qs.toString()}`, signal);
  },

  resolveAlt(artist: string, title: string, excludeIds: string[], signal?: AbortSignal) {
    const qs = new URLSearchParams({
      artist,
      title,
      exclude: excludeIds.join(','),
    });
    return apiGet<{ alternatives: Array<{ videoId: string; title: string; artist: string }> }>(
      `/api/resolve-alt?${qs.toString()}`,
      signal
    );
  },

  artworkFallback(artist: string, title: string, signal?: AbortSignal) {
    const qs = new URLSearchParams({ artist, title });
    return apiGet<{ cover: string }>(`/api/artwork-fallback?${qs.toString()}`, signal);
  },

  motionArtwork(
    params: {
      artist: string;
      title: string;
      album?: string;
      duration?: number;
      albumId?: string;
      order?: string[];
      aspect?: 'square' | 'vertical';
      allowVerticalInSquare?: boolean;
    },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.artist) qs.set('artist', params.artist);
    if (params.title) qs.set('title', params.title);
    if (params.album) qs.set('album', params.album);
    if (params.duration && Number.isFinite(params.duration) && params.duration > 0) {
      qs.set('duration', String(Math.round(params.duration)));
    }
    if (params.albumId) qs.set('albumId', params.albumId);
    if (params.order && params.order.length > 0) qs.set('order', params.order.join(','));
    qs.set('aspect', params.aspect === 'vertical' ? 'vertical' : 'square');
    qs.set('allowVerticalInSquare', params.allowVerticalInSquare ? 'true' : 'false');

    return apiGet<MotionArtworkApiResponse>(`/api/artwork/motion?${qs.toString()}`, signal);
  },

  async clearMotionArtworkCache(signal?: AbortSignal) {
    const res = await fetch('/api/artwork/clear-cache', {
      method: 'POST',
      signal,
    });
    const data = (await res.json()) as { ok: true } | ApiErr;
    if (!res.ok || !data.ok) {
      throw new Error((data as ApiErr).error || 'No se pudo limpiar la caché.');
    }
    return true;
  },

  async importPlaylist(url: string, signal?: AbortSignal) {
    const res = await fetch('/api/import/playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const txt = await res.text();
      console.error('importPlaylist non-JSON', res.url, res.status, txt.slice(0, 200));
      throw new Error(`Respuesta no JSON (${res.status})`);
    }
    const data = (await res.json()) as any;
    if (!res.ok || !data.ok) {
      console.error('importPlaylist failed', res.url, res.status, JSON.stringify(data).slice(0, 200));
      throw new Error((data as ApiErr).error || `Error ${res.status}`);
    }
    return data;
  },

  async resolveImportedTracks(tracks: Array<{ title: string; artist: string; album?: string }>, signal?: AbortSignal) {
    const res = await fetch('/api/import/resolve-tracks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks }),
      signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const txt = await res.text();
      console.error('resolveImportedTracks non-JSON', res.url, res.status, txt.slice(0, 200));
      throw new Error(`Respuesta no JSON (${res.status})`);
    }
    const data = (await res.json()) as any;
    if (!res.ok || !data.ok) throw new Error((data as ApiErr).error || `Error ${res.status}`);
    return data.tracks as Track[];
  },

  async createAiPlaylist(prompt: string, signal?: AbortSignal) {
    const res = await fetch('/api/ai-playlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal,
    });
    const data = (await res.json()) as
      | { ok: true; playlist: { name: string; description: string; tracks: Track[] } }
      | ApiErr;
    if (!res.ok || !data.ok) {
      throw new Error((data as ApiErr).error || 'No se pudo generar la playlist.');
    }
    return data.playlist;
  },
};
