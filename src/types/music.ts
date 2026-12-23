export interface ArtistCredit {
  name: string;
  browseId?: string;
}

export type PlaybackOrigin =
  | 'home'
  | 'search'
  | 'playlist'
  | 'album'
  | 'artist'
  | 'mix'
  | 'library'
  | 'recent';

export interface Track {
  videoId: string;
  queueUid?: string;
  title: string;
  artist: string;
  artistId?: string;
  artists?: ArtistCredit[];
  album?: string;
  albumId?: string;
  duration: number;
  durationText: string;
  cover: string;
  coverHD: string;
  isExplicit: boolean;
  isSmartRec?: boolean;
  queueSource?: 'library' | 'smart_shuffle' | 'auto_continue';
  bpm?: number;
  rank?: number;
  reason?: string;
}

export interface Album {
  browseId: string;
  title: string;
  artist: string;
  artistId?: string;
  year?: string;
  type: string;
  cover: string;
  coverHD: string;
  isExplicit: boolean;
}

export interface AlbumDetail extends Album {
  description?: string;
  meta?: string;
  trackCount: number;
  totalDuration: number;
  totalDurationText: string;
  tracks: Track[];
}

export interface Artist {
  browseId: string;
  name: string;
  subscribers?: string;
  cover: string;
  coverHD?: string;
}

export interface ArtistDetail extends Artist {
  description?: string;
  banner: string;
  topSongs: Track[];
  albums: Album[];
  singles: Album[];
}

export interface Playlist {
  playlistId: string;
  title: string;
  author: string;
  itemCount?: string;
  cover: string;
  coverHD?: string;
}

export interface PlaylistDetail extends Playlist {
  description?: string;
  trackCount: number;
  totalDuration: number;
  totalDurationText: string;
  tracks: Track[];
}

export interface EditorialPick {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  cover: string;
  coverHD: string;
  kind: 'track' | 'album' | 'playlist';
  targetId: string;
  track?: Track;
}

export type CountryCode =
  | 'PE'
  | 'MX'
  | 'AR'
  | 'CO'
  | 'CL'
  | 'ES'
  | 'US'
  | 'BR'
  | 'JP'
  | 'KR';

export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'late_night';

export interface TasteArtistSummary {
  name: string;
  browseId?: string;
  score: number;
}

export interface TasteSnapshot {
  topTracks7d: Track[];
  topTracksAll: Track[];
  onRepeatTracks: Track[];
  topArtists: TasteArtistSummary[];
  skippedIds: string[];
  recentSearches: string[];
  preferredGenres: string[];
  favoritesCount: number;
  totalCompletedPlays: number;
  timeBucket: TimeBucket;
  isWeekend: boolean;
  country: CountryCode;
}

export interface HomeMixCard {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  gradient: [string, string];
  covers: string[];
  tracks: Track[];
}

export interface HomeData {
  picks: EditorialPick[];
  regionalHits: Track[];
  trending: Track[];
  newAlbums: Album[];
  playlists: Playlist[];
}

export interface CategoryTileItem {
  id: string;
  name: string;
  query: string;
  color: string;
  colorEnd?: string;
  duotone?: boolean;
  imageUrl: string;
  fallbackImageUrl: string;
}

export interface ResolvedArtistAvatarItem {
  browseId?: string;
  avatarUrl: string;
}

export interface PersonalizedHomeData {
  greeting: string;
  country: CountryCode;
  countryName: string;
  timeBucket: TimeBucket;
  isColdStart: boolean;
  generatedAt: number;
  picks: EditorialPick[];
  onRepeat: Track[];
  quickPicks: Track[];
  recommendedArtists?: Artist[];
  recommendedAlbums?: Album[];
  mixes: HomeMixCard[];
  becauseOfArtist: {
    artistName: string;
    artistId?: string;
    tracks: Track[];
  } | null;
  countryHits: Track[];
  newReleases: Album[];
  globalTrending: Track[];
  editorialPlaylists: Playlist[];
}

export type SearchFilter = 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists';

export type TopResult =
  | { kind: 'artist'; item: Artist }
  | { kind: 'song'; item: Track }
  | null;

export interface SearchData {
  query: string;
  filter: SearchFilter;
  topResult: TopResult;
  songs: Track[];
  videos: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
}

export interface LyricWord {
  text: string;
  startTime: number;
  endTime: number;
  startMs: number;
  endMs: number;
  endsWithSpace?: boolean;
  isBackground?: boolean;
}

export interface LyricBgVocal {
  text: string;
  startMs: number;
  endMs?: number;
  words?: LyricWord[];
  isEstimated?: boolean;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  startMs: number;
  endMs?: number;
  text: string;
  words?: LyricWord[];
  lineMode?: 'word' | 'line';
  agent?: 'v1' | 'v2' | 'v1000';
  translation?: string;
  bgText?: string;
  bgWords?: LyricWord[];
  bgVocals?: LyricBgVocal;
}

export type LyricsGranularity = 'syllable' | 'word' | 'line' | 'plain';

export interface LyricAttribution {
  label: string;
  url?: string;
  submitter?: string;
  restricted?: boolean;
}

export interface LyricAlternative {
  id: string;
  name: string;
  mode: 'word' | 'line' | 'plain' | 'empty';
  granularity: LyricsGranularity;
  score: number;
  matchRatio: number;
  hasDuet: boolean;
  hasBg: boolean;
  latencyMs: number;
}

export interface LyricsProviderStatus {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  granularity: LyricsGranularity;
  optional: boolean;
  status: 'active' | 'cooldown' | 'requires_key';
  cooldownRemainingSec: number;
  failures: number;
  lastLatencyMs: number;
  avgLatencyMs: number;
  hits: number;
  attempts: number;
  hitRate: number;
  envHint?: string;
  attributionNote?: string;
}

export interface LyricsData {
  mode: 'word' | 'line' | 'plain' | 'empty';
  granularity?: LyricsGranularity;
  lines: LyricLine[];
  source: string;
  providerId?: string;
  providerName?: string;
  score?: number;
  matchRatio?: number;
  hasDuet?: boolean;
  hasBg?: boolean;
  latencyMs?: number;
  attribution?: LyricAttribution;
}

export interface LyricsAggregatedResponse {
  winner: LyricsData;
  alternatives: LyricAlternative[];
  sweepPending: boolean;
  key: string;
}

export interface UserPlaylist {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  tracks: Track[];
}

export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode = 'dark' | 'light';

export type SleepTimerMode = 'off' | '15' | '30' | '45' | '60' | 'end-of-track';

export type RouteView =
  | { name: 'home' }
  | { name: 'explore'; query?: string; filter?: SearchFilter }
  | { name: 'library' }
  | { name: 'recents' }
  | { name: 'favorites' }
  | { name: 'library-songs' }
  | { name: 'library-albums' }
  | { name: 'album'; id: string; title?: string; artist?: string }
  | { name: 'artist'; id: string }
  | { name: 'remote-playlist'; id: string }
  | { name: 'user-playlist'; id: string };
