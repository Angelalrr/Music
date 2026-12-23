import { decodeXmlEntities } from '../../helpers.ts';
import { fetchJson, fetchText } from '../http.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface GeniusSearchRes {
  response?: {
    sections?: Array<{
      type?: string;
      hits?: Array<{
        result?: {
          title?: string;
          primary_artist?: { name?: string };
          url?: string;
        };
      }>;
    }>;
  };
}

export const geniusProvider: LyricsProvider = {
  id: 'genius',
  name: 'Genius',
  tier: 3,
  defaultGranularity: 'plain',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanArtist} ${ctx.cleanTitle}`.trim();
    const search = await fetchJson<GeniusSearchRes>(
      `https://genius.com/api/search/multi?per_page=5&q=${encodeURIComponent(q)}`,
      { signal, timeoutMs: 3400 }
    );
    const songSection = search?.response?.sections?.find((s) => s.type === 'song');
    const hit = songSection?.hits?.[0]?.result;
    if (!hit?.url || !hit.url.startsWith('https://genius.com/')) return null;

    const html = await fetchText(hit.url, { signal, timeoutMs: 3600 });
    if (!html) return null;

    const containers: string[] = [];
    const blockRe = /<div[^>]*data-lyrics-container="true"[^>]*>([\s\S]*?)<\/div>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(html)) !== null) {
      containers.push(
        decodeXmlEntities(
          m[1]
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, '')
        )
      );
    }

    const joined = containers.join('\n').trim();
    const lines = parsePlainText(joined);
    if (lines.length < 4) return null;

    return {
      lines,
      mode: 'plain',
      granularity: 'plain',
      matchedTitle: hit.title,
      matchedArtist: hit.primary_artist?.name,
      attribution: {
        label: 'Genius',
        url: 'https://genius.com',
      },
    };
  },
};
