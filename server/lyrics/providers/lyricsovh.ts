import { fetchJson } from '../http.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LyricsOvhRes {
  lyrics?: string;
}

export const lyricsOvhProvider: LyricsProvider = {
  id: 'lyricsovh',
  name: 'Lyrics.ovh',
  tier: 3,
  defaultGranularity: 'plain',
  async fetch(ctx, signal) {
    const artist = encodeURIComponent(ctx.cleanArtist || ctx.artist);
    const title = encodeURIComponent(ctx.cleanTitle || ctx.title);
    const data = await fetchJson<LyricsOvhRes>(
      `https://api.lyrics.ovh/v1/${artist}/${title}`,
      { signal, timeoutMs: 3200 }
    );
    if (!data?.lyrics || data.lyrics.trim().length < 20) return null;

    const cleaned = data.lyrics.replace(/^Paroles de la chanson[^\n]*\n+/i, '').trim();
    const lines = parsePlainText(cleaned);
    if (lines.length < 4) return null;

    return {
      lines,
      mode: 'plain',
      granularity: 'plain',
    };
  },
};
