import { fetchJson } from '../http.ts';
import { decryptKrcBase64, parseKrc, parseLrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface KugouSearchRes {
  candidates?: Array<{
    id?: string;
    accesskey?: string;
    song?: string;
    singer?: string;
    duration?: number;
  }>;
}

interface KugouDownloadRes {
  content?: string;
  fmt?: string;
}

export const kugouProvider: LyricsProvider = {
  id: 'kugou',
  name: 'KuGou',
  tier: 1,
  defaultGranularity: 'syllable',
  async fetch(ctx, signal) {
    const keyword = `${ctx.cleanArtist} - ${ctx.cleanTitle}`.trim();
    const qs = new URLSearchParams({
      ver: '1',
      man: 'yes',
      client: 'pc',
      keyword,
    });
    if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec * 1000)));

    const search = await fetchJson<KugouSearchRes>(
      `https://lyrics.kugou.com/search?${qs.toString()}`,
      { signal, timeoutMs: 3400 }
    );
    const cand = search?.candidates?.[0];
    if (!cand?.id || !cand.accesskey) return null;

    const dlQs = new URLSearchParams({
      ver: '1',
      client: 'pc',
      id: cand.id,
      accesskey: cand.accesskey,
      fmt: 'krc',
      charset: 'utf8',
    });
    const dl = await fetchJson<KugouDownloadRes>(
      `https://lyrics.kugou.com/download?${dlQs.toString()}`,
      { signal, timeoutMs: 3400 }
    );
    if (!dl?.content) return null;

    const decoded = decryptKrcBase64(dl.content);
    if (decoded) {
      const parsedKrc = parseKrc(decoded);
      if (parsedKrc.lines.length > 0) {
        return {
          lines: parsedKrc.lines,
          mode: parsedKrc.hasWordTimings ? 'word' : 'line',
          granularity: parsedKrc.hasWordTimings ? 'syllable' : 'line',
          matchedTitle: cand.song,
          matchedArtist: cand.singer,
          matchedDurationSec: cand.duration ? Math.round(cand.duration / 1000) : undefined,
        };
      }
      const lrcFallback = parseLrc(decoded);
      if (lrcFallback.length > 0) {
        return {
          lines: lrcFallback,
          mode: 'line',
          granularity: 'line',
          matchedTitle: cand.song,
          matchedArtist: cand.singer,
          matchedDurationSec: cand.duration ? Math.round(cand.duration / 1000) : undefined,
        };
      }
    }
    return null;
  },
};
