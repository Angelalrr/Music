import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface PaxAppleRes {
  content?: string | Array<{ text?: string; timestamp?: number; endtime?: number }>;
  ttml?: string;
  lyrics?: string;
  type?: string;
}

export const paxAppleProvider: LyricsProvider = {
  id: 'pax-apple',
  name: 'Pax Apple Music',
  tier: 1,
  defaultGranularity: 'syllable',
  optional: true,
  envHint: 'PAX_APPLE_ENABLED',
  isConfigured: () => process.env.PAX_APPLE_ENABLED === 'true',
  async fetch(ctx, signal) {
    const qs = new URLSearchParams({
      song: ctx.cleanTitle || ctx.title,
      artist: ctx.cleanArtist || ctx.artist,
    });
    if (ctx.album) qs.set('album', ctx.album);
    if (ctx.isrc) qs.set('isrc', ctx.isrc);

    const data = await fetchJson<PaxAppleRes>(
      `https://lyrics.paxsenix.org/apple-music/lyrics?${qs.toString()}`,
      { signal, timeoutMs: 3600 }
    );
    const raw = data?.ttml || data?.lyrics || (typeof data?.content === 'string' ? data.content : '');
    if (!raw || raw.trim().length < 20) return null;
    const parsed = parseAutoLyrics(raw, raw.includes('<tt') ? 'ttml' : undefined);
    if (!parsed) return null;
    return parsed;
  },
};
