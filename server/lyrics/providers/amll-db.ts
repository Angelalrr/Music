import { TTLCache } from '../../cache.ts';
import { fetchText } from '../http.ts';
import { normalizeCompare } from '../matcher.ts';
import { parseAutoLyrics } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface AmllIndexEntry {
  artistNorm: string;
  titleNorm: string;
  rawName: string;
}

const indexCache = new TTLCache<AmllIndexEntry[]>(4);
const INDEX_CACHE_KEY = 'amll-ttml-index';

async function loadAmllIndex(signal: AbortSignal): Promise<AmllIndexEntry[]> {
  const cached = indexCache.get<AmllIndexEntry[]>(INDEX_CACHE_KEY);
  if (cached) return cached;

  // Lightweight raw index JSONL from amll-ttml-db
  const rawIndex = await fetchText(
    'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/metadata/raw-lyrics-index.jsonl',
    { signal, timeoutMs: 3800 }
  ).catch(() => null);

  const entries: AmllIndexEntry[] = [];
  if (rawIndex) {
    for (const line of rawIndex.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as {
          rawLyricFile?: string;
          metadata?: Array<[string, string[]]>;
        };
        const file = obj.rawLyricFile;
        if (!file) continue;
        let title = '';
        let artist = '';
        for (const pair of obj.metadata ?? []) {
          if (pair[0] === 'musicName' && pair[1]?.[0]) title = pair[1][0];
          if (pair[0] === 'artists' && pair[1]?.length) artist = pair[1].join(' ');
        }
        if (title) {
          entries.push({
            artistNorm: normalizeCompare(artist),
            titleNorm: normalizeCompare(title),
            rawName: file,
          });
        }
      } catch {
        // Ignore malformed index line
      }
    }
  }

  if (entries.length > 0) {
    indexCache.set(INDEX_CACHE_KEY, entries, 6 * 60 * 60 * 1000);
  }
  return entries;
}

export const amllDbProvider: LyricsProvider = {
  id: 'amll-db',
  name: 'AMLL TTML DB',
  tier: 1,
  defaultGranularity: 'syllable',
  async fetch(ctx, signal) {
    const entries = await loadAmllIndex(signal);
    if (entries.length === 0) return null;

    const targetTitle = normalizeCompare(ctx.cleanTitle || ctx.title);
    const targetArtist = normalizeCompare(ctx.cleanArtist || ctx.artist);
    if (!targetTitle) return null;

    const match = entries.find(
      (e) =>
        e.titleNorm === targetTitle &&
        (!targetArtist || e.artistNorm.includes(targetArtist) || targetArtist.includes(e.artistNorm))
    );
    if (!match) return null;

    const safeFile = encodeURIComponent(match.rawName);
    const xml = await fetchText(
      `https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/raw-lyrics/${safeFile}`,
      { signal, timeoutMs: 3200 }
    );
    if (!xml || !xml.includes('<tt')) return null;

    const parsed = parseAutoLyrics(xml, 'ttml');
    if (!parsed) return null;
    return {
      ...parsed,
      matchedTitle: ctx.cleanTitle,
      matchedArtist: ctx.cleanArtist,
      attribution: {
        label: 'AMLL TTML DB',
        url: 'https://github.com/amll-dev/amll-ttml-db',
      },
    };
  },
};
