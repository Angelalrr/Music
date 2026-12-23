import { getText, isValidVideoId, isValidBrowseId, dedupeTracks, type NormalizedTrack } from './helpers.ts';
function asObj(v: unknown): Record<string, any> {
  return v && typeof v === 'object' ? (v as Record<string, any>) : {};
}
import { getInnertube, withTimeout, isYtMusicThrottled, markYtMusicError, normalizeTrack, extractShelfContents } from './innertube.ts';
import { enrichTracksToStudioSongs } from './trackNormalizer.ts';
import { getDeezerMeta, getDeezerMetaBatch } from './deezerMeta.ts';

export interface SmartRecArtist { name: string; browseId?: string; }
export interface SmartRecInput {
  contextType: 'playlist' | 'album';
  contextTitle: string;
  contextArtists: SmartRecArtist[];
  contextTrackIds: string[];
  userTopArtists: SmartRecArtist[];
  userTopTrackIds: string[];
  favoriteIds: string[];
  preferredGenres: string[];
  country: string;
  excludeIds: string[];
  limit: number;
}

export interface SmartRecResult { tracks: NormalizedTrack[]; stats: Record<string, number>; }

const BAD_TITLE_RE = /\b(cover|karaoke|instrumental|slowed|sped up|8d|reaction|live|en vivo|en directo|mashup|remix)\b/i;

function pickSeeds(ids: string[]): string[] {
  const out: string[] = [];
  if (ids.length === 0) return out;
  out.push(ids[0]);
  if (ids.length > 2) out.push(ids[Math.floor(ids.length / 2)]);
  if (ids.length > 4) out.push(ids[ids.length - 2]);
  return [...new Set(out)].slice(0, 3);
}

async function resolveBrowseId(yt: any, a: SmartRecArtist): Promise<string> {
  if (a.browseId && isValidBrowseId(a.browseId) && a.browseId.startsWith('UC')) return a.browseId;
  try {
    const res = await withTimeout(yt.music.search(a.name, { type: 'artist' }), 3000, 'sr-artist');
    const items = extractShelfContents(res) as any[];
    for (const it of items.slice(0, 4)) {
      const norm = (it?.name ?? it?.title ?? '').toString().toLowerCase();
      if (norm && (norm === a.name.toLowerCase() || norm.includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(norm))) {
        const bid = it?.browseId ?? it?.id;
        if (bid && isValidBrowseId(String(bid))) return String(bid);
      }
    }
    const first = items[0] as any;
    const bid = first?.browseId ?? first?.id;
    if (bid && isValidBrowseId(String(bid))) return String(bid);
  } catch { /* ignore */ }
  return '';
}

async function artistTopSongs(yt: any, browseId: string): Promise<{ songs: NormalizedTrack[]; related: string[] }> {
  const out = { songs: [] as NormalizedTrack[], related: [] as string[] };
  try {
    const raw = await withTimeout(yt.music.getArtist(browseId), 4000, 'sr-getartist');
    const obj = asObj(raw);
    const sections = Array.isArray(obj.sections) ? obj.sections : [];
    for (const sec of sections) {
      const s = asObj(sec);
      const title = getText(s.title ?? asObj(s.header).title).toLowerCase();
      const contents = Array.isArray(s.contents) ? s.contents : [];
      if (title.includes('song') || title.includes('cancion') || title.includes('top') || title.includes('popular')) {
        const parsed = contents.map((it) => normalizeTrack(it)).filter((t): t is NormalizedTrack => !!t && isValidVideoId(t.videoId));
        if (parsed.length > 0 && out.songs.length === 0) out.songs = parsed.slice(0, 8);
      }
      if (title.includes('fan') || title.includes('similar') || title.includes('related') || title.includes('relacion')) {
        for (const it of contents) {
          const name = getText(it?.name ?? it?.title);
          const bid = it?.browseId ?? it?.id;
          if (name && bid && isValidBrowseId(String(bid))) out.related.push(String(bid));
        }
      }
    }
  } catch (err) { markYtMusicError(err); }
  return out;
}

export async function buildSmartRecommendations(input: SmartRecInput): Promise<SmartRecResult> {
  const yt = await getInnertube();
  const exclude = new Set(input.excludeIds ?? []);
  for (const id of input.contextTrackIds) exclude.add(id);

  // scoring maps
  const score = new Map<string, number>();
  const sourceCounts = { artistTop: 0, related: 0, userTaste: 0, multiSeed: 0, charts: 0 };
  const trackMap = new Map<string, NormalizedTrack>();
  const coOccur = new Map<string, number>();

  const addCandidate = (t: NormalizedTrack, src: keyof typeof sourceCounts, w: number) => {
    if (!t || !isValidVideoId(t.videoId)) return;
    if (exclude.has(t.videoId)) return;
    const title = (t.title || '').toLowerCase();
    if (BAD_TITLE_RE.test(title)) return;
    if (t.duration && (t.duration < 75 || t.duration > 420)) return;
    if (!trackMap.has(t.videoId)) trackMap.set(t.videoId, t);
    score.set(t.videoId, (score.get(t.videoId) ?? 0) + w);
    sourceCounts[src] += 0; // placeholder, counted later
  };

  // 1. Context artists top songs + related (40%)
  const topContextArtists = [...input.contextArtists]
    .sort((a, b) => input.contextArtists.filter((x) => x.name === b.name).length - input.contextArtists.filter((x) => x.name === a.name).length)
    .slice(0, 4);
  // dedupe by name
  const seenNames = new Set<string>();
  const uniqContext: SmartRecArtist[] = [];
  for (const a of topContextArtists) {
    if (seenNames.has(a.name)) continue;
    seenNames.add(a.name);
    uniqContext.push(a);
    if (uniqContext.length >= 4) break;
  }

  const relatedBrowseIds: string[] = [];
  for (const a of uniqContext.slice(0, 3)) {
    if (isYtMusicThrottled()) break;
    const bid = await resolveBrowseId(yt, a);
    if (!bid) continue;
    const r = await artistTopSongs(yt, bid);
    for (const t of r.songs.slice(0, 6)) {
      addCandidate(t, 'artistTop', 25);
      sourceCounts.artistTop++;
    }
    relatedBrowseIds.push(...r.related.slice(0, 3));
  }
  // related artists top songs
  const relSet = new Set(relatedBrowseIds);
  for (const rbid of [...relSet].slice(0, 4)) {
    if (isYtMusicThrottled()) break;
    const r = await artistTopSongs(yt, rbid);
    for (const t of r.songs.slice(0, 3)) {
      addCandidate(t, 'related', 25);
      sourceCounts.related++;
    }
  }

  // 2. User taste (30%)
  const uta = input.userTopArtists.slice(0, 3);
  for (const a of uta) {
    if (isYtMusicThrottled()) break;
    const bid = await resolveBrowseId(yt, a);
    if (!bid) continue;
    const r = await artistTopSongs(yt, bid);
    for (const t of r.songs.slice(0, 5)) {
      addCandidate(t, 'userTaste', 18);
      sourceCounts.userTaste++;
    }
    for (const rbid of r.related.slice(0, 2)) {
      const r2 = await artistTopSongs(yt, rbid);
      for (const t of r2.songs.slice(0, 2)) {
        addCandidate(t, 'userTaste', 12);
        sourceCounts.userTaste++;
      }
    }
  }

  // 3. Multi-seed getUpNext (20%)
  const seeds = pickSeeds(input.contextTrackIds);
  if (input.userTopTrackIds.length > 0) seeds.push(input.userTopTrackIds[0]);
  const seedSet = [...new Set(seeds)].slice(0, 4);
  const upNextResults = await Promise.allSettled(
    seedSet.map((vid) => withTimeout(yt.music.getUpNext(vid, true), 4000, 'sr-upnext'))
  );
  for (const r of upNextResults) {
    if (r.status !== 'fulfilled') continue;
    const obj = asObj(r.value);
    const contents = Array.isArray(obj.contents) ? obj.contents : [];
    for (const item of contents) {
      const t = normalizeTrack(item);
      if (!t || !isValidVideoId(t.videoId)) continue;
      if (exclude.has(t.videoId)) continue;
      coOccur.set(t.videoId, (coOccur.get(t.videoId) ?? 0) + 1);
      if (!trackMap.has(t.videoId)) trackMap.set(t.videoId, t);
    }
  }
  for (const [vid, n] of coOccur.entries()) {
    if (n >= 2) {
      score.set(vid, (score.get(vid) ?? 0) + 15);
      sourceCounts.multiSeed++;
    } else {
      if (trackMap.has(vid)) {
        score.set(vid, (score.get(vid) ?? 0) + 5);
      }
    }
  }
  // add upnext tracks as candidates with base score
  for (const [vid] of coOccur.entries()) {
    const t = trackMap.get(vid);
    if (t) addCandidate(t, 'multiSeed', 0);
  }

  // 4. Charts (10%)
  try {
    const chartFn = (yt.music as unknown as { getCharts?: (c: string) => Promise<unknown> }).getCharts;
    let chartTracks: NormalizedTrack[] = [];
    if (typeof chartFn === 'function' && !isYtMusicThrottled()) {
      const raw = await withTimeout(chartFn.call(yt.music, input.country || 'US'), 4000, 'sr-charts');
      const obj = asObj(raw);
      const sections = Array.isArray(obj.sections) ? obj.sections : [];
      for (const sec of sections) {
        for (const item of extractShelfContents(sec)) {
          const nt = normalizeTrack(item);
          if (nt && isValidVideoId(nt.videoId)) chartTracks.push(nt);
        }
        if (chartTracks.length >= 16) break;
      }
    }
    for (const t of chartTracks.slice(0, 16)) {
      addCandidate(t, 'charts', 10);
      sourceCounts.charts++;
    }
  } catch (err) { markYtMusicError(err); }

  // favorite bonus
  const favSet = new Set(input.favoriteIds ?? []);
  for (const vid of favSet) {
    if (score.has(vid)) score.set(vid, (score.get(vid) ?? 0) + 18);
  }

  // filter title dedup (same song versions)
  const seenTitle = new Set<string>();
  const candidates: NormalizedTrack[] = [];
  for (const [vid, t] of trackMap.entries()) {
    if (exclude.has(vid)) continue;
    if (!score.has(vid)) continue; // must have some score
    const key = (t.title || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (seenTitle.has(key)) continue;
    seenTitle.add(key);
    candidates.push(t);
  }

  // enrich to studio songs
  const enriched = await enrichTracksToStudioSongs(candidates.slice(0, 60), { maxItems: 40, concurrency: 6 });
  const enrichedMap = new Map(enriched.map((t) => [t.videoId, t]));
  const finalCandidates = enriched.length > 0 ? enriched : candidates;

  // Deezer enrichment: real BPM + popularity rank (cached 7 days)
  try {
    const metaMap = await getDeezerMetaBatch(finalCandidates.map((t) => ({ artist: t.artist, title: t.title })));
    for (const t of finalCandidates) {
      const m = metaMap.get(`${t.artist}|${t.title}`);
      if (m) {
        if (m.bpm) t.bpm = m.bpm;
        if (m.rank) t.rank = m.rank;
      }
    }
  } catch {
    // ignore deezer failures
  }

  // diversity: max 2 per artist
  const artistCount = new Map<string, number>();
  const scored = finalCandidates.map((t) => {
    const vid = t.videoId;
    let s = score.get(vid) ?? 0;
    // bonus if in charts already counted; cooccur bonus
    if (coOccur.get(vid) && coOccur.get(vid)! >= 2) s += 0; // already
    // userTopArtist bonus
    const artistLow = (t.artist || '').toLowerCase();
    if (input.userTopArtists.some((a) => artistLow.includes(a.name.toLowerCase()))) s += 18;
    return { t, s };
  });

  // sort by score desc with controlled randomization among top
  scored.sort((a, b) => b.s - a.s);
  const topBand = scored.slice(0, Math.min(scored.length, (input.limit ?? 12) * 2));
  // shuffle within score bands
  const bands: { t: NormalizedTrack; s: number }[][] = [];
  let cur: { t: NormalizedTrack; s: number }[] = [];
  let prevScore = topBand[0]?.s ?? 0;
  for (const x of topBand) {
    if (prevScore - x.s > 8 && cur.length > 0) {
      bands.push(cur);
      cur = [];
    }
    cur.push(x);
    prevScore = x.s;
  }
  if (cur.length) bands.push(cur);
  const ordered: { t: NormalizedTrack; s: number }[] = [];
  for (const b of bands) {
    const shuffled = [...b].sort(() => Math.random() - 0.5);
    ordered.push(...shuffled);
  }

  const result: NormalizedTrack[] = [];
  const finalArtistCount = new Map<string, number>();
  for (const x of ordered) {
    const t = x.t;
    const aKey = (t.artist || '').toLowerCase();
    const c = finalArtistCount.get(aKey) ?? 0;
    if (c >= 2) continue;
    finalArtistCount.set(aKey, c + 1);
    // Attach honest reason
    const out: NormalizedTrack = { ...t };
    if (!out.reason) {
      if (out.rank && out.rank > 100000) out.reason = `Hit conocido de ${out.artist}`;
      else if (out.bpm && out.bpm > 0) out.reason = `BPM similar · ${out.bpm} BPM`;
      else out.reason = `Top song de ${out.artist}`;
    }
    result.push(out);
    if (result.length >= (input.limit ?? 12)) break;
  }

  // stats (approx)
  const stats = {
    artistTop: sourceCounts.artistTop,
    related: sourceCounts.related,
    userTaste: sourceCounts.userTaste,
    multiSeed: sourceCounts.multiSeed,
    charts: sourceCounts.charts,
    returned: result.length,
  };
  console.info('[smart-recs]', stats);
  return { tracks: result, stats };
}
