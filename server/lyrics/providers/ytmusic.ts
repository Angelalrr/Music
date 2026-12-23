import { getText, isValidVideoId } from '../../helpers.ts';
import { getInnertube } from '../../innertube.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

export const ytMusicProvider: LyricsProvider = {
  id: 'ytmusic',
  name: 'YouTube Music',
  tier: 2,
  defaultGranularity: 'line',
  shouldRun: (ctx) => Boolean(ctx.videoId && isValidVideoId(ctx.videoId)),
  async fetch(ctx) {
    if (!ctx.videoId || !isValidVideoId(ctx.videoId)) return null;
    const yt = await getInnertube();
    const rawLyrics = await yt.music.getLyrics(ctx.videoId);
    const desc = getText((rawLyrics as unknown as Record<string, unknown>)?.description);
    if (!desc || desc.length < 20) return null;

    const lines = parsePlainText(desc);
    if (lines.length === 0) return null;
    return {
      lines,
      mode: 'plain',
      granularity: 'plain',
      matchedTitle: ctx.cleanTitle,
      matchedArtist: ctx.cleanArtist,
    };
  },
};
