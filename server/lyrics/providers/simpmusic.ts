import { isValidVideoId } from '../../helpers.ts';
import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface SimpMusicRes {
  data?: Array<{
    videoId?: string;
    songTitle?: string;
    artistName?: string;
    durationSeconds?: number;
    richSyncLyrics?: string | null;
    syncedLyrics?: string | null;
    plainLyric?: string | null;
  }>;
  success?: boolean;
}

export const simpMusicProvider: LyricsProvider = {
  id: 'simpmusic',
  name: 'SimpMusic',
  tier: 1,
  defaultGranularity: 'word',
  async fetch(ctx, signal) {
    const parseItems = (data: SimpMusicRes | null) => {
      const items = data?.data;
      if (!Array.isArray(items) || items.length === 0) return null;
      for (const item of items.slice(0, 3)) {
        const raw = item.richSyncLyrics || item.syncedLyrics || item.plainLyric;
        if (!raw || raw.trim().length < 20) continue;
        const parsed = parseAutoLyrics(raw, item.richSyncLyrics ? 'elrc' : undefined);
        if (!parsed) continue;
        return {
          ...parsed,
          matchedTitle: item.songTitle,
          matchedArtist: item.artistName,
          matchedDurationSec: item.durationSeconds,
        };
      }
      return null;
    };

    if (ctx.videoId && isValidVideoId(ctx.videoId)) {
      const byVid = await fetchJson<SimpMusicRes>(
        `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(ctx.videoId)}`,
        { signal, timeoutMs: 3200 }
      ).catch(() => null);
      const hit = parseItems(byVid);
      if (hit) return hit;
    }

    const qs = new URLSearchParams({ q: `${ctx.cleanArtist} ${ctx.cleanTitle}` });
    const bySearch = await fetchJson<SimpMusicRes>(
      `https://api-lyrics.simpmusic.org/v1/search?${qs.toString()}`,
      { signal, timeoutMs: 3000 }
    ).catch(() => null);
    return parseItems(bySearch);
  },
};
