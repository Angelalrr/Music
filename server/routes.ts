import express, { type Request, type Response } from 'express';
import { TTLCache, TTL } from './cache.ts';
import {
  dedupeTracks,
  formatDuration,
  getText,
  isPlaylistLikeId,
  isValidBrowseId,
  isValidVideoId,
  pickBestThumb,
  upscaleArtwork,
  validateImageProxyUrl,
  type EditorialPick,
  type NormalizedAlbum,
  type NormalizedArtist,
  type NormalizedPlaylist,
  type NormalizedTrack,
} from './helpers.ts';
import {
  extractShelfContents,
  getInnertube,
  getInnertubeError,
  isInnertubeReady,
  isYtMusicThrottled,
  markYtMusicError,
  normalizeAlbum,
  normalizeArtist,
  normalizePlaylist,
  normalizeTrack,
  withTimeout,
} from './innertube.ts';
import { fetchArtworkFallback, searchItunesCatalog } from './itunes.ts';
import {
  getLyricsAggregated,
  getLyricsAlternatives,
  getProvidersHealth,
  testProviderConnectivity,
} from './lyrics/index.ts';
import { PROVIDERS_BY_ID } from './lyrics/providers/index.ts';
import { generatePlaylistDraft, isGeminiConfigured } from './gemini.ts';
import {
  clearMotionArtworkCache,
  fetchMotionArtwork,
  parseProviderOrder,
} from './artwork.ts';
import {
  COUNTRY_META,
  buildHomeHash,
  buildPersonalizedPicks,
  cleanAndDedupe,
  greetingForBucket,
  mixSubtitleForBucket,
  moodQueryForBucket,
  normalizeCountry,
  normalizeTimeBucket,
  pickCoversForMix,
  selectDiverseTracks,
  type MixDraft,
  type SupportedCountry,
} from './personalizedHome.ts';
import { enrichTracksToStudioSongs, normalizeMatchKey } from './trackNormalizer.ts';
import { importSpotifyPlaylist } from './spotifyImport.ts';
import { buildSmartRecommendations } from './smartRecommendations.ts';
import { Readable } from 'node:stream';
import { openStream, resolve as resolveDirectStream } from './streaming.ts';
import {
  fetchDeezerChartArtists,
  fetchDeezerRelatedArtists,
  getCategoriesCatalog,
  resolveArtistAvatarsBatch,
} from './mediaDiscovery.ts';

const apiCache = new TTLCache(500);

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

function sendError(res: Response, status: number, message: string): void {
  res.status(status).json({ ok: false, error: message });
}

async function searchSongs(query: string, limit = 12): Promise<NormalizedTrack[]> {
  if (isYtMusicThrottled()) return [];
  try {
    const yt = await getInnertube();
    const res = await withTimeout(yt.music.search(query, { type: 'song' }), 4000, 'yt-songs');
    const items = extractShelfContents(res);
    const normalized = items
      .map((item) => normalizeTrack(item))
      .filter((t): t is NormalizedTrack => t !== null && Boolean(t.videoId));
    return dedupeTracks(normalized).slice(0, limit);
  } catch (err) {
    markYtMusicError(err);
    return [];
  }
}

async function searchVideos(query: string, limit = 12): Promise<NormalizedTrack[]> {
  if (isYtMusicThrottled()) return [];
  try {
    const yt = await getInnertube();
    const res = await withTimeout(yt.music.search(query, { type: 'video' }), 4000, 'yt-videos');
    const items = extractShelfContents(res);
    const normalized = items
      .map((item) => normalizeTrack(item))
      .filter((t): t is NormalizedTrack => t !== null && Boolean(t.videoId));
    return dedupeTracks(normalized).slice(0, limit);
  } catch (err) {
    markYtMusicError(err);
    return [];
  }
}

async function searchAlbums(query: string, limit = 10): Promise<NormalizedAlbum[]> {
  if (isYtMusicThrottled()) return [];
  try {
    const yt = await getInnertube();
    const res = await withTimeout(yt.music.search(query, { type: 'album' }), 4000, 'yt-albums');
    const items = extractShelfContents(res);
    const seen = new Set<string>();
    const out: NormalizedAlbum[] = [];
    for (const item of items) {
      const a = normalizeAlbum(item);
      if (a && !seen.has(a.browseId)) {
        seen.add(a.browseId);
        out.push(a);
      }
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    markYtMusicError(err);
    return [];
  }
}

async function searchArtists(query: string, limit = 8): Promise<NormalizedArtist[]> {
  if (isYtMusicThrottled()) return [];
  try {
    const yt = await getInnertube();
    const res = await withTimeout(yt.music.search(query, { type: 'artist' }), 4000, 'yt-artists');
    const items = extractShelfContents(res);
    const seen = new Set<string>();
    const out: NormalizedArtist[] = [];
    for (const item of items) {
      const a = normalizeArtist(item);
      if (a && !seen.has(a.browseId)) {
        seen.add(a.browseId);
        out.push(a);
      }
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    markYtMusicError(err);
    return [];
  }
}

async function searchPlaylists(query: string, limit = 10): Promise<NormalizedPlaylist[]> {
  if (isYtMusicThrottled()) return [];
  try {
    const yt = await getInnertube();
    const res = await withTimeout(yt.music.search(query, { type: 'playlist' }), 4000, 'yt-playlists');
    const items = extractShelfContents(res);
    const seen = new Set<string>();
    const out: NormalizedPlaylist[] = [];
    for (const item of items) {
      const p = normalizePlaylist(item);
      if (p && !seen.has(p.playlistId)) {
        seen.add(p.playlistId);
        out.push(p);
      }
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    markYtMusicError(err);
    return [];
  }
}

interface CandidateVideo {
  videoId: string;
  title: string;
  artist: string;
}

function safeDecodeParam(raw: unknown): string {
  const s = String(raw ?? '').trim();
  try {
    return decodeURIComponent(s).trim();
  } catch {
    return s;
  }
}

async function resolveTrackCandidates(
  artist: string,
  title: string,
  limit = 10
): Promise<CandidateVideo[]> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle) return [];

  const cacheKey = `alt:${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;
  const cached = apiCache.get<CandidateVideo[]>(cacheKey);
  if (cached) return cached;

  const qPrimary = `${cleanArtist} ${cleanTitle} official audio`.trim();
  const qSecondary = `${cleanArtist} ${cleanTitle} lyrics`.trim();

  try {
    const yt = await getInnertube();
    const [songRes, vidRes] = await Promise.allSettled([
      yt.music.search(qPrimary, { type: 'song' }),
      yt.music.search(qSecondary, { type: 'video' }),
    ]);

    const combined: Array<CandidateVideo & { score: number }> = [];
    const targetTitleLow = cleanTitle.toLowerCase();
    const targetArtistLow = cleanArtist.toLowerCase();

    const addItems = (resObj: unknown, baseScore: number) => {
      for (const item of extractShelfContents(resObj)) {
        const t = normalizeTrack(item);
        if (!t || !isValidVideoId(t.videoId)) continue;
        let score = baseScore;
        const lowTitle = t.title.toLowerCase();
        const lowArtist = t.artist.toLowerCase();
        if (lowArtist.includes('topic')) score += 6;
        if (lowTitle.includes('official audio')) score += 4;
        else if (lowTitle.includes('audio')) score += 2.5;
        if (lowTitle.includes('lyric')) score += 1.5;
        if (targetTitleLow && lowTitle.includes(targetTitleLow)) score += 2;
        if (targetArtistLow && lowArtist.includes(targetArtistLow.split(/\s+/)[0])) score += 1.5;
        if (
          lowTitle.includes('karaoke') ||
          lowTitle.includes('cover') ||
          lowTitle.includes('live') ||
          lowTitle.includes('8d') ||
          lowTitle.includes('full album') ||
          lowTitle.includes('album completo') ||
          lowTitle.includes('álbum completo') ||
          lowTitle.includes('megamix')
        ) {
          score -= 5;
        }
        if (t.duration && t.duration > 480) {
          score -= 4;
        }
        combined.push({ videoId: t.videoId, title: t.title, artist: t.artist, score });
      }
    };

    if (songRes.status === 'fulfilled') addItems(songRes.value, 6);
    if (vidRes.status === 'fulfilled') addItems(vidRes.value, 2);

    const seen = new Set<string>();
    const ranked = combined
      .sort((a, b) => b.score - a.score)
      .filter((c) => {
        if (!isValidVideoId(c.videoId) || seen.has(c.videoId)) return false;
        seen.add(c.videoId);
        return true;
      })
      .slice(0, limit)
      .map(({ videoId, title: tTitle, artist: tArtist }) => ({ videoId, title: tTitle, artist: tArtist }));

    if (ranked.length > 0) {
      apiCache.set(cacheKey, ranked, TTL.ALT);
    }
    return ranked;
  } catch {
    return [];
  }
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Health
  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      ready: isInnertubeReady(),
      gemini: isGeminiConfigured(),
      error: getInnertubeError(),
    });
  });

  // Lightweight IP country detection (no GPS, cached)
  router.get('/geo', async (req: Request, res: Response) => {
    const headerCountry =
      normalizeCountry(req.headers['cf-ipcountry']) ??
      normalizeCountry(req.headers['x-appengine-country']) ??
      normalizeCountry(req.headers['x-vercel-ip-country']);
    if (headerCountry) {
      res.json({ ok: true, country: headerCountry, source: 'header' });
      return;
    }

    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim();
    const clientIp = fwd || req.socket.remoteAddress || '';
    const isPrivateIp =
      !clientIp ||
      clientIp === '::1' ||
      clientIp.startsWith('127.') ||
      clientIp.startsWith('10.') ||
      clientIp.startsWith('192.168.') ||
      clientIp.startsWith('::ffff:127.') ||
      clientIp.startsWith('::ffff:10.') ||
      clientIp.startsWith('::ffff:192.168.');

    const cacheKey = isPrivateIp ? 'geo:server' : `geo:${clientIp}`;
    const cached = apiCache.get<{ country: SupportedCountry | null; source: string }>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 2200);
      const url = isPrivateIp ? 'https://api.country.is/' : `https://api.country.is/${encodeURIComponent(clientIp)}`;
      const r = await fetch(url, { signal: controller.signal });
      clearTimeout(t);
      if (r.ok) {
        const json = (await r.json()) as { country?: string };
        const detected = normalizeCountry(json.country);
        const payload = { country: detected, source: detected ? 'ip' : 'fallback' };
        apiCache.set(cacheKey, payload, 60 * 60 * 1000);
        res.json({ ok: true, ...payload });
        return;
      }
    } catch {
      // Silent fallback to client timezone detection
    }

    res.json({ ok: true, country: null, source: 'none' });
  });

  // Personalized multi-factor Home Feed (cached 12 min per country + bucket + seeds)
  router.post('/home/personalized', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const country: SupportedCountry = normalizeCountry(body.country) ?? 'PE';
    const countryInfo = COUNTRY_META[country];
    const timeBucket = normalizeTimeBucket(body.timeBucket);
    const isWeekend = Boolean(body.isWeekend);
    const forceRefresh = Boolean(body.forceRefresh);

    const parseTracksInput = (raw: unknown, max: number): NormalizedTrack[] => {
      if (!Array.isArray(raw)) return [];
      const out: NormalizedTrack[] = [];
      for (const item of raw.slice(0, max)) {
        const o = asObj(item);
        const videoId = String(o.videoId ?? '').trim();
        const title = String(o.title ?? '').trim().slice(0, 140);
        const artist = String(o.artist ?? '').trim().slice(0, 120);
        if (!videoId || !title || !artist) continue;
        out.push({
          videoId,
          title,
          artist,
          artistId: typeof o.artistId === 'string' ? o.artistId : undefined,
          artists: Array.isArray(o.artists) ? (o.artists as NormalizedTrack['artists']) : undefined,
          album: typeof o.album === 'string' ? o.album : undefined,
          albumId: typeof o.albumId === 'string' ? o.albumId : undefined,
          duration: typeof o.duration === 'number' && Number.isFinite(o.duration) ? o.duration : 0,
          durationText: typeof o.durationText === 'string' ? o.durationText : '',
          cover: typeof o.cover === 'string' ? o.cover : '',
          coverHD: typeof o.coverHD === 'string' ? o.coverHD : typeof o.cover === 'string' ? o.cover : '',
          isExplicit: Boolean(o.isExplicit),
        });
      }
      return out;
    };

    const topTracks7d = parseTracksInput(body.topTracks7d, 12);
    const topTracksAll = parseTracksInput(body.topTracksAll, 16);
    const onRepeatTracks = parseTracksInput(body.onRepeatTracks, 14);
    const favorites = parseTracksInput(body.favorites, 20);
    const skippedIds = new Set(
      Array.isArray(body.skippedIds)
        ? body.skippedIds.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 40)
        : []
    );
    const topArtists = Array.isArray(body.topArtists)
      ? body.topArtists
          .map((a) => {
            const ao = asObj(a);
            return {
              name: String(ao.name ?? '').trim().slice(0, 100),
              browseId: typeof ao.browseId === 'string' ? ao.browseId : undefined,
            };
          })
          .filter((a) => Boolean(a.name))
          .slice(0, 8)
      : [];
    const preferredGenres = Array.isArray(body.preferredGenres)
      ? body.preferredGenres.map((g) => String(g ?? '').trim().slice(0, 40)).filter(Boolean).slice(0, 3)
      : [];
    const totalCompletedPlays =
      typeof body.totalCompletedPlays === 'number' && Number.isFinite(body.totalCompletedPlays)
        ? body.totalCompletedPlays
        : 0;
    const isColdStart = totalCompletedPlays < 3 && topTracksAll.length < 3 && favorites.length < 3;

    const seeds = [...topTracks7d, ...topTracksAll]
      .filter((t) => isValidVideoId(t.videoId) && !skippedIds.has(t.videoId))
      .filter((t, i, arr) => arr.findIndex((x) => x.videoId === t.videoId) === i)
      .slice(0, 3);

    const cacheKey = buildHomeHash({
      country,
      bucket: timeBucket,
      isWeekend,
      seedIds: seeds.map((s) => s.videoId),
      artistNames: topArtists.map((a) => a.name),
      genres: preferredGenres,
    });

    if (!forceRefresh) {
      const cached = apiCache.get<Record<string, unknown>>(cacheKey);
      if (cached) {
        res.json({ ok: true, ...cached });
        return;
      }
    }

    try {
      const yt = await getInnertube();

      // Rotate featured "Porque escuchaste a ..." artist daily
      const dayIdx = Math.floor(Date.now() / 86_400_000);
      const featuredArtist =
        topArtists.length > 0 ? topArtists[dayIdx % Math.min(topArtists.length, 3)] : null;

      const moodQuery = moodQueryForBucket(timeBucket, isWeekend, preferredGenres);
      const discoverySeedQuery =
        featuredArtist?.name
          ? `${featuredArtist.name} similar songs`
          : preferredGenres.length > 0
            ? `${preferredGenres.join(' ')} top hits`
            : 'trending pop latin hits';
      const albumSeedQuery =
        featuredArtist?.name
          ? `${featuredArtist.name} ${countryInfo.releaseQuery}`
          : preferredGenres.length > 0
            ? `${preferredGenres[0]} new album`
            : countryInfo.releaseQuery;

      const fetchChartsTracks = async (): Promise<NormalizedTrack[]> => {
        if (!isYtMusicThrottled()) {
          try {
            const chartFn = (yt.music as unknown as { getCharts?: (c: string) => Promise<unknown> }).getCharts;
            if (typeof chartFn === 'function') {
              const chartRaw = await withTimeout(chartFn.call(yt.music, country), 4000, 'yt-charts');
              const obj = asObj(chartRaw);
              const sections = Array.isArray(obj.sections) ? obj.sections : [];
              const found: NormalizedTrack[] = [];
              for (const sec of sections) {
                for (const item of extractShelfContents(sec)) {
                  const nt = normalizeTrack(item);
                  if (nt && isValidVideoId(nt.videoId)) found.push(nt);
                }
                if (found.length >= 16) break;
              }
              if (found.length >= 6) return dedupeTracks(found).slice(0, 16);
            }
          } catch (err) {
            markYtMusicError(err);
            // Fall through to regional search
          }
        }
        return searchSongs(countryInfo.regionalQuery, 16);
      };

      const fetchUpNextTracks = async (vid: string): Promise<NormalizedTrack[]> => {
        if (isYtMusicThrottled()) return [];
        try {
          const raw = await withTimeout(yt.music.getUpNext(vid, true), 4000, 'yt-upnext');
          const obj = asObj(raw);
          const rawContents = Array.isArray(obj.contents) ? obj.contents : [];
          return dedupeTracks(
            rawContents
              .map((c) => normalizeTrack(c))
              .filter((t): t is NormalizedTrack => t !== null && isValidVideoId(t.videoId) && t.videoId !== vid)
          ).slice(0, 12);
        } catch (err) {
          markYtMusicError(err);
          return [];
        }
      };

      const fetchArtistDiscovery = async (
        artistEntry: { name: string; browseId?: string } | null
      ): Promise<{ relatedArtists: NormalizedArtist[]; discographyAlbums: NormalizedAlbum[]; seedCover: string }> => {
        if (!artistEntry || isYtMusicThrottled()) {
          return { relatedArtists: [], discographyAlbums: [], seedCover: '' };
        }
        try {
          let targetId = artistEntry.browseId && artistEntry.browseId.startsWith('UC') ? artistEntry.browseId : '';
          let seedCover = '';
          if (!targetId) {
            const matched = await searchArtists(artistEntry.name, 2);
            if (matched[0]?.browseId) {
              targetId = matched[0].browseId;
              seedCover = matched[0].cover;
            }
          }
          if (!targetId || !isValidBrowseId(targetId)) {
            return { relatedArtists: [], discographyAlbums: [], seedCover };
          }
          const raw = await withTimeout(yt.music.getArtist(targetId), 4000, 'yt-artist-disc');
          const obj = asObj(raw);
          const header = asObj(obj.header);
          if (!seedCover) seedCover = pickBestThumb(header.thumbnail ?? header.thumbnails, 544);
          const sections = Array.isArray(obj.sections) ? obj.sections : [];
          const relatedArtists: NormalizedArtist[] = [];
          const discographyAlbums: NormalizedAlbum[] = [];

          for (const sec of sections) {
            const s = asObj(sec);
            const secTitle = getText(s.title ?? asObj(s.header).title).toLowerCase();
            const contents = Array.isArray(s.contents) ? s.contents : [];
            if (
              secTitle.includes('fans might') ||
              secTitle.includes('related') ||
              secTitle.includes('similar') ||
              secTitle.includes('relacionado') ||
              secTitle.includes('también les gusta')
            ) {
              for (const item of contents) {
                const ar = normalizeArtist(item);
                if (ar) relatedArtists.push(ar);
              }
            } else if (
              secTitle.includes('album') ||
              secTitle.includes('álbum') ||
              secTitle.includes('single') ||
              secTitle.includes('sencillo') ||
              secTitle.includes('ep')
            ) {
              for (const item of contents) {
                const alb = normalizeAlbum(item);
                if (alb && alb.browseId.startsWith('MPRE')) {
                  discographyAlbums.push(alb);
                }
              }
            }
          }
          return {
            relatedArtists: relatedArtists.slice(0, 10),
            discographyAlbums: discographyAlbums.slice(0, 10),
            seedCover,
          };
        } catch {
          return { relatedArtists: [], discographyAlbums: [], seedCover: '' };
        }
      };

      const artistSeedQuery =
        preferredGenres.length > 0
          ? `${preferredGenres[0]} popular artists`
          : `${countryInfo.name} music popular artists`;

      const [
        chartsRes,
        trendingRes,
        albumsRes,
        playlistsRes,
        moodRes,
        artistRes,
        artistDiscoveryRes,
        genreArtistsRes,
        genreAlbumsRes,
        ...seedWatchResults
      ] = await Promise.allSettled([
        fetchChartsTracks(),
        searchSongs('global top hits The Weeknd Billie Eilish Bad Bunny Sabrina Carpenter', 16),
        searchAlbums(albumSeedQuery, 12),
        searchPlaylists(`${countryInfo.name} hits ${preferredGenres[0] ?? 'pop'}`.trim(), 12),
        searchSongs(moodQuery, 16),
        featuredArtist ? searchSongs(`${featuredArtist.name} songs`, 14) : Promise.resolve([]),
        fetchArtistDiscovery(featuredArtist),
        searchArtists(artistSeedQuery, 10),
        preferredGenres.length > 0 ? searchAlbums(`${preferredGenres[0]} album`, 10) : Promise.resolve([]),
        ...seeds.slice(0, 2).map((s) => fetchUpNextTracks(s.videoId)),
      ]);

      let countryHitsRaw = chartsRes.status === 'fulfilled' ? chartsRes.value : [];
      let globalTrendingRaw = trendingRes.status === 'fulfilled' ? trendingRes.value : [];
      let newReleases = albumsRes.status === 'fulfilled' ? albumsRes.value : [];
      const editorialPlaylists = playlistsRes.status === 'fulfilled' ? playlistsRes.value : [];
      const moodTracksRaw = moodRes.status === 'fulfilled' ? moodRes.value : [];
      const artistTracksRaw =
        artistRes.status === 'fulfilled' && Array.isArray(artistRes.value) ? artistRes.value : [];
      const artistDiscovery =
        artistDiscoveryRes.status === 'fulfilled'
          ? artistDiscoveryRes.value
          : { relatedArtists: [], discographyAlbums: [], seedCover: '' };
      const genreArtists =
        genreArtistsRes.status === 'fulfilled' && Array.isArray(genreArtistsRes.value)
          ? genreArtistsRes.value
          : [];
      const genreAlbums =
        genreAlbumsRes.status === 'fulfilled' && Array.isArray(genreAlbumsRes.value)
          ? genreAlbumsRes.value
          : [];

      const watchPool: NormalizedTrack[] = [];
      for (const r of seedWatchResults) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          watchPool.push(...r.value);
        }
      }

      // Discovery fallback if empty (ensure rich diverse tracks & albums even when YT Music returns 403)
      if (countryHitsRaw.length === 0 && globalTrendingRaw.length === 0) {
        const q1 = featuredArtist?.name
          ? featuredArtist.name
          : preferredGenres.length > 0
            ? preferredGenres[0]
            : 'Bad Bunny';
        const [fb1Res, fb2Res, fb3Res] = await Promise.allSettled([
          searchItunesCatalog(q1, 16),
          searchItunesCatalog('The Weeknd Dua Lipa Sabrina Carpenter', 16),
          searchItunesCatalog('Karol G Feid SZA Rauw Alejandro', 16),
        ]);
        const mergedTracks: NormalizedTrack[] = [];
        const mergedAlbums: NormalizedAlbum[] = [];
        const seenAlb = new Set<string>();
        for (const r of [fb1Res, fb2Res, fb3Res]) {
          if (r.status !== 'fulfilled') continue;
          mergedTracks.push(...r.value.tracks);
          for (const alb of r.value.albums) {
            const k = alb.browseId || `${alb.artist}|${alb.title}`;
            if (!seenAlb.has(k)) {
              seenAlb.add(k);
              mergedAlbums.push(alb);
            }
          }
        }
        countryHitsRaw = dedupeTracks(mergedTracks).slice(0, 20);
        globalTrendingRaw = countryHitsRaw.slice(4).concat(countryHitsRaw.slice(0, 4));
        if (newReleases.length === 0) newReleases = mergedAlbums.slice(0, 20);
      }

      const usedIds = new Set<string>();

      // En bucle (if user has repeat plays)
      const onRepeat = onRepeatTracks
        .filter((t) => !skippedIds.has(t.videoId))
        .slice(0, 12);

      // Quick picks (4x3 matrix = 12): ~70% familiar / ~30% fresh from getUpNext or mood
      const familiarPool = cleanAndDedupe([...topTracks7d, ...topTracksAll, ...favorites]).filter(
        (t) => !skippedIds.has(t.videoId)
      );
      const discoveryPool = cleanAndDedupe([...watchPool, ...moodTracksRaw, ...artistTracksRaw]).filter(
        (t) => !skippedIds.has(t.videoId)
      );

      let quickPicks: NormalizedTrack[] = [];
      if (!isColdStart && familiarPool.length > 0) {
        const famSelected = selectDiverseTracks(familiarPool, 8, { usedIds, skippedIds, maxPerArtist: 2 });
        const discSelected = selectDiverseTracks(discoveryPool, 12 - famSelected.length, {
          usedIds,
          skippedIds,
          maxPerArtist: 2,
          cleanOnly: true,
        });
        quickPicks = [...famSelected, ...discSelected];
      }
      if (quickPicks.length < 12) {
        const filler = selectDiverseTracks(
          [...discoveryPool, ...countryHitsRaw, ...globalTrendingRaw],
          12 - quickPicks.length,
          { usedIds, skippedIds, maxPerArtist: 2, cleanOnly: true }
        );
        quickPicks = [...quickPicks, ...filler];
      }

      // Country Hits (separate local used set so tracks are clean and never repeat inside section)
      const countryHits = selectDiverseTracks(countryHitsRaw, 12, {
        usedIds: new Set(usedIds),
        skippedIds,
        maxPerArtist: 2,
        cleanOnly: true,
      });
      if (countryHits.length < 8) {
        const extra = selectDiverseTracks(countryHitsRaw, 12, { skippedIds, maxPerArtist: 3 });
        for (const t of extra) {
          if (!countryHits.some((x) => x.videoId === t.videoId)) countryHits.push(t);
          if (countryHits.length >= 12) break;
        }
      }

      // Global Trending (avoid duplicates with countryHits & quickPicks)
      const globalUsed = new Set<string>([...usedIds, ...countryHits.map((t) => t.videoId)]);
      const globalTrending = selectDiverseTracks(globalTrendingRaw, 12, {
        usedIds: globalUsed,
        skippedIds,
        maxPerArtist: 2,
        cleanOnly: true,
      });

      // Because you listened to {Artist}
      const becauseOfArtist =
        featuredArtist && artistTracksRaw.length > 0
          ? {
              artistName: featuredArtist.name,
              artistId: featuredArtist.browseId,
              tracks: selectDiverseTracks(artistTracksRaw, 10, { skippedIds, maxPerArtist: 10 }),
            }
          : null;

      // Made for you Mixes (playable collections with origin 'mix' -> NO getUpNext expansion!)
      const mixes: MixDraft[] = [];
      if (onRepeat.length >= 3) {
        mixes.push({
          id: 'mix-on-repeat',
          title: 'Mix en bucle',
          subtitle: 'Las que no paras de repetir',
          description: 'Selección personal con las canciones que más has escuchado recientemente.',
          gradient: ['#fa243c', '#ff7b54'],
          covers: pickCoversForMix(onRepeat),
          tracks: onRepeat.slice(0, 20),
        });
      }

      const discMixTracks = selectDiverseTracks([...watchPool, ...artistTracksRaw, ...moodTracksRaw], 18, {
        skippedIds,
        maxPerArtist: 2,
        cleanOnly: true,
      });
      if (discMixTracks.length >= 4) {
        mixes.push({
          id: 'mix-discovery',
          title: 'Descubrimiento para ti',
          subtitle: featuredArtist ? `Basado en ${featuredArtist.name} y más` : 'Nuevas pistas según tu gusto',
          description: 'Canciones frescas elegidas a partir de tu historial y búsquedas recientes.',
          gradient: ['#0ea5e9', '#6366f1'],
          covers: pickCoversForMix(discMixTracks),
          tracks: discMixTracks,
        });
      }

      const bucketMeta = mixSubtitleForBucket(timeBucket, isWeekend);
      const moodMixTracks = selectDiverseTracks([...moodTracksRaw, ...globalTrending], 18, {
        skippedIds,
        maxPerArtist: 2,
        cleanOnly: true,
      });
      if (moodMixTracks.length >= 4) {
        mixes.push({
          id: `mix-${isWeekend ? 'weekend' : timeBucket}`,
          title: bucketMeta.title,
          subtitle: bucketMeta.subtitle,
          description: bucketMeta.subtitle,
          gradient: bucketMeta.gradient,
          covers: pickCoversForMix(moodMixTracks),
          tracks: moodMixTracks,
        });
      }

      if (favorites.length >= 5) {
        const favTracks = favorites.filter((t) => !skippedIds.has(t.videoId)).slice(0, 25);
        mixes.push({
          id: 'mix-favorites',
          title: 'Mix de tus favoritas',
          subtitle: 'Tus canciones marcadas con Me gusta',
          description: 'Reúne las canciones que guardaste en Canciones que te gustan.',
          gradient: ['#ec4899', '#8b5cf6'],
          covers: pickCoversForMix(favTracks),
          tracks: favTracks,
        });
      }

      // Enrich pools to official studio songs (clean titles, real albums, square covers)
      const [
        enrichedQuick,
        enrichedCountry,
        enrichedGlobal,
        enrichedBecause,
      ] = await Promise.allSettled([
        enrichTracksToStudioSongs(quickPicks, { maxItems: 12, concurrency: 6 }),
        enrichTracksToStudioSongs(countryHits, { maxItems: 12, concurrency: 6 }),
        enrichTracksToStudioSongs(globalTrending, { maxItems: 12, concurrency: 6 }),
        becauseOfArtist
          ? enrichTracksToStudioSongs(becauseOfArtist.tracks, { maxItems: 10, concurrency: 5 })
          : Promise.resolve([]),
      ]);

      const finalQuickPicks =
        enrichedQuick.status === 'fulfilled' && enrichedQuick.value.length > 0
          ? enrichedQuick.value
          : quickPicks;
      const finalCountryHits =
        enrichedCountry.status === 'fulfilled' && enrichedCountry.value.length > 0
          ? enrichedCountry.value
          : countryHits;
      const finalGlobalTrending =
        enrichedGlobal.status === 'fulfilled' && enrichedGlobal.value.length > 0
          ? enrichedGlobal.value
          : globalTrending;
      const finalBecauseOfArtist = becauseOfArtist
        ? {
            ...becauseOfArtist,
            tracks:
              enrichedBecause.status === 'fulfilled' && enrichedBecause.value.length > 0
                ? enrichedBecause.value
                : becauseOfArtist.tracks,
          }
        : null;

      // Build recommendedArtists (user top + related + favorites + genre + hits) with REAL portrait avatars
      const artistCandidates: Array<{ name: string; browseId?: string; cover?: string; subscribers?: string }> = [];
      const seenArtistKey = new Set<string>();
      const pushArtistCandidate = (a: { name?: string; browseId?: string; cover?: string; subscribers?: string }) => {
        const cleanName = (a.name ?? '').split(',')[0].trim();
        const key = normalizeMatchKey(cleanName);
        if (!key || key === 'artista desconocido' || seenArtistKey.has(key)) return;
        seenArtistKey.add(key);
        artistCandidates.push({
          name: cleanName,
          browseId: a.browseId,
          cover: a.cover,
          subscribers: a.subscribers,
        });
      };

      for (const a of topArtists) pushArtistCandidate({ name: a.name, browseId: a.browseId });
      for (const a of artistDiscovery.relatedArtists) pushArtistCandidate(a);
      for (const t of [...favorites, ...topTracksAll]) {
        if (t.artists && t.artists[0]) {
          pushArtistCandidate({ name: t.artists[0].name, browseId: t.artists[0].browseId });
        } else {
          pushArtistCandidate({ name: t.artist, browseId: t.artistId });
        }
      }
      for (const a of genreArtists) pushArtistCandidate(a);
      for (const t of [...finalCountryHits, ...finalGlobalTrending]) {
        pushArtistCandidate({ name: t.artist, browseId: t.artistId });
      }

      // Enrich with Deezer related & chart artists whenever YT Music returns too few artists
      if (artistCandidates.length < 10) {
        const [relRes, chartRes] = await Promise.allSettled([
          featuredArtist?.name
            ? fetchDeezerRelatedArtists(featuredArtist.name, 10)
            : Promise.resolve([]),
          fetchDeezerChartArtists(12),
        ]);
        if (relRes.status === 'fulfilled') {
          for (const a of relRes.value) {
            pushArtistCandidate({ name: a.name, cover: a.avatarUrl });
          }
        }
        if (chartRes.status === 'fulfilled') {
          for (const a of chartRes.value) {
            pushArtistCandidate({ name: a.name, cover: a.avatarUrl });
          }
        }
      }

      const topArtistCandidates = artistCandidates.slice(0, 12);
      const avatarMap = await resolveArtistAvatarsBatch(
        topArtistCandidates.map((a) => ({ name: a.name, browseId: a.browseId }))
      );

      const recommendedArtists: NormalizedArtist[] = topArtistCandidates
        .map((a) => {
          const key = normalizeMatchKey(a.name);
          const resolved = (a.browseId && avatarMap[a.browseId]) || avatarMap[key];
          const finalId = resolved?.browseId || a.browseId || '';
          const finalAvatar = resolved?.avatarUrl || a.cover || '';
          return {
            browseId: finalId,
            name: a.name,
            subscribers: a.subscribers || 'Artista',
            cover: finalAvatar,
            coverHD: finalAvatar,
          };
        })
        .filter((a) => Boolean(a.browseId || a.name))
        .slice(0, 12);

      // Build recommendedAlbums (prefer genuine MPREb_... albums, no Invalid album id)
      const albumMap = new Map<string, NormalizedAlbum>();
      const pushAlbum = (alb: NormalizedAlbum) => {
        if (!alb || !alb.title) return;
        const k = alb.browseId && alb.browseId.startsWith('MPRE')
          ? alb.browseId
          : `${normalizeMatchKey(alb.artist)}|${normalizeMatchKey(alb.title)}`;
        if (albumMap.has(k)) return;
        albumMap.set(k, alb);
      };
      for (const alb of artistDiscovery.discographyAlbums) pushAlbum(alb);
      for (const alb of genreAlbums) {
        if (alb.browseId.startsWith('MPRE')) pushAlbum(alb);
      }
      for (const alb of newReleases) {
        if (alb.browseId.startsWith('MPRE')) pushAlbum(alb);
      }
      for (const alb of [...genreAlbums, ...newReleases]) pushAlbum(alb);
      const recommendedAlbums = [...albumMap.values()].slice(0, 12);

      const picks = buildPersonalizedPicks({
        countryName: countryInfo.name,
        onRepeat,
        quickPicks: finalQuickPicks,
        countryHits: finalCountryHits,
        newReleases: recommendedAlbums.length > 0 ? recommendedAlbums : newReleases,
        editorialPlaylists,
        globalTrending: finalGlobalTrending,
      });

      const payload = {
        greeting: greetingForBucket(timeBucket),
        country,
        countryName: countryInfo.name,
        timeBucket,
        isColdStart,
        generatedAt: Date.now(),
        picks,
        onRepeat,
        quickPicks: finalQuickPicks,
        recommendedArtists,
        recommendedAlbums,
        mixes,
        becauseOfArtist: finalBecauseOfArtist,
        countryHits: finalCountryHits,
        newReleases: newReleases.slice(0, 12),
        globalTrending: finalGlobalTrending,
        editorialPlaylists: editorialPlaylists.slice(0, 12),
      };

      if (finalQuickPicks.length > 0 || finalCountryHits.length > 0 || finalGlobalTrending.length > 0) {
        apiCache.set(cacheKey, payload, 12 * 60 * 1000);
      }

      res.json({ ok: true, ...payload });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error generando inicio personalizado.');
    }
  });

  // Home feed (parallel Promise.allSettled)
  router.get('/home', async (_req: Request, res: Response) => {
    const cacheKey = 'home:PE';
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      const [regionalRes, trendingRes, albumsRes, playlistsRes] = await Promise.allSettled([
        searchSongs('Bad Bunny Karol G Feid Rauw Alejandro exitos', 16),
        searchSongs('The Weeknd Sabrina Carpenter Billie Eilish Bruno Mars top hits', 16),
        searchAlbums('DeBÍ TiRAR MáS FOToS Bad Bunny Karol G Feid Mora album', 12),
        searchPlaylists('Latin Hits Today Pop Hits Peru', 12),
      ]);

      let regionalHits = regionalRes.status === 'fulfilled' ? regionalRes.value : [];
      let trending = trendingRes.status === 'fulfilled' ? trendingRes.value : [];
      let newAlbums = albumsRes.status === 'fulfilled' ? albumsRes.value : [];
      const playlists = playlistsRes.status === 'fulfilled' ? playlistsRes.value : [];

      // Fallback to iTunes if YouTube Music returned empty
      if (regionalHits.length === 0 && trending.length === 0) {
        const fb = await searchItunesCatalog('Bad Bunny Karol G Feid Dua Lipa', 16);
        regionalHits = fb.tracks;
        trending = fb.tracks.slice(4).concat(fb.tracks.slice(0, 4));
        if (newAlbums.length === 0) newAlbums = fb.albums.slice(0, 12);
      }

      const isCleanEditorial = (title: string) =>
        !/\b(lofi|lo-fi|karaoke|instrumental|8d|slowed|reverb|sped\s*up|type\s*beat|remix\s*station|mix\s*202)\b/i.test(
          title
        );

      const cleanTrending = trending.filter((t) => isCleanEditorial(t.title));
      const cleanRegional = regionalHits.filter((t) => isCleanEditorial(t.title));
      const cleanAlbums = newAlbums.filter((a) => isCleanEditorial(a.title));
      const cleanPlaylists = playlists.filter((p) => isCleanEditorial(p.title));

      // Curate 8 unique editorial picks mixing trending tracks, featured albums & playlists
      const picks: EditorialPick[] = [];
      const usedPickKeys = new Set<string>();
      const pickUnique = <T,>(
        arr: T[],
        keyOf: (item: T) => string
      ): T | undefined => {
        for (const item of arr) {
          const k = keyOf(item);
          if (!k || usedPickKeys.has(k)) continue;
          usedPickKeys.add(k);
          return item;
        }
        return undefined;
      };
      const trackKey = (t: (typeof trending)[number]) =>
        (t.videoId || `${t.artist}|${t.title}`).toLowerCase();
      const albumKey = (a: (typeof newAlbums)[number]) =>
        (a.browseId || `${a.artist}|${a.title}`).toLowerCase();
      const playlistKey = (p: (typeof playlists)[number]) =>
        (p.playlistId || `${p.author}|${p.title}`).toLowerCase();

      const t0 = pickUnique(cleanTrending, trackKey) ?? pickUnique(trending, trackKey);
      const t1 = pickUnique(cleanTrending, trackKey) ?? pickUnique(trending, trackKey);
      const r0 = pickUnique(cleanRegional, trackKey) ?? pickUnique(regionalHits, trackKey);
      const a0 = pickUnique(cleanAlbums, albumKey) ?? pickUnique(newAlbums, albumKey);
      const a1 = pickUnique(cleanAlbums, albumKey) ?? pickUnique(newAlbums, albumKey);
      const a2 = pickUnique(cleanAlbums, albumKey) ?? pickUnique(newAlbums, albumKey);
      const p0 = pickUnique(cleanPlaylists, playlistKey) ?? pickUnique(playlists, playlistKey);
      const p1 = pickUnique(cleanPlaylists, playlistKey) ?? pickUnique(playlists, playlistKey);

      if (t0) {
        picks.push({
          id: `pick-t0-${t0.videoId || 't0'}`,
          label: 'TENDENCIA AHORA',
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
        picks.push({
          id: `pick-a0-${a0.browseId}`,
          label: 'ÁLBUM DESTACADO',
          title: a0.title,
          subtitle: a0.artist || a0.year || 'Álbum',
          cover: a0.cover,
          coverHD: a0.coverHD,
          kind: 'album',
          targetId: a0.browseId,
        });
      }
      if (p0) {
        picks.push({
          id: `pick-p0-${p0.playlistId}`,
          label: 'PLAYLIST PARA TI',
          title: p0.title,
          subtitle: p0.author,
          cover: p0.cover,
          coverHD: p0.coverHD,
          kind: 'playlist',
          targetId: p0.playlistId,
        });
      }
      if (r0) {
        picks.push({
          id: `pick-r0-${r0.videoId}`,
          label: 'ÉXITO EN PERÚ',
          title: r0.title,
          subtitle: r0.artist,
          cover: r0.cover,
          coverHD: r0.coverHD,
          kind: 'track',
          targetId: r0.videoId,
          track: r0,
        });
      }
      if (a1) {
        picks.push({
          id: `pick-a1-${a1.browseId}`,
          label: 'NUEVO LANZAMIENTO',
          title: a1.title,
          subtitle: a1.artist || a1.year || 'Álbum',
          cover: a1.cover,
          coverHD: a1.coverHD,
          kind: 'album',
          targetId: a1.browseId,
        });
      }
      if (p1) {
        picks.push({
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
      if (t1) {
        picks.push({
          id: `pick-t1-${t1.videoId}`,
          label: 'ESENCIAL DEL MOMENTO',
          title: t1.title,
          subtitle: t1.artist,
          cover: t1.cover,
          coverHD: t1.coverHD,
          kind: 'track',
          targetId: t1.videoId,
          track: t1,
        });
      }
      if (a2) {
        picks.push({
          id: `pick-a2-${a2.browseId}`,
          label: 'IMPRESCINDIBLE',
          title: a2.title,
          subtitle: a2.artist || 'Álbum',
          cover: a2.cover,
          coverHD: a2.coverHD,
          kind: 'album',
          targetId: a2.browseId,
        });
      }

      const dedupeBy = <T,>(arr: T[], keyOf: (item: T) => string): T[] => {
        const seen = new Set<string>();
        return arr.filter((item) => {
          const k = keyOf(item);
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      };

      const payload = {
        picks: picks.slice(0, 8),
        regionalHits: dedupeBy(regionalHits, trackKey).slice(0, 16),
        trending: dedupeBy(trending, trackKey).slice(0, 16),
        newAlbums: dedupeBy(newAlbums, albumKey).slice(0, 12),
        playlists: dedupeBy(playlists, playlistKey).slice(0, 12),
      };

      if (payload.regionalHits.length > 0 || payload.trending.length > 0) {
        apiCache.set(cacheKey, payload, TTL.HOME);
      }

      res.json({ ok: true, ...payload });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error cargando el inicio.');
    }
  });

  // Search Suggestions
  router.get('/suggest', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim().slice(0, 120);
    if (!q) {
      res.json({ ok: true, suggestions: [] });
      return;
    }

    const cacheKey = `suggest:${q.toLowerCase()}`;
    const cached = apiCache.get<string[]>(cacheKey);
    if (cached) {
      res.json({ ok: true, suggestions: cached });
      return;
    }

    try {
      const yt = await getInnertube();
      const raw = await yt.music.getSearchSuggestions(q);
      const suggestions: string[] = [];
      const arr = Array.isArray(raw) ? raw : [];
      for (const section of arr) {
        const s = asObj(section);
        const contents = Array.isArray(s.contents) ? s.contents : [section];
        for (const item of contents) {
          const it = asObj(item);
          const text = getText(it.suggestion ?? it.title ?? item);
          if (text && !suggestions.includes(text)) {
            suggestions.push(text);
          }
          if (suggestions.length >= 7) break;
        }
        if (suggestions.length >= 7) break;
      }
      apiCache.set(cacheKey, suggestions, TTL.SUGGEST);
      res.json({ ok: true, suggestions });
    } catch {
      res.json({ ok: true, suggestions: [] });
    }
  });

  // Search
  router.get('/search', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim().slice(0, 120);
    const filter = String(req.query.filter ?? 'all').toLowerCase();
    const allowedFilters = new Set(['all', 'songs', 'videos', 'albums', 'artists', 'playlists']);
    const safeFilter = allowedFilters.has(filter) ? filter : 'all';

    if (!q) {
      res.json({
        ok: true,
        query: '',
        filter: safeFilter,
        topResult: null,
        songs: [],
        videos: [],
        albums: [],
        artists: [],
        playlists: [],
      });
      return;
    }

    const cacheKey = `search:${safeFilter}:${q.toLowerCase()}`;
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      let songs: NormalizedTrack[] = [];
      let videos: NormalizedTrack[] = [];
      let albums: NormalizedAlbum[] = [];
      let artists: NormalizedArtist[] = [];
      let playlists: NormalizedPlaylist[] = [];

      if (safeFilter === 'all') {
        const [songsR, albumsR, artistsR, playlistsR] = await Promise.allSettled([
          searchSongs(q, 12),
          searchAlbums(q, 10),
          searchArtists(q, 8),
          searchPlaylists(q, 10),
        ]);
        songs = songsR.status === 'fulfilled' ? songsR.value : [];
        albums = albumsR.status === 'fulfilled' ? albumsR.value : [];
        artists = artistsR.status === 'fulfilled' ? artistsR.value : [];
        playlists = playlistsR.status === 'fulfilled' ? playlistsR.value : [];
      } else if (safeFilter === 'songs') {
        songs = await searchSongs(q, 24);
      } else if (safeFilter === 'videos') {
        videos = await searchVideos(q, 20);
      } else if (safeFilter === 'albums') {
        albums = await searchAlbums(q, 20);
      } else if (safeFilter === 'artists') {
        artists = await searchArtists(q, 18);
      } else if (safeFilter === 'playlists') {
        playlists = await searchPlaylists(q, 18);
      }

      // Automatic iTunes catalog fallback if YouTube Music rate-limited
      if (
        (safeFilter === 'all' || safeFilter === 'songs' || safeFilter === 'albums') &&
        songs.length === 0 &&
        albums.length === 0
      ) {
        const fb = await searchItunesCatalog(q, safeFilter === 'all' ? 12 : 20);
        if (safeFilter === 'all' || safeFilter === 'songs') songs = fb.tracks;
        if (safeFilter === 'all' || safeFilter === 'albums') albums = fb.albums;
      }

      // Compute smart topResult
      let topResult: { kind: 'artist'; item: NormalizedArtist } | { kind: 'song'; item: NormalizedTrack } | null = null;
      if (safeFilter === 'all') {
        const normQ = q.toLowerCase().trim();
        const exactArtist = artists.find((a) => a.name.toLowerCase().trim() === normQ);
        if (exactArtist) {
          topResult = { kind: 'artist', item: exactArtist };
        } else if (songs[0]) {
          topResult = { kind: 'song', item: songs[0] };
        } else if (artists[0]) {
          topResult = { kind: 'artist', item: artists[0] };
        }
      }

      const payload = {
        query: q,
        filter: safeFilter,
        topResult,
        songs,
        videos,
        albums,
        artists,
        playlists,
      };
      apiCache.set(cacheKey, payload, TTL.SEARCH);
      res.json({ ok: true, ...payload });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error en la búsqueda.');
    }
  });

  // Album detail (resilient against OLAK5/PL/VL/RDCLAK/itunes_* IDs & fallback search)
  router.get('/album/:id', async (req: Request, res: Response) => {
    const id = safeDecodeParam(req.params.id);
    const metaTitle = String(req.query.title ?? '').trim().slice(0, 140);
    const metaArtist = String(req.query.artist ?? '').trim().slice(0, 120);
    const metaType = String(req.query.type ?? '').trim().slice(0, 40);

    const cacheKey = `album:${id}:${metaArtist.toLowerCase()}:${metaTitle.toLowerCase()}`;
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    const buildAlbumPayload = (params: {
      browseId: string;
      title: string;
      artist: string;
      artistId?: string;
      year?: string;
      type?: string;
      cover: string;
      coverHD: string;
      description?: string;
      meta?: string;
      tracks: NormalizedTrack[];
    }) => {
      const cleanTracks = dedupeTracks(params.tracks);
      const totalDuration = cleanTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      const fallbackCover = params.cover || cleanTracks[0]?.cover || '';
      const fallbackCoverHD = params.coverHD || cleanTracks[0]?.coverHD || fallbackCover;
      return {
        album: {
          browseId: params.browseId,
          title: params.title || 'Álbum',
          artist: params.artist || cleanTracks[0]?.artist || 'Artista',
          artistId: params.artistId || cleanTracks[0]?.artistId,
          year: params.year,
          type: params.type || 'Álbum',
          cover: fallbackCover,
          coverHD: fallbackCoverHD,
          description: params.description || '',
          meta: params.meta || '',
          trackCount: cleanTracks.length,
          totalDuration,
          totalDurationText: formatDuration(totalDuration),
          tracks: cleanTracks,
        },
      };
    };

    const parseRawAlbumObject = (targetId: string, raw: unknown) => {
      const obj = asObj(raw);
      const header = asObj(obj.header);
      const title = getText(header.title) || metaTitle || 'Álbum';
      const cover = pickBestThumb(header.thumbnail ?? header.thumbnails, 544);
      const coverHD = pickBestThumb(header.thumbnail ?? header.thumbnails, 1200) || cover;
      const subtitle = getText(header.subtitle);
      const secondSubtitle = getText(header.second_subtitle);
      const description = getText(header.description);
      const yearMatch = subtitle.match(/\b(19|20)\d{2}\b/);
      const year = yearMatch ? yearMatch[0] : undefined;

      const strapline = asObj(header.strapline_text_one);
      let artist = getText(strapline) || metaArtist;
      let artistId: string | undefined;
      if (Array.isArray(strapline.runs)) {
        const firstRun = asObj(strapline.runs[0]);
        const ep = asObj(firstRun.endpoint);
        const pl = asObj(ep.payload);
        if (typeof pl.browseId === 'string') artistId = pl.browseId;
      }

      const rawContents = Array.isArray(obj.contents) ? obj.contents : [];
      const tracks = rawContents
        .map((c) => {
          const t = normalizeTrack(c, coverHD || cover, { name: title, id: targetId });
          if (t && artist && t.artist === 'Artista desconocido') {
            return { ...t, artist, ...(artistId ? { artistId } : {}) };
          }
          if (t && !artistId && t.artistId) {
            artistId = t.artistId;
          }
          return t;
        })
        .filter((t): t is NormalizedTrack => t !== null);

      return buildAlbumPayload({
        browseId: targetId,
        title,
        artist: artist || tracks[0]?.artist || 'Artista',
        artistId: artistId ?? tracks[0]?.artistId,
        year,
        type: subtitle.includes('EP') ? 'EP' : subtitle.includes('Single') ? 'Sencillo' : metaType || 'Álbum',
        cover,
        coverHD,
        description,
        meta: secondSubtitle,
        tracks,
      });
    };

    const loadPlaylistAsAlbum = async (rawPlaylistId: string) => {
      const cleanPlId = rawPlaylistId.replace(/^VL/, '');
      const yt = await getInnertube();
      const pl = await yt.music.getPlaylist(cleanPlId);
      const obj = asObj(pl);
      const header = asObj(obj.header);
      const title = getText(header.title) || metaTitle || 'Álbum';
      const author = getText(header.author ?? header.subtitle) || metaArtist || 'Artista';
      const description = getText(header.description);
      const cover = pickBestThumb(header.thumbnail ?? header.thumbnails, 544);
      const coverHD = pickBestThumb(header.thumbnail ?? header.thumbnails, 1200) || cover;
      const items = Array.isArray(obj.items)
        ? obj.items
        : Array.isArray(obj.contents)
          ? obj.contents
          : [];
      const tracks = items
        .map((c) => normalizeTrack(c, coverHD || cover, { name: title, id: cleanPlId }))
        .filter((t): t is NormalizedTrack => t !== null);

      return buildAlbumPayload({
        browseId: cleanPlId,
        title,
        artist: author,
        type: metaType || 'Álbum',
        cover,
        coverHD,
        description,
        tracks,
      });
    };

    try {
      const yt = await getInnertube();

      // 1. Playlist-style IDs (OLAK5, PL, VL, RDCLAK, RDAMPL) must NEVER go to getAlbum()
      if (isPlaylistLikeId(id)) {
        try {
          const payload = await loadPlaylistAsAlbum(id);
          if (payload.album.tracks.length > 0) {
            apiCache.set(cacheKey, payload, TTL.DETAIL);
            res.json({ ok: true, ...payload });
            return;
          }
        } catch {
          // Fall through to metadata search fallback
        }
      }

      // 2. Genuine YouTube Music album browseId (MPRE...)
      if (id.startsWith('MPRE') && isValidBrowseId(id)) {
        try {
          const raw = await yt.music.getAlbum(id);
          const payload = parseRawAlbumObject(id, raw);
          if (payload.album.tracks.length > 0) {
            apiCache.set(cacheKey, payload, TTL.DETAIL);
            res.json({ ok: true, ...payload });
            return;
          }
        } catch {
          // Fall through to metadata search fallback
        }
      }

      // 3. Fallback: Search album by artist + title (handles itunes_* IDs & failed getAlbum)
      const searchSeed = `${metaArtist} ${metaTitle}`.trim() || (!id.startsWith('itunes_') && !isPlaylistLikeId(id) ? id.replace(/[_-]+/g, ' ') : '');
      if (searchSeed) {
        const foundAlbums = await searchAlbums(searchSeed, 6);
        const mpreMatch = foundAlbums.find((a) => a.browseId.startsWith('MPRE'));
        if (mpreMatch) {
          try {
            const raw = await yt.music.getAlbum(mpreMatch.browseId);
            const payload = parseRawAlbumObject(mpreMatch.browseId, raw);
            if (payload.album.tracks.length > 0) {
              apiCache.set(cacheKey, payload, TTL.DETAIL);
              res.json({ ok: true, ...payload });
              return;
            }
          } catch {
            // Continue to song-based collection fallback
          }
        }

        // 4. Last YouTube fallback: return songs for that title/artist as a playable collection
        const ytSongs = await searchSongs(searchSeed, 16);
        if (ytSongs.length > 0) {
          const payload = buildAlbumPayload({
            browseId: mpreMatch?.browseId || id,
            title: metaTitle || mpreMatch?.title || ytSongs[0].album || searchSeed,
            artist: metaArtist || mpreMatch?.artist || ytSongs[0].artist,
            artistId: ytSongs[0].artistId,
            year: mpreMatch?.year,
            type: metaType || 'Álbum',
            cover: mpreMatch?.cover || ytSongs[0].cover,
            coverHD: mpreMatch?.coverHD || ytSongs[0].coverHD,
            tracks: ytSongs,
          });
          apiCache.set(cacheKey, payload, TTL.SEARCH);
          res.json({ ok: true, ...payload });
          return;
        }

        // 5. iTunes catalog fallback if YouTube Music is temporarily unavailable
        const itunesFb = await searchItunesCatalog(searchSeed, 14);
        if (itunesFb.tracks.length > 0) {
          const firstAlb = itunesFb.albums[0];
          const payload = buildAlbumPayload({
            browseId: firstAlb?.browseId || id,
            title: metaTitle || firstAlb?.title || searchSeed,
            artist: metaArtist || firstAlb?.artist || itunesFb.tracks[0].artist,
            year: firstAlb?.year,
            type: metaType || 'Álbum',
            cover: firstAlb?.cover || itunesFb.tracks[0].cover,
            coverHD: firstAlb?.coverHD || itunesFb.tracks[0].coverHD,
            tracks: itunesFb.tracks,
          });
          apiCache.set(cacheKey, payload, TTL.SEARCH);
          res.json({ ok: true, ...payload });
          return;
        }
      }

      // Return clean empty collection instead of raw "Invalid album id"
      res.json({
        ok: true,
        ...buildAlbumPayload({
          browseId: id || 'album',
          title: metaTitle || 'Álbum',
          artist: metaArtist || 'Artista',
          type: metaType || 'Álbum',
          cover: '',
          coverHD: '',
          tracks: [],
        }),
      });
    } catch {
      res.json({
        ok: true,
        ...buildAlbumPayload({
          browseId: id || 'album',
          title: metaTitle || 'Álbum',
          artist: metaArtist || 'Artista',
          type: metaType || 'Álbum',
          cover: '',
          coverHD: '',
          tracks: [],
        }),
      });
    }
  });

  // Artist detail
  router.get('/artist/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id ?? '').trim();
    if (!isValidBrowseId(id)) {
      sendError(res, 400, 'ID de artista inválido.');
      return;
    }

    const cacheKey = `artist:${id}`;
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      const yt = await getInnertube();
      const raw = await yt.music.getArtist(id);
      const obj = asObj(raw);
      const header = asObj(obj.header);
      const name = getText(header.title) || 'Artista';
      const cover = pickBestThumb(header.thumbnail ?? header.thumbnails, 544);
      const coverHD = pickBestThumb(header.thumbnail ?? header.thumbnails, 1200) || cover;
      const description = getText(header.description);
      const subscribers =
        getText(header.subscriber_count ?? asObj(header.subscription_button).long_subscriber_count) || undefined;

      const sections = Array.isArray(obj.sections) ? obj.sections : [];
      let topSongs: NormalizedTrack[] = [];
      let albums: NormalizedAlbum[] = [];
      let singles: NormalizedAlbum[] = [];

      for (const sec of sections) {
        const s = asObj(sec);
        const secTitle = getText(s.title ?? asObj(s.header).title).toLowerCase();
        const contents = Array.isArray(s.contents) ? s.contents : [];
        if (secTitle.includes('song') || secTitle.includes('cancion') || secTitle.includes('top')) {
          const parsed = contents
            .map((item) => normalizeTrack(item))
            .filter((t): t is NormalizedTrack => t !== null);
          if (parsed.length > 0 && topSongs.length === 0) {
            topSongs = parsed.map((t) => ({
              ...t,
              artist: t.artist === 'Artista desconocido' ? name : t.artist,
              artistId: t.artistId ?? id,
            }));
          }
        } else if (secTitle.includes('single') || secTitle.includes('sencillo') || secTitle.includes('ep')) {
          const parsed = contents
            .map((item) => normalizeAlbum(item))
            .filter((a): a is NormalizedAlbum => a !== null);
          singles = [...singles, ...parsed];
        } else if (secTitle.includes('album') || secTitle.includes('álbum')) {
          const parsed = contents
            .map((item) => normalizeAlbum(item))
            .filter((a): a is NormalizedAlbum => a !== null);
          albums = [...albums, ...parsed];
        }
      }

      // If youtubei.js returned empty top songs, fall back to searching artist songs
      if (topSongs.length === 0 && name !== 'Artista') {
        topSongs = await searchSongs(name, 12);
      }

      const payload = {
        artist: {
          browseId: id,
          name,
          subscribers,
          description,
          cover,
          coverHD,
          banner: coverHD || cover,
          topSongs: dedupeTracks(topSongs).slice(0, 16),
          albums: albums.slice(0, 16),
          singles: singles.slice(0, 16),
        },
      };

      apiCache.set(cacheKey, payload, TTL.DETAIL);
      res.json({ ok: true, ...payload });
    } catch (err: unknown) {
      sendError(res, 404, err instanceof Error ? err.message : 'No se pudo cargar el artista.');
    }
  });

  // Playlist detail (supports OLAK5/VL/PL/RDCLAK/RDAMPL cleanly without throwing Invalid album id)
  router.get('/playlist/:id', async (req: Request, res: Response) => {
    const rawId = safeDecodeParam(req.params.id);
    const id = rawId.startsWith('VL') ? rawId.slice(2) : rawId;
    if (!isValidBrowseId(id)) {
      sendError(res, 400, 'ID de playlist inválido.');
      return;
    }

    const cacheKey = `playlist:${id}`;
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      const yt = await getInnertube();
      let title = 'Playlist';
      let author = 'Music';
      let description = '';
      let cover = '';
      let coverHD = '';
      let tracks: NormalizedTrack[] = [];

      const pl = await yt.music.getPlaylist(id);
      const obj = asObj(pl);
      const header = asObj(obj.header);
      title = getText(header.title) || 'Playlist';
      author = getText(header.author ?? header.subtitle) || 'Music';
      description = getText(header.description);
      cover = pickBestThumb(header.thumbnail ?? header.thumbnails, 544);
      coverHD = pickBestThumb(header.thumbnail ?? header.thumbnails, 1200) || cover;
      const items = Array.isArray(obj.items)
        ? obj.items
        : Array.isArray(obj.contents)
          ? obj.contents
          : [];
      tracks = items
        .map((c) => normalizeTrack(c, coverHD || cover))
        .filter((t): t is NormalizedTrack => t !== null);

      if (!cover && tracks[0]?.cover) {
        cover = tracks[0].cover;
        coverHD = tracks[0].coverHD;
      }

      const totalDuration = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      const payload = {
        playlist: {
          playlistId: id,
          title,
          author,
          description,
          cover,
          coverHD,
          trackCount: tracks.length,
          totalDuration,
          totalDurationText: formatDuration(totalDuration),
          tracks: dedupeTracks(tracks),
        },
      };

      apiCache.set(cacheKey, payload, TTL.DETAIL);
      res.json({ ok: true, ...payload });
    } catch (err: unknown) {
      sendError(res, 404, err instanceof Error ? err.message : 'No se pudo cargar la playlist.');
    }
  });

  // Browse Categories with unique real artist/album photos (24h cached)
  router.get('/categories', async (req: Request, res: Response) => {
    const force = req.query.refresh === '1';
    try {
      const categories = await getCategoriesCatalog(force);
      res.json({ ok: true, categories });
    } catch {
      res.json({ ok: true, categories: [] });
    }
  });

  // Batched real artist portrait avatars (YouTube Music + Deezer fallback, 24h cached)
  router.post('/artists/avatars', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const rawArtists = Array.isArray(body.artists) ? body.artists : [];
    const parsed = rawArtists
      .map((item) => {
        const o = asObj(item);
        return {
          name: String(o.name ?? '').trim().slice(0, 100),
          browseId: typeof o.browseId === 'string' && o.browseId.trim() ? o.browseId.trim() : undefined,
        };
      })
      .filter((a) => Boolean(a.name))
      .slice(0, 20);

    if (parsed.length === 0) {
      res.json({ ok: true, avatars: {} });
      return;
    }

    try {
      const avatars = await resolveArtistAvatarsBatch(parsed);
      res.json({ ok: true, avatars });
    } catch {
      res.json({ ok: true, avatars: {} });
    }
  });

  // Up Next Radio queue (MANDATORY studio song enrichment: no OMV/UGC videos)
  router.get('/watch/:videoId', async (req: Request, res: Response) => {
    const videoId = String(req.params.videoId ?? '').trim();
    if (!isValidVideoId(videoId)) {
      sendError(res, 400, 'videoId inválido.');
      return;
    }

    const cacheKey = `watch:v2:${videoId}`;
    const cached = apiCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ok: true, ...cached });
      return;
    }

    try {
      const yt = await getInnertube();
      const raw = await yt.music.getUpNext(videoId, true);
      const obj = asObj(raw);
      const rawContents = Array.isArray(obj.contents) ? obj.contents : [];
      const rawQueue = dedupeTracks(
        rawContents
          .map((c) => normalizeTrack(c))
          .filter((t): t is NormalizedTrack => t !== null && t.videoId !== videoId)
      ).slice(0, 28);

      const queue = await enrichTracksToStudioSongs(rawQueue, {
        maxItems: 22,
        concurrency: 6,
      });

      const lyricsTab = typeof obj.lyrics_tab_id === 'string' ? obj.lyrics_tab_id : undefined;
      const payload = { queue, lyricsTab };
      apiCache.set(cacheKey, payload, TTL.WATCH);
      res.json({ ok: true, ...payload });
    } catch {
      res.json({ ok: true, queue: [], lyricsTab: undefined });
    }
  });

  // Playlist recommendations based on 2-3 seed tracks (10 min cache)
  router.get('/playlist-recommendations', async (req: Request, res: Response) => {
    const rawSeeds = String(req.query.seeds ?? '').trim().slice(0, 200);
    const rawExclude = String(req.query.exclude ?? '').trim().slice(0, 2000);

    const seeds = rawSeeds
      .split(',')
      .map((s) => s.trim())
      .filter((id) => isValidVideoId(id))
      .slice(0, 3);

    const excludeSet = new Set(
      rawExclude
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    for (const s of seeds) excludeSet.add(s);

    if (seeds.length === 0) {
      res.json({ ok: true, tracks: [] });
      return;
    }

    const sortedSeeds = [...seeds].sort().join(',');
    const cacheKey = `pl-recs:v2:${sortedSeeds}`;
    let pool = apiCache.get<NormalizedTrack[]>(cacheKey);

    if (!pool) {
      try {
        const yt = await getInnertube();
        const settled = await Promise.allSettled(
          seeds.map((seedId) => yt.music.getUpNext(seedId, true))
        );
        const collected: NormalizedTrack[] = [];
        for (const r of settled) {
          if (r.status !== 'fulfilled') continue;
          const obj = asObj(r.value);
          const contents = Array.isArray(obj.contents) ? obj.contents : [];
          for (const item of contents) {
            const t = normalizeTrack(item);
            if (t && isValidVideoId(t.videoId)) {
              collected.push(t);
            }
          }
        }
        pool = await enrichTracksToStudioSongs(dedupeTracks(collected).slice(0, 32), {
          maxItems: 26,
          concurrency: 6,
        });
        if (pool.length > 0) {
          apiCache.set(cacheKey, pool, 10 * 60 * 1000);
        }
      } catch {
        pool = [];
      }
    }

    const tracks = pool.filter((t) => !excludeSet.has(t.videoId)).slice(0, 12);
    res.json({ ok: true, tracks });
  });

  // Import full YouTube / YouTube Music playlist (follows continuations)
  router.post('/import/youtube-playlist', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const rawUrl = String(body.url ?? '').trim();
    let playlistId = '';
    try {
      const u = new URL(rawUrl);
      playlistId = u.searchParams.get('list') || '';
    } catch {
      const m = rawUrl.match(/[?&]list=([^&]+)/);
      playlistId = m ? m[1] : rawUrl;
    }
    if (!playlistId) {
      sendError(res, 400, 'URL de playlist inválida.');
      return;
    }
    try {
      const yt = await getInnertube();
      // youtubei.js getPlaylist with continuation following
      let pl: any = await yt.music.getPlaylist(playlistId);
      const title =
        pl?.title?.text ?? pl?.title ?? pl?.header?.title?.text ?? 'Playlist importada';
      const tracks: NormalizedTrack[] = [];
      const collect = (items: any[]) => {
        for (const it of items ?? []) {
          const t = normalizeTrack(it);
          if (t && isValidVideoId(t.videoId)) tracks.push(t);
        }
      };
      const firstItems = pl?.items ?? pl?.contents ?? pl?.tracks ?? [];
      collect(Array.isArray(firstItems) ? firstItems : []);
      // follow continuations
      try {
        while (pl?.has_continuation) {
          pl = await pl.getContinuation();
          const more = pl?.items ?? pl?.contents ?? pl?.tracks ?? [];
          collect(Array.isArray(more) ? more : []);
          if (tracks.length > 5000) break;
        }
      } catch {
        // stop following
      }
      const deduped = dedupeTracks(tracks);
      const enriched = await enrichTracksToStudioSongs(deduped, { maxItems: deduped.length, concurrency: 6 });
      res.json({ ok: true, name: title, tracks: enriched.length > 0 ? enriched : deduped });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error importando playlist de YouTube.');
    }
  });

  // Import Spotify playlist (cascada 3 capas)
  router.post('/import/spotify-playlist', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const url = String(body.url ?? '').trim();
    if (!url) {
      sendError(res, 400, 'URL requerida.');
      return;
    }
    try {
      const result = await importSpotifyPlaylist(url);
      // Convert to NormalizedTrack-ish via search? Return raw tracks + meta; frontend resolves.
      res.json({
        ok: true,
        name: result.name,
        cover: result.cover,
        totalCount: result.totalCount,
        partial: result.partial,
        source: result.source,
        tracks: result.tracks,
      });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error importando playlist de Spotify.');
    }
  });

  // Lyrics multi-provider aggregator (2-stage sweep + instant source switch)
  router.get('/lyrics', async (req: Request, res: Response) => {
    const artist = String(req.query.artist ?? '').trim().slice(0, 140);
    const title = String(req.query.title ?? '').trim().slice(0, 180);
    const album = String(req.query.album ?? '').trim().slice(0, 140);
    const duration = Number(req.query.duration ?? 0);
    const videoId = String(req.query.videoId ?? '').trim();
    const isrc = String(req.query.isrc ?? '').trim().slice(0, 24);
    const rawProvider = String(req.query.provider ?? 'auto').trim().slice(0, 40);
    const provider = rawProvider === 'auto' || PROVIDERS_BY_ID.has(rawProvider) ? rawProvider : 'auto';
    const rawDisabled = String(req.query.disabled ?? '').trim().slice(0, 500);
    const disabled = rawDisabled
      ? rawDisabled.split(',').map((s) => s.trim()).filter((id) => PROVIDERS_BY_ID.has(id))
      : [];

    if (!title && !artist) {
      res.json({
        ok: true,
        winner: {
          mode: 'empty',
          granularity: 'plain',
          lines: [],
          source: '',
          providerId: '',
          providerName: '',
          score: 0,
          matchRatio: 0,
          hasDuet: false,
          hasBg: false,
          latencyMs: 0,
        },
        alternatives: [],
        sweepPending: false,
        key: '',
      });
      return;
    }

    try {
      const aggregated = await getLyricsAggregated({
        artist,
        title,
        album: album || undefined,
        duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
        videoId: isValidVideoId(videoId) ? videoId : undefined,
        isrc: isrc || undefined,
        provider,
        disabled,
      });

      res.json({ ok: true, ...aggregated });
    } catch {
      res.json({
        ok: true,
        winner: {
          mode: 'empty',
          granularity: 'plain',
          lines: [],
          source: '',
          providerId: '',
          providerName: '',
          score: 0,
          matchRatio: 0,
          hasDuet: false,
          hasBg: false,
          latencyMs: 0,
        },
        alternatives: [],
        sweepPending: false,
        key: '',
      });
    }
  });

  // Poll cached background sweep alternatives for a song key
  router.get('/lyrics/alternatives', (req: Request, res: Response) => {
    const key = String(req.query.key ?? '').trim().slice(0, 260);
    if (!key) {
      res.json({ ok: true, alternatives: [], sweepPending: false });
      return;
    }
    const data = getLyricsAlternatives(key);
    res.json({ ok: true, ...data });
  });

  // Live health, cooldowns, latency, and hit rate of all lyrics providers
  router.get('/lyrics/providers', (_req: Request, res: Response) => {
    res.json({ ok: true, providers: getProvidersHealth() });
  });

  // Test single provider connectivity on demand from Settings
  router.post('/lyrics/providers/:id/test', async (req: Request, res: Response) => {
    const id = String(req.params.id ?? '').trim().slice(0, 40);
    if (!PROVIDERS_BY_ID.has(id)) {
      sendError(res, 404, 'Proveedor de letras no válido.');
      return;
    }
    const report = await testProviderConnectivity(id);
    res.json({ ok: true, result: report });
  });

  // Direct audio engine: resolve the playback mode for a videoId (direct stream)
  router.get('/resolve/:videoId', async (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.videoId) ? req.params.videoId[0] : req.params.videoId;
    const videoId = String(rawId ?? '').trim();
    if (!isValidVideoId(videoId)) {
      sendError(res, 400, 'videoId inválido.');
      return;
    }
    try {
      const result = await resolveDirectStream(videoId);
      res.json({ ok: true, ...result });
    } catch {
      res.json({
        ok: true,
        mode: 'unavailable',
        videoId,
        reason: 'Falló la resolución del audio directo para esta pista.',
      });
    }
  });

  // Direct audio engine: Range proxy to the resolved googlevideo audio stream
  router.get('/stream/:videoId', async (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.videoId) ? req.params.videoId[0] : req.params.videoId;
    const videoId = String(rawId ?? '').trim();
    if (!isValidVideoId(videoId)) {
      res.status(400).json({ ok: false, error: 'videoId inválido.' });
      return;
    }
    try {
      const opened = await openStream(videoId, req.headers.range);
      if ('error' in opened) {
        res.status(opened.error === 'direct_unavailable' ? 409 : 502).json({
          ok: false,
          error: opened.error,
          reason: opened.reason,
        });
        return;
      }
      const { upstream } = opened;
      res.status(upstream.status);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      for (const name of ['content-length', 'content-range'] as const) {
        const val = upstream.headers.get(name);
        if (val) res.setHeader(name === 'content-length' ? 'Content-Length' : 'Content-Range', val);
      }
      if (req.method === 'HEAD' || !upstream.body) {
        await upstream.body?.cancel().catch(() => {});
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => res.destroy());
      res.on('close', () => nodeStream.destroy());
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ ok: false, error: 'upstream_failed', reason: 'No se pudo abrir el audio directo.' });
      } else {
        res.destroy();
      }
    }
  });

  // Resolve playable 11-char YouTube videoId for tracks missing one (e.g. iTunes fallback)
  router.get('/resolve-track', async (req: Request, res: Response) => {
    const artist = String(req.query.artist ?? '').trim().slice(0, 100);
    const title = String(req.query.title ?? '').trim().slice(0, 140);
    if (!title) {
      res.json({ ok: true, videoId: '', alternatives: [] });
      return;
    }
    const candidates = await resolveTrackCandidates(artist, title, 8);
    const best = candidates[0] ?? null;
    res.json({
      ok: true,
      videoId: best?.videoId ?? '',
      alternatives: candidates.slice(0, 6),
    });
  });

  // Resolve alternative embeddable videoId on playback error (accepts both exclude & excludeId)
  router.get('/resolve-alt', async (req: Request, res: Response) => {
    const artist = String(req.query.artist ?? '').trim().slice(0, 100);
    const title = String(req.query.title ?? '').trim().slice(0, 140);
    const rawExclude = String(req.query.exclude ?? req.query.excludeId ?? '').trim();
    const excludeSet = new Set(
      rawExclude
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );

    if (!title) {
      res.json({ ok: true, alternatives: [] });
      return;
    }

    const candidates = await resolveTrackCandidates(artist, title, 12);
    const filtered = candidates
      .filter((c) => isValidVideoId(c.videoId) && !excludeSet.has(c.videoId))
      .slice(0, 6);
    res.json({ ok: true, alternatives: filtered });
  });

  // Artwork fallback via iTunes Search API
  router.get('/artwork-fallback', async (req: Request, res: Response) => {
    const artist = String(req.query.artist ?? '').trim().slice(0, 100);
    const title = String(req.query.title ?? '').trim().slice(0, 140);
    if (!artist && !title) {
      res.json({ ok: true, cover: '' });
      return;
    }
    const cover = await fetchArtworkFallback(artist, title);
    res.json({ ok: true, cover });
  });

  // Strict allowlisted artwork proxy for CORS-free canvas PNG export
  router.get('/img-proxy', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url ?? '').trim();
    const initialCheck = validateImageProxyUrl(rawUrl);
    if (!initialCheck.ok) {
      sendError(res, 400, initialCheck.error);
      return;
    }

    const MAX_BYTES = 5 * 1024 * 1024;
    const MAX_REDIRECTS = 3;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      let currentUrl = initialCheck.url;
      let upstream: globalThis.Response | null = null;

      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        const resp = await fetch(currentUrl, {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
            'User-Agent': 'MusicArtworkProxy/1.0',
          },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location || hop === MAX_REDIRECTS) {
            sendError(res, 400, 'Redirección de imagen no permitida.');
            return;
          }
          const resolved = new URL(location, currentUrl).toString();
          const hopCheck = validateImageProxyUrl(resolved);
          if (!hopCheck.ok) {
            sendError(res, 403, hopCheck.error);
            return;
          }
          currentUrl = hopCheck.url;
          continue;
        }

        upstream = resp;
        break;
      }

      if (!upstream || !upstream.ok) {
        sendError(res, upstream?.status === 404 ? 404 : 502, 'No se pudo cargar la portada.');
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        sendError(res, 415, 'El recurso solicitado no es una imagen válida.');
        return;
      }

      const declaredLen = Number.parseInt(upstream.headers.get('content-length') || '0', 10);
      if (Number.isFinite(declaredLen) && declaredLen > MAX_BYTES) {
        sendError(res, 413, 'La imagen excede el tamaño máximo permitido.');
        return;
      }

      const reader = upstream.body?.getReader();
      if (!reader) {
        sendError(res, 502, 'Respuesta de imagen vacía.');
        return;
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          sendError(res, 413, 'La imagen excede el tamaño máximo permitido.');
          return;
        }
        chunks.push(value);
      }

      const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      res.setHeader('Content-Type', contentType.split(';')[0].trim());
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.status(200).send(combined);
    } catch {
      sendError(res, 502, 'Error al obtener la imagen.');
    } finally {
      clearTimeout(timeout);
    }
  });

  // Optional Gemini AI Playlist generator
  router.post('/ai-playlist', async (req: Request, res: Response) => {
    if (!isGeminiConfigured()) {
      sendError(res, 503, 'La función de Playlist con IA no está configurada en el servidor.');
      return;
    }
    const prompt = String(req.body?.prompt ?? '').trim().slice(0, 300);
    if (prompt.length < 3) {
      sendError(res, 400, 'Describe el estado de ánimo o escena de tu playlist.');
      return;
    }

    try {
      const draft = await generatePlaylistDraft(prompt);
      const settled = await Promise.allSettled(
        draft.queries.map((q) => searchSongs(`${q.artist} ${q.title}`, 2))
      );
      const tracks: NormalizedTrack[] = [];
      const seen = new Set<string>();
      for (const s of settled) {
        if (s.status === 'fulfilled' && s.value[0] && !seen.has(s.value[0].videoId)) {
          seen.add(s.value[0].videoId);
          tracks.push(s.value[0]);
        }
      }
      if (tracks.length === 0) {
        sendError(res, 502, 'No se pudieron resolver canciones reproducibles para esa escena.');
        return;
      }

      res.json({
        ok: true,
        playlist: {
          name: draft.name,
          description: draft.description,
          tracks,
        },
      });
    } catch (err: unknown) {
      sendError(res, 502, err instanceof Error ? err.message : 'Error generando la playlist con IA.');
    }
  });

  // Multi-provider Motion Artwork (strictly animated video streams, never replaces static images)
  router.get('/artwork/motion', async (req: Request, res: Response) => {
    const artist = String(req.query.artist ?? '').trim().slice(0, 140);
    const title = String(req.query.title ?? '').trim().slice(0, 160);
    const album = String(req.query.album ?? '').trim().slice(0, 160);
    const albumId = String(req.query.albumId ?? '').trim().slice(0, 80);
    const durationRaw = Number(req.query.duration ?? 0);
    const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;
    const order = parseProviderOrder(typeof req.query.order === 'string' ? req.query.order : undefined);
    const aspect = req.query.aspect === 'vertical' ? 'vertical' : 'square';
    const allowVerticalInSquare = req.query.allowVerticalInSquare === 'true';

    if (!artist && !title && !album && !albumId) {
      res.status(400).json({ ok: false, error: 'Se requiere artist, title, album o albumId.' });
      return;
    }

    try {
      const result = await fetchMotionArtwork({
        artist,
        title,
        album,
        duration,
        albumId,
        order,
        aspect,
        allowVerticalInSquare,
      });
      res.json(result);
    } catch {
      res.json({
        ok: true,
        provider: null,
        squareMp4: null,
        squareHls: null,
        verticalMp4: null,
        verticalHls: null,
        canvasMp4: null,
        candidates: [],
        latencyMs: 0,
        cached: false,
      });
    }
  });

  router.post('/artwork/clear-cache', (_req: Request, res: Response) => {
    clearMotionArtworkCache();
    res.json({ ok: true });
  });

  // Unified import entry point (dispatches by URL type)
  router.post('/import/playlist', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const url = String(body.url ?? '').trim();
    if (!url) {
      sendError(res, 400, 'URL requerida.');
      return;
    }
    const isSpotify = url.includes('spotify.com') || url.includes('spotify.link');
    const isYouTube = url.includes('youtube.com') || url.includes('music.youtube.com') || url.includes('youtu.be');
    try {
      if (isSpotify) {
        // reuse spotify handler logic by delegating
        const result = await importSpotifyPlaylist(url);
        res.json({
          ok: true,
          platform: 'spotify',
          name: result.name,
          cover: result.cover,
          totalCount: result.totalCount,
          truncated: result.partial,
          partial: result.partial,
          tracks: result.tracks,
        });
        return;
      }
      if (isYouTube) {
        // extract list id
        let playlistId = '';
        try {
          const u = new URL(url);
          playlistId = u.searchParams.get('list') || '';
        } catch {
          const m = url.match(/[?&]list=([^&]+)/);
          playlistId = m ? m[1] : '';
        }
        if (!playlistId) {
          sendError(res, 400, 'URL de playlist de YouTube inválida.');
          return;
        }
        const yt = await getInnertube();
        let pl: any = await yt.music.getPlaylist(playlistId);
        const title = pl?.title?.text ?? pl?.title ?? pl?.header?.title?.text ?? 'Playlist importada';
        const tracks: NormalizedTrack[] = [];
        const collect = (items: any[]) => {
          for (const it of items ?? []) {
            const t = normalizeTrack(it);
            if (t && isValidVideoId(t.videoId)) tracks.push(t);
          }
        };
        collect(Array.isArray(pl?.items ?? pl?.contents ?? pl?.tracks) ? (pl.items ?? pl.contents ?? pl.tracks) : []);
        try {
          while (pl?.has_continuation) {
            pl = await pl.getContinuation();
            const more = pl?.items ?? pl?.contents ?? pl?.tracks ?? [];
            collect(Array.isArray(more) ? more : []);
            if (tracks.length > 5000) break;
          }
        } catch {
          // stop
        }
        const deduped = dedupeTracks(tracks);
        const enriched = await enrichTracksToStudioSongs(deduped, { maxItems: deduped.length, concurrency: 6 });
        res.json({ ok: true, platform: 'youtube', name: title, totalCount: enriched.length, truncated: false, tracks: enriched.length > 0 ? enriched : deduped });
        return;
      }
      sendError(res, 400, 'URL no soportada. Usa enlaces de Spotify o YouTube/YouTube Music.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error importando playlist.';
      if (msg.toLowerCase().includes('private') || msg.toLowerCase().includes('privada')) {
        sendError(res, 404, 'Playlist privada o no accesible.');
      } else {
        sendError(res, 502, msg);
      }
    }
  });

  // Resolve imported tracks (Spotify / CSV) to studio songs via youtubei.js
  router.post('/import/resolve-tracks', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const raw = Array.isArray(body.tracks) ? body.tracks : [];
    const out: NormalizedTrack[] = [];
    const conc = 5;
    for (let i = 0; i < raw.length; i += conc) {
      const chunk = raw.slice(i, i + conc);
      const settled = await Promise.allSettled(
        chunk.map(async (t: any) => {
          const title = String(t?.title ?? '').trim();
          const artist = String(t?.artist ?? '').trim();
          if (!title) return null;
          const yt = await getInnertube();
          const res = await yt.music.search(`${artist} ${title}`, { type: 'song' });
          const items = extractShelfContents(res);
          const cands = items.map((it) => normalizeTrack(it)).filter((x): x is NormalizedTrack => !!x && isValidVideoId(x.videoId));
          const best = cands.find((c) => c.isAtv === true) ?? cands[0];
          if (!best) return null;
          const enriched = await enrichTracksToStudioSongs([best], { maxItems: 1, concurrency: 1 });
          return (enriched[0] ?? best) as NormalizedTrack;
        })
      );
      for (const s of settled) {
        if (s.status === 'fulfilled' && s.value) out.push(s.value as NormalizedTrack);
      }
    }
    res.json({ ok: true, tracks: out });
  });

  // Smart recommendations engine (Smart Shuffle, end-of-list, recommended section)
  router.post('/recommendations/smart', async (req: Request, res: Response) => {
    const body = asObj(req.body);
    const input = {
      contextType: String(body.contextType ?? 'playlist') as 'playlist' | 'album',
      contextTitle: String(body.contextTitle ?? ''),
      contextArtists: Array.isArray(body.contextArtists) ? body.contextArtists : [],
      contextTrackIds: Array.isArray(body.contextTrackIds) ? body.contextTrackIds : [],
      userTopArtists: Array.isArray(body.userTopArtists) ? body.userTopArtists : [],
      userTopTrackIds: Array.isArray(body.userTopTrackIds) ? body.userTopTrackIds : [],
      favoriteIds: Array.isArray(body.favoriteIds) ? body.favoriteIds : [],
      preferredGenres: Array.isArray(body.preferredGenres) ? body.preferredGenres : [],
      country: String(body.country ?? 'US'),
      excludeIds: Array.isArray(body.excludeIds) ? body.excludeIds : [],
      limit: Number(body.limit ?? 12),
    };
    try {
      const result = await buildSmartRecommendations(input as any);
      res.json({ ok: true, tracks: result.tracks, stats: result.stats });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error en recomendaciones.';
      sendError(res, 502, msg);
    }
  });

  // Catch-all for unknown API routes
  router.use((_req: Request, res: Response) => {
    sendError(res, 404, 'Endpoint no encontrado.');
  });

  // Expose helper usage check for upscaleArtwork
  void upscaleArtwork;

  return router;
}
