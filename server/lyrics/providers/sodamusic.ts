import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface SodaSearchRes {
  result_groups?: Array<{
    data?: Array<{
      meta?: { item_type?: string };
      entity?: {
        track?: {
          id?: string;
          name?: string;
          duration?: number;
          artists?: Array<{ name?: string }>;
          lyric?: { content?: string; type?: string };
        };
      };
    }>;
  }>;
}

export const sodaMusicProvider: LyricsProvider = {
  id: 'sodamusic',
  name: 'SodaMusic',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const data = await fetchJson<SodaSearchRes>(
      `https://api.qishui.com/luna/pc/search/track?q=${encodeURIComponent(q)}&cursor=0&limit=5`,
      { signal, timeoutMs: 3400 }
    );
    const groups = data?.result_groups ?? [];
    for (const g of groups) {
      for (const item of g.data ?? []) {
        const track = item.entity?.track;
        const content = track?.lyric?.content;
        if (!content || content.trim().length < 20) continue;
        const parsed = parseAutoLyrics(content);
        if (!parsed) continue;
        return {
          ...parsed,
          matchedTitle: track?.name,
          matchedArtist: track?.artists?.map((a) => a.name).filter(Boolean).join(', '),
          matchedDurationSec: track?.duration ? Math.round(track.duration / 1000) : undefined,
        };
      }
    }
    return null;
  },
};
