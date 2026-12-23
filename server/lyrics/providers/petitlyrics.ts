import { fetchText } from '../http.ts';
import { parseWsy } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

export const petitLyricsProvider: LyricsProvider = {
  id: 'petitlyrics',
  name: 'PetitLyrics',
  tier: 1,
  defaultGranularity: 'word',
  async fetch(ctx, signal) {
    const body = new URLSearchParams({
      key_title: ctx.cleanTitle || ctx.title,
      key_artist: ctx.cleanArtist || ctx.artist,
      clientAppId: 'on1540020',
      terminalType: '10',
      lyricsType: '3',
      maxCount: '3',
    });

    const xml = await fetchText('https://p1.petitlyrics.com/api/GetPetitLyricsData.php', {
      method: 'POST',
      signal,
      timeoutMs: 3600,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!xml) return null;

    const dataMatch = /<lyricsData>([^<]+)<\/lyricsData>/i.exec(xml);
    if (!dataMatch) return null;
    const decoded = Buffer.from(dataMatch[1].trim(), 'base64').toString('utf8');
    if (!decoded.includes('<line')) return null;

    const parsed = parseWsy(decoded);
    if (parsed.lines.length === 0) return null;
    return {
      lines: parsed.lines,
      mode: parsed.hasWordTimings ? 'word' : 'line',
      granularity: parsed.hasWordTimings ? 'word' : 'line',
    };
  },
};
