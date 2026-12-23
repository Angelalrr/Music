import { fetchFromLyricsPlusPool } from '../lyricsPlusPool.ts';
import type { LyricsProvider } from '../types.ts';

export const lpSpotifyProvider: LyricsProvider = {
  id: 'lp-spotify',
  name: 'LyricsPlus Spotify',
  tier: 1,
  defaultGranularity: 'line',
  fetch: (ctx, signal) =>
    fetchFromLyricsPlusPool(ctx, { sourceParam: 'spotify', signal, timeoutMs: 2600 }),
};
