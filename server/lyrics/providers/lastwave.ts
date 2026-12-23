import { fetchJson, validateExternalBaseUrl } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LastWaveRes {
  ttml?: string;
  lyrics?: string;
  syncedLyrics?: string;
  title?: string;
  artist?: string;
  duration?: number;
}

export const lastWaveProvider: LyricsProvider = {
  id: 'lastwave',
  name: 'LastWave',
  tier: 1,
  defaultGranularity: 'syllable',
  envHint: 'LASTWAVE_API_URL',
  isConfigured: () => Boolean(validateExternalBaseUrl(process.env.LASTWAVE_API_URL)),
  async fetch(ctx, signal) {
    const base = validateExternalBaseUrl(process.env.LASTWAVE_API_URL);
    if (!base) return null;
    const qs = new URLSearchParams({
      title: ctx.cleanTitle || ctx.title,
      artist: ctx.cleanArtist || ctx.artist,
    });
    if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec)));
    if (ctx.isrc) qs.set('isrc', ctx.isrc);

    const data = await fetchJson<LastWaveRes>(`${base}/lyrics?${qs.toString()}`, {
      signal,
      timeoutMs: 3600,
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
