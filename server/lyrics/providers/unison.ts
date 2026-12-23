import { isValidVideoId } from '../../helpers.ts';
import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface UnisonApiResponse {
  success?: boolean;
  data?: {
    lyrics?: string | null;
    format?: string | null;
    syncType?: string | null;
    submitter?: string | null;
    contributor?: string | null;
    author?: string | null;
    title?: string | null;
    artist?: string | null;
    duration?: number | null;
  } | null;
}

export const unisonProvider: LyricsProvider = {
  id: 'unison',
  name: 'Unison',
  tier: 1,
  defaultGranularity: 'syllable',
  attributionNote: 'TTL 10 min · atribución visible al colaborador',
  shouldRun: (ctx) => Boolean(ctx.videoId && isValidVideoId(ctx.videoId)),
  async fetch(ctx, signal) {
    if (!ctx.videoId || !isValidVideoId(ctx.videoId)) return null;
    const res = await fetchJson<UnisonApiResponse>(
      `https://unison.betterlyrics.org/lyrics?v=${encodeURIComponent(ctx.videoId)}`,
      { signal, timeoutMs: 3800 }
    );
    const raw = res?.data?.lyrics;
    if (!res?.success || typeof raw !== 'string' || raw.trim().length < 20) return null;

    const hint = (res.data?.format ?? '').toLowerCase() === 'ttml' || raw.includes('<tt')
      ? 'ttml'
      : (res.data?.format ?? '').toLowerCase() === 'lrc'
        ? 'lrc'
        : undefined;
    const parsed = parseAutoLyrics(raw, hint);
    if (!parsed) return null;

    const submitter =
      res.data?.submitter || res.data?.contributor || res.data?.author || undefined;

    return {
      ...parsed,
      matchedTitle: res.data?.title ?? undefined,
      matchedArtist: res.data?.artist ?? undefined,
      matchedDurationSec: res.data?.duration ?? undefined,
      cacheTtlMs: 10 * 60 * 1000, // Strict 10-minute TTL per Unison guidance
      attribution: {
        label: 'Unison (Better Lyrics)',
        url: 'https://unison.betterlyrics.org',
        ...(submitter ? { submitter } : {}),
      },
    };
  },
};
