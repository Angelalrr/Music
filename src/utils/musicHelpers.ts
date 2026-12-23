import type { RouteView, Track } from '../types/music';

export function isValidYoutubeVideoId(id: string | null | undefined): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id.trim());
}

export function resolveCollectionRoute(
  rawId: string,
  kind: 'album' | 'playlist' | 'artist',
  meta?: { title?: string; artist?: string }
): RouteView {
  const id = (rawId ?? '').trim();
  if (kind === 'artist' || id.startsWith('UC')) {
    return { name: 'artist', id };
  }
  if (
    id.startsWith('OLAK5') ||
    id.startsWith('VL') ||
    id.startsWith('PL') ||
    id.startsWith('RDCLAK') ||
    id.startsWith('RDAMPL')
  ) {
    return { name: 'remote-playlist', id };
  }
  if (id.startsWith('MPRE') || kind === 'album') {
    return {
      name: 'album',
      id,
      ...(meta?.title ? { title: meta.title } : {}),
      ...(meta?.artist ? { artist: meta.artist } : {}),
    };
  }
  return { name: 'remote-playlist', id };
}

export function shouldShowInterludeDots(
  prevEndTime: number,
  nextStartTime: number,
  minGapSec = 6
): boolean {
  return Number.isFinite(prevEndTime) && Number.isFinite(nextStartTime) && nextStartTime - prevEndTime >= minGapSec;
}

export function getPaletteLuminance(palette: Array<[number, number, number]>): number {
  if (palette.length === 0) return 90;
  let sum = 0;
  for (const [r, g, b] of palette) {
    sum += (r * 299 + g * 587 + b * 114) / 1000;
  }
  return sum / palette.length;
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

export function formatRemaining(currentSec: number, durationSec: number): string {
  const rem = Math.max(0, Math.floor((durationSec || 0) - (currentSec || 0)));
  return `-${formatDuration(rem)}`;
}

export function formatTotalMinutes(tracks: Track[]): string {
  const totalSec = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  if (totalSec <= 0) return '';
  const mins = Math.round(totalSec / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
  }
  return `${mins} min`;
}

/**
 * Formats playlist footer summary:
 * - < 60 min: "12 canciones · 41 min 28 s"
 * - >= 60 min: "28 canciones · 1 h 34 min"
 */
export function formatPlaylistDuration(tracks: Track[]): string {
  const count = tracks.length;
  const countLabel = count === 1 ? '1 canción' : `${count} canciones`;
  const totalSec = Math.max(0, Math.round(tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0)));
  if (totalSec <= 0) return countLabel;
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m === 0) return `${countLabel} · ${s} s`;
    return `${countLabel} · ${m} min ${s} s`;
  }
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return m > 0 ? `${countLabel} · ${h} h ${m} min` : `${countLabel} · ${h} h`;
}

const ARTIST_SPLIT_RE = /\s*,\s*|\s+(?:&|feat\.?|ft\.?|with|vs\.?|×)\s+/i;

/**
 * Extracts clickable individual artist credits for any track, with regex fallback
 * for legacy localStorage tracks that lack the structured `artists[]` array.
 */
export function getTrackArtists(track: Pick<Track, 'artist' | 'artistId' | 'artists'> | null | undefined): Array<{ name: string; browseId?: string }> {
  if (!track) return [];
  if (Array.isArray(track.artists) && track.artists.length > 0) {
    const clean = track.artists
      .map((a) => ({
        name: String(a.name ?? '').trim(),
        ...(a.browseId ? { browseId: String(a.browseId).trim() } : {}),
      }))
      .filter((a) => a.name.length > 0);
    if (clean.length > 0) return clean;
  }
  const raw = String(track.artist ?? '').trim();
  if (!raw) return [];
  const parts = raw
    .split(ARTIST_SPLIT_RE)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return [];
  if (parts.length === 1) {
    return [{ name: parts[0], ...(track.artistId ? { browseId: track.artistId } : {}) }];
  }
  return parts.map((name, idx) => ({
    name,
    ...(idx === 0 && track.artistId ? { browseId: track.artistId } : {}),
  }));
}

export interface PlaylistArtistEntry {
  name: string;
  browseId?: string;
  count: number;
  fallbackCover: string;
}

/**
 * Collects deduplicated individual artists across playlist tracks sorted by frequency.
 */
export function collectPlaylistArtists(tracks: Track[], max = 12): PlaylistArtistEntry[] {
  const map = new Map<string, PlaylistArtistEntry>();
  for (const track of tracks) {
    const credits = getTrackArtists(track);
    for (const c of credits) {
      const key = c.name.toLowerCase();
      if (!key || key === 'artista desconocido' || key === 'music') continue;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.browseId && c.browseId) existing.browseId = c.browseId;
        if (!existing.fallbackCover && track.cover) existing.fallbackCover = track.cover;
      } else {
        map.set(key, {
          name: c.name,
          browseId: c.browseId,
          count: 1,
          fallbackCover: track.cover || '',
        });
      }
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'))
    .slice(0, max);
}

export function shufflePreserveCurrent<T>(items: T[], currentIndex: number, rng: () => number = Math.random): T[] {
  if (items.length <= 1) return [...items];
  const validIndex = currentIndex >= 0 && currentIndex < items.length ? currentIndex : 0;
  const current = items[validIndex];
  const rest = items.filter((_, idx) => idx !== validIndex);
  // Fisher-Yates shuffle
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [current, ...rest];
}

export function findActiveLyricIndex(lines: Array<{ time: number; text: string }>, currentTime: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time <= currentTime + 0.15) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export type WordVisualState =
  | { state: 0 }
  | { state: 2 }
  | { state: 1; p: number; solidEnd: number; fadeEnd: number; liftPx: number };

/**
 * Exact 3-state formula for isolated word-by-word liquid sweep:
 * - state 0 (pre):    nowMs <= startMs  -> 0.0% white
 * - state 1 (active): startMs < nowMs < endMs -> feathered sweep + subtle lift
 * - state 2 (done):   nowMs >= endMs    -> 100% solid white, zero GPU repaint
 */
export function getWordVisualState(nowMs: number, startMs: number, endMs: number): WordVisualState {
  if (nowMs <= startMs) return { state: 0 };
  if (nowMs >= endMs) return { state: 2 };
  const p = (nowMs - startMs) / Math.max(1, endMs - startMs);
  const feather = 16;
  const solidEnd = p * (100 + feather) - feather;
  const fadeEnd = p * (100 + feather);
  const liftPx = Math.sin(p * Math.PI) * -1.8;
  return { state: 1, p, solidEnd, fadeEnd, liftPx };
}

export function findActiveLyricIndexMs(
  lines: Array<{ startMs: number }>,
  nowMs: number,
  leadMs = 0
): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startMs <= nowMs + leadMs) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Guarantees intro (activeIdx < 0) focuses line index 0 cleanly without any off-by-one shift.
 */
export function getLyricsFocusIndex(activeIdx: number): number {
  return activeIdx >= 0 ? activeIdx : 0;
}

/**
 * Smooth ease-in-out volume interpolation clamped to [0, 100].
 */
export function computeFadeVolume(
  fromVol: number,
  toVol: number,
  elapsedMs: number,
  durationMs: number
): number {
  const safeFrom = Math.max(0, Math.min(100, fromVol));
  const safeTo = Math.max(0, Math.min(100, toVol));
  if (!Number.isFinite(durationMs) || durationMs <= 0) return Math.round(safeTo);
  const t = Math.max(0, Math.min(1, elapsedMs / durationMs));
  // Smoothstep cubic easing for natural acoustic fade
  const eased = t * t * (3 - 2 * t);
  return Math.max(0, Math.min(100, Math.round(safeFrom + (safeTo - safeFrom) * eased)));
}

/**
 * Formats remaining Sleep Timer milliseconds as MM:SS or H:MM:SS.
 */
export function formatSleepCountdown(remainingMs: number): string {
  const safeSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const h = Math.floor(safeSec / 3600);
  const m = Math.floor((safeSec % 3600) / 60);
  const s = safeSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Filters AutoPlay radio candidates to exclude tracks already queued or recently played.
 */
export function filterRadioDuplicates<T extends { videoId: string; artist?: string; title?: string }>(
  candidates: T[],
  existingKeys: Set<string>,
  recentPlayedIds: string[]
): T[] {
  const recentSet = new Set(recentPlayedIds.slice(-25));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of candidates) {
    const key = item.videoId || `${item.artist ?? ''}|${item.title ?? ''}`;
    if (!key) continue;
    if (existingKeys.has(key) || (item.videoId && recentSet.has(item.videoId)) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}

export interface WordCluster<T extends { endsWithSpace?: boolean }> {
  items: T[];
  hasTrailingSpace: boolean;
}

/**
 * Groups consecutive syllable spans (endsWithSpace === false) into non-breaking clusters
 * while keeping every syllable/word as its own isolated <span class="lword">.
 */
export function groupWordsIntoClusters<T extends { endsWithSpace?: boolean }>(
  words: T[]
): Array<WordCluster<T>> {
  const clusters: Array<WordCluster<T>> = [];
  let current: T[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    current.push(w);
    const isLast = i === words.length - 1;
    if (w.endsWithSpace || isLast) {
      clusters.push({ items: current, hasTrailingSpace: Boolean(w.endsWithSpace) && !isLast });
      current = [];
    }
  }
  return clusters;
}

const NON_ADLIB_PAREN_RE =
  /^(?:feat\.?|ft\.?|with|prod\.?|official|video|audio|lyric|lyrics|visualizer|remaster|radio\s*edit|explicit|clean|live|en\s*vivo|acoustic|instrumental|ver\.?|version|edit|mix|remix|intro|outro|chorus|coro|verse|verso|bridge|puente|\d+x|x\d+)\b/i;

export function splitParentheticalBgVocal(rawText: string): { mainText: string; bgText?: string } {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return { mainText: '' };

  const soloMatch = /^\(([^()]{1,64})\)$/.exec(trimmed);
  if (soloMatch) {
    const inner = soloMatch[1].trim();
    if (!inner || NON_ADLIB_PAREN_RE.test(inner)) {
      return { mainText: trimmed };
    }
    return { mainText: '', bgText: `(${inner})` };
  }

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

/**
 * Splits a trailing or standalone "(...)" group from a word-timed array while keeping
 * every syllable/word's REAL startMs/endMs untouched.
 */
export function splitTrailingParentheticalWords<T extends { text: string; endsWithSpace?: boolean }>(
  words: T[]
): { mainWords: T[]; bgWords: T[] } {
  if (words.length === 0) return { mainWords: [], bgWords: [] };

  const lastIdx = words.length - 1;
  if (!words[lastIdx].text.trimEnd().endsWith(')')) {
    return { mainWords: words, bgWords: [] };
  }

  let openIdx = -1;
  for (let i = lastIdx; i >= 0; i -= 1) {
    const txt = words[i].text.trimStart();
    if (i < lastIdx && txt.includes(')')) break;
    if (txt.startsWith('(')) {
      openIdx = i;
      break;
    }
  }

  if (openIdx < 0) return { mainWords: words, bgWords: [] };

  const bgSlice = words.slice(openIdx);
  const joinedBg = bgSlice
    .map((w, i) => w.text + (w.endsWithSpace && i < bgSlice.length - 1 ? ' ' : ''))
    .join('')
    .trim();
  const inner = joinedBg.replace(/^\(/, '').replace(/\)$/, '').trim();
  if (!inner || inner.length > 64 || NON_ADLIB_PAREN_RE.test(inner)) {
    return { mainWords: words, bgWords: [] };
  }

  return {
    mainWords: words.slice(0, openIdx),
    bgWords: bgSlice,
  };
}

export function buildCollageCovers(tracks: Track[]): string[] {
  const seen = new Set<string>();
  const covers: string[] = [];
  for (const t of tracks) {
    const cover = (t.cover || t.coverHD || '').trim();
    if (!cover || seen.has(cover)) continue;
    seen.add(cover);
    covers.push(cover);
    if (covers.length === 4) break;
  }
  return covers;
}

export function safeExternalUrl(url: string | undefined): string {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url, 'https://music.local');
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return url;
    }
  } catch {
    return '';
  }
  return '';
}

const colorCache = new Map<string, [number, number, number]>();

export function hashFallbackColor(seed: string): [number, number, number] {
  const palette: Array<[number, number, number]> = [
    [138, 42, 58],
    [48, 72, 118],
    [62, 88, 76],
    [118, 68, 46],
    [82, 58, 108],
    [54, 78, 92],
    [126, 48, 68],
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length];
}

export function extractDominantColor(imageUrl: string, seed = ''): Promise<[number, number, number]> {
  if (!imageUrl) return Promise.resolve(hashFallbackColor(seed || 'music'));
  const cached = colorCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const fallback = hashFallbackColor(seed || imageUrl);
    let settled = false;

    const finish = (rgb: [number, number, number]) => {
      if (settled) return;
      settled = true;
      colorCache.set(imageUrl, rgb);
      resolve(rgb);
    };

    const timer = window.setTimeout(() => finish(fallback), 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          const sat = max === 0 ? 0 : (max - min) / max;
          // Bias toward vivid mid-tone colors for Apple Music editorial bands
          if (lum < 25 || lum > 235) continue;
          const weight = 0.35 + sat * 1.65;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          weightSum += weight;
        }

        if (weightSum < 1) {
          finish(fallback);
          return;
        }

        let r = Math.round(rSum / weightSum);
        let g = Math.round(gSum / weightSum);
        let b = Math.round(bSum / weightSum);

        // Keep editorial band rich & legible with white text
        const brightness = (r * 299 + g * 587 + b * 114) / 1000;
        if (brightness > 155) {
          const factor = 140 / brightness;
          r = Math.round(r * factor);
          g = Math.round(g * factor);
          b = Math.round(b * factor);
        }

        finish([r, g, b]);
      } catch {
        finish(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(fallback);
    };

    img.src = imageUrl;
  });
}

export function deriveMeshPalette(base: [number, number, number]): [string, string, string, string] {
  const [r, g, b] = base;
  const clamp = (n: number) => Math.max(12, Math.min(235, Math.round(n)));
  const c1 = `rgb(${clamp(r)}, ${clamp(g)}, ${clamp(b)})`;
  const c2 = `rgb(${clamp(r * 0.62 + 24)}, ${clamp(g * 0.45 + 12)}, ${clamp(b * 0.85 + 28)})`;
  const c3 = `rgb(${clamp(r * 0.85 + 32)}, ${clamp(g * 0.62 + 18)}, ${clamp(b * 0.45 + 8)})`;
  const c4 = `rgb(${clamp(r * 0.35)}, ${clamp(g * 0.38)}, ${clamp(b * 0.46)})`;
  return [c1, c2, c3, c4];
}

const paletteCache = new Map<string, Array<[number, number, number]>>();

function boostRgbForFluidBg(rgb: [number, number, number]): [number, number, number] {
  let [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const mid = (max + min) / 2;

  // Boost color richness so adjacent artwork quadrants stay distinctly luminous
  if (max > min) {
    const satBoost = 1.48;
    r = mid + (r - mid) * satBoost;
    g = mid + (g - mid) * satBoost;
    b = mid + (b - mid) * satBoost;
  }

  // Clamp brightness into a rich luminous band so white lyrics stay legible and never muddy black
  const lum = (r * 299 + g * 587 + b * 114) / 1000;
  if (lum < 56) {
    const lift = 56 - lum;
    r += lift * 0.85;
    g += lift * 0.85;
    b += lift * 0.95;
  } else if (lum > 160) {
    const factor = 148 / lum;
    r *= factor;
    g *= factor;
    b *= factor;
  }

  return [
    Math.max(20, Math.min(228, Math.round(r))),
    Math.max(20, Math.min(228, Math.round(g))),
    Math.max(20, Math.min(228, Math.round(b))),
  ];
}

function buildFallbackPalette(seed: string): Array<[number, number, number]> {
  const base = hashFallbackColor(seed || 'music');
  const [r, g, b] = base;
  return [
    boostRgbForFluidBg([r, g, b]),
    boostRgbForFluidBg([r * 0.72 + 44, g * 0.9 + 20, b * 0.55 + 14]),
    boostRgbForFluidBg([r * 0.45 + 18, g * 0.72 + 38, b * 1.1 + 26]),
    boostRgbForFluidBg([r * 1.05 + 24, g * 0.65 + 18, b * 0.48 + 10]),
  ];
}

export function extractArtworkPalette(
  imageUrl: string,
  seed = ''
): Promise<Array<[number, number, number]>> {
  if (!imageUrl) return Promise.resolve(buildFallbackPalette(seed || 'music'));
  const cached = paletteCache.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const fallback = buildFallbackPalette(seed || imageUrl);
    let settled = false;

    const finish = (pal: Array<[number, number, number]>) => {
      if (settled) return;
      settled = true;
      paletteCache.set(imageUrl, pal);
      resolve(pal);
    };

    const timer = window.setTimeout(() => finish(fallback), 2600);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 28;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        // Sample 4 quadrants (top-left, top-right, bottom-left, bottom-right)
        const buckets: Array<{ r: number; g: number; b: number; w: number }> = [
          { r: 0, g: 0, b: 0, w: 0 },
          { r: 0, g: 0, b: 0, w: 0 },
          { r: 0, g: 0, b: 0, w: 0 },
          { r: 0, g: 0, b: 0, w: 0 },
        ];
        const half = size / 2;

        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const idx = (y * size + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const lum = (max + min) / 2;
            const sat = max === 0 ? 0 : (max - min) / max;
            if (lum < 16 || lum > 246) continue;
            const weight = 0.25 + sat * 2.1;
            const qIdx = (y >= half ? 2 : 0) + (x >= half ? 1 : 0);
            buckets[qIdx].r += r * weight;
            buckets[qIdx].g += g * weight;
            buckets[qIdx].b += b * weight;
            buckets[qIdx].w += weight;
          }
        }

        const out = buckets.map((bk, i) => {
          if (bk.w < 1) return fallback[i];
          return boostRgbForFluidBg([bk.r / bk.w, bk.g / bk.w, bk.b / bk.w]);
        });
        finish(out);
      } catch {
        finish(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(fallback);
    };

    img.src = imageUrl;
  });
}

export function validateLibraryImport(raw: unknown): {
  favorites?: Track[];
  librarySongs?: Track[];
  userPlaylists?: Array<{ id: string; name: string; description: string; createdAt: number; tracks: Track[] }>;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const isTrack = (x: unknown): x is Track => {
    if (!x || typeof x !== 'object') return false;
    const t = x as Record<string, unknown>;
    return typeof t.videoId === 'string' && typeof t.title === 'string' && typeof t.artist === 'string';
  };
  const result: {
    favorites?: Track[];
    librarySongs?: Track[];
    userPlaylists?: Array<{ id: string; name: string; description: string; createdAt: number; tracks: Track[] }>;
  } = {};
  if (Array.isArray(obj.favorites)) result.favorites = obj.favorites.filter(isTrack);
  if (Array.isArray(obj.librarySongs)) result.librarySongs = obj.librarySongs.filter(isTrack);
  if (Array.isArray(obj.userPlaylists)) {
    result.userPlaylists = obj.userPlaylists
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .filter((p) => typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tracks))
      .map((p) => ({
        id: String(p.id),
        name: String(p.name).slice(0, 80),
        description: String(p.description ?? '').slice(0, 200),
        createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
        tracks: (p.tracks as unknown[]).filter(isTrack),
      }));
  }
  return result;
}
