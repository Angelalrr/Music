import { fetchFromLyricsPlusPool } from '../lyricsPlusPool.ts';
import type { LyricsProvider } from '../types.ts';

export const lpAppleProvider: LyricsProvider = {
  id: 'lp-apple',
  name: 'LyricsPlus Apple',
  tier: 1,
  defaultGranularity: 'syllable',
  fetch: (ctx, signal) =>
    fetchFromLyricsPlusPool(ctx, { sourceParam: 'apple', signal, timeoutMs: 2800 }),
};
