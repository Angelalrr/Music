import { isValidVideoId } from '../../helpers.ts';
import { getInnertube } from '../../innertube.ts';
import { fetchText } from '../http.ts';
import { parseVttOrSrt } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface CaptionTrackLike {
  base_url?: string;
  language_code?: string;
  kind?: string;
}

export const ytCaptionsProvider: LyricsProvider = {
  id: 'yt-captions',
  name: 'YouTube Captions',
  tier: 2,
  defaultGranularity: 'line',
  shouldRun: (ctx) => Boolean(ctx.videoId && isValidVideoId(ctx.videoId)),
  async fetch(ctx, signal) {
    if (!ctx.videoId || !isValidVideoId(ctx.videoId)) return null;
    const yt = await getInnertube();
    const info = await yt.getBasicInfo(ctx.videoId);
    const rawTracks = (info as unknown as {
      captions?: { caption_tracks?: CaptionTrackLike[] };
    })?.captions?.caption_tracks;
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) return null;

    // Prefer manual (non-ASR) caption track
    const manual = rawTracks.find((t) => t.kind !== 'asr' && t.base_url);
    const track = manual ?? rawTracks.find((t) => t.base_url);
    if (!track?.base_url) return null;

    const sep = track.base_url.includes('?') ? '&' : '?';
    const rawVtt = await fetchText(`${track.base_url}${sep}fmt=vtt`, {
      signal,
      timeoutMs: 3000,
    });
    if (!rawVtt) return null;

    const lines = parseVttOrSrt(rawVtt);
    if (lines.length < 4) return null;
    return {
      lines,
      mode: 'line',
      granularity: 'line',
      matchedTitle: ctx.cleanTitle,
      matchedArtist: ctx.cleanArtist,
    };
  },
};
