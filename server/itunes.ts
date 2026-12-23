import { TTLCache, TTL } from './cache.ts';
import { formatDuration, upscaleArtwork, type NormalizedAlbum, type NormalizedTrack } from './helpers.ts';

const itunesCache = new TTLCache(300);

interface ITunesResult {
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
  trackExplicitness?: string;
  collectionExplicitness?: string;
  releaseDate?: string;
  collectionType?: string;
}

export async function fetchArtworkFallback(artist: string, title: string): Promise<string> {
  const query = `${artist} ${title}`.trim();
  if (!query) return '';
  const cacheKey = `art:${query.toLowerCase()}`;
  const cached = itunesCache.get<string>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://itunes.apple.com/search?media=music&entity=song&limit=3&country=PE&term=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const data = (await res.json()) as { results?: ITunesResult[] };
    const first = data.results?.[0];
    const art = first?.artworkUrl100 ? upscaleArtwork(first.artworkUrl100, 544) : '';
    itunesCache.set(cacheKey, art, TTL.ARTWORK);
    return art;
  } catch {
    return '';
  }
}

export async function searchItunesCatalog(term: string, limit = 16): Promise<{
  tracks: NormalizedTrack[];
  albums: NormalizedAlbum[];
}> {
  const cacheKey = `cat:${term.toLowerCase()}:${limit}`;
  const cached = itunesCache.get<{ tracks: NormalizedTrack[]; albums: NormalizedAlbum[] }>(cacheKey);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const url = `https://itunes.apple.com/search?media=music&entity=song&limit=${Math.min(limit, 25)}&country=PE&term=${encodeURIComponent(term)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { tracks: [], albums: [] };
    const data = (await res.json()) as { results?: ITunesResult[] };
    const items = data.results ?? [];

    const tracks: NormalizedTrack[] = [];
    const seenAlbums = new Set<number>();
    const albums: NormalizedAlbum[] = [];

    for (const it of items) {
      if (!it.trackName || !it.artistName) continue;
      const cover = it.artworkUrl100 ? upscaleArtwork(it.artworkUrl100, 544) : '';
      const coverHD = it.artworkUrl100 ? upscaleArtwork(it.artworkUrl100, 1200) : cover;
      const duration = it.trackTimeMillis ? Math.round(it.trackTimeMillis / 1000) : 0;
      tracks.push({
        videoId: '',
        title: it.trackName,
        artist: it.artistName,
        album: it.collectionName,
        duration,
        durationText: formatDuration(duration),
        cover,
        coverHD,
        isExplicit: it.trackExplicitness === 'explicit',
      });
      if (it.collectionId && it.collectionName && !seenAlbums.has(it.collectionId)) {
        seenAlbums.add(it.collectionId);
        albums.push({
          browseId: `itunes_${it.collectionId}`,
          title: it.collectionName,
          artist: it.artistName,
          year: it.releaseDate?.slice(0, 4),
          type: 'Álbum',
          cover,
          coverHD,
          isExplicit: it.collectionExplicitness === 'explicit',
        });
      }
    }

    const result = { tracks, albums };
    itunesCache.set(cacheKey, result, TTL.SEARCH);
    return result;
  } catch {
    return { tracks: [], albums: [] };
  }
}
