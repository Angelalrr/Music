import { TTLCache } from '../cache.ts';
import { fetchJson } from './http.ts';
import { levenshteinSimilarity } from './matcher.ts';

export interface EnrichedMetadata {
  isrc?: string;
  album?: string;
  year?: string;
  durationSec?: number;
}

const enrichCache = new TTLCache<EnrichedMetadata>(600);

interface ItunesSearchResult {
  results?: Array<{
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    releaseDate?: string;
    trackTimeMillis?: number;
    isrc?: string;
  }>;
}

interface DeezerSearchResult {
  data?: Array<{
    title?: string;
    duration?: number;
    artist?: { name?: string };
    album?: { title?: string };
    isrc?: string;
  }>;
}

export async function enrichTrackMetadata(
  artist: string,
  title: string,
  hintDuration?: number
): Promise<EnrichedMetadata> {
  const key = `${artist.toLowerCase().trim()}|${title.toLowerCase().trim()}`;
  const cached = enrichCache.get<EnrichedMetadata>(key);
  if (cached) return cached;

  const out: EnrichedMetadata = {};

  // 1. iTunes Search API (fast album, year, duration)
  try {
    const query = `${artist} ${title}`.trim();
    const data = await fetchJson<ItunesSearchResult>(
      `https://itunes.apple.com/search?media=music&entity=song&limit=5&term=${encodeURIComponent(query)}`,
      { timeoutMs: 2400 }
    );
    const items = data?.results ?? [];
    const best = items.find((item) => {
      const tSim = levenshteinSimilarity(title, item.trackName ?? '');
      const aSim = levenshteinSimilarity(artist, item.artistName ?? '');
      return tSim >= 0.65 && aSim >= 0.45;
    }) ?? items[0];

    if (best) {
      if (best.collectionName) out.album = best.collectionName;
      if (best.releaseDate) out.year = best.releaseDate.slice(0, 4);
      if (best.trackTimeMillis && best.trackTimeMillis > 0) {
        out.durationSec = Math.round(best.trackTimeMillis / 1000);
      }
      if (best.isrc) out.isrc = best.isrc;
    }
  } catch {
    // Silent fallback to Deezer
  }

  // 2. Deezer public API (fills missing ISRC + duration)
  if (!out.isrc) {
    try {
      const q = `artist:"${artist}" track:"${title}"`;
      const data = await fetchJson<DeezerSearchResult>(
        `https://api.deezer.com/search?limit=5&q=${encodeURIComponent(q)}`,
        { timeoutMs: 2400 }
      );
      let items = data?.data ?? [];
      if (items.length === 0) {
        const broad = await fetchJson<DeezerSearchResult>(
          `https://api.deezer.com/search?limit=5&q=${encodeURIComponent(`${artist} ${title}`)}`,
          { timeoutMs: 2200 }
        );
        items = broad?.data ?? [];
      }
      const best = items.find((item) => {
        const tSim = levenshteinSimilarity(title, item.title ?? '');
        const aSim = levenshteinSimilarity(artist, item.artist?.name ?? '');
        return tSim >= 0.65 && aSim >= 0.45;
      });
      if (best) {
        if (best.isrc) out.isrc = best.isrc;
        if (!out.album && best.album?.title) out.album = best.album.title;
        if (!out.durationSec && best.duration && best.duration > 0) out.durationSec = best.duration;
      }
    } catch {
      // Optional enrichment
    }
  }

  if (!out.durationSec && hintDuration && hintDuration > 0) {
    out.durationSec = Math.round(hintDuration);
  }

  enrichCache.set(key, out, 2 * 60 * 60 * 1000);
  return out;
}
