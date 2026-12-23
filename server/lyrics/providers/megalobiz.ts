import { decodeXmlEntities } from '../../helpers.ts';
import { fetchText } from '../http.ts';
import { parseLrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

export const megalobizProvider: LyricsProvider = {
  id: 'megalobiz',
  name: 'Megalobiz',
  tier: 2,
  defaultGranularity: 'line',
  async fetch(ctx, signal) {
    const q = `${ctx.cleanArtist} ${ctx.cleanTitle}`.trim();
    const searchHtml = await fetchText(
      `https://www.megalobiz.com/search/all?qry=${encodeURIComponent(q)}&searchButton.x=0&searchButton.y=0`,
      { signal, timeoutMs: 3600 }
    );
    if (!searchHtml) return null;

    const linkMatch = /href="(\/lrc\/maker\/[^"]+)"/i.exec(searchHtml);
    if (!linkMatch) return null;

    const pageHtml = await fetchText(`https://www.megalobiz.com${linkMatch[1]}`, {
      signal,
      timeoutMs: 3400,
    });
    if (!pageHtml) return null;

    const lrcBlock = /<span[^>]*id="lrc_\d+_details"[^>]*>([\s\S]*?)<\/span>/i.exec(pageHtml);
    if (!lrcBlock) return null;

    const cleanLrc = decodeXmlEntities(
      lrcBlock[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    );
    const lines = parseLrc(cleanLrc);
    if (lines.length < 4) return null;

    return {
      lines,
      mode: 'line',
      granularity: 'line',
    };
  },
};
