import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface MxmRes {
  message?: {
    body?: {
      richsync?: { richsync_body?: string };
      subtitle?: { subtitle_body?: string };
      lyrics?: { lyrics_body?: string };
    };
  };
}

export const musixmatchDirectProvider: LyricsProvider = {
  id: 'musixmatch-direct',
  name: 'Musixmatch API',
  tier: 1,
  defaultGranularity: 'word',
  optional: true,
  envHint: 'MUSIXMATCH_API_KEY',
  isConfigured: () => Boolean(process.env.MUSIXMATCH_API_KEY?.trim()),
  async fetch(ctx, signal) {
    const key = process.env.MUSIXMATCH_API_KEY?.trim();
    if (!key) return null;

    const qs = new URLSearchParams({
      apikey: key,
      q_track: ctx.cleanTitle || ctx.title,
      q_artist: ctx.cleanArtist || ctx.artist,
      subtitle_format: 'lrc',
    });
    const subRes = await fetchJson<MxmRes>(
      `https://api.musixmatch.com/ws/1.1/matcher.subtitle.get?${qs.toString()}`,
      { signal, timeoutMs: 3500 }
    );
    const subtitleBody = subRes?.message?.body?.subtitle?.subtitle_body;
    if (subtitleBody) {
      const parsed = parseAutoLyrics(subtitleBody, 'lrc');
      if (parsed) return parsed;
    }

    const lyrRes = await fetchJson<MxmRes>(
      `https://api.musixmatch.com/ws/1.1/matcher.lyrics.get?${qs.toString()}`,
      { signal, timeoutMs: 3500 }
    );
    const lyricsBody = lyrRes?.message?.body?.lyrics?.lyrics_body;
    if (lyricsBody) {
      const cleaned = lyricsBody.replace(/\*{5,}[\s\S]*$/m, '').trim();
      const parsed = parseAutoLyrics(cleaned, 'plain');
      if (parsed) return parsed;
    }
    return null;
  },
};
