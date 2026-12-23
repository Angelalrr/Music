import { TTLCache } from './cache.ts';
import {
  dedupeTracks,
  formatDuration,
  isValidVideoId,
  isWideThumbnail,
  upscaleArtwork,
  type NormalizedTrack,
} from './helpers.ts';
import {
  extractShelfContents,
  getInnertube,
  isYtMusicThrottled,
  markYtMusicError,
  normalizeTrack,
  withTimeout,
} from './innertube.ts';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const studioSongCache = new TTLCache(1200);

const VIDEO_NOISE_RE =
  /\s*[\(\[]\s*(?:official\s*(?:music\s*)?video|video\s*oficial|videoclip\s*oficial|official\s*audio|audio\s*oficial|official\s*lyric(?:s)?\s*video|lyric(?:s)?\s*video|video\s*lyric|visualizer|official\s*visualizer|hd|hq|4k|8k|remaster(?:ed)?\s*\d{0,4}|audio|video|mv|m\/v|en\s*vivo|live\s*session|sub\s*espa[nñ]ol|lyrics?|letra)\s*[\)\]]/gi;

const VIDEO_TRAILING_TAG_RE =
  /\s*(?:\||-|–|—)\s*(?:official\s*(?:music\s*)?video|video\s*oficial|official\s*audio|audio\s*oficial|lyric(?:s)?\s*video|visualizer|hd|4k|mv)\s*$/i;

const GARBAGE_TITLE_RE =
  /\b(?:reaction|reacci[oó]n|karaoke|tutorial|how\s+to\s+play|guitar\s+lesson|piano\s+lesson|1\s*hour|2\s*hours|10\s*hours|1\s*hora|full\s*album|[aá]lbum\s*completo|slowed\s*\+?\s*reverb|sped\s*up|8d\s*audio|type\s*beat|podcast|entrevista|interview|behind\s*the\s*scenes|making\s*of|teaser|trailer|shorts?)\b/i;

const LIVE_TITLE_RE =
  /\b(?:live\s*(?:at|from|in|session|performance|concert|version)|en\s*vivo|concierto|concert|tiny\s*desk|mtv\s*unplugged)\b/i;

const ARTIST_CHANNEL_NOISE_RE = /\s*(?:-\s*topic|vevo|official\s*channel|canal\s*oficial|music\s*official)\s*$/i;

const HAS_VIDEO_NOISE_HINT_RE =
  /\b(?:official\s*(?:music\s*)?video|video\s*oficial|videoclip|official\s*audio|audio\s*oficial|lyric(?:s)?\s*video|visualizer|m\/v|sub\s*espa[nñ]ol|letra)\b/i;

/**
 * Strips accents, feat clauses, brackets, and punctuation for loose artist/title matching.
 */
export function normalizeMatchKey(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\(\[]\s*(?:feat\.?|ft\.?|with|prod\.?)\s+[^\)\]]*[\)\]]/gi, '')
    .replace(/\b(?:feat\.?|ft\.?)\s+.+$/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isGarbageVideoTrack(track: Pick<NormalizedTrack, 'title' | 'duration'>, allowLive = false): boolean {
  const title = (track.title ?? '').trim();
  if (!title) return true;
  if (track.duration > 0 && (track.duration < 45 || track.duration > 600)) return true;
  if (GARBAGE_TITLE_RE.test(title)) return true;
  if (!allowLive && LIVE_TITLE_RE.test(title)) return true;
  return false;
}

export function cleanVideoTitleAndArtist(
  rawTitle: string,
  rawArtist: string
): { cleanTitle: string; cleanArtist: string } {
  let title = (rawTitle ?? '').replace(VIDEO_NOISE_RE, '').replace(VIDEO_TRAILING_TAG_RE, '').trim();
  title = title.replace(/\s{2,}/g, ' ').replace(/[-–—|]\s*$/, '').trim();

  let artist = (rawArtist ?? '').replace(ARTIST_CHANNEL_NOISE_RE, '').trim();

  // Split "Artist - Title" when YouTube Music returned a raw video title
  const splitMatch = /^([^–—\-]{2,48})\s+[-–—]\s+(.{2,})$/.exec(title);
  if (splitMatch) {
    const left = splitMatch[1].trim();
    const right = splitMatch[2].trim();
    const leftNorm = normalizeMatchKey(left);
    const artistNorm = normalizeMatchKey(artist);
    const genericArtist =
      !artistNorm ||
      artistNorm === 'artista desconocido' ||
      artistNorm.includes('music') ||
      artistNorm.includes('records') ||
      artistNorm.includes('label') ||
      artistNorm.includes('entertainment') ||
      artistNorm === leftNorm ||
      artistNorm.includes(leftNorm) ||
      leftNorm.includes(artistNorm);

    if (genericArtist && right) {
      if (!artistNorm || artistNorm === 'artista desconocido' || artistNorm.includes('records') || artistNorm.includes('entertainment')) {
        artist = left;
      }
      title = right.replace(VIDEO_NOISE_RE, '').replace(VIDEO_TRAILING_TAG_RE, '').trim();
    }
  }

  return {
    cleanTitle: title || (rawTitle ?? '').trim(),
    cleanArtist: artist || (rawArtist ?? '').trim(),
  };
}

export function isAlreadyStudioSong(track: NormalizedTrack): boolean {
  if (track.isAtv === false) return false;
  if (!track.album || !track.album.trim()) return false;
  if (!track.cover || isWideThumbnail(track.cover)) return false;
  if (HAS_VIDEO_NOISE_HINT_RE.test(track.title)) return false;
  const artistLow = (track.artist || '').toLowerCase().trim();
  if (!artistLow || artistLow === 'artista desconocido') return false;
  if (ARTIST_CHANNEL_NOISE_RE.test(artistLow)) return false;
  return true;
}

export function isStudioCandidateMatch(
  targetArtist: string,
  targetTitle: string,
  candArtist: string,
  candTitle: string
): boolean {
  const tTitle = normalizeMatchKey(targetTitle);
  const cTitle = normalizeMatchKey(candTitle);
  if (!tTitle || !cTitle) return false;

  const titleMatches =
    cTitle === tTitle ||
    (tTitle.length >= 4 && (cTitle.startsWith(tTitle) || tTitle.startsWith(cTitle))) ||
    (cTitle.includes(tTitle) && Math.abs(cTitle.length - tTitle.length) <= 10);

  if (!titleMatches) return false;

  const tArtist = normalizeMatchKey(targetArtist);
  const cArtist = normalizeMatchKey(candArtist);
  if (!tArtist || !cArtist) return true;

  const tFirst = tArtist.split(/\s+/)[0];
  const cFirst = cArtist.split(/\s+/)[0];
  return (
    cArtist === tArtist ||
    cArtist.includes(tArtist) ||
    tArtist.includes(cArtist) ||
    (tFirst.length >= 3 && cArtist.includes(tFirst)) ||
    (cFirst.length >= 3 && tArtist.includes(cFirst))
  );
}

interface ITunesSongMeta {
  title: string;
  artist: string;
  album?: string;
  cover: string;
  coverHD: string;
  duration: number;
  isExplicit: boolean;
}

async function fetchItunesSongMeta(artist: string, title: string): Promise<ITunesSongMeta | null> {
  const query = `${artist} ${title}`.trim();
  if (!query) return null;
  const key = `itunes-song:${query.toLowerCase()}`;
  const cached = studioSongCache.get<ITunesSongMeta | null>(key);
  if (cached !== undefined) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const url = `https://itunes.apple.com/search?media=music&entity=song&limit=3&term=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        trackTimeMillis?: number;
        trackExplicitness?: string;
      }>;
    };
    const items = json.results ?? [];
    const matched =
      items.find(
        (it) =>
          it.trackName &&
          it.artistName &&
          isStudioCandidateMatch(artist, title, it.artistName, it.trackName)
      ) ?? items[0];

    if (!matched?.trackName || !matched?.artistName) {
      studioSongCache.set(key, null, 2 * 60 * 60 * 1000);
      return null;
    }

    const cover = matched.artworkUrl100 ? upscaleArtwork(matched.artworkUrl100, 544) : '';
    const coverHD = matched.artworkUrl100 ? upscaleArtwork(matched.artworkUrl100, 1200) : cover;
    const result: ITunesSongMeta = {
      title: matched.trackName.trim(),
      artist: matched.artistName.trim(),
      ...(matched.collectionName ? { album: matched.collectionName.trim() } : {}),
      cover,
      coverHD,
      duration: matched.trackTimeMillis ? Math.round(matched.trackTimeMillis / 1000) : 0,
      isExplicit: matched.trackExplicitness === 'explicit',
    };
    studioSongCache.set(key, result, TWENTY_FOUR_HOURS_MS);
    return result;
  } catch {
    return null;
  }
}

async function resolveSingleToStudioSong(track: NormalizedTrack): Promise<NormalizedTrack> {
  if (isAlreadyStudioSong(track)) {
    return {
      ...track,
      cover: upscaleArtwork(track.cover, 544) || track.cover,
      coverHD: upscaleArtwork(track.coverHD || track.cover, 1200) || track.coverHD || track.cover,
    };
  }

  const cacheKey = `studio:${track.videoId}`;
  const cached = studioSongCache.get<NormalizedTrack>(cacheKey);
  if (cached) return cached;

  const { cleanArtist, cleanTitle } = cleanVideoTitleAndArtist(track.title, track.artist);
  const query = `${cleanArtist} ${cleanTitle}`.trim();

  // Step 1: Search official song (ATV) on YouTube Music (skip if throttled)
  if (!isYtMusicThrottled()) {
    try {
      const yt = await getInnertube();
      const res = await withTimeout(yt.music.search(query, { type: 'song' }), 3000, 'yt-song-norm');
      const items = extractShelfContents(res);
      let bestMatch: NormalizedTrack | null = null;
      let bestScore = -1;

      for (const raw of items.slice(0, 6)) {
        const cand = normalizeTrack(raw);
        if (!cand || !isValidVideoId(cand.videoId)) continue;
        if (isGarbageVideoTrack(cand, false)) continue;
        if (!isStudioCandidateMatch(cleanArtist, cleanTitle, cand.artist, cand.title)) continue;

        let score = 0;
        if (cand.isAtv === true) score += 10;
        if (cand.album) score += 5;
        if (cand.cover && !isWideThumbnail(cand.cover)) score += 4;
        if (cand.artists && cand.artists.some((a) => Boolean(a.browseId))) score += 2;
        if (normalizeMatchKey(cand.title) === normalizeMatchKey(cleanTitle)) score += 3;

        if (score > bestScore) {
          bestScore = score;
          bestMatch = cand;
        }
      }

      if (bestMatch && (bestMatch.isAtv === true || (bestMatch.album && !isWideThumbnail(bestMatch.cover)))) {
        const normalized: NormalizedTrack = {
          ...bestMatch,
          cover: upscaleArtwork(bestMatch.cover, 544) || bestMatch.cover,
          coverHD: upscaleArtwork(bestMatch.coverHD || bestMatch.cover, 1200) || bestMatch.coverHD,
          isAtv: true,
        };
        studioSongCache.set(cacheKey, normalized, TWENTY_FOUR_HOURS_MS);
        return normalized;
      }
    } catch (err) {
      markYtMusicError(err);
      // Fall through to iTunes metadata enrichment
    }
  }

  // Step 2: Enrich metadata via iTunes Search API (keep playable videoId)
  const itunes = await fetchItunesSongMeta(cleanArtist, cleanTitle);
  if (itunes && itunes.cover) {
    const enriched: NormalizedTrack = {
      ...track,
      title: itunes.title || cleanTitle,
      artist: itunes.artist || cleanArtist,
      ...(itunes.album ? { album: itunes.album } : {}),
      duration: track.duration > 0 ? track.duration : itunes.duration,
      durationText: formatDuration(track.duration > 0 ? track.duration : itunes.duration),
      cover: itunes.cover,
      coverHD: itunes.coverHD || itunes.cover,
      isExplicit: track.isExplicit || itunes.isExplicit,
    };
    studioSongCache.set(cacheKey, enriched, TWENTY_FOUR_HOURS_MS);
    return enriched;
  }

  // Step 3: Return cleaned track metadata even if external lookup missed
  const cleaned: NormalizedTrack = {
    ...track,
    title: cleanTitle,
    artist: cleanArtist,
    cover: isWideThumbnail(track.cover) ? '' : track.cover,
    coverHD: isWideThumbnail(track.coverHD) ? '' : track.coverHD,
  };
  studioSongCache.set(cacheKey, cleaned, 2 * 60 * 60 * 1000);
  return cleaned;
}

/**
 * Mandatory pipeline converting raw YouTube Music tracks (which may contain OMV/UGC videos)
 * into clean official studio songs so Lyrics (31+ providers) and Motion Artwork match reliably.
 */
export async function enrichTracksToStudioSongs(
  rawTracks: NormalizedTrack[],
  opts: {
    allowLive?: boolean;
    maxItems?: number;
    concurrency?: number;
  } = {}
): Promise<NormalizedTrack[]> {
  const allowLive = Boolean(opts.allowLive);
  const maxItems = opts.maxItems ?? 25;
  const concurrency = Math.max(1, Math.min(8, opts.concurrency ?? 6));

  const filtered = dedupeTracks(
    rawTracks.filter((t) => t && isValidVideoId(t.videoId) && !isGarbageVideoTrack(t, allowLive))
  ).slice(0, maxItems + 6);

  if (filtered.length === 0) return [];

  const resolved: NormalizedTrack[] = [];
  for (let i = 0; i < filtered.length; i += concurrency) {
    const chunk = filtered.slice(i, i + concurrency);
    const settled = await Promise.allSettled(chunk.map((t) => resolveSingleToStudioSong(t)));
    for (let j = 0; j < settled.length; j += 1) {
      const r = settled[j];
      if (r.status === 'fulfilled') {
        resolved.push(r.value);
      } else {
        resolved.push(chunk[j]);
      }
    }
    if (resolved.length >= maxItems + 2) break;
  }

  // Dedupe after videoId replacement (two videos can resolve to the exact same ATV song)
  return dedupeTracks(resolved).slice(0, maxItems);
}
