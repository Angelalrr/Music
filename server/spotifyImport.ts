// We reimplement minimal helpers locally to avoid circular imports.
function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

export interface SpotifyImportedTrack {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  isrc?: string;
  explicit?: boolean;
  uri?: string;
}

export interface SpotifyImportResult {
  name: string;
  cover: string;
  totalCount: number;
  tracks: SpotifyImportedTrack[];
  partial: boolean; // true if only first 100 (embed fallback)
  source: 'api' | 'pathfinder' | 'embed';
}

function parseSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  // short link resolution handled by caller (fetch redirect)
  const m = trimmed.match(/playlist\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  const m2 = trimmed.match(/playlist:([A-Za-z0-9]+)/);
  if (m2) return m2[1];
  if (/^[A-Za-z0-9]{22}$/.test(trimmed)) return trimmed;
  return null;
}

async function resolveShortLink(url: string): Promise<string> {
  try {
    const r = await fetch(url, { redirect: 'follow' });
    return r.url || url;
  } catch {
    return url;
  }
}

async function importViaOfficialApi(playlistId: string): Promise<SpotifyImportResult | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    // Client credentials
    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
      },
      body: 'grant_type=client_credentials',
    });
    if (!tokenRes.ok) return null;
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) return null;

    // playlist meta
    const metaRes = await fetch(`https://api.spotify.com/v1/playlists/${playlistId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as { name?: string; images?: Array<{ url?: string }>; tracks?: { total?: number } };
    const name = meta.name || 'Spotify Playlist';
    const cover = meta.images?.[0]?.url || '';
    const total = meta.tracks?.total ?? 0;

    const tracks: SpotifyImportedTrack[] = [];
    let offset = 0;
    const limit = 100;
    while (true) {
      const r = await fetch(
        `https://api.spotify.com/v1/playlists/${playlistId}/tracks?offset=${offset}&limit=${limit}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!r.ok) break;
      const j = (await r.json()) as {
        items?: Array<{
          track?: {
            name?: string;
            artists?: Array<{ name?: string }>;
            album?: { name?: string };
            duration_ms?: number;
            explicit?: boolean;
            uri?: string;
            external_ids?: { isrc?: string };
          } | null;
        }>;
        next?: string | null;
      };
      for (const it of j.items ?? []) {
        const t = it.track;
        if (!t || !t.name) continue;
        tracks.push({
          title: t.name,
          artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Artista desconocido',
          album: t.album?.name,
          duration: t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined,
          isrc: t.external_ids?.isrc,
          explicit: t.explicit,
          uri: t.uri,
        });
      }
      offset += limit;
      if (!j.next || offset >= total) break;
      if (tracks.length >= total && total > 0) break;
    }

    return { name, cover, totalCount: total || tracks.length, tracks, partial: false, source: 'api' };
  } catch {
    return null;
  }
}

interface EmbedData {
  accessToken: string;
  name: string;
  cover: string;
  totalCount: number;
  tracks: SpotifyImportedTrack[];
}

async function fetchEmbed(playlistId: string): Promise<EmbedData | null> {
  try {
    const r = await fetch(`https://open.spotify.com/embed/playlist/${playlistId}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!r.ok) return null;
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return null;
    const data = JSON.parse(m[1]);
    const settings = (data as any)?.props?.pageProps?.state?.settings ?? (data as any)?.props?.pageProps?.initialState?.settings;
    const accessToken = settings?.session?.accessToken;
    if (!accessToken) return null;

    const entity = (data as any)?.props?.pageProps?.state?.data?.entity ?? (data as any)?.props?.pageProps?.data?.entity;
    const name = entity?.name || 'Spotify Playlist';
    const cover = entity?.visualIdentity?.image?.[0]?.url || entity?.images?.[0]?.url || '';
    const totalCount = entity?.trackList?.length
      ? entity.trackList.length
      : (entity?.tracks?.totalCount ?? entity?.content?.items?.length ?? 0);

    const rawTracks = entity?.trackList ?? entity?.tracks?.items ?? entity?.content?.items ?? [];
    const tracks: SpotifyImportedTrack[] = [];
    for (const t of rawTracks) {
      const ti = t?.track ?? t;
      if (!ti?.name && !ti?.title) continue;
      tracks.push({
        title: ti.name || ti.title,
        artist: (ti.artists ?? ti.subtitle ?? '')
          .toString()
          .replace(/^by\s*/i, '') || 'Artista desconocido',
        album: ti.album?.name,
        duration: ti.duration?.totalMilliseconds ? Math.round(ti.duration.totalMilliseconds / 1000) : (ti.duration_ms ? Math.round(ti.duration_ms / 1000) : undefined),
        uri: ti.uri,
      });
    }

    return { accessToken, name, cover, totalCount: totalCount || tracks.length, tracks };
  } catch {
    return null;
  }
}

async function importViaPathfinder(playlistId: string): Promise<SpotifyImportResult | null> {
  const embed = await fetchEmbed(playlistId);
  if (!embed) return null;

  const tracks = [...embed.tracks];
  const totalCount = embed.totalCount;

  const hash = process.env.SPOTIFY_PLAYLIST_HASH || '5f1b5c8c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c'; // fallback placeholder

  if (totalCount > tracks.length) {
    let offset = tracks.length;
    try {
      while (offset < totalCount) {
        const r = await fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${embed.accessToken}`,
            'User-Agent': 'Mozilla/5.0',
            'app-platform': 'WebPlayer',
          },
          body: JSON.stringify({
            variables: {
              uri: `spotify:playlist:${playlistId}`,
              offset,
              limit: 100,
            },
            operationName: 'fetchPlaylistContents',
            extensions: { persistedQuery: { version: 1, sha256Hash: hash } },
          }),
        });
        if (!r.ok) {
          // hash changed or auth failed -> stop, partial
          break;
        }
        const j = await r.json();
        const items = (j as any)?.data?.playlistV2?.content?.items ?? [];
        if (items.length === 0) break;
        for (const it of items) {
          const t = it?.itemV2?.data ?? it?.track ?? it;
          if (!t?.name) continue;
          tracks.push({
            title: t.name,
            artist: (t.artists?.items ?? []).map((a: any) => a?.profile?.name || a?.name).filter(Boolean).join(', ') || 'Artista desconocido',
            album: t.albumOfTrack?.name || t.album?.name,
            duration: t.trackDuration?.totalMilliseconds ? Math.round(t.trackDuration.totalMilliseconds / 1000) : (t.duration?.totalMilliseconds ? Math.round(t.duration.totalMilliseconds / 1000) : undefined),
            uri: t.uri,
          });
        }
        offset += items.length;
        if (items.length < 100) break;
      }
    } catch {
      // partial
    }
  }

  const partial = tracks.length < totalCount;
  return {
    name: embed.name,
    cover: embed.cover,
    totalCount: totalCount || tracks.length,
    tracks,
    partial,
    source: 'pathfinder',
  };
}

export async function importSpotifyPlaylist(inputUrl: string): Promise<SpotifyImportResult> {
  let url = inputUrl.trim();
  if (url.includes('spotify.link')) {
    url = await resolveShortLink(url);
  }
  const playlistId = parseSpotifyPlaylistId(url);
  if (!playlistId) {
    throw new Error('No se pudo extraer el ID de la playlist de Spotify.');
  }

  // Layer 1: official API
  const official = await importViaOfficialApi(playlistId);
  if (official) return official;

  // Layer 2: pathfinder
  try {
    const pf = await importViaPathfinder(playlistId);
    if (pf && pf.tracks.length > 0) return pf;
  } catch {
    // fall through
  }

  // Layer 3: embed fallback (first 100 only)
  const embed = await fetchEmbed(playlistId);
  if (embed && embed.tracks.length > 0) {
    return {
      name: embed.name,
      cover: embed.cover,
      totalCount: embed.totalCount,
      tracks: embed.tracks,
      partial: embed.tracks.length < embed.totalCount,
      source: 'embed',
    };
  }

  throw new Error('No se pudo importar la playlist de Spotify.');
}

export async function importYouTubePlaylist(playlistId: string): Promise<{ name: string; tracks: Array<{ title: string; artist: string; videoId: string; duration?: number; cover?: string }> }> {
  // This is handled in routes using youtubei.js; keep helper signature for consistency.
  return { name: '', tracks: [] };
}
