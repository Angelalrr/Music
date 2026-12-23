import { fetchFromLyricsPlusPool } from '../lyricsPlusPool.ts';
import type { LyricsProvider } from '../types.ts';

export const binimumProvider: LyricsProvider = {
  id: 'binimum',
  name: 'Binimum',
  tier: 1,
  defaultGranularity: 'syllable',
  fetch: (ctx, signal) =>
    fetchFromLyricsPlusPool(ctx, {
      sourceParam: 'apple,lyricsplus,musixmatch-word',
      preferredHost: 'https://lyricsplus.binimum.org',
      signal,
      timeoutMs: 3000,
    }),
};
