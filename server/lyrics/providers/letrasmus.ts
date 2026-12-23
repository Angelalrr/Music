import { decodeXmlEntities } from '../../helpers.ts';
import { fetchJson, fetchText } from '../http.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface LetrasSuggestRes {
  response?: {
    docs?: Array<{
      t?: string;
      txt?: string;
      art?: string;
      dns?: string;
      url?: string;
    }>;
  };
}

export const letrasMusProvider: LyricsProvider = {
  id: 'letrasmus',
  name: 'Letras.mus.br',
  tier: 3,
  defaultGranularity: 'plain',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanArtist} ${ctx.cleanTitle}`.trim();
    const rawText = await fetchText(
      `https://solr.sscdn.co/letras/m1/?q=${encodeURIComponent(q)}&wt=json&callback=`,
      { signal, timeoutMs: 3200 }
    );
    if (!rawText) return null;

    const jsonStr = rawText.replace(/^[^(]*\(/, '').replace(/\);?\s*$/, '').trim();
    let parsed: LetrasSuggestRes | null = null;
    try {
      parsed = JSON.parse(jsonStr) as LetrasSuggestRes;
    } catch {
      const tryDirect = await fetchJson<LetrasSuggestRes>(
        `https://solr.sscdn.co/letras/m1/?q=${encodeURIComponent(q)}&wt=json`,
        { signal, timeoutMs: 2800 }
      ).catch(() => null);
      parsed = tryDirect;
    }

    const doc = parsed?.response?.docs?.find((d) => d.dns && d.url && d.t !== '1');
    if (!doc?.dns || !doc?.url) return null;

    const html = await fetchText(`https://www.letras.mus.br/${doc.dns}/${doc.url}/`, {
      signal,
      timeoutMs: 3400,
    });
    if (!html) return null;

    const lyricDiv = /<div[^>]*class="[^"]*lyric-original[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
    if (!lyricDiv) return null;

    const text = decodeXmlEntities(
      lyricDiv[1]
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, '')
    );
    const lines = parsePlainText(text);
    if (lines.length < 4) return null;

    return {
      lines,
      mode: 'plain',
      granularity: 'plain',
      matchedTitle: doc.txt,
      matchedArtist: doc.art,
      attribution: {
        label: 'Letras.mus.br',
        url: 'https://www.letras.mus.br',
      },
    };
  },
};
