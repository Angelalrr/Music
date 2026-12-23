import { fetchJson } from '../http.ts';
import { parseLrc, parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface VibeSearchRes {
  response?: {
    result?: {
      trackResult?: {
        tracks?: Array<{
          trackId?: number;
          trackTitle?: string;
          artists?: Array<{ artistName?: string }>;
          playTime?: number;
        }>;
      };
    };
  };
}

interface VibeLyricRes {
  response?: {
    result?: {
      lyric?: {
        syncLyric?: {
          contents?: Array<{ text?: string }>;
          normalLyric?: { text?: string };
        };
        normalLyric?: { text?: string };
      };
    };
  };
}

export const vibeProvider: LyricsProvider = {
  id: 'vibe',
  name: 'Naver VIBE',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const search = await fetchJson<VibeSearchRes>(
      `https://apis.naver.com/vibeWeb/musicapiweb/v3/search/track?query=${encodeURIComponent(q)}&start=1&display=5`,
      { signal, timeoutMs: 3400 }
    );
    const track = search?.response?.result?.trackResult?.tracks?.[0];
    if (!track?.trackId) return null;

    const lyr = await fetchJson<VibeLyricRes>(
      `https://apis.naver.com/vibeWeb/musicapiweb/v2/lyric/track/${track.trackId}`,
      { signal, timeoutMs: 3400 }
    );
    const rawNormal =
      lyr?.response?.result?.lyric?.normalLyric?.text ||
      lyr?.response?.result?.lyric?.syncLyric?.normalLyric?.text ||
      '';
    if (rawNormal && /\[\d{1,2}:\d{2}/.test(rawNormal)) {
      const lines = parseLrc(rawNormal);
      if (lines.length > 0) {
        return {
          lines,
          mode: 'line',
          granularity: 'line',
          matchedTitle: track.trackTitle,
          matchedArtist: track.artists?.map((a) => a.artistName).filter(Boolean).join(', '),
          matchedDurationSec: track.playTime,
        };
      }
    }
    if (rawNormal && rawNormal.trim().length > 20) {
      const plain = parsePlainText(rawNormal);
      if (plain.length > 0) {
        return {
          lines: plain,
          mode: 'plain',
          granularity: 'plain',
          matchedTitle: track.trackTitle,
          matchedArtist: track.artists?.map((a) => a.artistName).filter(Boolean).join(', '),
          matchedDurationSec: track.playTime,
        };
      }
    }
    return null;
  },
};
