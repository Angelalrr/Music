import { TTLCache } from './cache.ts';
import { isValidBrowseId, pickBestThumb, upscaleArtwork } from './helpers.ts';
import {
  extractShelfContents,
  getInnertube,
  isYtMusicThrottled,
  markYtMusicError,
  normalizeArtist,
  normalizeAlbum,
  withTimeout,
} from './innertube.ts';
import { normalizeMatchKey } from './trackNormalizer.ts';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const mediaCache = new TTLCache(1000);

export interface CategoryTileData {
  id: string;
  name: string;
  query: string;
  color: string;
  colorEnd?: string;
  duotone?: boolean;
  imageUrl: string;
  fallbackImageUrl: string;
}

interface CategorySeed {
  id: string;
  name: string;
  query: string;
  color: string;
  colorEnd?: string;
  duotone?: boolean;
  artists: string[];
  albumFallback: string;
}

// Apple Music-style duotone palettes (first color is the primary tile tone)
export const CATEGORY_SEEDS: CategorySeed[] = [
  { id: 'hits', name: 'Éxitos', query: 'exitos actuales top hits', color: '#e61938', colorEnd: '#d4ad00', artists: ['Sabrina Carpenter', 'Bruno Mars', 'Dua Lipa'], albumFallback: 'Short n Sweet' },
  { id: 'urbano', name: 'Urbano & Reggaetón', query: 'reggaeton urbano latino hits', color: '#d9381e', colorEnd: '#ff5500', artists: ['Bad Bunny', 'Feid', 'Karol G'], albumFallback: 'Un Verano Sin Ti' },
  { id: 'pop', name: 'Pop', query: 'pop hits international latino', color: '#ef4789', artists: ['Taylor Swift', 'Ariana Grande', 'Olivia Rodrigo'], albumFallback: 'Midnights' },
  { id: 'electronica', name: 'Electrónica', query: 'electronic dance house hits', color: '#0097b2', artists: ['Fred again..', 'Calvin Harris', 'Daft Punk'], albumFallback: 'Random Access Memories' },
  { id: 'hiphop', name: 'Hip-Hop', query: 'hip hop rap top hits', color: '#3465f2', artists: ['Kendrick Lamar', 'Travis Scott', 'Drake'], albumFallback: 'GNX' },
  { id: 'rock', name: 'Rock', query: 'rock classics and alternative hits', color: '#b91c1c', artists: ['Arctic Monkeys', 'Linkin Park', 'Coldplay'], albumFallback: 'AM' },
  { id: 'indie', name: 'Indie', query: 'indie rock pop espanol', color: '#0d9488', artists: ['Tame Impala', 'Clairo', 'Men I Trust'], albumFallback: 'Currents' },
  { id: 'salsa-cumbia', name: 'Salsa & Cumbia', query: 'salsa y cumbia peru exitos', color: '#d97706', artists: ['Marc Anthony', 'Grupo 5', 'Rubén Blades'], albumFallback: 'Valió la Pena' },
  { id: 'baladas', name: 'Baladas', query: 'baladas romanticas en espanol', color: '#be185d', artists: ['Luis Miguel', 'Adele', 'Jesse & Joy'], albumFallback: 'Romance' },
  { id: 'kpop', name: 'K-Pop', query: 'k-pop top hits', color: '#7c3aed', artists: ['NewJeans', 'BLACKPINK', 'BTS'], albumFallback: 'Get Up' },
  { id: 'chill', name: 'Chill', query: 'chill acoustic relaxing songs', color: '#2563eb', artists: ['Frank Ocean', 'Cigarettes After Sex', 'Daniel Caesar'], albumFallback: 'Blonde' },
  { id: 'workout', name: 'Entrenamiento', query: 'workout gym motivation music', color: '#dc2626', artists: ['The Weeknd', 'Eminem', 'Rihanna'], albumFallback: 'After Hours' },
  { id: 'rnb', name: 'R&B', query: 'r&b soul contemporary hits', color: '#5b21b6', artists: ['SZA', 'Kali Uchis', 'Brent Faiyaz'], albumFallback: 'SOS' },
  { id: 'focus', name: 'Enfoque', query: 'instrumental piano focus study music', color: '#0e7490', artists: ['Ludovico Einaudi', 'Max Richter', 'Ólafur Arnalds'], albumFallback: 'In a Time Lapse' },
  // Editorial full-color photo tiles (no duotone), for visual variety
  { id: 'conciertos', name: 'Conciertos', query: 'conciertos en vivo', color: '#1f1f1f', duotone: false, artists: ['Coldplay', 'Taylor Swift', 'Bad Bunny'], albumFallback: 'Live' },
  { id: 'best-of-2026', name: 'Lo mejor de 2026', query: 'lo mejor de 2026', color: '#1f1f1f', duotone: false, artists: ['The Weeknd', 'Billie Eilish', 'Sabrina Carpenter'], albumFallback: 'Hurry Up Tomorrow' },
];

export function isValidDeezerPicture(url: string | undefined): url is string {
  if (!url || typeof url !== 'string') return false;
  if (!/^https?:\/\//i.test(url)) return false;
  // Filter out Deezer's blank silhouette placeholders
  if (url.includes('/images/artist//') || url.includes('/d41d8cd98f00b204e9800998ecf8427e')) {
    return false;
  }
  return true;
}

export async function fetchDeezerArtistAvatar(name: string): Promise<string> {
  const cleanName = (name ?? '').trim();
  if (!cleanName) return '';
  const key = `dz-artist:${normalizeMatchKey(cleanName)}`;
  const cached = mediaCache.get<string>(key);
  if (cached !== undefined) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=3`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const json = (await res.json()) as {
      data?: Array<{
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    };
    const items = json.data ?? [];
    const targetNorm = normalizeMatchKey(cleanName);
    const exact =
      items.find((it) => it.name && normalizeMatchKey(it.name) === targetNorm) ??
      items.find(
        (it) =>
          it.name &&
          (normalizeMatchKey(it.name).includes(targetNorm) ||
            targetNorm.includes(normalizeMatchKey(it.name)))
      );
    const pick = exact?.picture_xl || exact?.picture_big || exact?.picture_medium || '';
    const valid = isValidDeezerPicture(pick) ? pick : '';
    mediaCache.set(key, valid, TWENTY_FOUR_HOURS_MS);
    return valid;
  } catch {
    return '';
  }
}

export interface DeezerArtistItem {
  name: string;
  avatarUrl: string;
}

export async function fetchDeezerRelatedArtists(name: string, limit = 10): Promise<DeezerArtistItem[]> {
  const cleanName = (name ?? '').trim();
  if (!cleanName) return [];
  const key = `dz-related:${normalizeMatchKey(cleanName)}:${limit}`;
  const cached = mediaCache.get<DeezerArtistItem[]>(key);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const searchRes = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=3`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      data?: Array<{ id?: number; name?: string }>;
    };
    const items = searchJson.data ?? [];
    const targetNorm = normalizeMatchKey(cleanName);
    const exact =
      items.find((it) => it.name && normalizeMatchKey(it.name) === targetNorm) ?? items[0];
    if (!exact?.id) return [];

    const relController = new AbortController();
    const relTimer = setTimeout(() => relController.abort(), 3500);
    const relRes = await fetch(`https://api.deezer.com/artist/${exact.id}/related?limit=${limit}`, {
      signal: relController.signal,
    });
    clearTimeout(relTimer);
    if (!relRes.ok) return [];
    const relJson = (await relRes.json()) as {
      data?: Array<{
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    };
    const out: DeezerArtistItem[] = [];
    for (const it of relJson.data ?? []) {
      const n = (it.name ?? '').trim();
      const pic = it.picture_xl || it.picture_big || it.picture_medium || '';
      if (n && isValidDeezerPicture(pic)) {
        out.push({ name: n, avatarUrl: pic });
      }
    }
    mediaCache.set(key, out, TWENTY_FOUR_HOURS_MS);
    return out;
  } catch {
    return [];
  }
}

export async function fetchDeezerChartArtists(limit = 12): Promise<DeezerArtistItem[]> {
  const key = `dz-chart-artists:${limit}`;
  const cached = mediaCache.get<DeezerArtistItem[]>(key);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`https://api.deezer.com/chart/0/artists?limit=${limit}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        name?: string;
        picture_xl?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    };
    const out: DeezerArtistItem[] = [];
    for (const it of json.data ?? []) {
      const n = (it.name ?? '').trim();
      const pic = it.picture_xl || it.picture_big || it.picture_medium || '';
      if (n && isValidDeezerPicture(pic)) {
        out.push({ name: n, avatarUrl: pic });
      }
    }
    if (out.length > 0) mediaCache.set(key, out, 6 * 60 * 60 * 1000);
    return out;
  } catch {
    return [];
  }
}

async function fetchItunesAlbumCover(query: string): Promise<string> {
  const clean = (query ?? '').trim();
  if (!clean) return '';
  const key = `it-alb-cov:${clean.toLowerCase()}`;
  const cached = mediaCache.get<string>(key);
  if (cached !== undefined) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = `https://itunes.apple.com/search?media=music&entity=album&limit=3&term=${encodeURIComponent(clean)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const json = (await res.json()) as { results?: Array<{ artworkUrl100?: string }> };
    const first = json.results?.[0]?.artworkUrl100;
    const cover = first ? upscaleArtwork(first, 544) : '';
    mediaCache.set(key, cover, TWENTY_FOUR_HOURS_MS);
    return cover;
  } catch {
    return '';
  }
}

function upscaleArtistAvatarUrl(url: string): string {
  if (!url) return '';
  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    const target = '=w544-h544-p-k-no-rj';
    if (/=w\d+-h\d+[^&\s]*/.test(url)) return url.replace(/=w\d+-h\d+[^&\s]*/, target);
    if (/=s\d+[^&\s]*/.test(url)) return url.replace(/=s\d+[^&\s]*/, target);
    return `${url}${target}`;
  }
  return url;
}

export interface ResolvedArtistAvatar {
  browseId?: string;
  avatarUrl: string;
}

async function resolveSingleArtistAvatar(entry: {
  name: string;
  browseId?: string;
}): Promise<ResolvedArtistAvatar> {
  const name = entry.name.trim();
  const normKey = normalizeMatchKey(name);
  const cacheKey = entry.browseId
    ? `av:id:${entry.browseId}`
    : `av:name:${normKey}`;
  const cached = mediaCache.get<ResolvedArtistAvatar>(cacheKey);
  if (cached) return cached;

  let resolvedBrowseId = entry.browseId && isValidBrowseId(entry.browseId) ? entry.browseId : undefined;
  let avatarUrl = '';

  // Run YouTube Music (when healthy, bounded timeout) and Deezer in parallel for instant portrait resolution
  const ytTask = (async () => {
    if (isYtMusicThrottled()) return;
    if (resolvedBrowseId && resolvedBrowseId.startsWith('UC')) {
      try {
        const yt = await getInnertube();
        const raw = await withTimeout(yt.music.getArtist(resolvedBrowseId), 2500, 'yt-get-artist');
        const header = (raw as { header?: { thumbnail?: unknown; thumbnails?: unknown } })?.header;
        const thumb = pickBestThumb(header?.thumbnail ?? header?.thumbnails, 544);
        if (thumb) {
          avatarUrl = upscaleArtistAvatarUrl(thumb);
        }
      } catch (err) {
        markYtMusicError(err);
      }
    }

    if ((!avatarUrl || !resolvedBrowseId) && name && !isYtMusicThrottled()) {
      try {
        const yt = await getInnertube();
        const res = await withTimeout(yt.music.search(name, { type: 'artist' }), 2500, 'yt-search-artist');
        const items = extractShelfContents(res);
        for (const rawItem of items.slice(0, 4)) {
          const ar = normalizeArtist(rawItem);
          if (!ar) continue;
          const candNorm = normalizeMatchKey(ar.name);
          if (candNorm === normKey || candNorm.includes(normKey) || normKey.includes(candNorm)) {
            if (!resolvedBrowseId && ar.browseId) resolvedBrowseId = ar.browseId;
            if (!avatarUrl && ar.cover) avatarUrl = upscaleArtistAvatarUrl(ar.cover);
            break;
          }
        }
      } catch (err) {
        markYtMusicError(err);
      }
    }
  })();

  const dzTask = name ? fetchDeezerArtistAvatar(name) : Promise.resolve('');
  const [, dzRes] = await Promise.allSettled([ytTask, dzTask]);
  const dzUrl = dzRes.status === 'fulfilled' ? dzRes.value : '';
  if (!avatarUrl && dzUrl) {
    avatarUrl = dzUrl;
  }

  const out: ResolvedArtistAvatar = {
    ...(resolvedBrowseId ? { browseId: resolvedBrowseId } : {}),
    avatarUrl,
  };
  mediaCache.set(cacheKey, out, avatarUrl ? TWENTY_FOUR_HOURS_MS : 30 * 60 * 1000);
  if (normKey) {
    mediaCache.set(`av:name:${normKey}`, out, avatarUrl ? TWENTY_FOUR_HOURS_MS : 30 * 60 * 1000);
  }
  return out;
}

export async function resolveArtistAvatarsBatch(
  artists: Array<{ name: string; browseId?: string }>
): Promise<Record<string, ResolvedArtistAvatar>> {
  const unique: Array<{ name: string; browseId?: string }> = [];
  const seen = new Set<string>();
  for (const a of artists) {
    const cleanName = (a.name ?? '').trim();
    if (!cleanName) continue;
    const key = normalizeMatchKey(cleanName);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push({ name: cleanName, browseId: a.browseId });
    if (unique.length >= 20) break;
  }

  const out: Record<string, ResolvedArtistAvatar> = {};
  const settled = await Promise.allSettled(unique.map((a) => resolveSingleArtistAvatar(a)));
  for (let i = 0; i < unique.length; i += 1) {
    const r = settled[i];
    const req = unique[i];
    const key = normalizeMatchKey(req.name);
    if (r.status === 'fulfilled') {
      out[key] = r.value;
      if (req.browseId) out[req.browseId] = r.value;
      if (r.value.browseId) out[r.value.browseId] = r.value;
    } else {
      out[key] = { ...(req.browseId ? { browseId: req.browseId } : {}), avatarUrl: '' };
    }
  }
  return out;
}

async function resolveCategoryTileImages(
  seed: CategorySeed,
  usedUrls: Set<string>
): Promise<CategoryTileData> {
  const candidates: string[] = [];

  // Fast cascade: Deezer crisp 1000x1000 portraits first, then YT Music (if healthy, bounded timeout), then iTunes album
  const dzSettled = await Promise.allSettled(seed.artists.map((a) => fetchDeezerArtistAvatar(a)));
  for (const r of dzSettled) {
    if (r.status === 'fulfilled' && r.value && !usedUrls.has(r.value)) {
      candidates.push(r.value);
    }
  }

  if (candidates.length < 2 && !isYtMusicThrottled()) {
    try {
      const yt = await getInnertube();
      const arSearch = await withTimeout(
        yt.music.search(seed.artists[0], { type: 'artist' }),
        2500,
        'yt-cat-artist'
      );
      const first = extractShelfContents(arSearch)
        .map((item) => normalizeArtist(item))
        .find((a) => a && a.cover);
      if (first?.cover) {
        const up = upscaleArtistAvatarUrl(first.cover);
        if (up && !usedUrls.has(up)) candidates.push(up);
      } else {
        const albSearch = await withTimeout(
          yt.music.search(`${seed.artists[0]} ${seed.albumFallback}`, { type: 'album' }),
          2500,
          'yt-cat-album'
        );
        const alb = extractShelfContents(albSearch)
          .map((item) => normalizeAlbum(item))
          .find((a) => a && a.cover);
        if (alb?.cover) {
          const up = upscaleArtwork(alb.cover, 544);
          if (up && !usedUrls.has(up)) candidates.push(up);
        }
      }
    } catch (err) {
      markYtMusicError(err);
    }
  }

  // Backup: iTunes Search API HD album cover
  if (candidates.length < 2) {
    const itCover = await fetchItunesAlbumCover(`${seed.artists[0]} ${seed.albumFallback}`);
    if (itCover && !usedUrls.has(itCover)) {
      candidates.push(itCover);
    }
  }

  const deduped = candidates.filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);
  const imageUrl = deduped.find((u) => !usedUrls.has(u)) || deduped[0] || '';
  if (imageUrl) usedUrls.add(imageUrl);
  const fallbackImageUrl = deduped.find((u) => u !== imageUrl) || imageUrl;

  return {
    id: seed.id,
    name: seed.name,
    query: seed.query,
    color: seed.color,
    ...(seed.colorEnd ? { colorEnd: seed.colorEnd } : {}),
    ...(seed.duotone === false ? { duotone: false } : {}),
    imageUrl,
    fallbackImageUrl,
  };
}

let categoriesPromise: Promise<CategoryTileData[]> | null = null;

export async function getCategoriesCatalog(forceRefresh = false): Promise<CategoryTileData[]> {
  const cacheKey = 'categories:catalog:v2';
  if (!forceRefresh) {
    const cached = mediaCache.get<CategoryTileData[]>(cacheKey);
    if (cached && cached.length > 0) return cached;
  }
  if (categoriesPromise && !forceRefresh) return categoriesPromise;

  categoriesPromise = (async () => {
    const usedUrls = new Set<string>();
    const results: CategoryTileData[] = [];

    // Fetch in small parallel batches so usedUrls stays unique across all 14 cards
    const batchSize = 4;
    for (let i = 0; i < CATEGORY_SEEDS.length; i += batchSize) {
      const batch = CATEGORY_SEEDS.slice(i, i + batchSize);
      const settled = await Promise.allSettled(
        batch.map((seed) => resolveCategoryTileImages(seed, new Set(usedUrls)))
      );
      for (let j = 0; j < settled.length; j += 1) {
        const s = settled[j];
        const seed = batch[j];
        if (s.status === 'fulfilled') {
          let img = s.value.imageUrl;
          let fb = s.value.fallbackImageUrl;
          if (img && usedUrls.has(img) && fb && !usedUrls.has(fb)) {
            [img, fb] = [fb, img];
          }
          if (img) usedUrls.add(img);
          results.push({ ...s.value, imageUrl: img, fallbackImageUrl: fb });
        } else {
          results.push({
            id: seed.id,
            name: seed.name,
            query: seed.query,
            color: seed.color,
            ...(seed.colorEnd ? { colorEnd: seed.colorEnd } : {}),
            ...(seed.duotone === false ? { duotone: false } : {}),
            imageUrl: '',
            fallbackImageUrl: '',
          });
        }
      }
    }

    const withPhotos = results.filter((c) => Boolean(c.imageUrl)).length;
    if (withPhotos >= 8) {
      mediaCache.set(cacheKey, results, TWENTY_FOUR_HOURS_MS);
    }
    return results;
  })().finally(() => {
    categoriesPromise = null;
  });

  return categoriesPromise;
}

export function warmUpCategories(): void {
  setTimeout(() => {
    void getCategoriesCatalog().catch(() => {});
  }, 1500);
}
