import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  decodeXmlEntities,
  parseLrc,
  parseTtml,
  parseTtmlTimeMs,
  type LyricLine,
  type LyricWord,
} from '../helpers.ts';
import type { LyricsGranularity, RawLyricCandidate } from './types.ts';

export { decodeXmlEntities, parseLrc, parseTtml, parseTtmlTimeMs };

function validateWordsStrict(rawWords: LyricWord[]): LyricWord[] | null {
  if (rawWords.length === 0) return null;
  for (let i = 0; i < rawWords.length; i += 1) {
    const w = rawWords[i];
    if (
      !Number.isFinite(w.startMs) ||
      !Number.isFinite(w.endMs) ||
      w.startMs < 0 ||
      w.endMs <= w.startMs
    ) {
      return null;
    }
    if (i > 0) {
      const prev = rawWords[i - 1];
      if (w.startMs < prev.startMs - 50) return null;
      if (w.startMs < prev.endMs - 250) return null;
    }
  }
  return [...rawWords].sort((a, b) => a.startMs - b.startMs);
}

function buildLineFromWords(
  startMs: number,
  endMs: number | undefined,
  rawWords: LyricWord[],
  fallbackText: string,
  agent?: LyricLine['agent']
): LyricLine {
  const validWords = validateWordsStrict(rawWords);
  if (validWords && validWords.length > 0) {
    const text = validWords
      .map((w, idx) => w.text + (w.endsWithSpace && idx < validWords.length - 1 ? ' ' : ''))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    const effEnd = endMs && endMs >= validWords[validWords.length - 1].endMs
      ? endMs
      : validWords[validWords.length - 1].endMs;
    return {
      time: Number((startMs / 1000).toFixed(3)),
      startMs,
      endMs: effEnd,
      endTime: Number((effEnd / 1000).toFixed(3)),
      text: text || fallbackText.trim(),
      words: validWords,
      lineMode: 'word',
      ...(agent ? { agent } : {}),
    };
  }
  return {
    time: Number((startMs / 1000).toFixed(3)),
    startMs,
    ...(endMs && endMs > startMs ? { endMs, endTime: Number((endMs / 1000).toFixed(3)) } : {}),
    text: fallbackText.trim(),
    lineMode: 'line',
    ...(agent ? { agent } : {}),
  };
}

/**
 * Pure plain lyrics parser (never creates timestamps).
 */
export function parsePlainText(raw: string): LyricLine[] {
  if (!raw || typeof raw !== 'string') return [];
  const lines = raw
    .split(/\r?\n/)
    .map((line) => ({ time: -1, startMs: -1, text: line.trim() }));
  while (lines.length > 0 && lines[0].text === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].text === '') lines.pop();
  return lines;
}

/**
 * Decrypt QQ Music QRC hex payload (Triple DES-EDE3-ECB + zlib inflate).
 * Reference key from public Lyrics-Helper / LDDC implementations.
 */
const QRC_KEY = Buffer.from('!@#)(*$%123ZXC!@!@#)(NHL', 'ascii');

export function decryptQrcHex(hexPayload: string): string | null {
  try {
    const cleanHex = hexPayload.trim();
    if (!cleanHex || cleanHex.length < 16 || !/^[0-9a-fA-F]+$/.test(cleanHex)) return null;
    const encrypted = Buffer.from(cleanHex, 'hex');
    if (encrypted.length % 8 !== 0) return null;
    const decipher = crypto.createDecipheriv('des-ede3-ecb', QRC_KEY, null);
    decipher.setAutoPadding(false);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    const inflated = zlib.inflateSync(decrypted);
    return inflated.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Parse QQ Music QRC format:
 * [lineStartMs,lineDurMs]word(wStartMs,wDurMs)word2(wStartMs,wDurMs)...
 */
export function parseQrc(raw: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!raw || typeof raw !== 'string') return { lines: [], hasWordTimings: false };
  let content = raw;
  const xmlMatch = /LyricContent="([^"]+)"/i.exec(raw);
  if (xmlMatch) {
    content = decodeXmlEntities(xmlMatch[1]);
  }

  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordRe = /([^\(]+)\((\d+),(\d+)\)/g;

  for (const row of content.split(/\r?\n/)) {
    const trimmed = row.trim();
    const lm = lineRe.exec(trimmed);
    if (!lm) continue;
    const startMs = Number.parseInt(lm[1], 10);
    const durMs = Number.parseInt(lm[2], 10);
    const body = lm[3] ?? '';
    if (!Number.isFinite(startMs) || startMs < 0) continue;

    const words: LyricWord[] = [];
    let wm: RegExpExecArray | null;
    wordRe.lastIndex = 0;
    while ((wm = wordRe.exec(body)) !== null) {
      const piece = wm[1];
      const wStart = Number.parseInt(wm[2], 10);
      const wDur = Number.parseInt(wm[3], 10);
      const clean = piece.trim();
      if (!clean || wDur <= 0) continue;
      words.push({
        text: clean,
        startMs: wStart,
        endMs: wStart + wDur,
        startTime: Number((wStart / 1000).toFixed(3)),
        endTime: Number(((wStart + wDur) / 1000).toFixed(3)),
        endsWithSpace: /\s$/.test(piece),
      });
    }

    const fallback = body.replace(/\(\d+,\d+\)/g, '').trim();
    if (!fallback && words.length === 0) continue;

    const built = buildLineFromWords(startMs, durMs > 0 ? startMs + durMs : undefined, words, fallback);
    if (built.lineMode === 'word') hasWordTimings = true;
    lines.push(built);
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

/**
 * Parse NetEase YRC format:
 * Supports both `[startMs,durMs](wStartMs,wDurMs,0)word...` and JSON-line metadata rows.
 */
export function parseYrc(raw: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!raw || typeof raw !== 'string') return { lines: [], hasWordTimings: false };
  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const tokenRe = /\((\d+),(\d+),\d+\)([^\(]*)/g;

  for (const row of raw.split(/\r?\n/)) {
    const trimmed = row.trim();
    if (!trimmed || trimmed.startsWith('{')) continue;
    const lm = lineRe.exec(trimmed);
    if (!lm) continue;
    const startMs = Number.parseInt(lm[1], 10);
    const durMs = Number.parseInt(lm[2], 10);
    const body = lm[3] ?? '';
    if (!Number.isFinite(startMs) || startMs < 0) continue;

    const words: LyricWord[] = [];
    let tm: RegExpExecArray | null;
    tokenRe.lastIndex = 0;
    while ((tm = tokenRe.exec(body)) !== null) {
      const wStart = Number.parseInt(tm[1], 10);
      const wDur = Number.parseInt(tm[2], 10);
      const piece = tm[3] ?? '';
      const clean = piece.trim();
      if (!clean || wDur <= 0) continue;
      words.push({
        text: clean,
        startMs: wStart,
        endMs: wStart + wDur,
        startTime: Number((wStart / 1000).toFixed(3)),
        endTime: Number(((wStart + wDur) / 1000).toFixed(3)),
        endsWithSpace: /\s$/.test(piece),
      });
    }

    const fallback = body.replace(/\(\d+,\d+,\d+\)/g, '').trim();
    if (!fallback && words.length === 0) continue;

    const built = buildLineFromWords(startMs, durMs > 0 ? startMs + durMs : undefined, words, fallback);
    if (built.lineMode === 'word') hasWordTimings = true;
    lines.push(built);
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

/**
 * Decrypt KuGou KRC base64 payload (4-byte header + 16-byte XOR key + zlib inflate).
 */
const KRC_KEY = Buffer.from([
  0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47,
  0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69,
]);

export function decryptKrcBase64(base64Payload: string): string | null {
  try {
    const rawBuf = Buffer.from(base64Payload.trim(), 'base64');
    if (rawBuf.length <= 4) return null;
    // Check magic header 'krc1'
    if (rawBuf[0] !== 0x6b || rawBuf[1] !== 0x72 || rawBuf[2] !== 0x63 || rawBuf[3] !== 0x31) {
      return rawBuf.toString('utf8');
    }
    const body = Buffer.allocUnsafe(rawBuf.length - 4);
    for (let i = 0; i < body.length; i += 1) {
      body[i] = rawBuf[i + 4] ^ KRC_KEY[i % KRC_KEY.length];
    }
    return zlib.inflateSync(body).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Parse KuGou KRC text:
 * [lineStartMs,lineDurMs]<relStartMs,durMs,0>word...
 */
export function parseKrc(raw: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!raw || typeof raw !== 'string') return { lines: [], hasWordTimings: false };
  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordRe = /<(\d+),(\d+),\d+>([^<]*)/g;

  for (const row of raw.split(/\r?\n/)) {
    const trimmed = row.trim();
    const lm = lineRe.exec(trimmed);
    if (!lm) continue;
    const startMs = Number.parseInt(lm[1], 10);
    const durMs = Number.parseInt(lm[2], 10);
    const body = lm[3] ?? '';
    if (!Number.isFinite(startMs) || startMs < 0) continue;

    const words: LyricWord[] = [];
    let wm: RegExpExecArray | null;
    wordRe.lastIndex = 0;
    while ((wm = wordRe.exec(body)) !== null) {
      const relStart = Number.parseInt(wm[1], 10);
      const wDur = Number.parseInt(wm[2], 10);
      const piece = wm[3] ?? '';
      const clean = piece.trim();
      if (!clean || wDur <= 0) continue;
      const absStart = startMs + relStart;
      words.push({
        text: clean,
        startMs: absStart,
        endMs: absStart + wDur,
        startTime: Number((absStart / 1000).toFixed(3)),
        endTime: Number(((absStart + wDur) / 1000).toFixed(3)),
        endsWithSpace: /\s$/.test(piece),
      });
    }

    const fallback = body.replace(/<\d+,\d+,\d+>/g, '').trim();
    if (!fallback && words.length === 0) continue;

    const built = buildLineFromWords(startMs, durMs > 0 ? startMs + durMs : undefined, words, fallback);
    if (built.lineMode === 'word') hasWordTimings = true;
    lines.push(built);
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

/**
 * Parse Kuwo LRCX (`[mm:ss.xx]<offset,duration>word` or Kuwo lrclist array).
 */
export function parseLrcx(raw: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!raw || typeof raw !== 'string') return { lines: [], hasWordTimings: false };
  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const lineTagRe = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/;
  const kwWordRe = /<(\d+),(\d+)(?:,\d+)?>([^<]*)/g;

  for (const row of raw.split(/\r?\n/)) {
    const trimmed = row.trim();
    const lm = lineTagRe.exec(trimmed);
    if (!lm) continue;
    const mins = Number.parseInt(lm[1], 10);
    const secs = Number.parseInt(lm[2], 10);
    const frac = lm[3] ?? '0';
    const fracMs = frac.length === 3 ? Number.parseInt(frac, 10) : frac.length === 2 ? Number.parseInt(frac, 10) * 10 : Number.parseInt(frac, 10) * 100;
    const startMs = mins * 60000 + secs * 1000 + fracMs;
    const body = lm[4] ?? '';

    const words: LyricWord[] = [];
    let wm: RegExpExecArray | null;
    kwWordRe.lastIndex = 0;
    while ((wm = kwWordRe.exec(body)) !== null) {
      const wOff = Number.parseInt(wm[1], 10);
      const wDur = Number.parseInt(wm[2], 10);
      const piece = wm[3] ?? '';
      const clean = piece.trim();
      if (!clean || wDur <= 0) continue;
      words.push({
        text: clean,
        startMs: startMs + wOff,
        endMs: startMs + wOff + wDur,
        startTime: Number(((startMs + wOff) / 1000).toFixed(3)),
        endTime: Number(((startMs + wOff + wDur) / 1000).toFixed(3)),
        endsWithSpace: /\s$/.test(piece),
      });
    }

    if (words.length > 0) {
      const built = buildLineFromWords(startMs, undefined, words, body.replace(/<[^>]+>/g, ''));
      if (built.lineMode === 'word') hasWordTimings = true;
      lines.push(built);
    }
  }

  if (lines.length === 0) {
    // Strictly fall back to line-mode LRC parser (never synthesize word timings)
    return { lines: parseLrc(raw), hasWordTimings: false };
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

/**
 * Parse Migu MRC (`[startMs,durMs](wStartMs,wDurMs)word` or standard LRC fallback).
 */
export function parseMrc(raw: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!raw || typeof raw !== 'string') return { lines: [], hasWordTimings: false };
  const qrcTry = parseQrc(raw);
  if (qrcTry.lines.length > 0) return qrcTry;
  const yrcTry = parseYrc(raw);
  if (yrcTry.lines.length > 0) return yrcTry;
  const lrcLines = parseLrc(raw);
  return { lines: lrcLines, hasWordTimings: lrcLines.some((l) => l.lineMode === 'word') };
}

/**
 * Parse PetitLyrics WSY XML:
 * <wsy><line><word><starttime>ms</starttime><endtime>ms</endtime><wordstring>...</wordstring></word></line></wsy>
 */
export function parseWsy(xml: string): { lines: LyricLine[]; hasWordTimings: boolean } {
  if (!xml || typeof xml !== 'string' || !xml.includes('<line')) {
    return { lines: [], hasWordTimings: false };
  }
  const lines: LyricLine[] = [];
  let hasWordTimings = false;
  const lineRe = /<line\b[^>]*>([\s\S]*?)<\/line>/gi;
  const wordRe = /<word\b[^>]*>([\s\S]*?)<\/word>/gi;

  let lm: RegExpExecArray | null;
  while ((lm = lineRe.exec(xml)) !== null) {
    const body = lm[1];
    const words: LyricWord[] = [];
    let wm: RegExpExecArray | null;
    wordRe.lastIndex = 0;
    while ((wm = wordRe.exec(body)) !== null) {
      const wb = wm[1];
      const stM = /<starttime[^>]*>(\d+)<\/starttime>/i.exec(wb);
      const enM = /<endtime[^>]*>(\d+)<\/endtime>/i.exec(wb);
      const txM = /<wordstring[^>]*>([\s\S]*?)<\/wordstring>/i.exec(wb);
      if (!stM || !enM || !txM) continue;
      const startMs = Number.parseInt(stM[1], 10);
      const endMs = Number.parseInt(enM[1], 10);
      const rawText = decodeXmlEntities(txM[1]);
      const clean = rawText.trim();
      if (!clean || endMs <= startMs) continue;
      words.push({
        text: clean,
        startMs,
        endMs,
        startTime: Number((startMs / 1000).toFixed(3)),
        endTime: Number((endMs / 1000).toFixed(3)),
        endsWithSpace: /\s$/.test(rawText),
      });
    }
    if (words.length === 0) continue;
    const built = buildLineFromWords(words[0].startMs, words[words.length - 1].endMs, words, '');
    if (built.lineMode === 'word') hasWordTimings = true;
    lines.push(built);
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return { lines, hasWordTimings };
}

/**
 * Parse WebVTT or SRT captions (strictly line mode).
 */
export function parseVttOrSrt(raw: string): LyricLine[] {
  if (!raw || typeof raw !== 'string') return [];
  const blocks = raw.replace(/\r/g, '').split(/\n{2,}/);
  const lines: LyricLine[] = [];
  const cueRe = /(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})/;

  const toMs = (h: string | undefined, m: string, s: string, ms: string) =>
    (h ? Number.parseInt(h.replace(':', ''), 10) : 0) * 3600000 +
    Number.parseInt(m, 10) * 60000 +
    Number.parseInt(s, 10) * 1000 +
    Number.parseInt(ms, 10);

  for (const block of blocks) {
    const rows = block.split('\n').map((r) => r.trim()).filter(Boolean);
    const timeRowIdx = rows.findIndex((r) => cueRe.test(r));
    if (timeRowIdx === -1) continue;
    const tm = cueRe.exec(rows[timeRowIdx]);
    if (!tm) continue;
    const startMs = toMs(tm[1], tm[2], tm[3], tm[4]);
    const endMs = toMs(tm[5], tm[6], tm[7], tm[8]);
    const text = rows
      .slice(timeRowIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text || /^\[?(?:music|música|applause|♪)\]?$/i.test(text)) continue;
    lines.push({
      time: Number((startMs / 1000).toFixed(3)),
      startMs,
      ...(endMs > startMs ? { endMs, endTime: Number((endMs / 1000).toFixed(3)) } : {}),
      text: decodeXmlEntities(text),
      lineMode: 'line',
    });
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  return lines;
}

/**
 * Auto-detect format and parse strictly without fabricating word timings.
 */
export function parseAutoLyrics(
  raw: string,
  hint?: 'ttml' | 'elrc' | 'qrc' | 'yrc' | 'krc' | 'lrcx' | 'mrc' | 'wsy' | 'lrc' | 'plain'
): RawLyricCandidate | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  if (hint === 'ttml' || trimmed.includes('<tt') || (trimmed.includes('<p') && trimmed.includes('begin='))) {
    const parsed = parseTtml(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'syllable' : 'line',
      };
    }
  }

  if (hint === 'wsy' || trimmed.includes('<wsy')) {
    const parsed = parseWsy(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'word' : 'line',
      };
    }
  }

  if (hint === 'krc') {
    const parsed = parseKrc(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'syllable' : 'line',
      };
    }
  }

  if (hint === 'yrc') {
    const parsed = parseYrc(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'syllable' : 'line',
      };
    }
  }

  if (hint === 'qrc') {
    const parsed = parseQrc(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'syllable' : 'line',
      };
    }
  }

  if (hint === 'lrcx') {
    const parsed = parseLrcx(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'word' : 'line',
      };
    }
  }

  if (hint === 'mrc') {
    const parsed = parseMrc(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        mode: parsed.hasWordTimings ? 'word' : 'line',
        granularity: parsed.hasWordTimings ? 'syllable' : 'line',
      };
    }
  }

  if (hint !== 'plain' && /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(trimmed)) {
    const lines = parseLrc(trimmed);
    if (lines.length > 0) {
      const hasWord = lines.some((l) => l.lineMode === 'word' && l.words && l.words.length > 0);
      const granularity: LyricsGranularity = hasWord ? 'word' : 'line';
      return {
        lines,
        mode: hasWord ? 'word' : 'line',
        granularity,
      };
    }
  }

  const plain = parsePlainText(trimmed);
  if (plain.length > 0) {
    return {
      lines: plain,
      mode: 'plain',
      granularity: 'plain',
    };
  }
  return null;
}

/**
 * Attach translation LRC lines aligned by nearest startMs (within 900ms).
 */
export function mergeTranslationLrc(lines: LyricLine[], transLrc: string): LyricLine[] {
  if (!transLrc || lines.length === 0) return lines;
  const parsed = parseLrc(transLrc).filter((t) => t.text && !/^\/\/|^[（(]?$|^pure music/i.test(t.text.trim()));
  if (parsed.length === 0) return lines;

  return lines.map((line) => {
    if (line.translation) return line;
    let best: LyricLine | null = null;
    let bestDiff = 900;
    for (const t of parsed) {
      const diff = Math.abs(t.startMs - line.startMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = t;
      }
    }
    return best ? { ...line, translation: best.text } : line;
  });
}
