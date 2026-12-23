import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CountryCode,
  TasteSnapshot,
  TimeBucket,
  Track,
} from '../types/music';

export const COUNTRY_OPTIONS: Array<{ code: CountryCode; name: string }> = [
  { code: 'PE', name: 'Perú' },
  { code: 'MX', name: 'México' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CO', name: 'Colombia' },
  { code: 'CL', name: 'Chile' },
  { code: 'ES', name: 'España' },
  { code: 'US', name: 'Estados Unidos' },
  { code: 'BR', name: 'Brasil' },
  { code: 'JP', name: 'Japón' },
  { code: 'KR', name: 'Corea del Sur' },
];

export const COUNTRY_NAMES: Record<CountryCode, string> = {
  PE: 'Perú',
  MX: 'México',
  AR: 'Argentina',
  CO: 'Colombia',
  CL: 'Chile',
  ES: 'España',
  US: 'Estados Unidos',
  BR: 'Brasil',
  JP: 'Japón',
  KR: 'Corea del Sur',
};

export function isSupportedCountry(raw: string | undefined | null): raw is CountryCode {
  if (!raw) return false;
  const upper = raw.trim().toUpperCase();
  return upper in COUNTRY_NAMES;
}

export function getTimeContext(nowMs: number = Date.now()): {
  timeBucket: TimeBucket;
  isWeekend: boolean;
} {
  const d = new Date(nowMs);
  const hour = d.getHours();
  const day = d.getDay();
  const isWeekend = day === 0 || day === 6;
  let timeBucket: TimeBucket = 'evening';
  if (hour >= 6 && hour < 12) timeBucket = 'morning';
  else if (hour >= 12 && hour < 18) timeBucket = 'afternoon';
  else if (hour >= 18 && hour < 23) timeBucket = 'evening';
  else timeBucket = 'late_night';
  return { timeBucket, isWeekend };
}

export function detectCountryFromTimezone(tz?: string): CountryCode {
  let zone = tz;
  if (!zone) {
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      zone = '';
    }
  }
  const z = (zone || '').toLowerCase();
  if (z.includes('lima')) return 'PE';
  if (z.includes('mexico') || z.includes('monterrey') || z.includes('tijuana') || z.includes('cancun') || z.includes('guadalajara')) return 'MX';
  if (z.includes('buenos_aires') || z.includes('argentina') || z.includes('cordoba') || z.includes('mendoza')) return 'AR';
  if (z.includes('bogota')) return 'CO';
  if (z.includes('santiago')) return 'CL';
  if (z.includes('madrid') || z.includes('canary')) return 'ES';
  if (z.includes('sao_paulo') || z.includes('rio') || z.includes('fortaleza') || z.includes('recife') || z.includes('manaus')) return 'BR';
  if (z.includes('tokyo')) return 'JP';
  if (z.includes('seoul')) return 'KR';
  if (
    z.includes('new_york') ||
    z.includes('los_angeles') ||
    z.includes('chicago') ||
    z.includes('denver') ||
    z.includes('phoenix') ||
    z.includes('miami') ||
    z.includes('america/')
  ) {
    return 'US';
  }
  return 'PE';
}

export function timeDecayMultiplier(eventTs: number, nowMs: number = Date.now()): number {
  const ageDays = Math.max(0, (nowMs - eventTs) / 86_400_000);
  if (ageDays <= 7) return 1.0;
  if (ageDays <= 30) return 0.55;
  return 0.25;
}

export type TasteSignalKind =
  | 'favorite'
  | 'playlist_add'
  | 'complete_play'
  | 'repeat_play'
  | 'search_play'
  | 'early_skip';

export const SIGNAL_WEIGHTS: Record<TasteSignalKind, number> = {
  favorite: 5,
  playlist_add: 4,
  complete_play: 2,
  repeat_play: 3,
  search_play: 2,
  early_skip: -2,
};

export interface TasteEvent {
  kind: TasteSignalKind;
  trackKey: string;
  videoId: string;
  title: string;
  artist: string;
  artistId?: string;
  ts: number;
  timeBucket: TimeBucket;
  isWeekend: boolean;
}

export interface TrackSnapshotRecord {
  track: Track;
  plays: number;
  lastTs: number;
  skipCount: number;
}

const MAX_EVENTS = 600;
const MAX_TRACKS = 250;

function keyForTrack(track: Track): string {
  return (track.videoId || `${track.artist}|${track.title}`).trim().toLowerCase();
}

export function computeTasteSnapshot(
  params: {
    events: TasteEvent[];
    tracks: Record<string, TrackSnapshotRecord>;
    recentSearches: string[];
    favorites: Track[];
    preferredGenres: string[];
    country: CountryCode;
  },
  nowMs: number = Date.now()
): TasteSnapshot {
  const { timeBucket, isWeekend } = getTimeContext(nowMs);
  const scoreAll = new Map<string, number>();
  const score7d = new Map<string, number>();
  const artistScores = new Map<string, { name: string; browseId?: string; score: number }>();
  const skipScores = new Map<string, number>();
  const sevenDaysAgo = nowMs - 7 * 86_400_000;

  for (const ev of params.events) {
    const baseWeight = SIGNAL_WEIGHTS[ev.kind] ?? 0;
    const decay = timeDecayMultiplier(ev.ts, nowMs);
    const contextBoost = ev.timeBucket === timeBucket ? 1.15 : 1.0;
    const weighted = baseWeight * decay * contextBoost;

    scoreAll.set(ev.trackKey, (scoreAll.get(ev.trackKey) ?? 0) + weighted);
    if (ev.ts >= sevenDaysAgo) {
      score7d.set(ev.trackKey, (score7d.get(ev.trackKey) ?? 0) + baseWeight * contextBoost);
    }

    if (ev.kind === 'early_skip' && ev.ts >= sevenDaysAgo) {
      skipScores.set(ev.trackKey, (skipScores.get(ev.trackKey) ?? 0) + 1);
    }

    const artistKey = ev.artist.trim().toLowerCase();
    if (artistKey && artistKey !== 'artista desconocido') {
      const prev = artistScores.get(artistKey) ?? {
        name: ev.artist.trim(),
        browseId: ev.artistId,
        score: 0,
      };
      prev.score += weighted;
      if (!prev.browseId && ev.artistId) prev.browseId = ev.artistId;
      artistScores.set(artistKey, prev);
    }
  }

  // Also include favorites as strong signal even if event history was pruned
  for (const fav of params.favorites) {
    const k = keyForTrack(fav);
    if (!scoreAll.has(k)) {
      scoreAll.set(k, SIGNAL_WEIGHTS.favorite);
    }
    const ak = fav.artist.trim().toLowerCase();
    if (ak && ak !== 'artista desconocido') {
      const prev = artistScores.get(ak) ?? {
        name: fav.artist.trim(),
        browseId: fav.artistId,
        score: 0,
      };
      if (prev.score <= 0) prev.score += SIGNAL_WEIGHTS.favorite * 0.5;
      if (!prev.browseId && fav.artistId) prev.browseId = fav.artistId;
      artistScores.set(ak, prev);
    }
  }

  const skippedIds: string[] = [];
  for (const [trackKey, skips] of skipScores.entries()) {
    const netScore = score7d.get(trackKey) ?? 0;
    const rec = params.tracks[trackKey];
    if (skips >= 1 && netScore <= 0 && rec?.track.videoId) {
      skippedIds.push(rec.track.videoId);
    }
  }

  const skippedSet = new Set(skippedIds);

  const pickTracksFromScores = (scores: Map<string, number>, limit: number): Track[] => {
    return Array.from(scores.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => params.tracks[k]?.track)
      .filter((t): t is Track => Boolean(t && t.videoId && !skippedSet.has(t.videoId)))
      .slice(0, limit);
  };

  const topTracks7d = pickTracksFromScores(score7d, 12);
  const topTracksAll = pickTracksFromScores(scoreAll, 16);

  const onRepeatTracks = Object.values(params.tracks)
    .filter((r) => r.plays >= 2 && r.track.videoId && !skippedSet.has(r.track.videoId))
    .sort((a, b) => b.plays - a.plays || b.lastTs - a.lastTs)
    .map((r) => r.track)
    .slice(0, 14);

  const topArtists = Array.from(artistScores.values())
    .filter((a) => a.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((a) => ({ name: a.name, browseId: a.browseId, score: Math.round(a.score * 100) / 100 }));

  const totalCompletedPlays = params.events.filter(
    (e) => e.kind === 'complete_play' || e.kind === 'repeat_play'
  ).length;

  return {
    topTracks7d,
    topTracksAll,
    onRepeatTracks,
    topArtists,
    skippedIds: skippedIds.slice(0, 40),
    recentSearches: params.recentSearches.slice(0, 6),
    preferredGenres: params.preferredGenres.slice(0, 3),
    favoritesCount: params.favorites.length,
    totalCompletedPlays,
    timeBucket,
    isWeekend,
    country: params.country,
  };
}

interface TasteProfileState {
  events: TasteEvent[];
  tracks: Record<string, TrackSnapshotRecord>;
  countryOverride: CountryCode | null;
  detectedCountry: CountryCode;
  preferredGenres: string[];
  coldStartDismissed: boolean;
  lastGeoCheckTs: number;

  setCountryOverride: (country: CountryCode | null) => void;
  setDetectedCountry: (country: CountryCode) => void;
  setPreferredGenres: (genres: string[]) => void;
  dismissColdStart: () => void;

  recordSignal: (kind: TasteSignalKind, track: Track, nowMs?: number) => void;
  recordCompletedPlay: (track: Track, nowMs?: number) => void;
  recordEarlySkip: (track: Track, nowMs?: number) => void;
  recordFavorite: (track: Track, nowMs?: number) => void;
  recordPlaylistAdd: (track: Track, nowMs?: number) => void;
  recordSearchPlay: (track: Track, nowMs?: number) => void;

  getEffectiveCountry: () => CountryCode;
  buildSnapshot: (params: { recentSearches: string[]; favorites: Track[] }, nowMs?: number) => TasteSnapshot;
}

function pruneTracks(tracks: Record<string, TrackSnapshotRecord>): Record<string, TrackSnapshotRecord> {
  const entries = Object.entries(tracks);
  if (entries.length <= MAX_TRACKS) return tracks;
  const sorted = entries.sort((a, b) => b[1].lastTs - a[1].lastTs).slice(0, MAX_TRACKS);
  const out: Record<string, TrackSnapshotRecord> = {};
  for (const [k, v] of sorted) out[k] = v;
  return out;
}

export const useTasteProfile = create<TasteProfileState>()(
  persist(
    (set, get) => ({
      events: [],
      tracks: {},
      countryOverride: null,
      detectedCountry: detectCountryFromTimezone(),
      preferredGenres: [],
      coldStartDismissed: false,
      lastGeoCheckTs: 0,

      setCountryOverride: (country) => set({ countryOverride: country }),

      setDetectedCountry: (country) => {
        if (!isSupportedCountry(country)) return;
        set({ detectedCountry: country, lastGeoCheckTs: Date.now() });
      },

      setPreferredGenres: (genres) =>
        set({
          preferredGenres: Array.from(new Set(genres.map((g) => g.trim()).filter(Boolean))).slice(0, 3),
          coldStartDismissed: genres.length > 0 ? true : get().coldStartDismissed,
        }),

      dismissColdStart: () => set({ coldStartDismissed: true }),

      recordSignal: (kind, track, nowMs = Date.now()) => {
        if (!track || (!track.videoId && !track.title)) return;
        const trackKey = keyForTrack(track);
        const { timeBucket, isWeekend } = getTimeContext(nowMs);
        const event: TasteEvent = {
          kind,
          trackKey,
          videoId: track.videoId || '',
          title: track.title || '',
          artist: track.artist || '',
          artistId: track.artistId,
          ts: nowMs,
          timeBucket,
          isWeekend,
        };

        set((state) => {
          const prevRec = state.tracks[trackKey];
          const isPlay = kind === 'complete_play' || kind === 'repeat_play';
          const isSkip = kind === 'early_skip';
          const nextRec: TrackSnapshotRecord = {
            track: {
              ...track,
              // Never store ephemeral queueUid inside taste profile
              queueUid: undefined,
            },
            plays: (prevRec?.plays ?? 0) + (isPlay ? 1 : 0),
            lastTs: nowMs,
            skipCount: (prevRec?.skipCount ?? 0) + (isSkip ? 1 : 0),
          };
          const nextTracks = pruneTracks({ ...state.tracks, [trackKey]: nextRec });
          const nextEvents = [...state.events.slice(-(MAX_EVENTS - 1)), event];
          return {
            events: nextEvents,
            tracks: nextTracks,
          };
        });
      },

      recordCompletedPlay: (track, nowMs = Date.now()) => {
        const trackKey = keyForTrack(track);
        const prevPlays = get().tracks[trackKey]?.plays ?? 0;
        // First play awards complete_play (+2); repeats award repeat_play (+3)
        get().recordSignal(prevPlays >= 1 ? 'repeat_play' : 'complete_play', track, nowMs);
      },

      recordEarlySkip: (track, nowMs = Date.now()) => {
        get().recordSignal('early_skip', track, nowMs);
      },

      recordFavorite: (track, nowMs = Date.now()) => {
        get().recordSignal('favorite', track, nowMs);
      },

      recordPlaylistAdd: (track, nowMs = Date.now()) => {
        get().recordSignal('playlist_add', track, nowMs);
      },

      recordSearchPlay: (track, nowMs = Date.now()) => {
        get().recordSignal('search_play', track, nowMs);
      },

      getEffectiveCountry: () => {
        const { countryOverride, detectedCountry } = get();
        if (countryOverride && isSupportedCountry(countryOverride)) return countryOverride;
        if (detectedCountry && isSupportedCountry(detectedCountry)) return detectedCountry;
        return detectCountryFromTimezone();
      },

      buildSnapshot: (params, nowMs = Date.now()) => {
        const s = get();
        return computeTasteSnapshot(
          {
            events: s.events,
            tracks: s.tracks,
            recentSearches: params.recentSearches,
            favorites: params.favorites,
            preferredGenres: s.preferredGenres,
            country: s.getEffectiveCountry(),
          },
          nowMs
        );
      },
    }),
    {
      name: 'apple-music-taste-profile-v1',
      partialize: (state) => ({
        events: state.events.slice(-MAX_EVENTS),
        tracks: state.tracks,
        countryOverride: state.countryOverride,
        detectedCountry: state.detectedCountry,
        preferredGenres: state.preferredGenres,
        coldStartDismissed: state.coldStartDismissed,
        lastGeoCheckTs: state.lastGeoCheckTs,
      }),
    }
  )
);
