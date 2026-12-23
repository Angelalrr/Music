import type { LyricsData } from '../types/music';

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Best Part: timestamp of the main chorus.
 * 1) Most repeated lyric line (main chorus); pick its first strong repeat after 20 s.
 * 2) Fallback (no synced lyrics / instrumental): ~32% of the duration when >= 60 s.
 */
export function computeBestPartSec(
  lyrics: LyricsData | null | undefined,
  durationSec: number
): number {
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const fallback = dur > 0 ? dur * (dur >= 60 ? 0.32 : 0.3) : 0;

  const lines =
    lyrics && lyrics.mode !== 'empty' && lyrics.lines?.length
      ? lyrics.lines.filter((l) => l && Number.isFinite(l.startMs) && (l.text || l.bgVocals?.text))
      : [];
  if (lines.length === 0) return Math.max(0, Math.min(fallback, Math.max(0, dur - 1)));

  const counts = new Map<string, { count: number; firstSec: number }>();
  for (const line of lines) {
    const text = normalize(line.text || line.bgVocals?.text || '');
    if (text.length < 3) continue;
    const sec = line.startMs / 1000;
    const entry = counts.get(text);
    if (entry) entry.count += 1;
    else counts.set(text, { count: 1, firstSec: sec });
  }

  let best: { text: string; count: number } | null = null;
  for (const [text, info] of counts) {
    if (info.count >= 2 && (!best || info.count > best.count)) {
      best = { text, count: info.count };
    }
  }
  if (!best) return Math.max(0, Math.min(fallback, Math.max(0, dur - 1)));

  const occurrences = lines
    .map((line) => ({
      text: normalize(line.text || line.bgVocals?.text || ''),
      sec: line.startMs / 1000,
    }))
    .filter((o) => o.text === best!.text)
    .sort((a, b) => a.sec - b.sec);

  const threshold = dur > 0 ? Math.min(20, dur * 0.15) : 20;
  const pick = occurrences.find((o) => o.sec >= threshold) ?? occurrences[0];
  if (!pick) return Math.max(0, Math.min(fallback, Math.max(0, dur - 1)));
  const sec = Math.max(0, dur > 0 ? Math.min(pick.sec, dur - 1) : pick.sec);
  return sec;
}
