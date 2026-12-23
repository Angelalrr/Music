import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpDown,
  BookmarkMinus,
  BookmarkPlus,
  Clock,
  Disc3,
  EyeOff,
  Globe,
  GripVertical,
  Heart,
  MoreHorizontal,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  ThumbsDown,
  Upload,
  X,
} from 'lucide-react';
import type {
  Album,
  EditorialPick,
  HomeMixCard,
  PersonalizedHomeData,
  Track,
} from '../types/music';
import { api } from '../utils/api';
import {
  extractDominantColor,
  resolveCollectionRoute,
  shufflePreserveCurrent,
} from '../utils/musicHelpers';
import { useMusicStore } from '../store/useMusicStore';
import { COUNTRY_NAMES, isSupportedCountry, useTasteProfile } from '../store/tasteProfile';
import { Artwork } from '../components/Artwork';
import { ArtistAvatar } from '../components/ArtistAvatar';
import { useNavigateToArtistCredit } from '../components/ArtistLinks';
import { HorizontalCarousel } from '../components/HorizontalCarousel';
import { MediaCard } from '../components/TrackItems';
import { HomeSkeleton } from '../components/Skeletons';
import { ExplicitBadge } from '../components/ExplicitBadge';
import { LiquidPopover, POP_ITEM, POP_SEP } from '../components/ui/LiquidPopover';

const COLD_START_GENRES = [
  'Pop',
  'Reggaetón',
  'Rock',
  'R&B',
  'Electrónica',
  'Hip-Hop',
  'Indie',
  'Salsa',
];

/* ── Home Moods (píldoras filtrables) ─────────────────────────────────── */
const BASE_MOODS = ['Todo', 'Urbano', 'Baladas', 'Pop', 'Rock', 'Electrónica', 'Descubrir'];

const MOOD_KEYWORDS: Record<string, string[]> = {
  Urbano: ['urbano', 'reggaeton', 'reggaetón', 'trap', 'latin', 'dembow', 'perreo', 'bad bunny', 'karol', 'rauw', 'feid', 'maluma', 'j balvin', 'ozuna', 'anuel', 'quevedo', 'myke', 'mora', 'arcangel', 'ñengo', 'farruko', 'manuel turizo', 'becky g', 'shakira'],
  Baladas: ['balad', 'ballad', 'love', 'amor', 'adele', 'sabrina', 'taylor', 'ed sheeran', 'coldplay', 'bruno mars', 'celine', 'sin bandera', 'camila', 'reik', 'morat', 'sebastian yatra', 'lana', 'billie', 'olivia', 'tini'],
  Pop: ['pop', 'dua', 'taylor', 'sabrina', 'ariana', 'billie', 'bruno', 'olivia', 'selena', 'katy', 'harry', 'the weeknd', 'miley', 'camila cabello', 'shawn', 'bts', 'blackpink'],
  Rock: ['rock', 'indie', 'coldplay', 'linkin', 'foo', 'arctic', 'queen', 'nirvana', 'metallica', 'green day', 'imagine dragons', 'maneskin', 'måneskin', 'evanescence', 'radiohead', 'the killers', 'twenty one'],
  Electrónica: ['electro', 'electrónica', 'dance', 'edm', 'house', 'techno', 'avicii', 'calvin', 'daft', 'david guetta', 'martin garrix', 'kygo', 'zedd', 'marshmello', 'alan walker', 'tiesto', 'chainsmokers', 'skrillex', 'armin'],
};

function moodMatches(text: string, mood: string): boolean {
  if (mood === 'Todo' || mood === 'Descubrir') return true;
  const low = text.toLowerCase();
  const keys = MOOD_KEYWORDS[mood] ?? [mood.toLowerCase()];
  return keys.some((k) => low.includes(k));
}

/* ── Reorderable section shell (drag only from the ⋮⋮ handle) ─────────── */
function SortableSection({
  id,
  editMode,
  children,
}: {
  id: string;
  editMode: boolean;
  children: React.ReactNode;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={id}
      dragListener={false}
      dragControls={controls}
      whileDrag={{ zIndex: 30, scale: 1.006 }}
      className={`relative rounded-[18px] ${editMode ? 'ex-rim px-2 py-3 ring-1 ring-[var(--ex-gold)]/25' : ''}`}
    >
      {editMode && (
        <button
          type="button"
          aria-label="Arrastrar para reordenar sección"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            controls.start(e);
          }}
          style={{ touchAction: 'none' }}
          className="absolute -left-1 top-2 z-20 hidden h-8 w-8 cursor-grab items-center justify-center rounded-full border border-[var(--ex-border)] bg-[var(--ex-surface-glass)] text-[var(--ex-gold)] shadow-md active:cursor-grabbing md:flex"
        >
          <GripVertical className="h-4 w-4" strokeWidth={2} />
        </button>
      )}
      {children}
    </Reorder.Item>
  );
}

/* ── Editorial card ───────────────────────────────────────────────────── */
function EditorialCard({ pick, onOpen }: { pick: EditorialPick; onOpen: () => void }) {
  const [rgb, setRgb] = useState<[number, number, number]>([64, 52, 60]);

  useEffect(() => {
    let active = true;
    void extractDominantColor(pick.cover, pick.title).then((c) => {
      if (active) setRgb(c);
    });
    return () => {
      active = false;
    };
  }, [pick.cover, pick.title]);

  const bandBg = `linear-gradient(180deg, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.0) 0%, rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.88) 42%, rgba(${Math.round(rgb[0] * 0.72)},${Math.round(rgb[1] * 0.72)},${Math.round(rgb[2] * 0.72)},0.98) 100%)`;

  return (
    <div className="group w-[264px] shrink-0">
      <p className="mb-1.5 truncate text-[10.5px] font-semibold tracking-[0.06em] text-[var(--ex-gold)]">
        {pick.label}
      </p>
      <button
        type="button"
        onClick={onOpen}
        className="ex-rim relative block h-[316px] w-[264px] overflow-hidden rounded-[16px] border border-[var(--ex-border)] text-left shadow-[0_10px_28px_rgba(0,0,0,0.28)] transition-transform duration-200 hover:scale-[1.012]"
      >
        <Artwork
          src={pick.cover || pick.coverHD}
          alt={pick.title}
          rounded="rounded-none"
          loading="eager"
          className="h-full w-full"
        />
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[56%]" style={{ background: bandBg }} />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 text-white">
          <div className="min-w-0">
            <p className="truncate text-[16px] font-semibold leading-snug tracking-[-0.015em]">{pick.title}</p>
            <p className="mt-0.5 truncate text-[13px] text-white/80">{pick.subtitle}</p>
          </div>
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/22 text-white backdrop-blur-md transition-transform duration-150 group-hover:scale-105 group-hover:bg-[var(--am-accent)]"
          >
            <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
          </span>
        </div>
      </button>
    </div>
  );
}

/* ── Mix card ─────────────────────────────────────────────────────────── */
function MixCard({ mix, onPlay }: { mix: HomeMixCard; onPlay: () => void }) {
  const bg = `linear-gradient(135deg, ${mix.gradient[0]} 0%, ${mix.gradient[1]} 100%)`;
  const hasQuad = mix.covers.length >= 4;

  return (
    <div className="group w-[196px] shrink-0 sm:w-[210px]">
      <button type="button" onClick={onPlay} className="block w-full text-left focus-visible:outline-[var(--am-accent)]">
        <div
          style={{ background: bg }}
          className="ex-rim relative aspect-square w-full overflow-hidden rounded-[16px] border border-[var(--ex-border)] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.22)] transition-transform duration-200 group-hover:scale-[1.015]"
        >
          {hasQuad ? (
            <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-[8px] shadow-md">
              {mix.covers.slice(0, 4).map((src, i) => (
                <Artwork key={`${mix.id}-c-${i}`} src={src} alt={mix.title} rounded="rounded-[4px]" className="h-full w-full" />
              ))}
            </div>
          ) : mix.covers[0] ? (
            <Artwork src={mix.covers[0]} alt={mix.title} rounded="rounded-[8px]" className="h-full w-full shadow-md" />
          ) : null}

          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
          <span className="absolute bottom-2.5 left-3 right-12 truncate text-[14px] font-bold tracking-[-0.015em] text-white drop-shadow">
            {mix.title}
          </span>
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/24 text-white backdrop-blur-md transition-transform duration-150 group-hover:scale-105 group-hover:bg-[var(--am-accent)]"
          >
            <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
          </span>
        </div>
        <div className="mt-2 min-w-0">
          <p className="truncate text-[13.5px] font-semibold leading-snug text-[var(--ex-text)] group-hover:underline">
            {mix.title}
          </p>
          <p className="truncate text-[12.5px] leading-snug text-[var(--ex-text-2)]">{mix.subtitle}</p>
        </div>
      </button>
    </div>
  );
}

/* ── Quick pick row (Hits matrix) ─────────────────────────────────────── */
function QuickPickRow({
  track,
  contextQueue,
  onMore,
}: {
  track: Track;
  contextQueue: Track[];
  onMore: (e: React.MouseEvent) => void;
}) {
  const currentId = useMusicStore((s) => s.currentTrack?.videoId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const playTrack = useMusicStore((s) => s.playTrack);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const active = currentId === track.videoId;

  const handlePlay = () => {
    if (active) togglePlayPause();
    else playTrack(track, contextQueue, 'home');
  };

  return (
    <div
      className={`group flex min-w-0 items-center gap-3 border-t border-[var(--am-border)] px-1 py-2 transition-colors hover:bg-[var(--am-surface-hover)] ${
        active ? 'bg-[var(--am-surface)]' : ''
      }`}
    >
      <button
        type="button"
        onClick={handlePlay}
        aria-label={active && isPlaying ? `Pausar ${track.title}` : `Reproducir ${track.title}`}
        className="relative shrink-0"
      >
        <Artwork src={track.cover} alt={track.title} rounded="rounded-[8px]" className="h-11 w-11 shadow-sm" />
      </button>

      <div className="min-w-0 flex-1">
        <button type="button" onClick={handlePlay} className="flex max-w-full items-center gap-1.5 text-left">
          <span
            className={`truncate text-[13.5px] font-semibold leading-tight ${
              active ? 'text-[var(--am-accent)]' : 'text-[var(--ex-text)]'
            }`}
          >
            {track.title}
          </span>
          {track.isExplicit && <ExplicitBadge />}
        </button>
        <p className="mt-0.5 truncate text-[12px] leading-tight text-[var(--ex-text-2)]">{track.artist}</p>
      </div>

      <button
        type="button"
        onClick={onMore}
        aria-label={`Opciones para ${track.title}`}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ex-text-2)] opacity-0 transition-opacity hover:bg-[var(--am-surface)] hover:text-[var(--ex-text)] group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
      </button>
    </div>
  );
}

/* ── Types for per-card actions ───────────────────────────────────────── */
type HiddenMap = Record<string, string[]>;
const ORDER_KEY = 'am-home-order-v1';
const HIDDEN_KEY = 'am-home-hidden-v1';
const NOT_INTERESTED_KEY = 'am-home-not-interested-v1';

const DEFAULT_ORDER = [
  'shortcuts',
  'picks',
  'onrepeat',
  'mixes',
  'quick',
  'forgotten',
  'artists',
  'albums',
  'stations',
  'hits',
  'releases',
  'trending',
  'playlists',
  'recent',
];

interface CardMenuState {
  x: number;
  y: number;
  sectionId: string;
  type: 'track' | 'album' | 'artist' | 'mix';
  itemKey: string;
  title: string;
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const trackKey = (t: Track) => t.videoId || `${t.artist}|${t.title}`;
const albumKey = (a: Album) => a.browseId || `${a.artist}|${a.title}`;
const artistKey = (a: { browseId?: string; name: string }) => a.browseId || a.name;

export function HomePage() {
  const [data, setData] = useState<PersonalizedHomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [genreDraft, setGenreDraft] = useState<string[]>([]);
  const [mood, setMood] = useState('Todo');
  const [editMode, setEditMode] = useState(false);
  const [order, setOrder] = useState<string[]>(() => {
    const saved = readJSON<string[]>(ORDER_KEY, []);
    const valid = saved.filter((id) => DEFAULT_ORDER.includes(id));
    return [...valid, ...DEFAULT_ORDER.filter((id) => !valid.includes(id))];
  });
  const [hidden, setHidden] = useState<HiddenMap>(() => readJSON<HiddenMap>(HIDDEN_KEY, {}));
  const [notInterested, setNotInterested] = useState<string[]>(() =>
    readJSON<string[]>(NOT_INTERESTED_KEY, [])
  );
  const [cardMenu, setCardMenu] = useState<CardMenuState | null>(null);

  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const createStation = useMusicStore((s) => s.createStation);
  const openModal = useMusicStore((s) => s.openModal);
  const libraryAlbums = useMusicStore((s) => s.libraryAlbums);
  const toggleLibraryAlbum = useMusicStore((s) => s.toggleLibraryAlbum);

  const recentTracks = useMusicStore((s) => s.recentTracks);
  const recentSearches = useMusicStore((s) => s.recentSearches);
  const favorites = useMusicStore((s) => s.favorites);
  const goToArtist = useNavigateToArtistCredit();

  const countryOverride = useTasteProfile((s) => s.countryOverride);
  const detectedCountry = useTasteProfile((s) => s.detectedCountry);
  const lastGeoCheckTs = useTasteProfile((s) => s.lastGeoCheckTs);
  const preferredGenres = useTasteProfile((s) => s.preferredGenres);
  const coldStartDismissed = useTasteProfile((s) => s.coldStartDismissed);
  const historyTracks = useTasteProfile((s) => s.tracks);
  const setDetectedCountry = useTasteProfile((s) => s.setDetectedCountry);
  const setPreferredGenres = useTasteProfile((s) => s.setPreferredGenres);
  const dismissColdStart = useTasteProfile((s) => s.dismissColdStart);
  const buildSnapshot = useTasteProfile((s) => s.buildSnapshot);

  const effectiveCountry = countryOverride ?? detectedCountry;
  const editScrollRef = useRef<HTMLDivElement | null>(null);

  // Persist order / hidden / not interested
  useEffect(() => {
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(order));
    } catch {
      // ignore quota
    }
  }, [order]);
  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    } catch {
      // ignore
    }
  }, [hidden]);
  useEffect(() => {
    try {
      localStorage.setItem(NOT_INTERESTED_KEY, JSON.stringify(notInterested));
    } catch {
      // ignore
    }
  }, [notInterested]);

  // Detect country once per 24h when no manual override is set
  useEffect(() => {
    if (countryOverride) return;
    if (Date.now() - lastGeoCheckTs < 24 * 60 * 60 * 1000 && lastGeoCheckTs > 0) return;
    const ctrl = new AbortController();
    api
      .geo(ctrl.signal)
      .then((res) => {
        if (res.country && isSupportedCountry(res.country)) {
          setDetectedCountry(res.country);
        }
      })
      .catch(() => {
        // Silent fallback to timezone detection
      });
    return () => ctrl.abort();
  }, [countryOverride, lastGeoCheckTs, setDetectedCountry]);

  const load = useCallback(
    (forceRefresh = false, signal?: AbortSignal) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const snapshot = buildSnapshot({ recentSearches, favorites });
      api
        .personalizedHome({ ...snapshot, favorites: favorites.slice(0, 20), forceRefresh }, signal)
        .then((res) => {
          setData(res);
          setLoading(false);
          setRefreshing(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'No se pudo cargar el catálogo.');
          setLoading(false);
          setRefreshing(false);
        });
    },
    [buildSnapshot, favorites, recentSearches]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(false, controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCountry, preferredGenres.join(',')]);

  const toggleDraftGenre = (g: string) => {
    setGenreDraft((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : prev.length < 3 ? [...prev, g] : prev
    );
  };

  /* ── Card menu helpers ── */
  const openCardMenu = (
    e: React.MouseEvent,
    sectionId: string,
    type: CardMenuState['type'],
    itemKey: string,
    title: string
  ) => {
    e.stopPropagation();
    setCardMenu({
      x: e.clientX || 12,
      y: e.clientY || 12,
      sectionId,
      type,
      itemKey,
      title,
    });
  };

  const hideFromSection = (sectionId: string, type: string, key: string) => {
    setHidden((prev) => {
      const list = prev[sectionId] ?? [];
      return { ...prev, [sectionId]: Array.from(new Set([...list, `${type}:${key}`])) };
    });
  };

  const markNotInterested = (type: string, key: string) => {
    setNotInterested((prev) => Array.from(new Set([...prev, `${type}:${key}`])));
  };

  const isCardHidden = (sectionId: string, type: string, key: string) =>
    Boolean(hidden[sectionId]?.includes(`${type}:${key}`)) ||
    notInterested.includes(`${type}:${key}`);

  const resetOrder = () => setOrder([...DEFAULT_ORDER]);

  /* ── Data-derived collections (computed even while loading skeleton) ── */
  const moodPills = useMemo(() => {
    const extra = preferredGenres.filter(
      (g) => !BASE_MOODS.some((m) => m.toLowerCase() === g.toLowerCase())
    );
    return Array.from(new Set([...BASE_MOODS, ...extra]));
  }, [preferredGenres]);

  /* ── Hooks: derived collections (safe while data is still null) ─────── */
  const discoveryTracks = useMemo(() => {
    if (!data) return [];
    const seen = new Set(data.onRepeat.map(trackKey));
    if (mood !== 'Todo' && mood !== 'Descubrir') {
      // keep the discovery list broad regardless of mood
    }
    const pool = [
      ...(data.becauseOfArtist?.tracks ?? []),
      ...data.globalTrending,
      ...data.quickPicks,
    ];
    const out: Track[] = [];
    const ids = new Set<string>();
    for (const t of pool) {
      const k = trackKey(t);
      if (ids.has(k) || seen.has(k)) continue;
      ids.add(k);
      out.push(t);
      if (out.length >= 14) break;
    }
    return out;
  }, [data]);

  const dailyMixes: HomeMixCard[] = useMemo(() => {
    if (!data) return [];
    const list = data.mixes.filter((m) => m.id !== 'mix-discovery-local');
    if (discoveryTracks.length >= 3) {
      const covers = Array.from(new Set(discoveryTracks.map((t) => t.cover).filter(Boolean))).slice(0, 4);
      list.push({
        id: 'mix-discovery-local',
        title: 'Mix Descubrimiento',
        subtitle: 'Canciones nuevas fuera de tu bucle',
        description: 'Temas que aún no escuchas, elegidos por tu perfil.',
        gradient: ['#1f7a62', '#e6c27a'],
        covers,
        tracks: discoveryTracks,
      });
    }
    return list;
  }, [data, discoveryTracks]);

  const forgottenFavorites = useMemo(() => {
    const cutoff = Date.now() - 14 * 86_400_000;
    return Object.values(historyTracks)
      .filter((r) => r.track.videoId && r.lastTs > 0 && r.lastTs < cutoff && r.skipCount < 2)
      .sort((a, b) => b.plays - a.plays || b.lastTs - a.lastTs)
      .map((r) => r.track)
      .filter((t) => !isCardHidden('forgotten', 'track', trackKey(t)))
      .slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyTracks, hidden, notInterested]);

  const stations = useMemo(() => {
    if (!data) return [];
    const pool: Track[] = [
      ...data.quickPicks,
      ...data.countryHits,
      ...data.globalTrending,
      ...data.mixes.flatMap((m) => m.tracks),
    ];
    const seen = new Set<string>();
    const out: Array<{ name: string; cover: string; track: Track }> = [];
    for (const ar of data.recommendedArtists ?? []) {
      const k = ar.name.toLowerCase();
      if (seen.has(k)) continue;
      const track = pool.find((t) => t.artist.toLowerCase().includes(ar.name.toLowerCase()));
      if (!track) continue;
      seen.add(k);
      out.push({ name: ar.name, cover: ar.cover || track.cover, track });
      if (out.length >= 8) break;
    }
    for (const tr of data.mixes.flatMap((m) => m.tracks)) {
      if (out.length >= 10) break;
      const k = tr.artist.toLowerCase();
      if (!k || Array.from(seen).some((s) => k.includes(s) || s.includes(k))) continue;
      seen.add(k);
      out.push({ name: tr.artist, cover: tr.cover, track: tr });
    }
    return out.filter((s) => !isCardHidden('stations', 'artist', s.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, hidden, notInterested]);

  if (loading && !data) return <HomeSkeleton />;

  if (error && !data) {
    return (
      <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
        <AlertCircle className="mb-3 h-9 w-9 text-[var(--ex-gold)]" strokeWidth={1.6} />
        <h2 className="text-lg font-bold text-[var(--ex-text)]">No se pudo cargar Inicio</h2>
        <p className="mt-1 max-w-sm text-[13.5px] text-[var(--ex-text-2)]">
          {error || 'Intenta nuevamente en unos segundos.'}
        </p>
        <button
          type="button"
          onClick={() => load(true)}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--am-accent)] px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-[var(--am-accent-hover)]"
        >
          <RotateCcw className="h-4 w-4" strokeWidth={2} />
          Reintentar
        </button>
      </div>
    );
  }

  if (!data) return null;

  const countryLabel = data.countryName || COUNTRY_NAMES[effectiveCountry] || 'Perú';
  const showColdStartBanner = data.isColdStart && !coldStartDismissed && preferredGenres.length === 0;

  /* ── Mood-filtered shelves ── */
  const filterTracks = (tracks: Track[]) =>
    mood === 'Todo' || mood === 'Descubrir'
      ? tracks
      : tracks.filter((t) => moodMatches(`${t.title} ${t.artist} ${t.album ?? ''}`, mood));
  const filterArtists = <T extends { name: string }>(artists: T[]) =>
    mood === 'Todo' || mood === 'Descubrir'
      ? artists
      : artists.filter((a) => moodMatches(a.name, mood));
  const filterAlbums = (albums: Album[]) =>
    mood === 'Todo' || mood === 'Descubrir'
      ? albums
      : albums.filter((a) => moodMatches(`${a.title} ${a.artist}`, mood));

  const onRepeatTracks = filterTracks(data.onRepeat);
  const quickPicks = filterTracks(data.quickPicks);
  const recArtists = filterArtists(data.recommendedArtists ?? []);
  const recAlbums = filterAlbums(data.recommendedAlbums ?? []);
  const countryHits = filterTracks(data.countryHits);
  const globalTrending = filterTracks(data.globalTrending);

  const visiblePicks =
    mood === 'Todo' || mood === 'Descubrir'
      ? data.picks
      : data.picks.filter((p) => moodMatches(`${p.title} ${p.subtitle} ${p.label}`, mood));

  /* ── Shortcuts 2×3 ── */
  const playRandom = () => {
    const pool = favorites.length >= 2 ? favorites : recentTracks.length >= 2 ? recentTracks : data.quickPicks;
    if (pool.length === 0) return;
    const rand = Math.floor(Math.random() * pool.length);
    const shuffled = shufflePreserveCurrent(pool, rand);
    playTrack(shuffled[0], shuffled, 'home');
  };

  const shortcuts: Array<{
    id: string;
    label: string;
    sub: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      id: 'liked',
      label: 'Canciones que te gustan',
      sub: favorites.length === 1 ? '1 canción' : `${favorites.length} canciones`,
      icon: <Heart className="h-5 w-5" strokeWidth={1.9} />,
      onClick: () => navigate({ name: 'favorites' }),
    },
    {
      id: 'recents',
      label: 'Recientes',
      sub: 'Lo último que escuchaste',
      icon: <Clock className="h-5 w-5" strokeWidth={1.9} />,
      onClick: () => navigate({ name: 'recents' }),
    },
    {
      id: 'shuffle',
      label: 'Aleatorio',
      sub: 'Todo tu gusto en desorden',
      icon: <Shuffle className="h-5 w-5" strokeWidth={1.9} />,
      onClick: playRandom,
    },
    {
      id: 'mix',
      label: 'Mix para ti',
      sub: dailyMixes[0]?.title ?? 'Hecho con tu perfil',
      icon: <Sparkles className="h-5 w-5" strokeWidth={1.9} />,
      onClick: () => {
        const m = dailyMixes[0];
        if (m?.tracks[0]) playTrack(m.tracks[0], m.tracks, 'mix');
      },
    },
    {
      id: 'albums',
      label: 'Álbumes guardados',
      sub: `${libraryAlbums.length} en tu biblioteca`,
      icon: <Disc3 className="h-5 w-5" strokeWidth={1.9} />,
      onClick: () => navigate({ name: 'library-albums' }),
    },
    {
      id: 'import',
      label: 'Importar playlist',
      sub: 'YouTube, Spotify o CSV',
      icon: <Upload className="h-5 w-5" strokeWidth={1.9} />,
      onClick: () => openModal({ type: 'import-playlist' }),
    },
  ];

  /* ── Section renderers ── */
  const moreForTrack = (sectionId: string, track: Track) => (e: React.MouseEvent) =>
    openCardMenu(e, sectionId, 'track', trackKey(track), track.title);
  const moreForAlbum = (sectionId: string, alb: Album) => (e: React.MouseEvent) =>
    openCardMenu(e, sectionId, 'album', albumKey(alb), alb.title);

  const renderSection = (id: string): React.ReactNode => {
    switch (id) {
      case 'shortcuts':
        return (
          <section aria-label="Atajos rápidos">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {shortcuts.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={sc.onClick}
                  className="ex-rim group flex items-center gap-3 rounded-[16px] border border-[var(--ex-border)] bg-[var(--am-surface)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--am-surface-hover)] active:scale-[0.99]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--am-accent-soft)] text-[var(--ex-gold)]">
                    {sc.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-[var(--ex-text)]">
                      {sc.label}
                    </span>
                    <span className="block truncate text-[11.5px] text-[var(--ex-text-2)]">{sc.sub}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        );

      case 'picks':
        if (visiblePicks.length === 0) return null;
        return (
          <HorizontalCarousel title="Selecciones principales" gapClass="gap-4">
            {visiblePicks.map((pick, idx) => (
              <EditorialCard
                key={`${pick.id || pick.targetId}-${idx}`}
                pick={pick}
                onOpen={() => {
                  if (pick.kind === 'track' && pick.track) {
                    playTrack(pick.track, [pick.track], 'home');
                  } else if (pick.kind === 'album') {
                    navigate(
                      resolveCollectionRoute(pick.targetId, 'album', {
                        title: pick.title,
                        artist: pick.subtitle,
                      })
                    );
                  } else if (pick.kind === 'playlist') {
                    navigate(
                      resolveCollectionRoute(pick.targetId, 'playlist', {
                        title: pick.title,
                        artist: pick.subtitle,
                      })
                    );
                  }
                }}
              />
            ))}
          </HorizontalCarousel>
        );

      case 'onrepeat': {
        const tracks = onRepeatTracks.filter((t) => !isCardHidden('onrepeat', 'track', trackKey(t)));
        if (tracks.length < 2) return null;
        return (
          <HorizontalCarousel title="En bucle / Vuelve a escuchar" gapClass="gap-4">
            {tracks.map((t, idx) => (
              <MediaCard
                key={`rep-${trackKey(t)}-${idx}`}
                title={t.title}
                subtitle={t.artist}
                cover={t.cover}
                isExplicit={t.isExplicit}
                onClick={() => playTrack(t, tracks, 'home')}
                onPlayClick={() => playTrack(t, tracks, 'home')}
                onMoreClick={moreForTrack('onrepeat', t)}
              />
            ))}
          </HorizontalCarousel>
        );
      }

      case 'mixes': {
        const mixes = dailyMixes.filter((m) => !isCardHidden('mixes', 'mix', m.id));
        if (mixes.length === 0) return null;
        return (
          <HorizontalCarousel title="Mixes diarios para ti" gapClass="gap-4">
            {mixes.map((mix) => (
              <MixCard
                key={mix.id}
                mix={mix}
                onPlay={() => {
                  if (mix.tracks[0]) playTrack(mix.tracks[0], mix.tracks, 'mix');
                }}
              />
            ))}
          </HorizontalCarousel>
        );
      }

      case 'quick':
        if (quickPicks.length === 0) return null;
        return (
          <section>
            <h2 className="mb-2 text-[19px] font-bold tracking-[-0.02em] text-[var(--ex-text)]">
              Selecciones rápidas para ti
            </h2>
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              {quickPicks
                .filter((t) => !isCardHidden('quick', 'track', trackKey(t)))
                .slice(0, 12)
                .map((track, idx) => (
                  <QuickPickRow
                    key={`${track.videoId || track.title}-${idx}`}
                    track={track}
                    contextQueue={quickPicks}
                    onMore={moreForTrack('quick', track)}
                  />
                ))}
            </div>
          </section>
        );

      case 'forgotten':
        if (forgottenFavorites.length < 2) return null;
        return (
          <HorizontalCarousel title="Favoritos olvidados" gapClass="gap-4">
            {forgottenFavorites.map((t, idx) => (
              <MediaCard
                key={`forg-${trackKey(t)}-${idx}`}
                title={t.title}
                subtitle={t.artist}
                cover={t.cover}
                isExplicit={t.isExplicit}
                onClick={() => playTrack(t, forgottenFavorites, 'home')}
                onPlayClick={() => playTrack(t, forgottenFavorites, 'home')}
                onMoreClick={moreForTrack('forgotten', t)}
              />
            ))}
          </HorizontalCarousel>
        );

      case 'artists': {
        const artists = recArtists.filter((ar) => !isCardHidden('artists', 'artist', artistKey(ar)));
        if (artists.length === 0) return null;
        return (
          <HorizontalCarousel title="Artistas recomendados para ti" gapClass="gap-5">
            {artists.map((ar, idx) => (
              <div key={`rec-ar-${artistKey(ar)}-${idx}`} className="group relative w-[138px] shrink-0 sm:w-[152px]">
                <button
                  type="button"
                  onClick={() => void goToArtist({ name: ar.name, browseId: ar.browseId }, false)}
                  className="flex w-full flex-col items-center gap-2.5 text-center"
                >
                  <div className="transition-transform duration-150 group-hover:scale-[1.03]">
                    <ArtistAvatar
                      name={ar.name}
                      src={ar.cover}
                      sizeClass="h-[138px] w-[138px] sm:h-[152px] sm:w-[152px]"
                    />
                  </div>
                  <div className="w-full min-w-0">
                    <p className="truncate text-[13.5px] font-semibold leading-snug text-[var(--ex-text)] group-hover:underline">
                      {ar.name}
                    </p>
                    <p className="truncate text-[12px] text-[var(--ex-text-2)]">
                      {ar.subscribers || 'Artista'}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Más opciones de ${ar.name}`}
                  onClick={(e) => openCardMenu(e, 'artists', 'artist', artistKey(ar), ar.name)}
                  className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/70 group-hover:opacity-100 max-md:opacity-100"
                >
                  <MoreHorizontal className="h-4 w-4" strokeWidth={2.2} />
                </button>
              </div>
            ))}
          </HorizontalCarousel>
        );
      }

      case 'albums': {
        const albums = recAlbums.filter((a) => !isCardHidden('albums', 'album', albumKey(a)));
        if (albums.length === 0) return null;
        return (
          <HorizontalCarousel title="Álbumes recomendados para ti" gapClass="gap-4">
            {albums.map((alb, idx) => (
              <MediaCard
                key={`rec-alb-${albumKey(alb)}-${idx}`}
                title={alb.title}
                subtitle={[alb.artist, alb.year].filter(Boolean).join(' · ') || alb.type}
                cover={alb.cover}
                isExplicit={alb.isExplicit}
                onClick={() =>
                  navigate(
                    resolveCollectionRoute(alb.browseId, 'album', {
                      title: alb.title,
                      artist: alb.artist,
                    })
                  )
                }
                onMoreClick={moreForAlbum('albums', alb)}
              />
            ))}
          </HorizontalCarousel>
        );
      }

      case 'stations':
        if (stations.length === 0) return null;
        return (
          <section>
            <h2 className="mb-2 text-[19px] font-bold tracking-[-0.02em] text-[var(--ex-text)]">
              Estaciones para ti
            </h2>
            <HorizontalCarousel title="" gapClass="gap-4">
              {stations.map((st, stIdx) => (
                <div key={`${st.name}-${stIdx}`} className="group relative w-[168px] shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playTrack(st.track, [st.track], 'mix');
                      void createStation({ track: st.track });
                    }}
                    className="block w-full text-left"
                  >
                    <div className="ex-rim relative aspect-square w-full overflow-hidden rounded-[16px] border border-[var(--ex-border)] shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-transform duration-200 group-hover:scale-[1.015]">
                      <Artwork src={st.cover} alt={st.name} rounded="rounded-none" className="h-full w-full" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                      <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/40 px-2.5 py-1 text-[10.5px] font-semibold text-white backdrop-blur-md">
                        <Radio className="h-3 w-3 text-[var(--ex-gold)]" strokeWidth={2.2} />
                        Estación
                      </span>
                      <span className="absolute bottom-3 left-3 right-12 truncate text-[13.5px] font-bold text-white">
                        {st.name}
                      </span>
                      <span className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/22 text-white backdrop-blur-md transition-transform duration-150 group-hover:scale-105">
                        <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Ocultar estación ${st.name}`}
                    onClick={(e) => openCardMenu(e, 'stations', 'artist', st.name, `Estación ${st.name}`)}
                    className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/70 group-hover:opacity-100 max-md:opacity-100"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={2.2} />
                  </button>
                </div>
              ))}
            </HorizontalCarousel>
          </section>
        );

      case 'hits': {
        const tracks = countryHits.filter((t) => !isCardHidden('hits', 'track', trackKey(t)));
        if (tracks.length === 0) return null;
        return (
          <section>
            <h2 className="mb-2 text-[19px] font-bold tracking-[-0.02em] text-[var(--ex-text)]">
              Éxitos en {countryLabel}
            </h2>
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              {tracks.slice(0, 12).map((track, idx) => (
                <QuickPickRow
                  key={`${track.videoId || track.title}-${idx}`}
                  track={track}
                  contextQueue={tracks}
                  onMore={moreForTrack('hits', track)}
                />
              ))}
            </div>
          </section>
        );
      }

      case 'releases': {
        const shownIds = new Set(recAlbums.map((a) => albumKey(a)));
        const distinctReleases = filterAlbums(
          data.newReleases.filter((a) => !shownIds.has(albumKey(a)))
        ).filter((a) => !isCardHidden('releases', 'album', albumKey(a)));
        if (distinctReleases.length === 0) return null;
        return (
          <HorizontalCarousel title="Nuevos lanzamientos" gapClass="gap-4">
            {distinctReleases.map((alb, idx) => (
              <MediaCard
                key={`${albumKey(alb)}-${idx}`}
                title={alb.title}
                subtitle={[alb.artist, alb.year].filter(Boolean).join(' · ') || alb.type}
                cover={alb.cover}
                isExplicit={alb.isExplicit}
                onClick={() =>
                  navigate(
                    resolveCollectionRoute(alb.browseId, 'album', {
                      title: alb.title,
                      artist: alb.artist,
                    })
                  )
                }
                onMoreClick={moreForAlbum('releases', alb)}
              />
            ))}
          </HorizontalCarousel>
        );
      }

      case 'trending': {
        const tracks = globalTrending.filter((t) => !isCardHidden('trending', 'track', trackKey(t)));
        if (tracks.length === 0) return null;
        return (
          <section>
            <h2 className="mb-2 text-[19px] font-bold tracking-[-0.02em] text-[var(--ex-text)]">
              Tendencias globales
            </h2>
            <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
              {tracks.slice(0, 12).map((track, idx) => (
                <QuickPickRow
                  key={`${track.videoId || track.title}-${idx}`}
                  track={track}
                  contextQueue={tracks}
                  onMore={moreForTrack('trending', track)}
                />
              ))}
            </div>
          </section>
        );
      }

      case 'playlists':
        if (data.editorialPlaylists.length === 0) return null;
        return (
          <HorizontalCarousel title="Playlists para ti" gapClass="gap-4">
            {data.editorialPlaylists.map((pl, idx) => (
              <MediaCard
                key={`${pl.playlistId || pl.title}-${idx}`}
                title={pl.title}
                subtitle={pl.author}
                cover={pl.cover}
                onClick={() =>
                  navigate(
                    resolveCollectionRoute(pl.playlistId, 'playlist', {
                      title: pl.title,
                      artist: pl.author,
                    })
                  )
                }
              />
            ))}
          </HorizontalCarousel>
        );

      case 'recent':
        if (recentTracks.length === 0) return null;
        return (
          <HorizontalCarousel title="Escuchado recientemente" gapClass="gap-4">
            {recentTracks
              .filter((t) => !isCardHidden('recent', 'track', trackKey(t)))
              .slice(0, 12)
              .map((t, idx) => (
                <MediaCard
                  key={`${trackKey(t)}-${idx}`}
                  title={t.title}
                  subtitle={t.artist}
                  cover={t.cover}
                  isExplicit={t.isExplicit}
                  onClick={() => playTrack(t, recentTracks, 'home')}
                  onPlayClick={() => playTrack(t, recentTracks, 'home')}
                  onMoreClick={moreForTrack('recent', t)}
                />
              ))}
          </HorizontalCarousel>
        );

      default:
        return null;
    }
  };

  const visibleSections = order.filter((id) => {
    const node = renderSection(id);
    return node !== null && node !== undefined && node !== false;
  });

  return (
    <div ref={editScrollRef} className="pb-36 pt-1">
      {/* Header: greeting + active country + refresh + reorder */}
      <div className="mb-4 flex items-end justify-between gap-3 border-b border-[var(--am-border)] pb-3">
        <div className="min-w-0">
          <h1 className="truncate text-[32px] font-bold leading-tight tracking-[-0.03em] text-[var(--ex-text)] sm:text-[34px]">
            {data.greeting || 'Inicio'}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--ex-text-2)]">
            <Globe className="h-3.5 w-3.5 text-[var(--ex-gold)]" strokeWidth={1.9} />
            <span>{countryLabel}</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v);
            }}
            aria-pressed={editMode}
            className={`hidden h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors md:inline-flex ${
              editMode
                ? 'border-[var(--ex-gold)]/40 bg-[var(--ex-gold-tint)] text-[var(--ex-gold)]'
                : 'border-[var(--am-border)] bg-[var(--am-surface)] text-[var(--ex-text-2)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]'
            }`}
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={2} />
            {editMode ? 'Listo' : 'Ordenar inicio'}
          </button>
          {editMode && (
            <button
              type="button"
              onClick={resetOrder}
              className="hidden h-9 items-center gap-1.5 rounded-full border border-[var(--am-border)] bg-[var(--am-surface)] px-3 text-[12.5px] font-semibold text-[var(--ex-text-2)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)] md:inline-flex"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              Restablecer orden
            </button>
          )}
          <button
            type="button"
            onClick={() => load(true)}
            disabled={refreshing}
            aria-label="Actualizar recomendaciones"
            title="Actualizar recomendaciones"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--am-border)] bg-[var(--am-surface)] text-[var(--ex-text-2)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin text-[var(--am-accent)]' : ''}`}
              strokeWidth={2}
            />
          </button>
        </div>
      </div>

      {/* Home Moods: filterable pills */}
      <div className="no-scrollbar -mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
        {moodPills.map((m) => {
          const active = mood === m;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={active}
              onClick={() => setMood(m)}
              className={`shrink-0 rounded-full border px-4 py-1.5 text-[12.5px] font-semibold transition-colors ${
                active
                  ? 'border-[var(--am-accent)]/50 bg-[var(--am-accent-soft)] text-[var(--ex-text)]'
                  : 'border-[var(--ex-border)] bg-[var(--am-surface)] text-[var(--ex-text-2)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]'
              }`}
              style={active ? { boxShadow: 'var(--ex-rim-top)' } : undefined}
            >
              {m}
            </button>
          );
        })}
        {mood !== 'Todo' && (
          <button
            type="button"
            onClick={() => setMood('Todo')}
            className="flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-semibold text-[var(--ex-text-3)] hover:text-[var(--ex-text)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.2} />
            Limpiar
          </button>
        )}
      </div>

      {/* Optional dismissible Cold Start 3-genre picker */}
      {showColdStartBanner && (
        <section
          aria-label="Personalizar inicio"
          className="ex-rim mb-8 rounded-[18px] border border-[var(--ex-border)] bg-[var(--am-surface)] p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-[var(--ex-text)]">
                Afina tu Inicio en segundos
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--ex-text-2)]">
                Elige hasta 3 géneros favoritos para personalizar tus recomendaciones desde hoy.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissColdStart}
              aria-label="Ocultar sugerencia de géneros"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ex-text-3)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--ex-text)]"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {COLD_START_GENRES.map((genre) => {
              const active = genreDraft.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleDraftGenre(genre)}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--am-accent)] text-white'
                      : 'border border-[var(--am-border)] bg-[var(--am-surface)] text-[var(--ex-text-2)] hover:text-[var(--ex-text)]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
          {genreDraft.length > 0 && (
            <div className="mt-3.5">
              <button
                type="button"
                onClick={() => setPreferredGenres(genreDraft)}
                className="rounded-full bg-[var(--am-accent)] px-4 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
              >
                Guardar preferencias ({genreDraft.length}/3)
              </button>
            </div>
          )}
        </section>
      )}

      {editMode && (
        <p className="mb-3 hidden text-[12px] text-[var(--ex-text-3)] md:block">
          Arrastra el asa ⋮⋮ de cada sección para cambiar su orden. El orden se guarda en este dispositivo.
        </p>
      )}

      {/* Reorderable shelves */}
      <Reorder.Group
        axis="y"
        values={order}
        onReorder={(next) => setOrder(next as string[])}
        className="space-y-10"
        style={{ listStyle: 'none', padding: 0, margin: 0 }}
      >
        {visibleSections.map((id) => (
          <SortableSection key={id} id={id} editMode={editMode}>
            {renderSection(id)}
          </SortableSection>
        ))}
      </Reorder.Group>

      {/* Per-card menu: Ocultar de esta sección / No me interesa */}
      {cardMenu && (
        <LiquidPopover
          open={Boolean(cardMenu)}
          onClose={() => setCardMenu(null)}
          anchor={{ x: cardMenu.x, y: cardMenu.y }}
          placement="cursor"
          width={248}
          estHeight={112}
          role="menu"
          dataAttrs={{ 'data-card-menu': 'true' }}
          testId="home-card-menu"
        >
          <p className="truncate px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--ex-text-3)]">
            {cardMenu.title}
          </p>
          <button
            type="button"
            role="menuitem"
            className={POP_ITEM}
            onClick={() => {
              hideFromSection(cardMenu.sectionId, cardMenu.type, cardMenu.itemKey);
              setCardMenu(null);
            }}
          >
            <EyeOff strokeWidth={1.85} />
            <span>Ocultar de esta sección</span>
          </button>
          <div className={POP_SEP} />
          <button
            type="button"
            role="menuitem"
            className={POP_ITEM}
            onClick={() => {
              markNotInterested(cardMenu.type, cardMenu.itemKey);
              setCardMenu(null);
            }}
          >
            <ThumbsDown strokeWidth={1.85} />
            <span>No me interesa</span>
          </button>
        </LiquidPopover>
      )}
    </div>
  );
}
