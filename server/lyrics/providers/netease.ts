import { fetchJson } from '../http.ts';
import { mergeTranslationLrc, parseLrc, parseYrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface NeteaseSearchRes {
  result?: {
    songs?: Array<{
      id?: number;
      name?: string;
      artists?: Array<{ name?: string }>;
      duration?: number;
    }>;
  };
}

interface NeteaseLyricRes {
  yrc?: { lyric?: string };
  lrc?: { lyric?: string };
  tlyric?: { lyric?: string };
}

export const neteaseProvider: LyricsProvider = {
  id: 'netease',
  name: 'NetEase Cloud',
  tier: 1,
  defaultGranularity: 'syllable',
  async fetch(ctx, signal) {
    const query = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const search = await fetchJson<NeteaseSearchRes>(
      `https://music.163.com/api/search/get/web?type=1&limit=5&s=${encodeURIComponent(query)}`,
      {
        signal,
        timeoutMs: 3400,
        headers: {
          Referer: 'https://music.163.com/',
        },
      }
    );

    const songs = search?.result?.songs ?? [];
    if (songs.length === 0 || !songs[0].id) return null;
    const top = songs[0];

    const lyricData = await fetchJson<NeteaseLyricRes>(
      `https://music.163.com/api/song/lyric?id=${top.id}&lv=1&tv=1&yv=1`,
      {
        signal,
        timeoutMs: 3400,
        headers: {
          Referer: 'https://music.163.com/',
        },
      }
    );
    if (!lyricData) return null;

    const matchedDur = top.duration ? Math.round(top.duration / 1000) : undefined;
    const matchedArtist = top.artists?.map((a) => a.name).filter(Boolean).join(', ');
    const trans = lyricData.tlyric?.lyric ?? '';

    if (lyricData.yrc?.lyric) {
      const parsed = parseYrc(lyricData.yrc.lyric);
      if (parsed.lines.length > 0) {
        const merged = trans ? mergeTranslationLrc(parsed.lines, trans) : parsed.lines;
        return {
          lines: merged,
          mode: parsed.hasWordTimings ? 'word' : 'line',
          granularity: parsed.hasWordTimings ? 'syllable' : 'line',
          matchedTitle: top.name,
          matchedArtist,
          matchedDurationSec: matchedDur,
        };
      }
    }

    if (lyricData.lrc?.lyric) {
      const parsed = parseLrc(lyricData.lrc.lyric);
      if (parsed.length > 0) {
        const merged = trans ? mergeTranslationLrc(parsed, trans) : parsed;
        return {
          lines: merged,
          mode: 'line',
          granularity: 'line',
          matchedTitle: top.name,
          matchedArtist,
          matchedDurationSec: matchedDur,
        };
      }
    }
    return null;
  },
};
