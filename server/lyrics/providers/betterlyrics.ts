import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface BetterLyricsRes {
  ttml?: string;
  lyrics?: string;
  title?: string;
  artist?: string;
  duration?: number;
}

export const betterLyricsProvider: LyricsProvider = {
  id: 'betterlyrics',
  name: 'Better Lyrics',
  tier: 1,
  defaultGranularity: 'syllable',
  async fetch(ctx, signal) {
    const qs = new URLSearchParams({
      s: ctx.cleanTitle || ctx.title,
      a: ctx.cleanArtist || ctx.artist,
    });
    if (ctx.album) qs.set('al', ctx.album);
    if (ctx.durationSec > 0) qs.set('d', String(Math.round(ctx.durationSec)));

    const data = await fetchJson<BetterLyricsRes>(
      `https://lyrics-api.boidu.dev/getLyrics?${qs.toString()}`,
      { signal, timeoutMs: 3600 }
    );
    const raw = data?.ttml || data?.lyrics;
    if (!raw || raw.trim().length < 20) return null;
    const parsed = parseAutoLyrics(raw, raw.includes('<tt') ? 'ttml' : undefined);
    if (!parsed) return null;

    return {
      ...parsed,
      matchedTitle: data?.title,
      matchedArtist: data?.artist,
      matchedDurationSec: data?.duration,
      attribution: {
        label: 'Better Lyrics',
        url: 'https://better-lyrics.boidu.dev',
      },
    };
  },
};
