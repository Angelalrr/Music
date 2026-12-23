import { fetchFromLyricsPlusPool } from '../lyricsPlusPool.ts';
import type { LyricsProvider } from '../types.ts';

export const lpMxmWordProvider: LyricsProvider = {
  id: 'lp-mxm-word',
  name: 'LyricsPlus Musixmatch',
  tier: 1,
  defaultGranularity: 'word',
  fetch: (ctx, signal) =>
    fetchFromLyricsPlusPool(ctx, { sourceParam: 'musixmatch-word', signal, timeoutMs: 2800 }),
};
