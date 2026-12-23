import type { LyricLine, LyricWord } from '../helpers.ts';

export type { LyricLine, LyricWord };

export type LyricsMode = 'word' | 'line' | 'plain' | 'empty';
export type LyricsGranularity = 'syllable' | 'word' | 'line' | 'plain';
export type ProviderTier = 1 | 2 | 3;
export type ProviderStatusKind = 'active' | 'cooldown' | 'requires_key';

export interface LyricAttribution {
  label: string;
  url?: string;
  submitter?: string;
  restricted?: boolean;
}

export interface LyricPayload {
  mode: LyricsMode;
  granularity: LyricsGranularity;
  lines: LyricLine[];
  source: string;
  providerId: string;
  providerName: string;
  score: number;
  matchRatio: number;
  hasDuet: boolean;
  hasBg: boolean;
  latencyMs: number;
  attribution?: LyricAttribution;
}

export interface LyricAlternative {
  id: string;
  name: string;
  mode: LyricsMode;
  granularity: LyricsGranularity;
  score: number;
  matchRatio: number;
  hasDuet: boolean;
  hasBg: boolean;
  latencyMs: number;
}

export interface LyricsProviderStatus {
  id: string;
  name: string;
  tier: ProviderTier;
  granularity: LyricsGranularity;
  optional: boolean;
  status: ProviderStatusKind;
  cooldownRemainingSec: number;
  failures: number;
  lastLatencyMs: number;
  avgLatencyMs: number;
  hits: number;
  attempts: number;
  hitRate: number;
  envHint?: string;
  attributionNote?: string;
}

export interface LyricsContext {
  artist: string;
  title: string;
  album?: string;
  durationSec: number;
  videoId?: string;
  isrc?: string;
  spotifyId?: string;
  year?: string;
  cleanArtist: string;
  cleanTitle: string;
  versionTags: string[];
  hasCjk: boolean;
  key: string;
}

export interface RawLyricCandidate {
  lines: LyricLine[];
  mode: Exclude<LyricsMode, 'empty'>;
  granularity: LyricsGranularity;
  matchedTitle?: string;
  matchedArtist?: string;
  matchedDurationSec?: number;
  matchedIsrc?: string;
  attribution?: LyricAttribution;
  cacheTtlMs?: number;
}

export interface LyricsProvider {
  id: string;
  name: string;
  tier: ProviderTier;
  defaultGranularity: LyricsGranularity;
  optional?: boolean;
  envHint?: string;
  attributionNote?: string;
  isConfigured?: () => boolean;
  shouldRun?: (ctx: LyricsContext) => boolean;
  fetch: (ctx: LyricsContext, signal: AbortSignal) => Promise<RawLyricCandidate | null>;
}

export interface LyricsAggregatedResponse {
  winner: LyricPayload;
  alternatives: LyricAlternative[];
  sweepPending: boolean;
  key: string;
}
