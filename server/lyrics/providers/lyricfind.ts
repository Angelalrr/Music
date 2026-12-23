import { fetchJson } from '../http.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LyricFindSearchRes {
  tracks?: Array<{
    slug?: string;
    title?: string;
    artist?: { name?: string };
    snippet?: string;
    lyrics?: string;
  }>;
}

export const lyricFindProvider: LyricsProvider = {
  id: 'lyricfind',
  name: 'LyricFind',
  tier: 3,
  defaultGranularity: 'plain',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanArtist} ${ctx.cleanTitle}`.trim();
    const data = await fetchJson<LyricFindSearchRes>(
      `https://lyrics.lyricfind.com/api/search?reqtype=default&territory=US&searchtype=track&all=${encodeURIComponent(q)}&limit=3`,
      { signal, timeoutMs: 3400 }
    );
    const first = data?.tracks?.[0];
    if (!first) return null;
    const raw = first.lyrics || '';
    if (!raw || raw.trim().length < 40) return null;
    const lines = parsePlainText(raw);
    if (lines.length < 4) return null;
    return {
      lines,
      mode: 'plain',
      granularity: 'plain',
      matchedTitle: first.title,
      matchedArtist: first.artist?.name,
    };
  },
};
