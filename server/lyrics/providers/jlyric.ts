import { decodeXmlEntities } from '../../helpers.ts';
import { fetchText } from '../http.ts';
import { parsePlainText } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

/**
 * J-Lyric & UtaTen fallback — strictly activates ONLY when CJK/Japanese characters
 * appear in track title or artist name.
 */
export const jLyricProvider: LyricsProvider = {
  id: 'jlyric',
  name: 'J-Lyric / UtaTen',
  tier: 3,
  defaultGranularity: 'plain',
  shouldRun: (ctx) => ctx.hasCjk,
  async fetch(ctx, signal) {
    if (!ctx.hasCjk) return null;

    // 1. Try J-Lyric
    const jlQs = new URLSearchParams({
      kt: ctx.cleanTitle || ctx.title,
      ka: ctx.cleanArtist || ctx.artist,
    });
    const jlHtml = await fetchText(`https://search.j-lyric.net/index.php?${jlQs.toString()}`, {
      signal,
      timeoutMs: 3400,
    }).catch(() => null);

    if (jlHtml) {
      const linkMatch = /href="(https:\/\/j-lyric\.net\/artist\/[^"]+\.html)"/i.exec(jlHtml);
      if (linkMatch) {
        const songHtml = await fetchText(linkMatch[1], { signal, timeoutMs: 3400 }).catch(() => null);
        const bodyMatch = songHtml ? /<p[^>]*id="Lyric"[^>]*>([\s\S]*?)<\/p>/i.exec(songHtml) : null;
        if (bodyMatch) {
          const text = decodeXmlEntities(
            bodyMatch[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
          );
          const lines = parsePlainText(text);
          if (lines.length >= 4) {
            return { lines, mode: 'plain', granularity: 'plain' };
          }
        }
      }
    }

    // 2. Fallback to UtaTen
    const utQs = new URLSearchParams({
      title: ctx.cleanTitle || ctx.title,
      artist_name: ctx.cleanArtist || ctx.artist,
    });
    const utHtml = await fetchText(`https://utaten.com/search?${utQs.toString()}`, {
      signal,
      timeoutMs: 3400,
    }).catch(() => null);

    if (utHtml) {
      const linkMatch = /href="(\/lyric\/[^"]+\/)"/i.exec(utHtml);
      if (linkMatch) {
        const songHtml = await fetchText(`https://utaten.com${linkMatch[1]}`, {
          signal,
          timeoutMs: 3400,
        }).catch(() => null);
        const hiragana = songHtml ? /<div[^>]*class="hiragana"[^>]*>([\s\S]*?)<\/div>/i.exec(songHtml) : null;
        if (hiragana) {
          const stripped = decodeXmlEntities(
            hiragana[1]
              .replace(/<span[^>]*class="rt"[^>]*>[\s\S]*?<\/span>/gi, '')
              .replace(/<br\s*\/?>/gi, '\n')
              .replace(/<[^>]+>/g, '')
          );
          const lines = parsePlainText(stripped);
          if (lines.length >= 4) {
            return { lines, mode: 'plain', granularity: 'plain' };
          }
        }
      }
    }

    return null;
  },
};
