import { fetchJson } from '../http.ts';
import { parseLrc, parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LrcLibItem {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number;
  trackName?: string;
  artistName?: string;
}

export const lrclibProvider: LyricsProvider = {
  id: 'lrclib',
  name: 'LRCLIB',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const qs = new URLSearchParams({
      artist_name: ctx.cleanArtist || ctx.artist,
      track_name: ctx.cleanTitle || ctx.title,
    });
    if (ctx.album) qs.set('album_name', ctx.album);
    if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec)));

    const exact = await fetchJson<LrcLibItem>(
      `https://lrclib.net/api/get?${qs.toString()}`,
      { signal, timeoutMs: 3600 }
    ).catch(() => null);

    const toCandidate = (item: LrcLibItem | null) => {
      if (!item) return null;
      if (item.syncedLyrics) {
        const lines = parseLrc(item.syncedLyrics);
        if (lines.length > 0) {
          const hasWord = lines.some((l) => l.lineMode === 'word' && l.words && l.words.length > 0);
          return {
            lines,
            mode: hasWord ? ('word' as const) : ('line' as const),
            granularity: hasWord ? ('word' as const) : ('line' as const),
            matchedTitle: item.trackName,
            matchedArtist: item.artistName,
            matchedDurationSec: item.duration,
            attribution: { label: 'LRCLIB', url: 'https://lrclib.net' },
          };
        }
      }
      if (item.plainLyrics) {
        const lines = parsePlainText(item.plainLyrics);
        if (lines.length > 0) {
          return {
            lines,
            mode: 'plain' as const,
            granularity: 'plain' as const,
            matchedTitle: item.trackName,
            matchedArtist: item.artistName,
            matchedDurationSec: item.duration,
            attribution: { label: 'LRCLIB', url: 'https://lrclib.net' },
          };
        }
      }
      return null;
    };

    const exactHit = toCandidate(exact);
    if (exactHit && exactHit.mode !== 'plain') return exactHit;

    const search = await fetchJson<LrcLibItem[]>(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${ctx.cleanArtist} ${ctx.cleanTitle}`)}`,
      { signal, timeoutMs: 3600 }
    ).catch(() => null);

    if (Array.isArray(search) && search.length > 0) {
      const synced = search.filter((c) => Boolean(c.syncedLyrics));
      if (synced.length > 0) {
        const ordered = ctx.durationSec > 0
          ? [...synced].sort(
              (a, b) =>
                Math.abs((a.duration ?? ctx.durationSec) - ctx.durationSec) -
                Math.abs((b.duration ?? ctx.durationSec) - ctx.durationSec)
            )
          : synced;
        for (const item of ordered.slice(0, 3)) {
          const hit = toCandidate(item);
          if (hit) return hit;
        }
      }
      if (exactHit) return exactHit;
      const plain = search.find((c) => Boolean(c.plainLyrics));
      if (plain) return toCandidate(plain);
    }

    return exactHit;
  },
};
