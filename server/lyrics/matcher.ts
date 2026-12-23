import type {
  LyricLine,
  LyricPayload,
  LyricsContext,
  LyricsGranularity,
  LyricsProvider,
  RawLyricCandidate,
} from './types.ts';

const VERSION_PATTERNS: Array<{ tag: string; re: RegExp }> = [
  { tag: 'remix', re: /\bremix\b/i },
  { tag: 'acoustic', re: /\b(?:acoustic|ac[uú]stic[oa]|unplugged)\b/i },
  { tag: 'live', re: /\b(?:live|en\s+vivo|directo)\b/i },
  { tag: 'sped_up', re: /\b(?:sped\s*up|speed\s*up|nightcore)\b/i },
  { tag: 'slowed', re: /\b(?:slowed|reverb)\b/i },
  { tag: 'instrumental', re: /\binstrumental\b/i },
  { tag: 'karaoke', re: /\bkaraoke\b/i },
  { tag: 'cover', re: /\bcover\b/i },
];

export function extractVersionTags(title: string): string[] {
  const tags: string[] = [];
  for (const { tag, re } of VERSION_PATTERNS) {
    if (re.test(title)) tags.push(tag);
  }
  return tags;
}

/**
 * Cleans noise tags (Official Video, feat., prod., HD, etc.)
 * while strictly PRESERVING Remix, Acoustic, Live, Sped Up, Slowed.
 */
export function cleanTitlePreserveVersion(title: string): string {
  const stripBracketIfNoise = (match: string, inner: string): string => {
    if (/\b(?:remix|acoustic|ac[uú]stic[oa]|unplugged|live|en\s+vivo|sped\s*up|speed\s*up|slowed|reverb)\b/i.test(inner)) {
      return match;
    }
    if (
      /^(?:feat\.?|ft\.?|with|prod\.?|official|video|audio|letra|lyrics?|visualizer|hd|4k|hq|remaster(?:ed)?|radio\s*edit|explicit|clean|topic|music\s*video|lyric\s*video)/i.test(
        inner.trim()
      )
    ) {
      return '';
    }
    return match;
  };

  return title
    .replace(/\s*\(([^)]*)\)/g, stripBracketIfNoise)
    .replace(/\s*\[([^\]]*)\]/g, stripBracketIfNoise)
    .replace(/\s*-\s*(?:official\s*(?:music\s*)?(?:video|audio)|lyric\s*video|video\s*oficial|audio\s*oficial|remastered(?:\s*\d{4})?)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanArtistName(artist: string): string {
  return artist
    .split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\/)\s*/i)[0]
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
}

export function detectCjk(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(text);
}

export function normalizeCompare(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Int32Array(b.length + 1);
  const cur = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev.set(cur);
  }
  return prev[b.length];
}

export function levenshteinSimilarity(a: string, b: string): number {
  const na = normalizeCompare(a);
  const nb = normalizeCompare(b);
  if (!na && !nb) return 1;
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshteinDistance(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

export function detectDuetAndBg(lines: LyricLine[]): { hasDuet: boolean; hasBg: boolean } {
  let hasDuet = false;
  let hasBg = false;
  for (const line of lines) {
    if (line.agent === 'v2') hasDuet = true;
    if ((line.bgWords && line.bgWords.length > 0) || Boolean(line.bgText)) hasBg = true;
    if (hasDuet && hasBg) break;
  }
  return { hasDuet, hasBg };
}

export function detectGranularity(
  lines: LyricLine[],
  mode: RawLyricCandidate['mode'],
  declared: LyricsGranularity
): LyricsGranularity {
  if (mode === 'plain') return 'plain';
  if (mode === 'line') return 'line';
  if (declared === 'syllable') return 'syllable';

  let joinedParts = 0;
  let totalWords = 0;
  for (const line of lines) {
    if (!line.words) continue;
    for (let i = 0; i < line.words.length - 1; i += 1) {
      totalWords += 1;
      if (!line.words[i].endsWithSpace) joinedParts += 1;
    }
  }
  if (totalWords >= 6 && joinedParts >= 3) return 'syllable';
  return 'word';
}

const JUNK_CREDIT_RE =
  /^(?:作词|作曲|编曲|制作人|混音|母带|监制|词\s*[:：]|曲\s*[:：]|lyricist\s*:|composer\s*:|arranged\s+by|produced\s+by|written\s+by|published\s+by)/i;

export function countJunkCreditLines(lines: LyricLine[]): number {
  let count = 0;
  const check = lines.slice(0, 6);
  for (const l of check) {
    if (JUNK_CREDIT_RE.test(l.text.trim())) count += 1;
  }
  return count;
}

export function stripLeadingJunkCredits(lines: LyricLine[]): LyricLine[] {
  let start = 0;
  while (start < Math.min(8, lines.length) && JUNK_CREDIT_RE.test(lines[start].text.trim())) {
    start += 1;
  }
  return start > 0 ? lines.slice(start) : lines;
}

function measureTimestampIssues(lines: LyricLine[]): number {
  let issues = 0;
  let prevStart = -1;
  const seenKey = new Set<string>();
  for (const l of lines) {
    if (l.startMs < 0) continue;
    if (l.startMs < prevStart - 50) issues += 1;
    prevStart = l.startMs;

    const k = `${l.startMs}|${l.text.trim().toLowerCase()}`;
    if (seenKey.has(k) && l.text.trim().length > 0) issues += 1;
    seenKey.add(k);

    if (l.words && l.words.length > 0) {
      let prevWEnd = -1;
      for (const w of l.words) {
        if (w.endMs <= w.startMs) issues += 2;
        if (w.startMs < prevWEnd - 250) issues += 1;
        prevWEnd = w.endMs;
      }
    }
  }
  return issues;
}

export function computeTrackKey(artist: string, title: string, videoId?: string): string {
  const ca = normalizeCompare(cleanArtistName(artist));
  const ct = normalizeCompare(cleanTitlePreserveVersion(title));
  return `${ca}|${ct}|${videoId ?? ''}`;
}

export function evaluateCandidate(
  ctx: LyricsContext,
  candidate: RawLyricCandidate,
  provider: LyricsProvider,
  latencyMs: number
): LyricPayload | null {
  if (!candidate.lines || candidate.lines.length === 0) return null;

  const cleanedLines =
    candidate.mode !== 'plain' ? stripLeadingJunkCredits(candidate.lines) : candidate.lines;
  const meaningfulLines = cleanedLines.filter((l) => l.text.trim().length > 0 || l.bgText);
  if (meaningfulLines.length < (candidate.mode === 'plain' ? 4 : 3)) return null;

  // Reject junk-only payloads
  const junkCount = countJunkCreditLines(candidate.lines);
  if (junkCount >= meaningfulLines.length) return null;

  // Exact ISRC match gets full confidence
  const isrcMatched = Boolean(
    ctx.isrc &&
      candidate.matchedIsrc &&
      ctx.isrc.trim().toUpperCase() === candidate.matchedIsrc.trim().toUpperCase()
  );

  // Title & Artist similarity
  let titleSim = 1;
  let artistSim = 1;
  if (!isrcMatched && candidate.matchedTitle) {
    titleSim = Math.max(
      levenshteinSimilarity(ctx.cleanTitle, candidate.matchedTitle),
      levenshteinSimilarity(ctx.title, candidate.matchedTitle)
    );
    // Reject obvious mismatch
    if (titleSim < 0.42) return null;
  }
  if (!isrcMatched && candidate.matchedArtist) {
    artistSim = Math.max(
      levenshteinSimilarity(ctx.cleanArtist, candidate.matchedArtist),
      levenshteinSimilarity(ctx.artist, candidate.matchedArtist),
      normalizeCompare(candidate.matchedArtist).includes(normalizeCompare(ctx.cleanArtist)) &&
        normalizeCompare(ctx.cleanArtist).length >= 3
        ? 0.92
        : 0
    );
    if (artistSim < 0.35 && titleSim < 0.85) return null;
  }

  // Version mismatch check (Remix vs Original, Instrumental/Karaoke/Cover)
  let versionPenalty = 0;
  if (candidate.matchedTitle) {
    const reqTags = new Set(ctx.versionTags);
    const gotTags = new Set(extractVersionTags(candidate.matchedTitle));
    for (const critical of ['instrumental', 'karaoke', 'cover']) {
      if (gotTags.has(critical) && !reqTags.has(critical)) {
        return null;
      }
    }
    for (const vTag of ['remix', 'acoustic', 'live', 'sped_up', 'slowed']) {
      if (reqTags.has(vTag) !== gotTags.has(vTag)) {
        versionPenalty += 28;
      }
    }
  }

  // Duration tolerance (±3s word / ±5s line; reject wildly different tracks)
  let durationPenalty = 0;
  let durationDiff = 0;
  if (
    !isrcMatched &&
    ctx.durationSec > 0 &&
    candidate.matchedDurationSec &&
    candidate.matchedDurationSec > 0
  ) {
    durationDiff = Math.abs(ctx.durationSec - candidate.matchedDurationSec);
    if (durationDiff > 22) return null;
    const tol = candidate.mode === 'word' ? 3 : 5;
    if (durationDiff > tol) {
      durationPenalty += Math.min(35, (durationDiff - tol) * 3.5);
    }
    if (durationDiff > 4) {
      durationPenalty += 8;
    }
  }

  const { hasDuet, hasBg } = detectDuetAndBg(cleanedLines);
  const effectiveGranularity = detectGranularity(cleanedLines, candidate.mode, candidate.granularity);

  // Base format ranking: word+duet+x-bg (+25 bonus) > word > line > plain
  let baseScore = 0;
  if (candidate.mode === 'word') {
    baseScore = effectiveGranularity === 'syllable' ? 105 : 95;
    if (hasDuet && hasBg) {
      baseScore += 25;
    } else if (hasDuet) {
      baseScore += 10;
    } else if (hasBg) {
      baseScore += 8;
    }
  } else if (candidate.mode === 'line') {
    baseScore = 62;
  } else {
    baseScore = 28;
  }

  // Quality adjustments
  const tsIssues = measureTimestampIssues(cleanedLines);
  const tsPenalty = Math.min(30, tsIssues * 4);
  const junkPenalty = Math.min(10, junkCount * 2);
  const confidenceRatio = isrcMatched
    ? 1
    : Math.max(0, Math.min(1, titleSim * 0.6 + artistSim * 0.4 - (durationDiff > 8 ? 0.15 : 0)));

  // Tier slight tie-breaker (official TTML/community sources rank slightly higher on ties)
  const tierBonus = provider.tier === 1 ? 4 : provider.tier === 2 ? 2 : 0;

  const finalScore = Math.max(
    1,
    Math.round(baseScore + tierBonus - versionPenalty - durationPenalty - tsPenalty - junkPenalty - (1 - confidenceRatio) * 20)
  );

  // Compute user-facing match %
  const matchRatio = Math.max(0.5, Math.min(1, confidenceRatio - (versionPenalty > 0 ? 0.18 : 0)));

  return {
    mode: candidate.mode,
    granularity: effectiveGranularity,
    lines: cleanedLines,
    source: provider.name,
    providerId: provider.id,
    providerName: provider.name,
    score: finalScore,
    matchRatio: Number(matchRatio.toFixed(2)),
    hasDuet,
    hasBg,
    latencyMs: Math.max(0, Math.round(latencyMs)),
    ...(candidate.attribution ? { attribution: candidate.attribution } : {}),
  };
}
