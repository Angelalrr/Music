import { TTLCache } from './cache.ts';

export interface DeezerMeta {
  id?: string;
  bpm: number | null;
  rank: number | null;
  gain?: number | null;
}

const cache = new TTLCache<DeezerMeta | null>(2000);
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

function normalize(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function fetchJson(url: string): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function getDeezerMeta(artist: string, title: string): Promise<DeezerMeta | null> {
  const key = `deezer:${normalize(artist)}|${normalize(title)}`;
  const cached = cache.get<DeezerMeta | null>(key);
  if (cached !== undefined) return cached;

  let result: DeezerMeta | null = null;
  try {
    const q = `${artist} ${title}`.trim();
    if (!q) {
      cache.set(key, null, SEVEN_DAYS);
      return null;
    }
    const search = await fetchJson(
      `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=3`
    );
    const data = Array.isArray(search?.data) ? search.data : [];
    const aNorm = normalize(artist);
    const tNorm = normalize(title);
    let match = data.find((d: any) => {
      const ta = normalize(d?.title ?? '');
      const ar = normalize(d?.artist?.name ?? '');
      return ta === tNorm && (ar === aNorm || ar.includes(aNorm) || aNorm.includes(ar));
    });
    if (!match && data.length > 0) match = data[0];
    if (match?.id) {
      const track = await fetchJson(`https://api.deezer.com/track/${match.id}`);
      const bpm = typeof track?.bpm === 'number' && track.bpm > 0 ? track.bpm : null;
      const rank =
        typeof track?.rank === 'number'
          ? track.rank
          : typeof match?.rank === 'number'
            ? match.rank
            : null;
      result = {
        id: String(match.id),
        bpm,
        rank,
        gain: typeof track?.gain === 'number' ? track.gain : null,
      };
    } else if (data.length > 0) {
      const m = data[0];
      result = {
        id: m?.id ? String(m.id) : undefined,
        bpm: null,
        rank: typeof m?.rank === 'number' ? m.rank : null,
        gain: null,
      };
    }
  } catch {
    result = null;
  }

  cache.set(key, result, SEVEN_DAYS);
  return result;
}

export async function getDeezerMetaBatch(
  items: Array<{ artist: string; title: string }>
): Promise<Map<string, DeezerMeta | null>> {
  const out = new Map<string, DeezerMeta | null>();
  const uniq = new Map<string, { artist: string; title: string }>();
  for (const it of items) {
    const k = `${it.artist}|${it.title}`;
    if (!uniq.has(k)) uniq.set(k, it);
  }
  await Promise.all(
    [...uniq.entries()].map(async ([k, v]) => {
      const m = await getDeezerMeta(v.artist, v.title);
      out.set(k, m);
    })
  );
  return out;
}