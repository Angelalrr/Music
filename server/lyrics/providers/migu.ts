import { fetchJson, fetchText } from '../http.ts';
import { parseMrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface MiguSearchRes {
  musics?: Array<{
    copyrightId?: string;
    songName?: string;
    singerName?: string;
    lyrics?: string;
  }>;
}

export const miguProvider: LyricsProvider = {
  id: 'migu',
  name: 'Migu Music',
  tier: 1,
  defaultGranularity: 'word',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const search = await fetchJson<MiguSearchRes>(
      `https://m.music.migu.cn/migu/remoting/scr_search_tag?rows=5&type=2&keyword=${encodeURIComponent(q)}&pgc=1`,
      {
        signal,
        timeoutMs: 3400,
        headers: { Referer: 'https://m.music.migu.cn/' },
      }
    );
    const first = search?.musics?.[0];
    if (!first) return null;

    let raw = '';
    if (first.lyrics && first.lyrics.startsWith('https://')) {
      raw = (await fetchText(first.lyrics, { signal, timeoutMs: 3000 }).catch(() => null)) ?? '';
    }
    if (!raw && first.copyrightId) {
      const alt = await fetchJson<{ lyric?: string }>(
        `https://music.migu.cn/v3/api/music/audioPlayer/getLyric?copyrightId=${encodeURIComponent(first.copyrightId)}`,
        {
          signal,
          timeoutMs: 3000,
          headers: { Referer: 'https://music.migu.cn/' },
        }
      ).catch(() => null);
      raw = alt?.lyric ?? '';
    }
    if (!raw) return null;
    const parsed = parseMrc(raw);
    if (parsed.lines.length === 0) return null;
    return {
      lines: parsed.lines,
      mode: parsed.hasWordTimings ? 'word' : 'line',
      granularity: parsed.hasWordTimings ? 'word' : 'line',
      matchedTitle: first.songName,
      matchedArtist: first.singerName,
    };
  },
};
