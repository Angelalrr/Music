import { fetchJson, fetchText } from '../http.ts';
import { parseLrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface ZingAcRes {
  data?: Array<{
    song?: Array<{
      id?: string;
      name?: string;
      artist?: string;
      duration?: string | number;
    }>;
  }>;
}

interface ZingLyricRes {
  data?: {
    file?: string;
    sentences?: Array<{
      words?: Array<{ startTime?: number; endTime?: number; data?: string }>;
    }>;
  };
}

export const zingMp3Provider: LyricsProvider = {
  id: 'zingmp3',
  name: 'ZingMP3',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const ac = await fetchJson<ZingAcRes>(
      `https://ac.zingmp3.vn/v1/web/ac-suggestions?query=${encodeURIComponent(q)}`,
      { signal, timeoutMs: 3200 }
    );
    const song = ac?.data?.[0]?.song?.[0];
    if (!song?.id) return null;

    const lyricInfo = await fetchJson<ZingLyricRes>(
      `https://zingmp3.vn/api/v2/lyric/get/lyric?id=${encodeURIComponent(song.id)}`,
      { signal, timeoutMs: 3200 }
    ).catch(() => null);

    if (lyricInfo?.data?.file && lyricInfo.data.file.startsWith('https://')) {
      const lrcRaw = await fetchText(lyricInfo.data.file, { signal, timeoutMs: 3000 }).catch(() => null);
      if (lrcRaw) {
        const lines = parseLrc(lrcRaw);
        if (lines.length > 0) {
          return {
            lines,
            mode: 'line',
            granularity: 'line',
            matchedTitle: song.name,
            matchedArtist: song.artist,
            matchedDurationSec: song.duration ? Number(song.duration) : undefined,
          };
        }
      }
    }
    return null;
  },
};
