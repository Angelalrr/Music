import { fetchJson } from '../http.ts';
import { parseLrc } from '../parsers.ts';
import type { LyricLine, LyricsProvider } from '../types.ts';

interface GenieSearchRes {
  DataSet?: {
    DATA?: Array<{
      SONG_ID?: string;
      SONG_NAME?: string;
      ARTIST_NAME?: string;
    }>;
  };
}

export const genieProvider: LyricsProvider = {
  id: 'genie',
  name: 'Genie Music',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const search = await fetchJson<GenieSearchRes>(
      `https://app.genie.co.kr/song/j_SearchSong.json?query=${encodeURIComponent(q)}&pg=1&pgSize=5`,
      { signal, timeoutMs: 3400 }
    );
    const song = search?.DataSet?.DATA?.[0];
    if (!song?.SONG_ID) return null;

    const lrcJson = await fetchJson<Record<string, string>>(
      `https://dn.genie.co.kr/app/purchase/get_msl.json?path=${encodeURIComponent(song.SONG_ID)}`,
      { signal, timeoutMs: 3200 }
    ).catch(() => null);

    if (!lrcJson) return null;
    const entries = Object.entries(lrcJson)
      .filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'string' && v.trim().length > 0)
      .map(([ms, text]) => ({
        ms: Number.parseInt(ms, 10),
        text: text.trim(),
      }))
      .sort((a, b) => a.ms - b.ms);

    if (entries.length > 0) {
      const lines: LyricLine[] = entries.map((e) => ({
        time: Number((e.ms / 1000).toFixed(3)),
        startMs: e.ms,
        text: e.text,
        lineMode: 'line',
      }));
      return {
        lines,
        mode: 'line',
        granularity: 'line',
        matchedTitle: song.SONG_NAME,
        matchedArtist: song.ARTIST_NAME,
      };
    }

    const joined = Object.values(lrcJson).join('\n');
    const parsed = parseLrc(joined);
    if (parsed.length === 0) return null;
    return {
      lines: parsed,
      mode: 'line',
      granularity: 'line',
      matchedTitle: song.SONG_NAME,
      matchedArtist: song.ARTIST_NAME,
    };
  },
};
