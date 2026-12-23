import { Innertube } from 'youtubei.js';
import {
  getText,
  isExplicitItem,
  parseDurationSec,
  formatDuration,
  pickBestThumb,
  upscaleArtwork,
  type NormalizedTrack,
  type NormalizedAlbum,
  type NormalizedArtist,
  type NormalizedPlaylist,
} from './helpers.ts';

let instancePromise: Promise<Innertube> | null = null;
let ready = false;
let lastError: string | null = null;
let ytMusicCooldownUntil = 0;

export function isInnertubeReady(): boolean {
  return ready;
}

export function getInnertubeError(): string | null {
  return lastError;
}

export function isYtMusicThrottled(): boolean {
  return Date.now() < ytMusicCooldownUntil;
}

export function markYtMusicError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (
    /status code 403|automated queries|we're sorry|too many requests|429/i.test(msg)
  ) {
    ytMusicCooldownUntil = Date.now() + 2 * 60 * 1000;
    lastError = msg.slice(0, 180);
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label = 'op'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function getInnertube(): Promise<Innertube> {
  if (!instancePromise) {
    instancePromise = Innertube.create({
      lang: 'en',
      location: 'PE',
      retrieve_player: false,
    })
      .then((yt) => {
        ready = true;
        lastError = null;
        return yt;
      })
      .catch((err: unknown) => {
        ready = false;
        lastError = err instanceof Error ? err.message : String(err);
        instancePromise = null;
        throw err;
      });
  }
  return instancePromise;
}

// Warm up singleton in background at boot
export function warmUpInnertube(): void {
  void getInnertube().catch((err: unknown) => {
    console.error('[innertube] warm-up deferred:', err instanceof Error ? err.message : err);
  });
}

function asObj(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' ? (val as Record<string, unknown>) : {};
}

function extractArtists(raw: Record<string, unknown>): {
  name: string;
  id?: string;
  list: Array<{ name: string; browseId?: string }>;
} {
  const buildFromArray = (items: unknown[]) => {
    const list: Array<{ name: string; browseId?: string }> = [];
    for (const entry of items) {
      const a = asObj(entry);
      const name = getText(a.name ?? entry).trim();
      if (!name) continue;
      // Skip YouTube Music separator tokens
      if (name === ',' || name === '&' || name === '•') continue;
      const browseId =
        typeof a.channel_id === 'string' && a.channel_id.trim()
          ? a.channel_id.trim()
          : typeof a.id === 'string' && a.id.trim()
            ? a.id.trim()
            : typeof asObj(asObj(a.endpoint).payload).browseId === 'string'
              ? String(asObj(asObj(a.endpoint).payload).browseId).trim()
              : undefined;
      list.push({ name, ...(browseId ? { browseId } : {}) });
    }
    return list;
  };

  if (Array.isArray(raw.artists) && raw.artists.length > 0) {
    const list = buildFromArray(raw.artists);
    if (list.length > 0) {
      return {
        name: list.map((a) => a.name).join(', '),
        id: list[0].browseId,
        list,
      };
    }
  }
  if (Array.isArray(raw.authors) && raw.authors.length > 0) {
    const list = buildFromArray(raw.authors);
    if (list.length > 0) {
      return {
        name: list.map((a) => a.name).join(', '),
        id: list[0].browseId,
        list,
      };
    }
  }
  if (raw.author) {
    const a = asObj(raw.author);
    const name = getText(a.name ?? raw.author);
    const id =
      typeof a.id === 'string'
        ? a.id
        : typeof a.channel_id === 'string'
          ? a.channel_id
          : undefined;
    if (name) return { name, id, list: [{ name, ...(id ? { browseId: id } : {}) }] };
  }
  const flexCols = Array.isArray(raw.flex_columns) ? raw.flex_columns : [];
  if (flexCols.length > 1) {
    const colText = getText(asObj(flexCols[1]).title);
    if (colText) {
      const parts = colText.split('•').map((s) => s.trim()).filter(Boolean);
      const candidate = parts.find(
        (p) => !/^\d+:\d+$/.test(p) && !/^(song|video|single|album|ep|plays|views)/i.test(p)
      );
      if (candidate) return { name: candidate, list: [{ name: candidate }] };
    }
  }
  const subtitle = getText(raw.subtitle);
  if (subtitle) {
    const parts = subtitle.split('•').map((s) => s.trim()).filter(Boolean);
    const candidate = parts.find(
      (p) => !/^(song|video|single|album|ep)/i.test(p) && !/^\d+:\d+$/.test(p)
    );
    if (candidate) return { name: candidate, list: [{ name: candidate }] };
  }
  return { name: 'Artista desconocido', list: [] };
}

function extractAlbum(raw: Record<string, unknown>): { name?: string; id?: string } {
  if (raw.album) {
    const a = asObj(raw.album);
    const name = getText(a.name ?? raw.album);
    const id = typeof a.id === 'string'
      ? a.id
      : typeof asObj(a.endpoint).payload === 'object'
        ? (asObj(asObj(a.endpoint).payload).browseId as string | undefined)
        : undefined;
    if (name) return { name, id };
  }
  return {};
}

export function normalizeTrack(item: unknown, fallbackCover?: string, fallbackAlbum?: { name?: string; id?: string }): NormalizedTrack | null {
  const raw = asObj(item);
  const videoId = String(
    raw.id ?? raw.video_id ?? raw.videoId ?? asObj(asObj(raw.overlay).content).endpoint?.toString?.() ?? ''
  ).trim();

  let resolvedId = videoId;
  if (!resolvedId) {
    const ep = asObj(raw.endpoint);
    const payload = asObj(ep.payload);
    if (typeof payload.videoId === 'string') resolvedId = payload.videoId;
  }
  if (!resolvedId || resolvedId.length < 6 || resolvedId.length > 20) return null;

  const title = getText(raw.title ?? raw.name) || 'Sin título';
  const { name: artist, id: artistId, list: artists } = extractArtists(raw);
  const albumInfo = extractAlbum(raw);
  const album = albumInfo.name ?? fallbackAlbum?.name;
  const albumId = albumInfo.id ?? fallbackAlbum?.id;

  const duration = parseDurationSec(raw.duration ?? raw.length ?? raw.fixed_columns);
  const cover = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 544) || (fallbackCover ? upscaleArtwork(fallbackCover, 544) : '');
  const coverHD = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 1200) || (fallbackCover ? upscaleArtwork(fallbackCover, 1200) : cover);

  const musicVideoType = String(
    raw.music_video_type ?? asObj(raw.overlay).music_video_type ?? ''
  ).toUpperCase();
  const isAtv =
    musicVideoType === 'MUSIC_VIDEO_TYPE_ATV'
      ? true
      : musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' || musicVideoType === 'MUSIC_VIDEO_TYPE_UGC'
        ? false
        : undefined;

  return {
    videoId: resolvedId,
    title,
    artist,
    ...(artistId ? { artistId } : {}),
    ...(artists.length > 0 ? { artists } : {}),
    ...(album ? { album } : {}),
    ...(albumId ? { albumId } : {}),
    duration,
    durationText: formatDuration(duration),
    cover,
    coverHD,
    isExplicit: isExplicitItem(raw),
    ...(isAtv !== undefined ? { isAtv } : {}),
  };
}

export function normalizeAlbum(item: unknown): NormalizedAlbum | null {
  const raw = asObj(item);
  const payload = asObj(asObj(raw.endpoint).payload);
  const browseId = String(raw.id ?? raw.browse_id ?? raw.browseId ?? payload.browseId ?? '').trim();
  if (!browseId || (!browseId.startsWith('MPRE') && !browseId.startsWith('OLAK') && !browseId.startsWith('VL') && browseId.length < 6)) {
    return null;
  }
  const title = getText(raw.title ?? raw.name);
  if (!title) return null;
  const { name: artist, id: artistId } = extractArtists(raw);
  const rawYear = getText(raw.year);
  const subtitle = getText(raw.subtitle);
  const yearMatch = rawYear.match(/\d{4}/) ?? subtitle.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? yearMatch[0] : undefined;
  const itemType = getText(raw.item_type ?? raw.type) || 'Álbum';
  const cover = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 544);
  const coverHD = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 1200) || cover;

  return {
    browseId,
    title,
    artist: artist === 'Artista desconocido' ? '' : artist,
    ...(artistId ? { artistId } : {}),
    ...(year ? { year } : {}),
    type: itemType === 'Album' ? 'Álbum' : itemType === 'Single' ? 'Sencillo' : itemType,
    cover,
    coverHD,
    isExplicit: isExplicitItem(raw),
  };
}

export function normalizeArtist(item: unknown): NormalizedArtist | null {
  const raw = asObj(item);
  const payload = asObj(asObj(raw.endpoint).payload);
  const browseId = String(raw.id ?? raw.browse_id ?? raw.browseId ?? payload.browseId ?? '').trim();
  if (!browseId || browseId.length < 6) return null;
  const name = getText(raw.name ?? raw.title);
  if (!name) return null;
  const subscribers = getText(raw.subscribers ?? raw.subscriber_count ?? raw.subtitle) || undefined;
  const cover = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 544);
  const coverHD = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 1200) || cover;

  return {
    browseId,
    name,
    ...(subscribers ? { subscribers } : {}),
    cover,
    coverHD,
  };
}

export function normalizePlaylist(item: unknown): NormalizedPlaylist | null {
  const raw = asObj(item);
  const payload = asObj(asObj(raw.endpoint).payload);
  const rawId = String(raw.id ?? raw.playlist_id ?? raw.browse_id ?? payload.browseId ?? '').trim();
  if (!rawId || rawId.length < 6) return null;
  const playlistId = rawId.startsWith('VL') ? rawId.slice(2) : rawId;
  const title = getText(raw.title ?? raw.name);
  if (!title) return null;
  const authorObj = asObj(raw.author);
  const author = getText(authorObj.name ?? raw.author ?? raw.subtitle) || 'Music';
  const itemCount = getText(raw.item_count ?? raw.song_count) || undefined;
  const cover = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 544);
  const coverHD = pickBestThumb(raw.thumbnail ?? raw.thumbnails, 1200) || cover;

  return {
    playlistId,
    title,
    author,
    ...(itemCount ? { itemCount } : {}),
    cover,
    coverHD,
  };
}

export function extractShelfContents(result: unknown): unknown[] {
  const r = asObj(result);
  if (Array.isArray(r.contents)) {
    const out: unknown[] = [];
    for (const entry of r.contents) {
      const e = asObj(entry);
      if (Array.isArray(e.contents)) {
        out.push(...e.contents);
      } else {
        out.push(entry);
      }
    }
    return out;
  }
  if (Array.isArray(r.results)) return r.results;
  if (Array.isArray(r.items)) return r.items;
  return [];
}
