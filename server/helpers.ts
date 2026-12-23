export interface ThumbnailLike {
  url?: string;
  width?: number;
  height?: number;
}

export interface ArtistCredit {
  name: string;
  browseId?: string;
}

export interface NormalizedTrack {
  videoId: string;
  title: string;
  artist: string;
  artistId?: string;
  artists?: ArtistCredit[];
  album?: string;
  albumId?: string;
  duration: number;
  durationText: string;
  cover: string;
  coverHD: string;
  isExplicit: boolean;
  isAtv?: boolean;
  bpm?: number;
  rank?: number;
  reason?: string;
  queueSource?: 'library' | 'smart_shuffle' | 'auto_continue';
}

export interface NormalizedAlbum {
  browseId: string;
  title: string;
  artist: string;
  artistId?: string;
  year?: string;
  type: string;
  cover: string;
  coverHD: string;
  isExplicit: boolean;
}

export interface NormalizedArtist {
  browseId: string;
  name: string;
  subscribers?: string;
  cover: string;
  coverHD: string;
}

export interface NormalizedPlaylist {
  playlistId: string;
  title: string;
  author: string;
  itemCount?: string;
  cover: string;
  coverHD: string;
}

export interface EditorialPick {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  cover: string;
  coverHD: string;
  kind: 'track' | 'album' | 'playlist';
  targetId: string;
  track?: NormalizedTrack;
}

export interface LyricWord {
  text: string;
  startTime: number;
  endTime: number;
  startMs: number;
  endMs: number;
  endsWithSpace?: boolean;
  isBackground?: boolean;
}

export interface LyricBgVocal {
  text: string;
  startMs: number;
  endMs?: number;
  words?: LyricWord[];
  isEstimated?: boolean;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  startMs: number;
  endMs?: number;
  text: string;
  words?: LyricWord[];
  lineMode?: 'word' | 'line';
  agent?: 'v1' | 'v2' | 'v1000';
  translation?: string;
  bgText?: string;
  bgWords?: LyricWord[];
  bgVocals?: LyricBgVocal;
}

const NON_ADLIB_PAREN_RE =
  /^(?:feat\.?|ft\.?|with|prod\.?|official|video|audio|lyric|lyrics|visualizer|remaster|radio\s*edit|explicit|clean|live|en\s*vivo|acoustic|instrumental|ver\.?|version|edit|mix|remix|intro|outro|chorus|coro|verse|verso|bridge|puente|\d+x|x\d+)\b/i;

/**
 * Splits a trailing or standalone parenthetical ad-lib like "(Yeah-ah)" or "Verse (oh-oh)"
 * into main text + backing vocal text. Never invents word timings.
 */
export function splitParentheticalBgVocal(rawText: string): { mainText: string; bgText?: string } {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return { mainText: '' };

  // Standalone parenthetical line: "(Yeah-ah)"
  const soloMatch = /^\(([^()]{1,64})\)$/.exec(trimmed);
  if (soloMatch) {
    const inner = soloMatch[1].trim();
    if (!inner || NON_ADLIB_PAREN_RE.test(inner)) {
      return { mainText: trimmed };
    }
    return { mainText: '', bgText: `(${inner})` };
  }

  // Trailing parenthetical ad-lib: "No sé qué hacer (Yeah-ah)"
  const trailMatch = /^(.+?)\s*\(([^()]{1,64})\)$/.exec(trimmed);
  if (trailMatch) {
    const main = trailMatch[1].trim();
    const inner = trailMatch[2].trim();
    if (main && inner && !NON_ADLIB_PAREN_RE.test(inner)) {
      return { mainText: main, bgText: `(${inner})` };
    }
  }

  return { mainText: trimmed };
}

export function getText(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text.trim();
    if (Array.isArray(obj.runs)) {
      return obj.runs
        .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? (r as Record<string, unknown>).text : ''))
        .join('')
        .trim();
    }
    if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
    if (typeof obj.toString === 'function' && obj.toString !== Object.prototype.toString) {
      const str = obj.toString();
      if (str && str !== '[object Object]') return str.trim();
    }
  }
  return '';
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const IMAGE_PROXY_EXACT_HOSTS = new Set([
  'lh3.googleusercontent.com',
  'yt3.ggpht.com',
  'i.ytimg.com',
  'mzstatic.com',
  'cdn-images.dzcdn.net',
  'e-cdns-images.dzcdn.net',
]);

const IMAGE_PROXY_SUFFIX_HOSTS = [
  '.googleusercontent.com',
  '.ggpht.com',
  '.ytimg.com',
  '.mzstatic.com',
  '.dzcdn.net',
];

function isIpOrLocalHostname(host: string): boolean {
  const clean = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean || clean === 'localhost' || clean.endsWith('.local') || clean.endsWith('.internal')) {
    return true;
  }
  // IPv4 literal
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) return true;
  // IPv6 literal
  if (clean.includes(':')) return true;
  return false;
}

export function validateImageProxyUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, error: 'URL de imagen requerida.' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { ok: false, error: 'URL demasiado larga.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL inválida.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Solo se permiten URLs HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'No se permiten credenciales en la URL.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Puerto no permitido.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (isIpOrLocalHostname(host)) {
    return { ok: false, error: 'Host no permitido.' };
  }
  const allowed =
    IMAGE_PROXY_EXACT_HOSTS.has(host) ||
    IMAGE_PROXY_SUFFIX_HOSTS.some((suffix) => host.endsWith(suffix));
  if (!allowed) {
    return { ok: false, error: 'Dominio de imagen no autorizado.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function upscaleArtwork(rawUrl: string, size: 544 | 1200 = 544): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let url = rawUrl.trim();
  if (url.startsWith('//')) {
    url = `https:${url}`;
  }
  if (!isSafeHttpUrl(url)) return '';

  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    const target = `=w${size}-h${size}-l90-rj`;
    if (/=w\d+-h\d+[^&\s]*/.test(url)) {
      return url.replace(/=w\d+-h\d+[^&\s]*/, target);
    }
    if (/=s\d+[^&\s]*/.test(url)) {
      return url.replace(/=s\d+[^&\s]*/, target);
    }
    return `${url}${target}`;
  }

  if (url.includes('mzstatic.com')) {
    const dim = size === 1200 ? '1000x1000bb' : '600x600bb';
    return url.replace(/\/\d+x\d+bb(\.[a-z]+)$/i, `/${dim}$1`);
  }

  return url;
}

export function pickBestThumb(input: unknown, size: 544 | 1200 = 544): string {
  let list: ThumbnailLike[] = [];
  if (Array.isArray(input)) {
    list = input as ThumbnailLike[];
  } else if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (Array.isArray(obj.thumbnails)) {
      list = obj.thumbnails as ThumbnailLike[];
    } else if (Array.isArray(obj.contents)) {
      list = obj.contents as ThumbnailLike[];
    } else if (obj.thumbnail && typeof obj.thumbnail === 'object') {
      return pickBestThumb(obj.thumbnail, size);
    } else if (typeof obj.url === 'string') {
      list = [obj as ThumbnailLike];
    }
  }

  const valid = list.filter((t) => t && typeof t.url === 'string' && t.url.trim().length > 0);
  if (valid.length === 0) return '';

  // Prefer square thumbnails first, then largest width
  const sorted = [...valid].sort((a, b) => {
    const aw = a.width ?? 0;
    const ah = a.height ?? 0;
    const bw = b.width ?? 0;
    const bh = b.height ?? 0;
    const aRatio = aw > 0 && ah > 0 ? Math.abs(aw / ah - 1) : 0.5;
    const bRatio = bw > 0 && bh > 0 ? Math.abs(bw / bh - 1) : 0.5;
    const aSquare = aRatio < 0.15 ? 1 : 0;
    const bSquare = bRatio < 0.15 ? 1 : 0;
    if (aSquare !== bSquare) return bSquare - aSquare;
    return bw * bh - aw * ah;
  });

  return upscaleArtwork(sorted[0].url ?? '', size);
}

export function isWideThumbnail(url: string): boolean {
  if (!url) return false;
  return url.includes('i.ytimg.com/vi/') && !url.includes('lh3.googleusercontent.com');
}

export function parseDurationSec(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input) && input >= 0) {
    return Math.round(input);
  }
  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return Math.max(0, Math.round(obj.seconds));
    }
    if (typeof obj.text === 'string') {
      return parseDurationSec(obj.text);
    }
  }
  const str = getText(input);
  if (!str) return 0;
  const match = str.match(/(\d+:)?\d{1,2}:\d{2}/);
  if (!match) {
    const asNum = Number(str);
    return Number.isFinite(asNum) && asNum >= 0 ? Math.round(asNum) : 0;
  }
  const parts = match[0].split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

export function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function isExplicitItem(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  if (obj.is_explicit === true || obj.explicit === true) return true;
  if (Array.isArray(obj.badges)) {
    return obj.badges.some((b) => {
      if (!b || typeof b !== 'object') return false;
      const badge = b as Record<string, unknown>;
      const iconType = String(badge.icon_type ?? badge.type ?? '').toUpperCase();
      const label = getText(badge.label ?? badge.tooltip ?? '').toUpperCase();
      return iconType.includes('EXPLICIT') || label.includes('EXPLICIT');
    });
  }
  return false;
}

export function cleanTitleForLyrics(title: string): string {
  return title
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|with|prod\.?|official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?|visualizer)|video\s*oficial|audio\s*oficial|letra|lyrics|hd|4k|remaster(?:ed)?(?:\s*\d{4})?|radio\s*edit|visualizer|en\s*vivo|live)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(?:official\s*(?:video|audio)|lyric\s*video|video\s*oficial|audio\s*oficial|remastered.*)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanArtistForLyrics(artist: string): string {
  return artist
    .split(/\s*(?:,|&|feat\.?|ft\.?|x|\/)\s*/i)[0]
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
}

function validateAndSortWords(rawWords: LyricWord[]): LyricWord[] | null {
  if (rawWords.length === 0) return null;

  for (const w of rawWords) {
    if (
      !Number.isFinite(w.startMs) ||
      !Number.isFinite(w.endMs) ||
      w.startMs < 0 ||
      w.endMs <= w.startMs
    ) {
      return null;
    }
  }

  // Detect severely out-of-order or corrupt overlapping timestamps
  let outOfOrder = false;
  for (let i = 1; i < rawWords.length; i += 1) {
    const prev = rawWords[i - 1];
    const cur = rawWords[i];
    if (cur.startMs < prev.startMs - 50) {
      outOfOrder = true;
      break;
    }
    if (cur.startMs < prev.endMs - 250) {
      return null;
    }
  }
  if (outOfOrder) return null;

  const sorted = [...rawWords].sort((a, b) => a.startMs - b.startMs);
  // Final strict non-decreasing sanity pass
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].endMs <= sorted[i].startMs) return null;
  }
  return sorted;
}

export function parseLrc(lrc: string): LyricLine[] {
  if (!lrc || typeof lrc !== 'string') return [];
  const rawLines = lrc.split(/\r?\n/);
  const result: LyricLine[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:[\.:](\d{1,3}))?\]/g;
  const wordTagRegex = /<(\d{1,2}):(\d{2})(?:[\.:](\d{1,3}))?>([^<]*)/g;

  const toMs = (mStr: string, sStr: string, fStr?: string): number => {
    const mins = Number.parseInt(mStr, 10);
    const secs = Number.parseInt(sStr, 10);
    const fracRaw = fStr ?? '0';
    const fracMs = fracRaw.length === 3
      ? Number.parseInt(fracRaw, 10)
      : fracRaw.length === 2
        ? Number.parseInt(fracRaw, 10) * 10
        : Number.parseInt(fracRaw, 10) * 100;
    return mins * 60000 + secs * 1000 + fracMs;
  };

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const timestampsMs: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(trimmed)) !== null) {
      timestampsMs.push(toMs(match[1], match[2], match[3]));
    }
    if (timestampsMs.length === 0) continue;

    const rawText = trimmed.replace(tagRegex, '').trim();
    const hasEnhancedWords = /<\d{1,2}:\d{2}(?:[\.:]\d{1,3})?>/.test(rawText);

    if (hasEnhancedWords) {
      const parsedTokens: Array<{ startMs: number; text: string }> = [];
      wordTagRegex.lastIndex = 0;
      let wm: RegExpExecArray | null;
      while ((wm = wordTagRegex.exec(rawText)) !== null) {
        if (wm[4]) {
          parsedTokens.push({ startMs: toMs(wm[1], wm[2], wm[3]), text: wm[4] });
        }
      }
      const candidateWords: LyricWord[] = [];
      for (let i = 0; i < parsedTokens.length; i += 1) {
        const tok = parsedTokens[i];
        const next = parsedTokens[i + 1];
        const clean = tok.text.trim();
        if (!clean) continue;
        // Enhanced LRC only carries word start tags; skip fake word duration on the final token if unknown
        const endMs = next ? next.startMs : tok.startMs + 500;
        if (endMs <= tok.startMs) continue;
        candidateWords.push({
          text: clean,
          startMs: tok.startMs,
          endMs,
          startTime: Number((tok.startMs / 1000).toFixed(3)),
          endTime: Number((endMs / 1000).toFixed(3)),
          endsWithSpace: /\s$/.test(tok.text),
        });
      }
      const validWords = validateAndSortWords(candidateWords);
      const plainText = rawText.replace(/<\d{1,2}:\d{2}(?:[\.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
      for (const startMs of timestampsMs) {
        const sec = Number((startMs / 1000).toFixed(3));
        if (validWords && validWords.length > 0) {
          const endMs = validWords[validWords.length - 1].endMs;
          result.push({
            time: sec,
            startMs,
            endMs,
            endTime: Number((endMs / 1000).toFixed(3)),
            text: plainText,
            words: validWords,
            lineMode: 'word',
          });
        } else {
          result.push({
            time: sec,
            startMs,
            text: plainText,
            lineMode: 'line',
          });
        }
      }
    } else {
      // Standard LRC: line timestamps ONLY — NEVER synthesize fake word timings
      const split = splitParentheticalBgVocal(rawText);
      for (const startMs of timestampsMs) {
        result.push({
          time: Number((startMs / 1000).toFixed(3)),
          startMs,
          text: split.mainText,
          lineMode: 'line',
          ...(split.bgText
            ? {
                bgText: split.bgText,
                bgVocals: {
                  text: split.bgText,
                  startMs,
                  isEstimated: true,
                },
              }
            : {}),
        });
      }
    }
  }

  result.sort((a, b) => a.startMs - b.startMs);
  return result;
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseTtmlTimeMs(raw: string | undefined): number {
  if (!raw || typeof raw !== 'string') return -1;
  const s = raw.trim();
  if (!s) return -1;
  if (/^\d+(?:\.\d+)?ms$/i.test(s)) {
    const val = Number.parseFloat(s.slice(0, -2));
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : -1;
  }
  if (/^\d+(?:\.\d+)?s$/i.test(s)) {
    const val = Number.parseFloat(s.slice(0, -1)) * 1000;
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : -1;
  }
  const parts = s.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  }
  if (parts.length === 2) {
    return Math.round((parts[0] * 60 + parts[1]) * 1000);
  }
  if (parts.length === 1) {
    return Math.round(parts[0] * 1000);
  }
  return -1;
}

export function parseTtmlTime(raw: string | undefined): number {
  const ms = parseTtmlTimeMs(raw);
  return ms < 0 ? -1 : Number((ms / 1000).toFixed(3));
}

function getAttr(attrs: string, name: string): string | undefined {
  const regex = new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}\\s*=\\s*"([^"]*)"`, 'i');
  const m = regex.exec(attrs);
  if (m) return decodeXmlEntities(m[1]);
  const single = new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}\\s*=\\s*'([^']*)'`, 'i');
  const m2 = single.exec(attrs);
  return m2 ? decodeXmlEntities(m2[1]) : undefined;
}

export function parseTtml(xml: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!xml || typeof xml !== 'string' || !xml.includes('<p')) {
    return { lines: [], hasWordTimings: false };
  }

  // Optional Apple Music <translations> map keyed by itunes:key
  const translations = new Map<string, string>();
  const transBlockMatch = /<translations[^>]*>([\s\S]*?)<\/translations>/i.exec(xml);
  if (transBlockMatch) {
    const transTextRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = transTextRegex.exec(transBlockMatch[1])) !== null) {
      const key = getAttr(tm[1], 'for');
      const val = decodeXmlEntities(tm[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (key && val) translations.set(key, val);
    }
  }

  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pm: RegExpExecArray | null;

  while ((pm = pRegex.exec(xml)) !== null) {
    const pAttrs = pm[1];
    const pInner = pm[2];
    const pBeginMs = parseTtmlTimeMs(getAttr(pAttrs, 'begin'));
    const pEndMs = parseTtmlTimeMs(getAttr(pAttrs, 'end'));
    const key = getAttr(pAttrs, 'itunes:key');
    const rawAgent = getAttr(pAttrs, 'ttm:agent') ?? '';
    const agent: LyricLine['agent'] =
      rawAgent === 'v2' ? 'v2' : rawAgent === 'v1000' ? 'v1000' : 'v1';

    let translation = key ? translations.get(key) : undefined;
    const bgTextParts: string[] = [];
    const rawBgWords: LyricWord[] = [];
    const rawMainWords: LyricWord[] = [];
    let bgContainerBeginMs = -1;
    let bgContainerEndMs = -1;
    let mainWordSpanCorrupt = false;
    let bgWordSpanCorrupt = false;

    const pushWord = (
      isBg: boolean,
      cleanText: string,
      beginMs: number,
      endMs: number,
      endsWithSpace: boolean
    ) => {
      if (beginMs < 0 || endMs <= beginMs) {
        if (isBg) bgWordSpanCorrupt = true;
        else mainWordSpanCorrupt = true;
        return;
      }
      const target = isBg ? rawBgWords : rawMainWords;
      target.push({
        text: cleanText,
        startMs: beginMs,
        endMs,
        startTime: Number((beginMs / 1000).toFixed(3)),
        endTime: Number((endMs / 1000).toFixed(3)),
        endsWithSpace,
        ...(isBg ? { isBackground: true } : {}),
      });
    };

    // Depth-tracking scanner so nested <span ttm:role="x-bg"><span ...>...</span></span> parses strictly
    const extractNestedSpans = (src: string, isBg: boolean): string => {
      let pos = 0;
      let collected = '';

      while (pos < src.length) {
        const openIdx = src.indexOf('<span', pos);
        if (openIdx === -1) {
          const tail = decodeXmlEntities(src.slice(pos).replace(/<[^>]+>/g, ''));
          collected += tail;
          if (/^\s+$/.test(tail)) {
            const arr = isBg ? rawBgWords : rawMainWords;
            if (arr.length > 0) arr[arr.length - 1].endsWithSpace = true;
          }
          break;
        }

        if (openIdx > pos) {
          const between = decodeXmlEntities(src.slice(pos, openIdx).replace(/<[^>]+>/g, ''));
          collected += between;
          if (/^\s+$/.test(between)) {
            const arr = isBg ? rawBgWords : rawMainWords;
            if (arr.length > 0) arr[arr.length - 1].endsWithSpace = true;
          }
        }

        const tagEnd = src.indexOf('>', openIdx);
        if (tagEnd === -1) break;

        if (src[tagEnd - 1] === '/') {
          pos = tagEnd + 1;
          continue;
        }

        const sAttrs = src.slice(openIdx + 5, tagEnd);

        // Find matching closing </span>
        let depth = 1;
        let scan = tagEnd + 1;
        let closeIdx = -1;
        while (scan < src.length && depth > 0) {
          const nextOpen = src.indexOf('<span', scan);
          const nextClose = src.indexOf('</span>', scan);
          if (nextClose === -1) break;
          if (nextOpen !== -1 && nextOpen < nextClose) {
            const nestedEnd = src.indexOf('>', nextOpen);
            if (nestedEnd !== -1 && src[nestedEnd - 1] === '/') {
              scan = nestedEnd + 1;
            } else {
              depth += 1;
              scan = nestedEnd !== -1 ? nestedEnd + 1 : nextOpen + 5;
            }
          } else {
            depth -= 1;
            if (depth === 0) closeIdx = nextClose;
            scan = nextClose + 7;
          }
        }

        if (closeIdx === -1) break;

        const sBody = src.slice(tagEnd + 1, closeIdx);
        pos = closeIdx + 7;
        const role = (getAttr(sAttrs, 'ttm:role') ?? '').toLowerCase();

        if (role === 'x-translation') {
          const tr = decodeXmlEntities(sBody.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
          if (tr && !translation) translation = tr;
          continue;
        }
        if (role === 'x-roman') {
          continue;
        }
        if (role === 'x-bg') {
          const bgBeginAttr = parseTtmlTimeMs(getAttr(sAttrs, 'begin'));
          const bgEndAttr = parseTtmlTimeMs(getAttr(sAttrs, 'end'));
          if (bgBeginAttr >= 0 && (bgContainerBeginMs < 0 || bgBeginAttr < bgContainerBeginMs)) {
            bgContainerBeginMs = bgBeginAttr;
          }
          if (bgEndAttr >= 0 && bgEndAttr > bgContainerEndMs) {
            bgContainerEndMs = bgEndAttr;
          }
          if (sBody.includes('<span')) {
            // Recurse: inner word spans carry their OWN begin/end — never copy parent <p> begin!
            const bgClean = extractNestedSpans(sBody, true).replace(/\s+/g, ' ').trim();
            if (bgClean) bgTextParts.push(bgClean);
          } else {
            // Single flat <span ttm:role="x-bg" begin="..." end="...">(oh yeah)</span>
            const bgRaw = decodeXmlEntities(sBody.replace(/<[^>]+>/g, ''));
            const bgClean = bgRaw.replace(/\s+/g, ' ').trim();
            if (bgClean) {
              bgTextParts.push(bgClean);
              if (bgBeginAttr >= 0 && bgEndAttr > bgBeginAttr) {
                pushWord(true, bgClean, bgBeginAttr, bgEndAttr, false);
              }
            }
          }
          continue;
        }

        if (sBody.includes('<span')) {
          collected += extractNestedSpans(sBody, isBg);
          continue;
        }

        const sBeginMs = parseTtmlTimeMs(getAttr(sAttrs, 'begin'));
        const sEndMs = parseTtmlTimeMs(getAttr(sAttrs, 'end'));
        const rawText = decodeXmlEntities(sBody.replace(/<[^>]+>/g, ''));
        const endsWithSpace = /\s$/.test(rawText) || /^\s/.test(src.slice(pos, pos + 1));
        const cleanText = rawText.replace(/\s+/g, ' ').trim();

        if (cleanText) {
          if (sBeginMs >= 0 || sEndMs >= 0) {
            pushWord(isBg, cleanText, sBeginMs, sEndMs, endsWithSpace);
          }
          collected += rawText;
        }
      }

      return collected;
    };

    const rawMain = extractNestedSpans(pInner, false);
    const validMainWords = mainWordSpanCorrupt ? null : validateAndSortWords(rawMainWords);
    const validBgWords = bgWordSpanCorrupt ? null : validateAndSortWords(rawBgWords);

    const mainText = validMainWords && validMainWords.length > 0
      ? validMainWords
          .map((w, i) => w.text + (w.endsWithSpace && i < validMainWords.length - 1 ? ' ' : ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : rawMain.replace(/\s+/g, ' ').trim();

    const bgText = validBgWords && validBgWords.length > 0
      ? validBgWords
          .map((w, i) => w.text + (w.endsWithSpace && i < validBgWords.length - 1 ? ' ' : ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : bgTextParts.join(' ').trim();

    if (!mainText && !bgText) continue;

    const lineStartMs =
      pBeginMs >= 0
        ? pBeginMs
        : validMainWords?.[0]?.startMs ?? validBgWords?.[0]?.startMs ?? -1;
    if (lineStartMs < 0) continue;

    const derivedEndMs = (() => {
      const mEnd = validMainWords?.[validMainWords.length - 1]?.endMs ?? -1;
      const bEnd = validBgWords?.[validBgWords.length - 1]?.endMs ?? -1;
      const maxWordEnd = Math.max(mEnd, bEnd);
      if (pEndMs >= lineStartMs) return Math.max(pEndMs, maxWordEnd);
      return maxWordEnd > lineStartMs ? maxWordEnd : undefined;
    })();

    const lineHasRealWords = Boolean(
      (validMainWords && validMainWords.length > 0) ||
        (validBgWords && validBgWords.length > 0)
    );
    if (lineHasRealWords) {
      hasWordTimings = true;
    }

    const hasRealBgTiming = Boolean(
      (validBgWords && validBgWords.length > 0) ||
        (bgContainerBeginMs >= 0 && bgContainerEndMs > bgContainerBeginMs)
    );
    const bgStartMs = validBgWords?.[0]?.startMs ?? (bgContainerBeginMs >= 0 ? bgContainerBeginMs : lineStartMs);
    const bgEndMs =
      validBgWords?.[validBgWords.length - 1]?.endMs ??
      (bgContainerEndMs > bgStartMs ? bgContainerEndMs : undefined);

    lines.push({
      time: Number((lineStartMs / 1000).toFixed(3)),
      startMs: lineStartMs,
      ...(derivedEndMs !== undefined
        ? {
            endMs: derivedEndMs,
            endTime: Number((derivedEndMs / 1000).toFixed(3)),
          }
        : {}),
      text: mainText,
      lineMode: lineHasRealWords ? 'word' : 'line',
      ...(validMainWords && validMainWords.length > 0 ? { words: validMainWords } : {}),
      agent,
      ...(translation ? { translation } : {}),
      ...(bgText ? { bgText } : {}),
      ...(validBgWords && validBgWords.length > 0 ? { bgWords: validBgWords } : {}),
      ...(bgText
        ? {
            bgVocals: {
              text: bgText,
              startMs: bgStartMs,
              ...(bgEndMs !== undefined ? { endMs: bgEndMs } : {}),
              ...(validBgWords && validBgWords.length > 0 ? { words: validBgWords } : {}),
              isEstimated: !hasRealBgTiming,
            },
          }
        : {}),
    });
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

export function isValidVideoId(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id.trim());
}

export function isPlaylistLikeId(id: string): boolean {
  if (typeof id !== 'string') return false;
  const clean = id.trim();
  return (
    clean.startsWith('OLAK5') ||
    clean.startsWith('PL') ||
    clean.startsWith('VL') ||
    clean.startsWith('RDCLAK') ||
    clean.startsWith('RDAMPL')
  );
}

export function isValidBrowseId(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(id.trim());
}

export function dedupeTracks(tracks: NormalizedTrack[]): NormalizedTrack[] {
  const seen = new Set<string>();
  const out: NormalizedTrack[] = [];
  for (const t of tracks) {
    if (!t.videoId || seen.has(t.videoId)) continue;
    seen.add(t.videoId);
    out.push(t);
  }
  return out;
}
