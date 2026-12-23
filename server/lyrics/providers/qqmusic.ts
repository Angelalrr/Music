import { fetchJson, fetchText } from '../http.ts';
import { decryptQrcHex, mergeTranslationLrc, parseLrc, parseQrc } from '../parsers.ts';
import type { LyricsProvider } from '../types.ts';

interface QqSearchRes {
  data?: {
    song?: {
      list?: Array<{
        songid?: number;
        songmid?: string;
        songname?: string;
        singer?: Array<{ name?: string }>;
        interval?: number;
      }>;
    };
  };
}

interface QqLyricRes {
  lyric?: string;
  trans?: string;
}

export const qqMusicProvider: LyricsProvider = {
  id: 'qqmusic',
  name: 'QQ Music',
  tier: 1,
  defaultGranularity: 'syllable',
  async fetch(ctx, signal) {
    const query = `${ctx.cleanTitle} ${ctx.cleanArtist}`.trim();
    const searchData = await fetchJson<QqSearchRes>(
      `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&n=5&p=1&w=${encodeURIComponent(query)}`,
      {
        signal,
        timeoutMs: 3500,
        headers: { Referer: 'https://y.qq.com/' },
      }
    );
    const list = searchData?.data?.song?.list ?? [];
    if (list.length === 0) return null;

    const top = list[0];
    if (!top.songmid && !top.songid) return null;

    // 1. Try QRC encrypted syllable lyrics (Triple DES + zlib)
    if (top.songid) {
      const qrcXml = await fetchText(
        `https://c.y.qq.com/qqmusic/fcgi-bin/lyric_download.fcg?version=15&miniversion=82&lrctype=4&musicid=${top.songid}`,
        {
          signal,
          timeoutMs: 3500,
          headers: { Referer: 'https://y.qq.com/' },
        }
      ).catch(() => null);

      if (qrcXml) {
        const contentMatch = /<content[^>]*><!\[CDATA\[([0-9a-fA-F]+)\]\]><\/content>/i.exec(qrcXml);
        if (contentMatch) {
          const decrypted = decryptQrcHex(contentMatch[1]);
          if (decrypted) {
            const parsedQrc = parseQrc(decrypted);
            if (parsedQrc.lines.length > 0) {
              return {
                lines: parsedQrc.lines,
                mode: parsedQrc.hasWordTimings ? 'word' : 'line',
                granularity: parsedQrc.hasWordTimings ? 'syllable' : 'line',
                matchedTitle: top.songname,
                matchedArtist: top.singer?.map((s) => s.name).filter(Boolean).join(', '),
                matchedDurationSec: top.interval,
              };
            }
          }
        }
      }
    }

    // 2. Fallback to standard base64 LRC + translation
    if (top.songmid) {
      const lrcData = await fetchJson<QqLyricRes>(
        `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(top.songmid)}&format=json&nobase64=0`,
        {
          signal,
          timeoutMs: 3200,
          headers: { Referer: 'https://y.qq.com/' },
        }
      ).catch(() => null);

      if (lrcData?.lyric) {
        const rawLrc = Buffer.from(lrcData.lyric, 'base64').toString('utf8');
        let lines = parseLrc(rawLrc);
        if (lrcData.trans) {
          const rawTrans = Buffer.from(lrcData.trans, 'base64').toString('utf8');
          lines = mergeTranslationLrc(lines, rawTrans);
        }
        if (lines.length > 0) {
          return {
            lines,
            mode: 'line',
            granularity: 'line',
            matchedTitle: top.songname,
            matchedArtist: top.singer?.map((s) => s.name).filter(Boolean).join(', '),
            matchedDurationSec: top.interval,
          };
        }
      }
    }
    return null;
  },
};
