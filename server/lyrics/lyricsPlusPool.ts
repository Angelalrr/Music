import { fetchJson, RateLimitError } from './http.ts';
import type { LyricLine, LyricWord, LyricsContext, RawLyricCandidate } from './types.ts';

export const LYRICS_PLUS_HOSTS = [
  'https://lyricsplus.binimum.org',
  'https://lyricsplus.atomix.one',
  'https://lyricsplus-seven.vercel.app',
  'https://lyricsplus.prjktla.workers.dev',
  'https://lyrics-plus-backend.vercel.app',
] as const;

const hostCooldownUntil = new Map<string, number>();

interface LpSyllabusItem {
  time?: number;
  duration?: number;
  text?: string;
  isBackground?: boolean;
}

interface LpLine {
  time?: number;
  duration?: number;
  text?: string;
  syllabus?: LpSyllabusItem[];
  element?: {
    songPart?: string;
    singer?: string;
  };
}

interface LpResponse {
  type?: string;
  metadata?: {
    source?: string;
    title?: string;
    artist?: string;
    duration?: number;
  };
  lyrics?: LpLine[];
}

function parseLyricsPlusJson(data: LpResponse, forcedSource?: string): RawLyricCandidate | null {
  if (!data || !Array.isArray(data.lyrics) || data.lyrics.length === 0) return null;

  const isSyllableOrWord =
    data.type?.toLowerCase() === 'syllable' ||
    data.type?.toLowerCase() === 'word' ||
    data.lyrics.some((l) => Array.isArray(l.syllabus) && l.syllabus.length > 0);

  const lines: LyricLine[] = [];
  let anyRealWord = false;

  for (const row of data.lyrics) {
    const startMs = Number(row.time);
    const durMs = Number(row.duration ?? 0);
    if (!Number.isFinite(startMs) || startMs < 0) continue;

    const singer = (row.element?.singer ?? '').toLowerCase();
    const agent: LyricLine['agent'] =
      singer === 'v2' || singer === '2'
        ? 'v2'
        : singer === 'v1000' || singer === 'all'
          ? 'v1000'
          : 'v1';

    const mainWords: LyricWord[] = [];
    const bgWords: LyricWord[] = [];
    if (isSyllableOrWord && Array.isArray(row.syllabus) && row.syllabus.length > 0) {
      for (const syl of row.syllabus) {
        const sStart = Number(syl.time);
        const sDur = Number(syl.duration ?? 0);
        const rawText = String(syl.text ?? '');
        const clean = rawText.trim();
        if (!clean || !Number.isFinite(sStart) || sStart < 0 || sDur <= 0) continue;
        const wordObj: LyricWord = {
          text: clean,
          startMs: Math.round(sStart),
          endMs: Math.round(sStart + sDur),
          startTime: Number((sStart / 1000).toFixed(3)),
          endTime: Number(((sStart + sDur) / 1000).toFixed(3)),
          endsWithSpace: /\s$/.test(rawText),
          ...(syl.isBackground ? { isBackground: true } : {}),
        };
        if (syl.isBackground) bgWords.push(wordObj);
        else mainWords.push(wordObj);
      }
    }

    const validMain = mainWords.length > 0;
    const validBg = bgWords.length > 0;
    if (validMain || validBg) anyRealWord = true;

    const mainText = validMain
      ? mainWords
          .map((w, i) => w.text + (w.endsWithSpace && i < mainWords.length - 1 ? ' ' : ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : String(row.text ?? '').trim();

    const bgText = validBg
      ? bgWords
          .map((w, i) => w.text + (w.endsWithSpace && i < bgWords.length - 1 ? ' ' : ''))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

    if (!mainText && !bgText) continue;

    const endMs = durMs > 0 ? Math.round(startMs + durMs) : validMain ? mainWords[mainWords.length - 1].endMs : undefined;
    lines.push({
      time: Number((startMs / 1000).toFixed(3)),
      startMs: Math.round(startMs),
      ...(endMs && endMs > startMs ? { endMs, endTime: Number((endMs / 1000).toFixed(3)) } : {}),
      text: mainText,
      lineMode: validMain || validBg ? 'word' : 'line',
      ...(validMain ? { words: mainWords } : {}),
      ...(validBg ? { bgWords, bgText } : {}),
      agent,
    });
  }

  if (lines.length === 0) return null;
  const matchedDur = data.metadata?.duration
    ? data.metadata.duration > 1000
      ? Math.round(data.metadata.duration / 1000)
      : Math.round(data.metadata.duration)
    : undefined;

  return {
    lines,
    mode: anyRealWord ? 'word' : 'line',
    granularity: anyRealWord
      ? data.type?.toLowerCase() === 'syllable'
        ? 'syllable'
        : 'word'
      : 'line',
    matchedTitle: data.metadata?.title,
    matchedArtist: data.metadata?.artist,
    matchedDurationSec: matchedDur,
    ...(forcedSource ? { attribution: { label: forcedSource } } : {}),
  };
}

export async function fetchFromLyricsPlusPool(
  ctx: LyricsContext,
  opts: {
    sourceParam: string;
    preferredHost?: string;
    signal: AbortSignal;
    timeoutMs?: number;
  }
): Promise<RawLyricCandidate | null> {
  const qs = new URLSearchParams({
    title: ctx.cleanTitle || ctx.title,
    artist: ctx.cleanArtist || ctx.artist,
    source: opts.sourceParam,
  });
  if (ctx.album) qs.set('album', ctx.album);
  if (ctx.durationSec > 0) qs.set('duration', String(Math.round(ctx.durationSec)));
  if (ctx.isrc) qs.set('isrc', ctx.isrc);

  const hosts = opts.preferredHost
    ? [opts.preferredHost, ...LYRICS_PLUS_HOSTS.filter((h) => h !== opts.preferredHost)]
    : [...LYRICS_PLUS_HOSTS];

  const now = Date.now();
  let triedAny = false;
  for (const host of hosts) {
    if (opts.signal.aborted) break;
    const cool = hostCooldownUntil.get(host) ?? 0;
    if (now < cool) continue;
    triedAny = true;

    try {
      const data = await fetchJson<LpResponse>(`${host}/v2/lyrics/get?${qs.toString()}`, {
        signal: opts.signal,
        timeoutMs: opts.timeoutMs ?? 2800,
      });
      if (!data) continue;
      const parsed = parseLyricsPlusJson(data);
      if (parsed) return parsed;
    } catch (err) {
      if (err instanceof RateLimitError) {
        hostCooldownUntil.set(host, Date.now() + err.retryAfterSec * 1000);
      } else if (!opts.signal.aborted) {
        hostCooldownUntil.set(host, Date.now() + 25_000);
      }
    }
  }

  if (!triedAny) return null;
  return null;
}

export { parseLyricsPlusJson };
