import type { LyricsProvider } from '../types.ts';
import { amllDbProvider } from './amll-db.ts';
import { betterLyricsProvider } from './betterlyrics.ts';
import { binimumProvider } from './binimum.ts';
import { genieProvider } from './genie.ts';
import { geniusProvider } from './genius.ts';
import { jLyricProvider } from './jlyric.ts';
import { kugouProvider } from './kugou.ts';
import { kuwoProvider } from './kuwo.ts';
import { lastWaveProvider } from './lastwave.ts';
import { letrasMusProvider } from './letrasmus.ts';
import { lpAppleProvider } from './lp-apple.ts';
import { lpCacheProvider } from './lp-cache.ts';
import { lpMxmWordProvider } from './lp-mxm-word.ts';
import { lpSpotifyProvider } from './lp-spotify.ts';
import { lrclibProvider } from './lrclib.ts';
import { lrcredProvider } from './lrcred.ts';
import { lunaBeatProvider } from './lunabeat.ts';
import { lyricFindProvider } from './lyricfind.ts';
import { lyricsOvhProvider } from './lyricsovh.ts';
import { megalobizProvider } from './megalobiz.ts';
import { miguProvider } from './migu.ts';
import { musixmatchDirectProvider } from './musixmatch-direct.ts';
import { neteaseProvider } from './netease.ts';
import { paxAppleProvider } from './pax-apple.ts';
import { petitLyricsProvider } from './petitlyrics.ts';
import { qqMusicProvider } from './qqmusic.ts';
import { simpMusicProvider } from './simpmusic.ts';
import { sodaMusicProvider } from './sodamusic.ts';
import { spicyProvider } from './spicy.ts';
import { unisonProvider } from './unison.ts';
import { vibeProvider } from './vibe.ts';
import { ytCaptionsProvider } from './yt-captions.ts';
import { ytMusicProvider } from './ytmusic.ts';
import { zingMp3Provider } from './zingmp3.ts';

/**
 * Full registry:
 * - 18 Tier 1 (word / syllable)
 * - 8 Tier 2 (line)
 * - 5 Tier 3 (plain)
 * - 3 Optional env-gated (pax-apple, musixmatch-direct, spicy)
 * Total: 31 base + 3 optional = 34 providers.
 */
export const ALL_LYRICS_PROVIDERS: LyricsProvider[] = [
  // Tier 1 (18)
  lrcredProvider,
  betterLyricsProvider,
  unisonProvider,
  lpAppleProvider,
  lpMxmWordProvider,
  lpCacheProvider,
  lpSpotifyProvider,
  binimumProvider,
  amllDbProvider,
  lastWaveProvider,
  lunaBeatProvider,
  simpMusicProvider,
  qqMusicProvider,
  neteaseProvider,
  kugouProvider,
  kuwoProvider,
  miguProvider,
  petitLyricsProvider,

  // Optional env-gated (3)
  paxAppleProvider,
  musixmatchDirectProvider,
  spicyProvider,

  // Tier 2 (8)
  lrclibProvider,
  ytMusicProvider,
  ytCaptionsProvider,
  sodaMusicProvider,
  genieProvider,
  vibeProvider,
  megalobizProvider,
  zingMp3Provider,

  // Tier 3 (5)
  letrasMusProvider,
  geniusProvider,
  lyricsOvhProvider,
  lyricFindProvider,
  jLyricProvider,
];

export const PROVIDERS_BY_ID = new Map<string, LyricsProvider>(
  ALL_LYRICS_PROVIDERS.map((p) => [p.id, p])
);

export const STAGE1_PRIMARY_IDS = [
  'lrcred',
  'betterlyrics',
  'unison',
  'lp-apple',
  'lp-mxm-word',
  'binimum',
  'simpmusic',
  'amll-db',
] as const;

export const STAGE1_SECONDARY_IDS = [
  'qqmusic',
  'netease',
  'kugou',
  'lrclib',
  'ytmusic',
  'letrasmus',
] as const;
