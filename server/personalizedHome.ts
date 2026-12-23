import type { NormalizedAlbum, NormalizedPlaylist, NormalizedTrack, EditorialPick } from './helpers.ts';
import { dedupeTracks, isValidVideoId } from './helpers.ts';

export type SupportedCountry = 'PE' | 'MX' | 'AR' | 'CO' | 'CL' | 'ES' | 'US' | 'BR' | 'JP' | 'KR';
export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'late_night';

export const COUNTRY_META: Record<SupportedCountry, { name: string; regionalQuery: string; releaseQuery: string }> = {
  PE: { name: 'Perú', regionalQuery: 'top exitos Peru musica', releaseQuery: 'nuevos lanzamientos musica latina 2025 2026 album' },
  MX: { name: 'México', regionalQuery: 'top exitos Mexico regional pop', releaseQuery: 'nuevos lanzamientos musica mexicana latina album' },
  AR: { name: 'Argentina', regionalQuery: 'top exitos Argentina pop urbano', releaseQuery: 'nuevos lanzamientos argentina urbano pop album' },
  CO: { name: 'Colombia', regionalQuery: 'top exitos Colombia reggaeton pop', releaseQuery: 'nuevos lanzamientos colombia urbano pop album' },
  CL: { name: 'Chile', regionalQuery: 'top exitos Chile urbano pop', releaseQuery: 'nuevos lanzamientos chile urbano latina album' },
  ES: { name: 'España', regionalQuery: 'top exitos España pop urbano', releaseQuery: 'nuevos lanzamientos españa pop urbano album' },
  US: { name: 'Estados Unidos', regionalQuery: 'top hits USA Billboard pop', releaseQuery: 'new album releases pop hip hop' },
  BR: { name: 'Brasil', regionalQuery: 'top sucessos Brasil pop sertanejo', releaseQuery: 'novos lancamentos musica brasil album' },
  JP: { name: 'Japón', regionalQuery: 'top hits Japan J-Pop', releaseQuery: 'new J-Pop album releases' },
  KR: { name: 'Corea del Sur', regionalQuery: 'top hits Korea K-Pop', releaseQuery: 'new K-Pop album releases' },
};

export function normalizeCountry(raw: unknown): SupportedCountry | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return code in COUNTRY_META ? (code as SupportedCountry) : null;
}

export function normalizeTimeBucket(raw: unknown): TimeBucket {
  if (raw === 'morning' || raw === 'afternoon' || raw === 'evening' || raw === 'late_night') {
    return raw;
  }
  return 'evening';
}

export function greetingForBucket(bucket: TimeBucket): string {
  switch (bucket) {
    case 'morning':
      return 'Buenos días';
    case 'afternoon':
      return 'Buenas tardes';
    case 'evening':
    case 'late_night':
    default:
      return 'Buenas noches';
  }
}

export function moodQueryForBucket(bucket: TimeBucket, isWeekend: boolean, genres: string[]): string {
  const genreSuffix = genres.length > 0 ? ` ${genres.slice(0, 2).join(' ')}` : '';
  if (isWeekend && (bucket === 'evening' || bucket === 'late_night')) {
    return `party dance pop reggaeton hits${genreSuffix}`.trim();
  }
  switch (bucket) {
    case 'morning':
      return `feel good pop hits Bruno Mars Dua Lipa${genreSuffix}`.trim();
    case 'afternoon':
      return `top pop latin hits Billie Eilish The Weeknd${genreSuffix}`.trim();
    case 'evening':
      return `chill r&b pop SZA Frank Ocean${genreSuffix}`.trim();
    case 'late_night':
      return `late night r&b synthpop The Weeknd Lana Del Rey${genreSuffix}`.trim();
  }
}

export function mixSubtitleForBucket(bucket: TimeBucket, isWeekend: boolean): { title: string; subtitle: string; gradient: [string, string] } {
  if (isWeekend) {
    return {
      title: 'Mix de finde',
      subtitle: 'Ritmo perfecto para tu fin de semana',
      gradient: ['#ff5e62', '#ff9966'],
    };
  }
  switch (bucket) {
    case 'morning':
      return {
        title: 'Mix de mañana',
        subtitle: 'Energía ligera para empezar el día',
        gradient: ['#f6a844', '#f1615e'],
      };
    case 'afternoon':
      return {
        title: 'Mix de tarde',
        subtitle: 'Flujo constante para tu tarde',
        gradient: ['#3a7bd5', '#00b4db'],
      };
    case 'evening':
      return {
        title: 'Mix de noche',
        subtitle: 'Atmósfera cálida para cerrar el día',
        gradient: ['#6a3093', '#c850c0'],
      };
    case 'late_night':
      return {
        title: 'Mix de madrugada',
        subtitle: 'Sonidos suaves para escuchar tarde',
        gradient: ['#141e30', '#485563'],
      };
  }
}

export interface MixDraft {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  gradient: [string, string];
  covers: string[];
  tracks: NormalizedTrack[];
}

export function buildHomeHash(params: {
  country: SupportedCountry;
  bucket: TimeBucket;
  isWeekend: boolean;
  seedIds: string[];
  artistNames: string[];
  genres: string[];
}): string {
  const s = params.seedIds.slice(0, 4).sort().join(',');
  const a = params.artistNames.slice(0, 3).map((x) => x.toLowerCase()).sort().join(',');
  const g = params.genres.slice(0, 3).map((x) => x.toLowerCase()).sort().join(',');
  return `phome:${params.country}:${params.bucket}:${params.isWeekend ? 'wk' : 'wd'}:${s}:${a}:${g}`;
}

export function isCleanTrackTitle(title: string): boolean {
  return !/\b(lofi|lo-fi|karaoke|instrumental|8d|slowed|reverb|sped\s*up|type\s*beat|remix\s*station|megamix|mix\s*202|adhd|focus\s*music|deep\s*work|coffee\s*shop|cafe\s*music|ambience|ambient\s*music|study\s*music|sleep\s*music|work\s*&?\s*study|soft\s*piano\s*melodies|background\s*music|afternoon\s*coffee|for\s*reading|cozy\s*chill)\b/i.test(
    title
  );
}

/**
 * Filter candidate tracks against global used IDs, skipped IDs, and max-per-artist cap.
 */
export function selectDiverseTracks(
  candidates: NormalizedTrack[],
  limit: number,
  opts: {
    usedIds?: Set<string>;
    skippedIds?: Set<string>;
    maxPerArtist?: number;
    cleanOnly?: boolean;
  } = {}
): NormalizedTrack[] {
  const used = opts.usedIds ?? new Set<string>();
  const skipped = opts.skippedIds ?? new Set<string>();
  const maxPerArtist = opts.maxPerArtist ?? 2;
  const artistCounts = new Map<string, number>();
  const out: NormalizedTrack[] = [];

  for (const t of candidates) {
    if (!t || !t.videoId || !isValidVideoId(t.videoId)) continue;
    if (opts.cleanOnly && !isCleanTrackTitle(t.title)) continue;
    // Exclude long 1-2h ambience compilations/podcasts when curating music rows
    if (opts.cleanOnly && t.duration > 600) continue;
    if (used.has(t.videoId) || skipped.has(t.videoId)) continue;
    const ak = t.artist.trim().toLowerCase();
    const count = artistCounts.get(ak) ?? 0;
    if (ak && count >= maxPerArtist) continue;
    used.add(t.videoId);
    if (ak) artistCounts.set(ak, count + 1);
    out.push(t);
    if (out.length >= limit) break;
  }

  return out;
}

export function pickCoversForMix(tracks: NormalizedTrack[], max = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    const src = t.cover || t.coverHD;
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push(src);
    if (out.length >= max) break;
  }
  return out;
}

export function buildPersonalizedPicks(params: {
  countryName: string;
  onRepeat: NormalizedTrack[];
  quickPicks: NormalizedTrack[];
  countryHits: NormalizedTrack[];
  newReleases: NormalizedAlbum[];
  editorialPlaylists: NormalizedPlaylist[];
  globalTrending: NormalizedTrack[];
}): EditorialPick[] {
  const picks: EditorialPick[] = [];
  const seen = new Set<string>();
  const addUnique = (p: EditorialPick | null) => {
    if (!p) return;
    const k = `${p.kind}:${p.targetId}`.toLowerCase();
    if (!p.targetId || seen.has(k)) return;
    seen.add(k);
    picks.push(p);
  };

  const t0 = params.quickPicks[0] ?? params.globalTrending[0];
  const a0 = params.newReleases[0];
  const r0 = params.onRepeat[0];
  const c0 = params.countryHits[0];
  const p0 = params.editorialPlaylists[0];
  const a1 = params.newReleases[1];
  const t1 = params.quickPicks[1] ?? params.globalTrending[1];
  const p1 = params.editorialPlaylists[1];

  if (r0) {
    addUnique({
      id: `pick-rep-${r0.videoId}`,
      label: 'TU FAVORITA DEL MOMENTO',
      title: r0.title,
      subtitle: r0.artist,
      cover: r0.cover,
      coverHD: r0.coverHD,
      kind: 'track',
      targetId: r0.videoId,
      track: r0,
    });
  }
  if (t0) {
    addUnique({
      id: `pick-q0-${t0.videoId}`,
      label: 'PARA TI AHORA',
      title: t0.title,
      subtitle: t0.artist,
      cover: t0.cover,
      coverHD: t0.coverHD,
      kind: 'track',
      targetId: t0.videoId,
      track: t0,
    });
  }
  if (a0) {
    addUnique({
      id: `pick-a0-${a0.browseId}`,
      label: 'NUEVO LANZAMIENTO',
      title: a0.title,
      subtitle: a0.artist || a0.year || 'Álbum',
      cover: a0.cover,
      coverHD: a0.coverHD,
      kind: 'album',
      targetId: a0.browseId,
    });
  }
  if (c0) {
    addUnique({
      id: `pick-c0-${c0.videoId}`,
      label: `ÉXITO EN ${params.countryName.toUpperCase()}`,
      title: c0.title,
      subtitle: c0.artist,
      cover: c0.cover,
      coverHD: c0.coverHD,
      kind: 'track',
      targetId: c0.videoId,
      track: c0,
    });
  }
  if (p0) {
    addUnique({
      id: `pick-p0-${p0.playlistId}`,
      label: 'PLAYLIST DESTACADA',
      title: p0.title,
      subtitle: p0.author,
      cover: p0.cover,
      coverHD: p0.coverHD,
      kind: 'playlist',
      targetId: p0.playlistId,
    });
  }
  if (a1) {
    addUnique({
      id: `pick-a1-${a1.browseId}`,
      label: 'ÁLBUM RECOMENDADO',
      title: a1.title,
      subtitle: a1.artist || a1.year || 'Álbum',
      cover: a1.cover,
      coverHD: a1.coverHD,
      kind: 'album',
      targetId: a1.browseId,
    });
  }
  if (t1) {
    addUnique({
      id: `pick-q1-${t1.videoId}`,
      label: 'ESENCIAL',
      title: t1.title,
      subtitle: t1.artist,
      cover: t1.cover,
      coverHD: t1.coverHD,
      kind: 'track',
      targetId: t1.videoId,
      track: t1,
    });
  }
  if (p1) {
    addUnique({
      id: `pick-p1-${p1.playlistId}`,
      label: 'SELECCIÓN EDITORIAL',
      title: p1.title,
      subtitle: p1.author,
      cover: p1.cover,
      coverHD: p1.coverHD,
      kind: 'playlist',
      targetId: p1.playlistId,
    });
  }

  return dedupeById(picks).slice(0, 8);
}

function dedupeById(picks: EditorialPick[]): EditorialPick[] {
  const seen = new Set<string>();
  return picks.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

export function cleanAndDedupe(tracks: NormalizedTrack[]): NormalizedTrack[] {
  return dedupeTracks(tracks.filter((t) => isCleanTrackTitle(t.title)));
}
