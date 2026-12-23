import { fetchJson } from '../http.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricLine, LyricWord, LyricsProvider } from '../types.ts';

interface SpicyContentItem {
  Type?: string;
  StartTime?: number;
  EndTime?: number;
  Text?: string;
  Lead?: {
    Syllables?: Array<{ Text?: string; StartTime?: number; EndTime?: number; IsPartOfWord?: boolean }>;
  };
  Background?: Array<{
    Syllables?: Array<{ Text?: string; StartTime?: number; EndTime?: number; IsPartOfWord?: boolean }>;
  }>;
}

interface SpicyResponse {
  Type?: string;
  Content?: SpicyContentItem[];
  ttml?: string;
}

export const spicyProvider: LyricsProvider = {
  id: 'spicy',
  name: 'Spicy Lyrics',
  tier: 1,
  defaultGranularity: 'syllable',
  optional: true,
  envHint: 'SPICY_LYRICS_KEY',
  attributionNote: 'Requiere clave API y Spotify ID; sin exportación pública',
  isConfigured: () => Boolean(process.env.SPICY_LYRICS_KEY?.trim()),
  shouldRun: (ctx) => Boolean(ctx.spotifyId && /^[A-Za-z0-9]{22}$/.test(ctx.spotifyId)),
  async fetch(ctx, signal) {
    const key = process.env.SPICY_LYRICS_KEY?.trim();
    if (!key || !ctx.spotifyId) return null;

    const data = await fetchJson<SpicyResponse>(
      `https://api.spicylyrics.org/query?queries=${encodeURIComponent(
        JSON.stringify([{ operation: 'lyrics', variables: { id: ctx.spotifyId } }])
      )}`,
      {
        signal,
        timeoutMs: 3600,
        headers: {
          Authorization: `Bearer ${key}`,
        },
      }
    );

    if (data?.ttml) {
      const parsed = parseAutoLyrics(data.ttml, 'ttml');
      if (parsed) {
        return {
          ...parsed,
          attribution: {
            label: 'Spicy Lyrics',
            url: 'https://spicylyrics.org',
            restricted: true,
          },
        };
      }
    }

    const items = data?.Content;
    if (!Array.isArray(items) || items.length === 0) return null;

    const lines: LyricLine[] = [];
    let hasWords = false;
    for (const item of items) {
      const startSec = Number(item.StartTime ?? 0);
      const endSec = Number(item.EndTime ?? 0);
      const leadSyl = item.Lead?.Syllables ?? [];
      const words: LyricWord[] = [];
      for (const s of leadSyl) {
        const st = Number(s.StartTime ?? 0);
        const en = Number(s.EndTime ?? 0);
        const txt = String(s.Text ?? '').trim();
        if (!txt || en <= st) continue;
        words.push({
          text: txt,
          startMs: Math.round(st * 1000),
          endMs: Math.round(en * 1000),
          startTime: Number(st.toFixed(3)),
          endTime: Number(en.toFixed(3)),
          endsWithSpace: !s.IsPartOfWord,
        });
      }
      const bgWords: LyricWord[] = [];
      for (const bg of item.Background ?? []) {
        for (const s of bg.Syllables ?? []) {
          const st = Number(s.StartTime ?? 0);
          const en = Number(s.EndTime ?? 0);
          const txt = String(s.Text ?? '').trim();
          if (!txt || en <= st) continue;
          bgWords.push({
            text: txt,
            startMs: Math.round(st * 1000),
            endMs: Math.round(en * 1000),
            startTime: Number(st.toFixed(3)),
            endTime: Number(en.toFixed(3)),
            endsWithSpace: !s.IsPartOfWord,
            isBackground: true,
          });
        }
      }
      if (words.length > 0 || bgWords.length > 0) hasWords = true;
      const text =
        words.length > 0
          ? words.map((w, i) => w.text + (w.endsWithSpace && i < words.length - 1 ? ' ' : '')).join('').trim()
          : String(item.Text ?? '').trim();
      const bgText = bgWords.length > 0
        ? bgWords.map((w, i) => w.text + (w.endsWithSpace && i < bgWords.length - 1 ? ' ' : '')).join('').trim()
        : '';
      if (!text && !bgText) continue;
      lines.push({
        time: Number(startSec.toFixed(3)),
        startMs: Math.round(startSec * 1000),
        ...(endSec > startSec ? { endMs: Math.round(endSec * 1000), endTime: Number(endSec.toFixed(3)) } : {}),
        text,
        lineMode: words.length > 0 || bgWords.length > 0 ? 'word' : 'line',
        ...(words.length > 0 ? { words } : {}),
        ...(bgWords.length > 0 ? { bgWords, bgText } : {}),
      });
    }

    if (lines.length === 0) return null;
    return {
      lines,
      mode: hasWords ? 'word' : 'line',
      granularity: hasWords ? 'syllable' : 'line',
      attribution: {
        label: 'Spicy Lyrics',
        url: 'https://spicylyrics.org',
        restricted: true,
      },
    };
  },
};
