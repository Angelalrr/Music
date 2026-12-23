import { fetchJson, validateExternalBaseUrl } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LunaBeatRes {
  ttml?: string;
  syncedLyrics?: string;
  lyrics?: string;
  title?: string;
  artist?: string;
  duration?: number;
}

const DEFAULT_LUNABEAT_BASE = 'https://api.lunabeat.app';

export const lunaBeatProvider: LyricsProvider = {
  id: 'lunabeat',
  name: 'LunaBeat',
  tier: 1,
  defaultGranularity: 'syllable',
  envHint: 'LUNABEAT_URL',
  async fetch(ctx, signal) {
    const base = validateExternalBaseUrl(process.env.LUNABEAT_URL) ?? DEFAULT_LUNABEAT_BASE;
    const qs = new URLSearchParams({
      title: ctx.cleanTitle || ctx.title,
      artist: ctx.cleanArtist || ctx.artist,
    });
    if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec)));

    const data = await fetchJson<LunaBeatRes>(`${base}/api/lyrics?${qs.toString()}`, {
      signal,
      timeoutMs: 3200,
    });
    const raw = data?.ttml || data?.syncedLyrics || data?.lyrics;
    if (!raw || raw.trim().length < 20) return null;
    const parsed = parseAutoLyrics(raw, data?.ttml ? 'ttml' : undefined);
    if (!parsed) return null;
    return {
      ...parsed,
      matchedTitle: data?.title,
      matchedArtist: data?.artist,
      matchedDurationSec: data?.duration,
    };
  },
};
