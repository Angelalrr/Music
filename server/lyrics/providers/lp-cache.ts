import { fetchFromLyricsPlusPool } from '../lyricsPlusPool.ts';
import type { LyricsProvider } from '../types.ts';

export const lpCacheProvider: LyricsProvider = {
  id: 'lp-cache',
  name: 'LyricsPlus Caché',
  tier: 1,
  defaultGranularity: 'syllable',
  fetch: (ctx, signal) =>
    fetchFromLyricsPlusPool(ctx, { sourceParam: 'lyricsplus', signal, timeoutMs: 2600 }),
};
