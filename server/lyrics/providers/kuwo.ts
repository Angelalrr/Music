import { fetchJson } from '../http.ts';
import type { LyricLine, LyricsProvider } from '../types.ts';

interface KuwoSearchRes {
  abslist?: Array<{
    MUSICRID?: string;
    SONGNAME?: string;
    ARTIST?: string;
    DURATION?: string | number;
  }>;
}

interface KuwoLyricRes {
  data?: {
    lrclist?: Array<{
      lineLyric?: string;
      time?: string | number;
    }>;
  };
}

export const kuwoProvider: LyricsProvider = {
  id: 'kuwo',
  name: 'Kuwo',
  tier: 1,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const search = await fetchJson<KuwoSearchRes>(
      `https://search.kuwo.cn/r.s?all=${encodeURIComponent(q)}&ft=music&rformat=json&encoding=utf8&rn=5&pn=0&vipver=1&client=kt&mobi=1`,
      { signal, timeoutMs: 3400 }
    );
    const first = search?.abslist?.[0];
    if (!first?.MUSICRID) return null;
    const rid = first.MUSICRID.replace(/^MUSIC_/, '');

    const lyric = await fetchJson<KuwoLyricRes>(
      `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(rid)}&httpsStatus=1`,
      { signal, timeoutMs: 3200 }
    );
    const list = lyric?.data?.lrclist ?? [];
    if (list.length === 0) return null;

    const lines: LyricLine[] = [];
    for (const row of list) {
      const sec = Number(row.time);
      const text = String(row.lineLyric ?? '').trim();
      if (!Number.isFinite(sec) || sec < 0 || !text) continue;
      lines.push({
        time: Number(sec.toFixed(3)),
        startMs: Math.round(sec * 1000),
        text,
        lineMode: 'line',
      });
    }
    if (lines.length === 0) return null;

    return {
      lines,
      mode: 'line',
      granularity: 'line',
      matchedTitle: first.SONGNAME,
      matchedArtist: first.ARTIST,
      matchedDurationSec: first.DURATION ? Number(first.DURATION) : undefined,
    };
  },
};
