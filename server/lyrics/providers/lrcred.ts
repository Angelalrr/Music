import { fetchJson, fetchText } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LrcRedSearchItem {
  id?: string | number;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  syncedLyrics?: string;
  ttml?: string;
  lyrics?: string;
  isrc?: string;
}

export const lrcredProvider: LyricsProvider = {
  id: 'lrcred',
  name: 'lrc.red',
  tier: 1,
  defaultGranularity: 'syllable',
  attributionNote: 'Requiere enlace visible a lrc.red',
  async fetch(ctx, signal) {
    const qs = new URLSearchParams({
      track_name: ctx.cleanTitle || ctx.title,
      artist_name: ctx.cleanArtist || ctx.artist,
    });
    if (ctx.album) qs.set('album_name', ctx.album);
    if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec)));
    if (ctx.isrc) qs.set('isrc', ctx.isrc);

    const direct = await fetchJson<LrcRedSearchItem>(
      `https://lrc.red/api/get?${qs.toString()}`,
      { signal, timeoutMs: 3200 }
    ).catch(() => null);

    const pickPayload = (item: LrcRedSearchItem | null) => {
      if (!item) return null;
      const raw = item.ttml || item.syncedLyrics || item.lyrics;
      if (!raw || raw.trim().length < 20) return null;
      const parsed = parseAutoLyrics(raw, item.ttml ? 'ttml' : undefined);
      if (!parsed) return null;
      return {
        ...parsed,
        matchedTitle: item.title,
        matchedArtist: item.artist,
        matchedDurationSec: item.duration,
        matchedIsrc: item.isrc,
        attribution: {
          label: 'lrc.red',
          url: 'https://lrc.red',
        },
      };
    };

    const directHit = pickPayload(direct);
    if (directHit) return directHit;

    // Fallback: search endpoint or plain TTML endpoint
    const list = await fetchJson<LrcRedSearchItem[]>(
      `https://lrc.red/api/search?q=${encodeURIComponent(`${ctx.cleanArtist} ${ctx.cleanTitle}`)}`,
      { signal, timeoutMs: 3000 }
    ).catch(() => null);

    if (Array.isArray(list) && list.length > 0) {
      for (const item of list.slice(0, 3)) {
        const hit = pickPayload(item);
        if (hit) return hit;
      }
    }

    const rawTtml = await fetchText(
      `https://lrc.red/ttml?${qs.toString()}`,
      { signal, timeoutMs: 2800 }
    ).catch(() => null);
    if (rawTtml && rawTtml.includes('<tt')) {
      const parsed = parseAutoLyrics(rawTtml, 'ttml');
      if (parsed) {
        return {
          ...parsed,
          attribution: {
            label: 'lrc.red',
            url: 'https://lrc.red',
          },
        };
      }
    }
    return null;
  },
};
