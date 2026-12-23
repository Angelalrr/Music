import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  Album,
  LyricAlternative,
  LyricsData,
  PlaybackOrigin,
  RepeatMode,
  RouteView,
  SleepTimerMode,
  ThemeMode,
  Track,
  UserPlaylist,
} from '../types/music';
import {
  filterRadioDuplicates,
  isValidYoutubeVideoId,
  shufflePreserveCurrent,
} from '../utils/musicHelpers';
import {
  attachQueueUid,
  ensureQueueUids,
  findIndexByQueueUid,
  isRadioExpansionAllowed,
  reorderQueueState,
  resolvePlaybackOrigin,
} from '../utils/queueHelpers';
import { shuffleNoRepeat, markTrackPlayed } from '../utils/shuffleEngine';
import { api } from '../utils/api';
import { syncPlaybackClock } from '../utils/playbackClock';
import { getCachedPlayableVideoId, playerController } from '../utils/playerController';
import { haptic } from '../utils/haptics';
import { useTasteProfile } from './tasteProfile';
import { useTvStore, type TvPlaybackState } from './useTvStore';

export interface ToastItem {
  id: string;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
  onAction?: () => void;
}

export interface ContextMenuState {
  x: number;
  y: number;
  track: Track;
  playlistId?: string;
}

export type ActiveModal =
  | null
  | { type: 'create-playlist' }
  | { type: 'edit-playlist'; playlistId: string }
  | { type: 'add-to-playlist'; track: Track }
  | { type: 'ai-playlist' }
  | { type: 'settings' }
  | { type: 'share-lyrics'; lines: string[]; track: Track; palette: Array<[number, number, number]> }
  | { type: 'import-playlist' };

interface MusicStoreState {
  // Persisted library & preferences
  favorites: Track[];
  librarySongs: Track[];
  libraryAlbums: Album[];
  userPlaylists: UserPlaylist[];
  recentTracks: Track[];
  recentSearches: string[];
  volume: number;
  prevVolume: number;
  isMuted: boolean;
  shuffle: boolean;
  shuffleMode: 'off' | 'shuffle' | 'smart';
  smartDislikedIds: string[];
  repeat: RepeatMode;
  theme: ThemeMode;
  lyricsOffsetSec: number;
  lyricsOffsetsBySong: Record<string, number>;
  disabledLyricsProviders: string[];
  showTranslations: boolean;
  autoPlay: boolean;
  fadeEnabled: boolean;

  // Navigation (non-persisted)
  route: RouteView;
  history: RouteView[];
  geminiAvailable: boolean;

  // Player runtime (non-persisted)
  queue: Track[];
  originalQueue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  playbackOrigin: PlaybackOrigin;
  playHistory: Track[];
  activeVideoId: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  seekTarget: { time: number; seq: number } | null;
  nowPlayingOpen: boolean;
  nowPlayingTab: 'none' | 'lyrics' | 'queue';
  videoMode: boolean;

  // Lyrics runtime
  lyrics: LyricsData;
  lyricsLoading: boolean;
  lyricsForId: string | null;
  lyricsKey: string;
  lyricsAlternatives: LyricAlternative[];
  lyricsSweepPending: boolean;
  lyricShareMode: boolean;
  selectedLyricIndices: number[];

  // Sleep timer & AutoPlay history
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  playedHistoryIds: string[];

  // UI overlays
  contextMenu: ContextMenuState | null;
  modal: ActiveModal;
  toast: ToastItem | null;

  // Actions
  setGeminiAvailable: (available: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLyricsOffsetSec: (offset: number) => void;

  navigate: (next: RouteView) => void;
  goBack: () => void;

  playTrack: (
    track: Track,
    contextQueue?: Track[],
    originOrStartRadio?: PlaybackOrigin | boolean
  ) => void;
  playQueueAt: (index: number) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  reorderQueue: (newQueue: Track[]) => void;
  togglePlayPause: () => void;
  setPlaying: (playing: boolean) => void;
  setBuffering: (buffering: boolean) => void;
  setProgress: (time: number, duration?: number) => void;
  requestSeek: (time: number) => void;
  clearSeekTarget: () => void;
  skipNext: () => void;
  skipPrev: () => void;
  toggleShuffle: () => void;
  cycleShuffleMode: () => void;
  setShuffleMode: (mode: 'off' | 'shuffle' | 'smart') => void;
  dislikeSmartRec: (videoId: string) => void;
  cycleRepeat: () => void;
  toggleAutoPlay: () => void;
  toggleFadeEnabled: () => void;
  setSleepTimer: (mode: SleepTimerMode) => void;
  clearSleepTimer: () => void;
  createStation: (seed: {
    track?: Track;
    artistId?: string;
    artistName?: string;
    topTracks?: Track[];
  }) => Promise<void>;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  overrideActiveVideoId: (videoId: string) => void;

  setNowPlayingOpen: (open: boolean) => void;
  setNowPlayingTab: (tab: 'none' | 'lyrics' | 'queue') => void;
  setVideoMode: (on: boolean) => void;
  setLyricShareMode: (on: boolean) => void;
  toggleSelectedLyricIndex: (idx: number) => void;
  clearSelectedLyrics: () => void;
  applyRemoteTvState: (st: TvPlaybackState) => void;
  resumeFromTv: () => void;

  fetchLyricsFor: (track: Track, provider?: string) => Promise<void>;
  switchLyricsSource: (providerId: string) => Promise<void>;
  pollLyricsAlternatives: (key: string) => Promise<void>;
  toggleLyricsProvider: (id: string) => void;
  getOffsetForTrack: (track: Track | null) => number;

  // Library mutations
  toggleFavorite: (track: Track) => void;
  isFavorite: (videoId: string) => boolean;
  toggleLibrarySong: (track: Track) => void;
  isInLibrarySongs: (videoId: string) => boolean;
  toggleLibraryAlbum: (album: Album) => void;
  isInLibraryAlbums: (browseId: string) => boolean;
  createPlaylist: (name: string, description?: string, initialTracks?: Track[]) => UserPlaylist;
  updatePlaylist: (id: string, name: string, description: string) => void;
  deletePlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, track: Track) => void;
  removeTrackFromPlaylist: (playlistId: string, videoId: string) => void;
  reorderPlaylistTracks: (playlistId: string, tracks: Track[]) => void;
  addRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;
  importLibrary: (data: {
    favorites?: Track[];
    librarySongs?: Track[];
    userPlaylists?: UserPlaylist[];
  }) => void;

  // UI overlays
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  openModal: (modal: ActiveModal) => void;
  closeModal: () => void;
  showToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: () => void;
}

let radioAbort: AbortController | null = null;
let lyricsAbort: AbortController | null = null;
let resolveTrackAbort: AbortController | null = null;
let toastTimer: number | null = null;
let queueRequestId = 0;

function trackIdentity(t: Track): string {
  return t.videoId || `${t.artist}|${t.title}`;
}

function getSkippedIdSet(): string[] {
  try {
    const snap = useTasteProfile.getState().buildSnapshot({
      recentSearches: [],
      favorites: [],
    });
    return snap.skippedIds;
  } catch {
    return [];
  }
}

function cancelPendingRadio(): void {
  queueRequestId += 1;
  if (radioAbort) {
    radioAbort.abort();
    radioAbort = null;
  }
}

function maybeRecordEarlySkip(prevTrack: Track | null): void {
  if (!prevTrack) return;
  const elapsed = playerController.isReady()
    ? playerController.getCurrentTime()
    : 0;
  // Early skip signal (-2) if user skips between 1s and 30s of playback
  if (elapsed >= 1 && elapsed < 30) {
    useTasteProfile.getState().recordEarlySkip(prevTrack);
  }
}

function applyThemeClass(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  if (theme === 'dark') {
    root.classList.add('dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#1f1f1f');
  } else {
    root.classList.remove('dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#ffffff');
  }
}

export const useMusicStore = create<MusicStoreState>()(
  persist(
    (set, get) => ({
      favorites: [],
      librarySongs: [],
      libraryAlbums: [],
      userPlaylists: [],
      recentTracks: [],
      recentSearches: [],
      volume: 80,
      prevVolume: 80,
      isMuted: false,
      shuffle: false,
      shuffleMode: 'off',
      smartDislikedIds: [],
      repeat: 'off',
      theme: 'dark',
      lyricsOffsetSec: 0,
      lyricsOffsetsBySong: {},
      disabledLyricsProviders: [],
      showTranslations: false,
      autoPlay: true,
      fadeEnabled: true,

      route: { name: 'home' },
      history: [],
      geminiAvailable: false,

      queue: [],
      originalQueue: [],
      currentIndex: -1,
      currentTrack: null,
      playbackOrigin: 'home',
      playHistory: [],
      activeVideoId: null,
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      seekTarget: null,
      nowPlayingOpen: false,
      nowPlayingTab: 'none',
      videoMode: false,

      lyrics: { mode: 'empty', lines: [], source: '' },
      lyricsLoading: false,
      lyricsForId: null,
      lyricsKey: '',
      lyricsAlternatives: [],
      lyricsSweepPending: false,
      lyricShareMode: false,
      selectedLyricIndices: [],

      sleepTimerMode: 'off',
      sleepTimerEndsAt: null,
      playedHistoryIds: [],

      contextMenu: null,
      modal: null,
      toast: null,

      setGeminiAvailable: (available) => set({ geminiAvailable: available }),

      setTheme: (theme) => {
        applyThemeClass(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
        applyThemeClass(next);
        set({ theme: next });
      },

      setLyricsOffsetSec: (offset) => {
        const clamped = Math.max(-2.0, Math.min(2.0, Math.round(offset * 10) / 10));
        const track = get().currentTrack;
        if (!track) {
          set({ lyricsOffsetSec: clamped });
          return;
        }
        const key = trackIdentity(track);
        set((s) => ({
          lyricsOffsetSec: clamped,
          lyricsOffsetsBySong: {
            ...s.lyricsOffsetsBySong,
            [key]: clamped,
          },
        }));
      },

      getOffsetForTrack: (track) => {
        if (!track) return 0;
        const val = get().lyricsOffsetsBySong[trackIdentity(track)];
        return typeof val === 'number' && Number.isFinite(val) ? val : 0;
      },

      toggleLyricsProvider: (id) => {
        set((s) => {
          const exists = s.disabledLyricsProviders.includes(id);
          return {
            disabledLyricsProviders: exists
              ? s.disabledLyricsProviders.filter((x) => x !== id)
              : [...s.disabledLyricsProviders, id],
          };
        });
      },

      navigate: (next) => {
        const current = get().route;
        const isSame = JSON.stringify(current) === JSON.stringify(next);
        if (isSame) return;
        set((state) => ({
          route: next,
          history: [...state.history.slice(-24), state.route],
          contextMenu: null,
        }));
      },

      goBack: () => {
        const hist = get().history;
        if (hist.length === 0) {
          set({ route: { name: 'home' } });
          return;
        }
        const prev = hist[hist.length - 1];
        set({
          route: prev,
          history: hist.slice(0, -1),
          contextMenu: null,
        });
      },

      playTrack: (track, contextQueue, originOrStartRadio) => {
        const origin = resolvePlaybackOrigin(originOrStartRadio);
        const allowRadio = isRadioExpansionAllowed(origin);
        cancelPendingRadio();
        const myReqId = queueRequestId;

        const cachedWinner = getCachedPlayableVideoId(track.artist, track.title);
        const immediateId = cachedWinner ?? (isValidYoutubeVideoId(track.videoId) ? track.videoId : '');

        const prevCurrent = get().currentTrack;
        if (prevCurrent && trackIdentity(prevCurrent) !== trackIdentity(track) && get().isPlaying) {
          maybeRecordEarlySkip(prevCurrent);
        }

        // Record intentional search+play taste signal (+2)
        if (origin === 'search') {
          useTasteProfile.getState().recordSearchPlay(track);
        }

        const nextHistory =
          prevCurrent && trackIdentity(prevCurrent) !== trackIdentity(track)
            ? [...get().playHistory.slice(-29), prevCurrent]
            : get().playHistory;

        const rawBase = contextQueue && contextQueue.length > 0 ? [...contextQueue] : [track];
        const baseQueue = ensureQueueUids(rawBase);
        let idx = baseQueue.findIndex((t) => trackIdentity(t) === trackIdentity(track));
        let activeTrack = idx >= 0 ? baseQueue[idx] : attachQueueUid(track, true);
        if (idx === -1) {
          baseQueue.unshift(activeTrack);
          idx = 0;
        } else {
          activeTrack = baseQueue[idx];
        }

        // Purge inherited smart_shuffle tracks when not in smart mode
        let cleanedBase = baseQueue;
        if (get().shuffleMode !== 'smart') {
          cleanedBase = baseQueue.filter((t) => t.queueSource !== 'smart_shuffle' && !t.isSmartRec);
          if (cleanedBase.length === 0) cleanedBase = baseQueue;
          // recompute idx
        }
        const idx2 = cleanedBase.findIndex((t) => trackIdentity(t) === trackIdentity(track));
        const activeTrack2 = idx2 >= 0 ? cleanedBase[idx2] : activeTrack;
        const baseQueue2 = cleanedBase.length > 0 ? cleanedBase : baseQueue;
        const contextId = `${origin}:${baseQueue2.length}:${(baseQueue2[0] ?? activeTrack2)?.videoId ?? 'x'}`;
        const finalQueue =
          get().shuffle && get().shuffleMode !== 'smart'
            ? shuffleNoRepeat(baseQueue2, contextId, { preserveCurrentIndex: idx2 >= 0 ? idx2 : 0, recentlyPlayedIds: get().playedHistoryIds })
            : get().shuffle
              ? baseQueue2
              : baseQueue2;
        const finalIndex = get().shuffle ? 0 : (idx2 >= 0 ? idx2 : 0);

        const nextRecent = [
          { ...activeTrack2, queueUid: undefined },
          ...get().recentTracks.filter((t) => trackIdentity(t) !== trackIdentity(activeTrack2)),
        ].slice(0, 40);

        const nextHistoryIds = activeTrack2.videoId
          ? [...get().playedHistoryIds.filter((x) => x !== activeTrack2.videoId), activeTrack2.videoId].slice(-25)
          : get().playedHistoryIds;

        set({
          queue: finalQueue,
          originalQueue: baseQueue2,
          currentIndex: finalIndex,
          currentTrack: activeTrack2,
          playbackOrigin: origin,
          autoPlay: allowRadio,
          activeVideoId: immediateId || null,
          playHistory: nextHistory,
          playedHistoryIds: nextHistoryIds,
          recentTracks: nextRecent,
          isPlaying: true,
          isBuffering: true,
          currentTime: 0,
          duration: activeTrack2.duration || 0,
          lyricShareMode: false,
          selectedLyricIndices: [],
        });
        syncPlaybackClock(0, true);

        // Fetch lyrics in parallel right away
        void get().fetchLyricsFor(activeTrack);

        // If controlling a TV, route directly to TV (zero local audio / zero echo)
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          playerController.pause();
          playerController.setVolume(0, true);
          tv.sendCommand({
            type: 'CMD_LOAD_TRACK',
            track: activeTrack,
            queue: finalQueue,
            startTime: 0,
            autoPlay: true,
          });
          return;
        }

        // Contextual Radio: expand queue via /api/watch for all origins EXCEPT 'album'
        const triggerRadio = (vidId: string) => {
          if (!allowRadio) return;
          if (!isValidYoutubeVideoId(vidId)) return;
          radioAbort = new AbortController();
          api
            .watch(vidId, radioAbort.signal)
            .then((res) => {
              if (queueRequestId !== myReqId) return;
              if (!isRadioExpansionAllowed(get().playbackOrigin)) return;
              if (get().activeVideoId !== vidId) return;
              if (res.queue.length === 0) return;
              const existing = new Set(get().queue.map((t) => trackIdentity(t)));
              const skipped = getSkippedIdSet();
              const fresh = ensureQueueUids(
                filterRadioDuplicates(res.queue, existing, [...get().playedHistoryIds, ...skipped])
              );
              if (fresh.length > 0) {
                set((s) => ({
                  queue: [...s.queue, ...fresh],
                  originalQueue: [...s.originalQueue, ...fresh],
                }));
              }
            })
            .catch(() => {
              // Silent radio fallback
            });
        };

        if (immediateId) {
          playerController.load(immediateId, 0, true);
          triggerRadio(immediateId);
        } else {
          if (resolveTrackAbort) resolveTrackAbort.abort();
          resolveTrackAbort = new AbortController();
          const targetKey = trackIdentity(activeTrack);
          api
            .resolveTrack(activeTrack.artist, activeTrack.title, resolveTrackAbort.signal)
            .then((res) => {
              const live = get().currentTrack;
              if (!live || trackIdentity(live) !== targetKey) return;
              if (isValidYoutubeVideoId(res.videoId)) {
                set({ activeVideoId: res.videoId, isBuffering: true, isPlaying: true });
                playerController.load(res.videoId, 0, true);
                triggerRadio(res.videoId);
              } else {
                set({ isBuffering: false, isPlaying: false });
                get().showToast({
                  message: `No se encontró audio disponible para "${activeTrack.title}"`,
                });
              }
            })
            .catch((err: unknown) => {
              if (err instanceof DOMException && err.name === 'AbortError') return;
              const live = get().currentTrack;
              if (!live || trackIdentity(live) !== targetKey) return;
              set({ isBuffering: false, isPlaying: false });
              get().showToast({
                message: `No se encontró audio disponible para "${activeTrack.title}"`,
              });
            });
        }
      },

      playQueueAt: (index) => {
        const q = get().queue;
        if (index < 0 || index >= q.length) return;
        const nextTrack = q[index];
        const prevCurrent = get().currentTrack;
        if (prevCurrent && trackIdentity(prevCurrent) !== trackIdentity(nextTrack) && get().isPlaying) {
          maybeRecordEarlySkip(prevCurrent);
        }

        const cachedWinner = getCachedPlayableVideoId(nextTrack.artist, nextTrack.title);
        const immediateId = cachedWinner ?? (isValidYoutubeVideoId(nextTrack.videoId) ? nextTrack.videoId : '');
        const allowRadio = isRadioExpansionAllowed(get().playbackOrigin);
        cancelPendingRadio();
        const myReqId = queueRequestId;

        set((s) => ({
          currentIndex: index,
          currentTrack: nextTrack,
          activeVideoId: immediateId || null,
          playHistory:
            prevCurrent && trackIdentity(prevCurrent) !== trackIdentity(nextTrack)
              ? [...s.playHistory.slice(-29), prevCurrent]
              : s.playHistory,
          playedHistoryIds: nextTrack.videoId
            ? [...s.playedHistoryIds.filter((x) => x !== nextTrack.videoId), nextTrack.videoId].slice(-25)
            : s.playedHistoryIds,
          recentTracks: [
            { ...nextTrack, queueUid: undefined },
            ...s.recentTracks.filter((t) => trackIdentity(t) !== trackIdentity(nextTrack)),
          ].slice(0, 40),
          isPlaying: true,
          isBuffering: true,
          currentTime: 0,
          duration: nextTrack.duration || 0,
          lyricShareMode: false,
          selectedLyricIndices: [],
        }));
        syncPlaybackClock(0, true);
        void get().fetchLyricsFor(nextTrack);

        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          playerController.pause();
          playerController.setVolume(0, true);
          tv.sendCommand({
            type: 'CMD_LOAD_TRACK',
            track: nextTrack,
            queue: q,
            startTime: 0,
            autoPlay: true,
          });
          return;
        }

        const maybePrefetchRadio = (vidId: string) => {
          if (!allowRadio) return;
          const remaining = get().queue.length - 1 - index;
          if (remaining > 2 || !isValidYoutubeVideoId(vidId)) return;
          radioAbort = new AbortController();
          api
            .watch(vidId, radioAbort.signal)
            .then((res) => {
              if (queueRequestId !== myReqId) return;
              if (!isRadioExpansionAllowed(get().playbackOrigin)) return;
              const existing = new Set(get().queue.map((t) => trackIdentity(t)));
              const skipped = getSkippedIdSet();
              const fresh = ensureQueueUids(
                filterRadioDuplicates(res.queue, existing, [...get().playedHistoryIds, ...skipped])
              );
              if (fresh.length > 0) {
                set((s) => ({
                  queue: [...s.queue, ...fresh],
                  originalQueue: [...s.originalQueue, ...fresh],
                }));
              }
            })
            .catch(() => {});
        };

        if (immediateId) {
          playerController.load(immediateId, 0, true);
          maybePrefetchRadio(immediateId);
        } else {
          if (resolveTrackAbort) resolveTrackAbort.abort();
          resolveTrackAbort = new AbortController();
          const targetKey = trackIdentity(nextTrack);
          api
            .resolveTrack(nextTrack.artist, nextTrack.title, resolveTrackAbort.signal)
            .then((res) => {
              const live = get().currentTrack;
              if (!live || trackIdentity(live) !== targetKey) return;
              if (isValidYoutubeVideoId(res.videoId)) {
                set({ activeVideoId: res.videoId, isBuffering: true, isPlaying: true });
                playerController.load(res.videoId, 0, true);
                maybePrefetchRadio(res.videoId);
              } else {
                set({ isBuffering: false, isPlaying: false });
              }
            })
            .catch(() => {});
        }
      },

      playNextInQueue: (track) => {
        const { queue, currentIndex, currentTrack } = get();
        if (!currentTrack) {
          get().playTrack(track, [track], 'home');
          return;
        }
        const wrapped = attachQueueUid(track, true);
        const filtered = queue.filter((t, i) => i <= currentIndex || trackIdentity(t) !== trackIdentity(track));
        const insertAt = Math.min(filtered.length, currentIndex + 1);
        const nextQ = [...filtered.slice(0, insertAt), wrapped, ...filtered.slice(insertAt)];
        set({ queue: nextQ, originalQueue: nextQ });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_QUEUE', queue: nextQ, index: Math.max(0, currentIndex) });
        }
        get().showToast({ message: `Se reproducirá a continuación: ${track.title}` });
      },

      removeFromQueue: (index) => {
        const { queue, currentIndex } = get();
        if (index < 0 || index >= queue.length) return;
        if (index === currentIndex) {
          if (queue.length === 1) {
            playerController.pause();
            set({ queue: [], originalQueue: [], currentIndex: -1, currentTrack: null, activeVideoId: null, isPlaying: false });
            return;
          }
          const nextQ = queue.filter((_, i) => i !== index);
          const nextIdx = Math.min(index, nextQ.length - 1);
          const nextTrack = nextQ[nextIdx];
          const nextId = getCachedPlayableVideoId(nextTrack.artist, nextTrack.title) ?? (isValidYoutubeVideoId(nextTrack.videoId) ? nextTrack.videoId : '');
          set({
            queue: nextQ,
            originalQueue: nextQ,
            currentIndex: nextIdx,
            currentTrack: nextTrack,
            activeVideoId: nextId || null,
            currentTime: 0,
            duration: nextTrack.duration || 0,
          });
          if (nextId) playerController.load(nextId, 0, get().isPlaying);
          void get().fetchLyricsFor(nextTrack);
          const tv = useTvStore.getState();
          if (tv.status === 'connected') {
            tv.sendCommand({ type: 'CMD_SET_QUEUE', queue: nextQ, index: nextIdx });
          }
          return;
        }
        const nextQ = queue.filter((_, i) => i !== index);
        const nextIdx = index < currentIndex ? currentIndex - 1 : currentIndex;
        set({
          queue: nextQ,
          originalQueue: nextQ,
          currentIndex: nextIdx,
        });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_QUEUE', queue: nextQ, index: Math.max(0, nextIdx) });
        }
      },

      clearQueue: () => {
        const { queue, currentTrack } = get();
        if (queue.length === 0) return;
        // Keep only the currently playing track so playback is never interrupted
        const keep = currentTrack
          ? queue.find((t) => t.videoId === currentTrack.videoId) ?? attachQueueUid(currentTrack, true)
          : attachQueueUid(queue[0], true);
        const nextQ = [keep];
        set({ queue: nextQ, originalQueue: nextQ, currentIndex: 0 });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_QUEUE', queue: nextQ, index: 0 });
        }
        get().showToast({ message: 'Cola vaciada' });
      },

      reorderQueue: (newQueue) => {
        const { currentTrack, currentIndex } = get();
        const result = reorderQueueState(newQueue, currentTrack, currentIndex);
        // Single source of truth: update BOTH queue and originalQueue so shuffle/unshuffle never reverts manual edits
        set({
          queue: result.queue,
          originalQueue: result.queue,
          currentIndex: result.currentIndex,
        });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({
            type: 'CMD_SET_QUEUE',
            queue: result.queue,
            index: Math.max(0, result.currentIndex),
          });
        }
      },

      togglePlayPause: () => {
        if (!get().currentTrack) return;
        const next = !get().isPlaying;
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          playerController.pause();
          tv.sendCommand({ type: next ? 'CMD_PLAY' : 'CMD_PAUSE' });
          syncPlaybackClock(tv.tvState?.currentTime ?? get().currentTime, next);
          set({ isPlaying: next });
          return;
        }
        const liveCur = playerController.isReady() ? playerController.getCurrentTime() : get().currentTime;
        syncPlaybackClock(liveCur, next);
        if (next) {
          playerController.play();
        } else {
          playerController.pause();
        }
        set({ isPlaying: next, currentTime: liveCur });
      },

      setPlaying: (playing) => {
        const liveCur = playerController.isReady() ? playerController.getCurrentTime() : get().currentTime;
        syncPlaybackClock(liveCur, playing);
        set({ isPlaying: playing });
      },
      setBuffering: (buffering) => set({ isBuffering: buffering }),
      setProgress: (time, duration) =>
        set((s) => ({
          currentTime: Number.isFinite(time) && time >= 0 ? time : s.currentTime,
          duration: duration && Number.isFinite(duration) && duration > 0 ? duration : s.duration,
        })),

      requestSeek: (time) => {
        const clamped = Math.max(0, Math.min(time, get().duration || time));
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          syncPlaybackClock(clamped, get().isPlaying);
          tv.sendCommand({ type: 'CMD_SEEK', time: clamped });
          set({ currentTime: clamped });
          return;
        }
        syncPlaybackClock(clamped, get().isPlaying);
        playerController.seek(clamped);
        set((s) => ({
          currentTime: clamped,
          seekTarget: { time: clamped, seq: (s.seekTarget?.seq ?? 0) + 1 },
        }));
      },

      clearSeekTarget: () => set({ seekTarget: null }),

      skipNext: () => {
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_NEXT' });
          return;
        }
        const { queue, currentIndex, repeat, playbackOrigin } = get();
        if (queue.length === 0) return;
        if (repeat === 'one') {
          get().requestSeek(0);
          playerController.play();
          set({ isPlaying: true });
          return;
        }
        if (currentIndex + 1 < queue.length) {
          get().playQueueAt(currentIndex + 1);
        } else if (repeat === 'all') {
          get().playQueueAt(0);
        } else if (isRadioExpansionAllowed(playbackOrigin)) {
          const cur = get().currentTrack;
          const curId = get().activeVideoId || cur?.videoId || '';
          const myReqId = queueRequestId;
          if (cur && isValidYoutubeVideoId(curId)) {
            api
              .watch(curId)
              .then((res) => {
                if (queueRequestId !== myReqId) return;
                if (!isRadioExpansionAllowed(get().playbackOrigin)) return;
                const existing = new Set(get().queue.map((t) => trackIdentity(t)));
                const skipped = getSkippedIdSet();
                const fresh = ensureQueueUids(
                  filterRadioDuplicates(res.queue, existing, [...get().playedHistoryIds, ...skipped])
                );
                if (fresh.length > 0) {
                  const nextIdx = get().queue.length;
                  set((s) => ({
                    queue: [...s.queue, ...fresh],
                    originalQueue: [...s.originalQueue, ...fresh],
                  }));
                  get().playQueueAt(nextIdx);
                } else {
                  playerController.pause();
                  set({ isPlaying: false });
                }
              })
              .catch(() => {
                playerController.pause();
                set({ isPlaying: false });
              });
          } else {
            playerController.pause();
            set({ isPlaying: false });
          }
        } else {
          // End of Playlist / Album: fetch related studio songs (anti-repeat) and continue
          const { playbackOrigin, queue } = get();
          if (playbackOrigin === 'playlist' || playbackOrigin === 'album') {
            const snap = useTasteProfile.getState().buildSnapshot({ recentSearches: [], favorites: [] });
            const contextArtistsMap = new Map<string, number>();
            for (const t of queue) {
              const names = t.artists && t.artists.length ? t.artists.map((a) => a.name) : [t.artist];
              for (const n of names) contextArtistsMap.set(n, (contextArtistsMap.get(n) ?? 0) + 1);
            }
            const contextArtists = [...contextArtistsMap.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 6)
              .map((entry) => ({ name: entry[0] }));
            const exclude = [
              ...queue.map((t) => t.videoId),
              ...get().playedHistoryIds.slice(-50),
              ...getSkippedIdSet(),
              ...get().smartDislikedIds,
            ];
            api
              .smartRecommendations({
                contextType: playbackOrigin === 'album' ? 'album' : 'playlist',
                contextTitle: '',
                contextArtists: contextArtists,
                contextTrackIds: queue.map((t) => t.videoId),
                userTopArtists: snap.topArtists.map((a) => ({ name: a.name, browseId: a.browseId })),
                userTopTrackIds: snap.topTracksAll.map((t) => t.videoId),
                favoriteIds: get().favorites.map((f) => f.videoId),
                preferredGenres: snap.preferredGenres,
                country: snap.country,
                excludeIds: exclude,
                limit: 12,
              })
              .then((res) => {
                const fresh = ensureQueueUids((res.tracks || []).map((t: any) => ({ ...t, queueSource: 'auto_continue' }))).slice(0, 15);
                if (fresh.length > 0) {
                  const nextIdx = get().queue.length;
                  set((s) => ({
                    queue: [...s.queue, ...fresh],
                    originalQueue: [...s.originalQueue, ...fresh],
                  }));
                  get().playQueueAt(nextIdx);
                } else {
                  playerController.pause();
                  set({ isPlaying: false });
                }
              })
              .catch(() => {
                playerController.pause();
                set({ isPlaying: false });
              });
            return;
          }
          playerController.pause();
          set({ isPlaying: false });
        }
      },

      skipPrev: () => {
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_PREV' });
          return;
        }
        const { playHistory, currentIndex, queue } = get();
        const liveCur = playerController.isReady() ? playerController.getCurrentTime() : get().currentTime;
        if (liveCur > 3.5) {
          get().requestSeek(0);
          return;
        }
        if (playHistory.length > 0) {
          const prevTrack = playHistory[playHistory.length - 1];
          const nextHistory = playHistory.slice(0, -1);
          const idxInQueue = queue.findIndex((t) => trackIdentity(t) === trackIdentity(prevTrack));
          const prevId =
            getCachedPlayableVideoId(prevTrack.artist, prevTrack.title) ??
            (isValidYoutubeVideoId(prevTrack.videoId) ? prevTrack.videoId : '');
          set({
            playHistory: nextHistory,
            currentTrack: prevTrack,
            activeVideoId: prevId || null,
            currentIndex: idxInQueue >= 0 ? idxInQueue : currentIndex,
            isPlaying: true,
            isBuffering: true,
            currentTime: 0,
            duration: prevTrack.duration || 0,
          });
          syncPlaybackClock(0, true);
          if (prevId) playerController.load(prevId, 0, true);
          void get().fetchLyricsFor(prevTrack);
          return;
        }
        if (currentIndex > 0) {
          get().playQueueAt(currentIndex - 1);
        } else {
          get().requestSeek(0);
        }
      },

      toggleShuffle: () => {
        const { shuffleMode } = get();
        const next = shuffleMode === 'off' ? 'shuffle' : 'off';
        get().setShuffleMode(next);
      },

      setShuffleMode: async (mode) => {
        const { queue, originalQueue, currentIndex, currentTrack, playbackOrigin } = get();
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_SHUFFLE', value: mode !== 'off' });
          set({ shuffle: mode !== 'off', shuffleMode: mode });
          return;
        }
        if (mode === 'off') {
          get().showToast({ message: 'Aleatorio desactivado' });
          const restored = originalQueue.length > 0 ? originalQueue.filter((t) => t.queueSource !== 'smart_shuffle' && !t.isSmartRec) : queue.filter((t) => t.queueSource !== 'smart_shuffle' && !t.isSmartRec);
          const idx = findIndexByQueueUid(restored, currentTrack, 0);
          set({ shuffle: false, shuffleMode: 'off', queue: restored, currentIndex: idx >= 0 ? idx : 0 });
          return;
        }
        if (mode === 'shuffle') {
          get().showToast({ message: 'Aleatorio activado (pocas repeticiones)' });
          const base = queue.filter((t) => t.queueSource !== 'smart_shuffle' && !t.isSmartRec);
          const contextId = `shuffle:${base.length}:${base[0]?.videoId ?? 'x'}`;
          const shuffled = shuffleNoRepeat(base.length ? base : queue, contextId, { preserveCurrentIndex: currentIndex, recentlyPlayedIds: get().playedHistoryIds });
          set({ shuffle: true, shuffleMode: 'shuffle', queue: shuffled, currentIndex: shuffled.length > 0 ? 0 : -1, originalQueue: base.length ? base : originalQueue });
          return;
        }
        // smart mode
        get().showToast({ message: 'Smart Shuffle ✨ activado (añadiendo canciones recomendadas)' });
        set({ shuffle: true, shuffleMode: 'smart' });
        // Guard: only insert smart recs if mode is smart
        if (get().shuffleMode !== 'smart' && mode !== 'smart') {
          // no-op guard
        }
        const base = queue.filter((t) => t.queueSource !== 'smart_shuffle' && !t.isSmartRec);
        const origin = playbackOrigin;
        const contextArtistsMap = new Map<string, number>();
        for (const t of base) {
          const names = t.artists?.length ? t.artists.map((a) => a.name) : [t.artist];
          for (const n of names) contextArtistsMap.set(n, (contextArtistsMap.get(n) ?? 0) + 1);
        }
        const contextArtists = [...contextArtistsMap.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([name]) => ({ name }));
        const snap = useTasteProfile.getState().buildSnapshot({ recentSearches: [], favorites: [] });
        const exclude = [
          ...base.map((t) => t.videoId),
          ...get().playedHistoryIds.slice(-50),
          ...get().smartDislikedIds,
        ];
        try {
          const r = await api.smartRecommendations({
            contextType: origin === 'album' ? 'album' : 'playlist',
            contextTitle: '',
            contextArtists,
            contextTrackIds: base.map((t) => t.videoId),
            userTopArtists: snap.topArtists.map((a) => ({ name: a.name, browseId: a.browseId })),
            userTopTrackIds: snap.topTracksAll.map((t) => t.videoId),
            favoriteIds: get().favorites.map((f) => f.videoId),
            preferredGenres: snap.preferredGenres,
            country: snap.country,
            excludeIds: exclude,
            limit: Math.max(6, Math.ceil(base.length / 3)),
          });
          const recs = (r.tracks || []).map((t) => ({ ...t, isSmartRec: true, queueSource: 'smart_shuffle' as const }));
          // interleave: 1 rec per 3 own
          const out: Track[] = [];
          let ri = 0;
          const ratio = base.length > 15 ? 3 : 2;
          for (let i = 0; i < base.length; i++) {
            out.push(base[i]);
            if ((i + 1) % ratio === 0 && ri < recs.length) {
              out.push(recs[ri++]);
            }
          }
          while (ri < recs.length) out.push(recs[ri++]);
          const shuffled = shufflePreserveCurrent(out, 0);
          set({ queue: shuffled, currentIndex: shuffled.length > 0 ? 0 : -1, originalQueue: base });
        } catch (e) {
          console.error('smart shuffle failed', e);
          const shuffled = shufflePreserveCurrent(base, 0);
          set({ queue: shuffled, currentIndex: shuffled.length > 0 ? 0 : -1, originalQueue: base });
        }
      },

      cycleShuffleMode: () => {
        const { shuffleMode } = get();
        const next = shuffleMode === 'off' ? 'shuffle' : shuffleMode === 'shuffle' ? 'smart' : 'off';
        get().setShuffleMode(next);
      },

      dislikeSmartRec: (videoId) => {
        set((s) => ({ smartDislikedIds: [...s.smartDislikedIds, videoId] }));
        // remove from queue
        const { queue, currentIndex, currentTrack } = get();
        const idx = queue.findIndex((t) => t.videoId === videoId);
        if (idx >= 0) {
          const newQ = queue.filter((_, i) => i !== idx);
          let newIdx = currentIndex;
          if (idx < currentIndex) newIdx = Math.max(0, currentIndex - 1);
          else if (idx === currentIndex) newIdx = Math.min(newIdx, newQ.length - 1);
          set({ queue: newQ, currentIndex: newIdx });
        }
      },

      cycleRepeat: () => {
        const cur = get().repeat;
        const next: RepeatMode = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_REPEAT', value: next });
        }
        set({ repeat: next });
      },

      toggleAutoPlay: () => {
        const next = !get().autoPlay;
        set({ autoPlay: next });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_QUEUE', queue: get().queue, index: Math.max(0, get().currentIndex), autoPlayInf: next });
        }
        haptic(10);
        get().showToast({
          message: next ? 'Reproducción automática activada' : 'Reproducción automática desactivada',
        });
      },

      toggleFadeEnabled: () => {
        const next = !get().fadeEnabled;
        set({ fadeEnabled: next });
        if (!next) {
          playerController.cancelVolumeAnimation();
          playerController.setVolume(get().volume, get().isMuted);
        }
        haptic(10);
      },

      setSleepTimer: (mode) => {
        haptic(12);
        if (mode === 'off') {
          set({ sleepTimerMode: 'off', sleepTimerEndsAt: null });
          get().showToast({ message: 'Temporizador desactivado' });
          return;
        }
        if (mode === 'end-of-track') {
          set({ sleepTimerMode: 'end-of-track', sleepTimerEndsAt: null });
          get().showToast({ message: 'Se detendrá al terminar esta canción' });
          return;
        }
        const mins = Number.parseInt(mode, 10);
        const endsAt = Date.now() + mins * 60_000;
        set({ sleepTimerMode: mode, sleepTimerEndsAt: endsAt });
        get().showToast({
          message: mins === 60 ? 'Temporizador: 1 hora' : `Temporizador: ${mins} minutos`,
        });
      },

      clearSleepTimer: () => {
        set({ sleepTimerMode: 'off', sleepTimerEndsAt: null });
      },

      createStation: async ({ track, artistId, artistName, topTracks }) => {
        haptic(12);
        set({ autoPlay: true });
        try {
          let seedTrack = track ?? topTracks?.[0] ?? null;
          let stationLabel = track?.title || artistName || 'Música';

          if (!seedTrack && artistId) {
            const artistRes = await api.artist(artistId);
            stationLabel = artistRes.artist.name || artistName || 'Artista';
            seedTrack = artistRes.artist.topSongs[0] ?? null;
          }

          if (!seedTrack) {
            get().showToast({ message: 'No hay suficientes datos para crear esta estación' });
            return;
          }

          const seedQueue =
            topTracks && topTracks.length > 0 ? [...topTracks] : [seedTrack];
          const vidId =
            getCachedPlayableVideoId(seedTrack.artist, seedTrack.title) ??
            (isValidYoutubeVideoId(seedTrack.videoId) ? seedTrack.videoId : '');

          if (vidId) {
            try {
              const res = await api.watch(vidId);
              const existing = new Set(seedQueue.map((t) => trackIdentity(t)));
              const fresh = filterRadioDuplicates(res.queue, existing, get().playedHistoryIds);
              seedQueue.push(...fresh);
            } catch {
              // Proceed with seed tracks
            }
          }

          get().playTrack(seedTrack, seedQueue, true);
          get().showToast({ message: `Estación creada • ${stationLabel}` });
        } catch {
          get().showToast({ message: 'No se pudo crear la estación en este momento' });
        }
      },

      setVolume: (vol) => {
        playerController.cancelVolumeAnimation();
        const clamped = Math.max(0, Math.min(100, Math.round(vol)));
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_VOLUME', volume: clamped });
          set({
            volume: clamped,
            isMuted: clamped === 0,
            ...(clamped > 0 ? { prevVolume: clamped } : {}),
          });
          return;
        }
        playerController.setVolume(clamped, clamped === 0);
        set({
          volume: clamped,
          isMuted: clamped === 0,
          ...(clamped > 0 ? { prevVolume: clamped } : {}),
        });
      },

      toggleMute: () => {
        playerController.cancelVolumeAnimation();
        const { isMuted, volume, prevVolume } = get();
        const tv = useTvStore.getState();
        if (isMuted || volume === 0) {
          const nextVol = prevVolume > 0 ? prevVolume : 80;
          if (tv.status === 'connected') {
            tv.sendCommand({ type: 'CMD_SET_VOLUME', volume: nextVol });
          } else {
            playerController.setVolume(nextVol, false);
          }
          set({ isMuted: false, volume: nextVol });
        } else {
          if (tv.status === 'connected') {
            tv.sendCommand({ type: 'CMD_SET_VOLUME', volume: 0 });
          } else {
            playerController.setVolume(volume, true);
          }
          set({ isMuted: true, prevVolume: volume > 0 ? volume : 80 });
        }
      },

      overrideActiveVideoId: (videoId) => set({ activeVideoId: videoId, isBuffering: true }),

      setNowPlayingOpen: (open) => {
        haptic(8);
        set({ nowPlayingOpen: open, ...(!open ? { lyricShareMode: false, selectedLyricIndices: [] } : {}) });
      },
      setNowPlayingTab: (tab) => set({ nowPlayingTab: tab, lyricShareMode: false, selectedLyricIndices: [] }),
      setVideoMode: (on) => {
        set({ videoMode: on });
        const tv = useTvStore.getState();
        if (tv.status === 'connected') {
          tv.sendCommand({ type: 'CMD_SET_VIDEO_MODE', mode: on ? 'video' : 'lyrics' });
        }
      },
      setLyricShareMode: (on) => set({ lyricShareMode: on, selectedLyricIndices: [] }),
      toggleSelectedLyricIndex: (idx) => {
        set((s) => {
          const exists = s.selectedLyricIndices.includes(idx);
          if (exists) {
            return { selectedLyricIndices: s.selectedLyricIndices.filter((x) => x !== idx) };
          }
          if (s.selectedLyricIndices.length >= 5) {
            return s;
          }
          haptic(8);
          return { selectedLyricIndices: [...s.selectedLyricIndices, idx].sort((a, b) => a - b) };
        });
      },
      clearSelectedLyrics: () => set({ lyricShareMode: false, selectedLyricIndices: [] }),

      applyRemoteTvState: (st) => {
        const prevTrack = get().currentTrack;
        const nextTrack = st.track;
        const changedTrack =
          nextTrack &&
          (!prevTrack || trackIdentity(prevTrack) !== trackIdentity(nextTrack));

        set({
          currentTrack: nextTrack ?? prevTrack,
          queue: st.queue.length > 0 ? st.queue : get().queue,
          currentIndex: st.qIndex >= 0 ? st.qIndex : get().currentIndex,
          isPlaying: st.isPlaying,
          isBuffering: st.buffering,
          currentTime: st.currentTime,
          duration: st.duration > 0 ? st.duration : nextTrack?.duration || get().duration,
          volume: st.volume,
          isMuted: st.volume === 0,
          shuffle: st.shuffle,
          repeat: st.repeat,
          autoPlay: st.autoPlayInf,
          videoMode: st.mode === 'video',
        });
        syncPlaybackClock(st.currentTime, st.isPlaying);
        if (changedTrack && nextTrack) {
          void get().fetchLyricsFor(nextTrack);
        }
      },

      resumeFromTv: () => {
        const { track, queue, currentTime } = useTvStore.getState().resumeLocally();
        const localVol = get().prevVolume > 0 ? get().prevVolume : Math.max(40, get().volume || 80);
        playerController.setVolume(localVol, false);
        set({ isMuted: false, volume: localVol });
        if (!track) return;
        const vidId =
          getCachedPlayableVideoId(track.artist, track.title) ??
          (isValidYoutubeVideoId(track.videoId) ? track.videoId : '');
        set({
          currentTrack: track,
          activeVideoId: vidId || null,
          queue: queue.length > 0 ? queue : [track],
          originalQueue: queue.length > 0 ? queue : [track],
          currentIndex: Math.max(
            0,
            (queue.length > 0 ? queue : [track]).findIndex((t) => trackIdentity(t) === trackIdentity(track))
          ),
          currentTime,
          duration: track.duration || get().duration,
          isPlaying: true,
          isBuffering: true,
        });
        syncPlaybackClock(currentTime, true);
        if (vidId) {
          playerController.load(vidId, currentTime, true);
        }
        void get().fetchLyricsFor(track);
        get().showToast({ message: 'Reproducción retomada en este dispositivo' });
      },

      fetchLyricsFor: async (track, provider = 'auto') => {
        if (lyricsAbort) lyricsAbort.abort();
        lyricsAbort = new AbortController();
        const savedOffset = get().lyricsOffsetsBySong[trackIdentity(track)] ?? 0;
        set({
          lyricsLoading: true,
          lyricsForId: track.videoId,
          lyricsOffsetSec: savedOffset,
          lyrics: provider === 'auto' ? { mode: 'empty', lines: [], source: '' } : get().lyrics,
          ...(provider === 'auto'
            ? { lyricsAlternatives: [], lyricsKey: '', lyricsSweepPending: false }
            : {}),
        });
        try {
          const data = await api.lyrics(
            {
              artist: track.artist,
              title: track.title,
              album: track.album,
              duration: track.duration,
              videoId: track.videoId,
              provider,
              disabled: get().disabledLyricsProviders,
            },
            lyricsAbort.signal
          );
          if (get().lyricsForId !== track.videoId) return;
          set({
            lyrics: data.winner,
            lyricsAlternatives: data.alternatives,
            lyricsKey: data.key,
            lyricsSweepPending: data.sweepPending,
            lyricsLoading: false,
          });
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (get().lyricsForId !== track.videoId) return;
          set({
            lyricsLoading: false,
            lyrics: { mode: 'empty', lines: [], source: '' },
            lyricsSweepPending: false,
          });
        }
      },

      switchLyricsSource: async (providerId) => {
        const track = get().currentTrack;
        if (!track) return;
        await get().fetchLyricsFor(track, providerId);
      },

      pollLyricsAlternatives: async (key) => {
        if (!key || get().lyricsKey !== key) return;
        try {
          const res = await api.lyricsAlternatives(key);
          if (get().lyricsKey !== key) return;
          set({
            lyricsAlternatives: res.alternatives,
            lyricsSweepPending: res.sweepPending,
          });
        } catch {
          // Silent background poll failure
        }
      },

      toggleFavorite: (track) => {
        const exists = get().favorites.some((t) => t.videoId === track.videoId);
        if (exists) {
          set((s) => ({ favorites: s.favorites.filter((t) => t.videoId !== track.videoId) }));
          get().showToast({ message: 'Eliminada de Favoritos' });
        } else {
          useTasteProfile.getState().recordFavorite(track);
          set((s) => ({ favorites: [{ ...track, queueUid: undefined }, ...s.favorites] }));
          get().showToast({ message: 'Agregada a Favoritos' });
        }
      },

      isFavorite: (videoId) => get().favorites.some((t) => t.videoId === videoId),

      toggleLibrarySong: (track) => {
        const exists = get().librarySongs.some((t) => t.videoId === track.videoId);
        if (exists) {
          set((s) => ({ librarySongs: s.librarySongs.filter((t) => t.videoId !== track.videoId) }));
          get().showToast({ message: 'Eliminada de la biblioteca' });
        } else {
          set((s) => ({ librarySongs: [track, ...s.librarySongs] }));
          get().showToast({ message: 'Guardada en tu biblioteca' });
        }
      },

      isInLibrarySongs: (videoId) => get().librarySongs.some((t) => t.videoId === videoId),

      toggleLibraryAlbum: (album) => {
        const exists = get().libraryAlbums.some((a) => a.browseId === album.browseId);
        if (exists) {
          set((s) => ({
            libraryAlbums: s.libraryAlbums.filter((a) => a.browseId !== album.browseId),
          }));
          get().showToast({ message: 'Álbum eliminado de la biblioteca' });
        } else {
          set((s) => ({ libraryAlbums: [album, ...s.libraryAlbums] }));
          get().showToast({ message: 'Álbum guardado en tu biblioteca' });
        }
      },

      isInLibraryAlbums: (browseId) => get().libraryAlbums.some((a) => a.browseId === browseId),

      createPlaylist: (name, description = '', initialTracks = []) => {
        const pl: UserPlaylist = {
          id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: name.trim() || 'Nueva playlist',
          description: description.trim(),
          createdAt: Date.now(),
          tracks: initialTracks,
        };
        set((s) => ({ userPlaylists: [pl, ...s.userPlaylists] }));
        get().showToast({ message: `Playlist "${pl.name}" creada` });
        return pl;
      },

      updatePlaylist: (id, name, description) => {
        set((s) => ({
          userPlaylists: s.userPlaylists.map((p) =>
            p.id === id ? { ...p, name: name.trim() || p.name, description: description.trim() } : p
          ),
        }));
        get().showToast({ message: 'Playlist actualizada' });
      },

      deletePlaylist: (id) => {
        set((s) => ({
          userPlaylists: s.userPlaylists.filter((p) => p.id !== id),
          route: s.route.name === 'user-playlist' && s.route.id === id ? { name: 'home' } : s.route,
        }));
        get().showToast({ message: 'Playlist eliminada' });
      },

      addTrackToPlaylist: (playlistId, track) => {
        const pl = get().userPlaylists.find((p) => p.id === playlistId);
        if (!pl) return;
        if (pl.tracks.some((t) => t.videoId === track.videoId)) {
          get().showToast({ message: `Ya está en "${pl.name}"` });
          return;
        }
        useTasteProfile.getState().recordPlaylistAdd(track);
        set((s) => ({
          userPlaylists: s.userPlaylists.map((p) =>
            p.id === playlistId ? { ...p, tracks: [...p.tracks, { ...track, queueUid: undefined }] } : p
          ),
        }));
        get().showToast({ message: `Agregada a "${pl.name}"` });
      },

      removeTrackFromPlaylist: (playlistId, videoId) => {
        set((s) => ({
          userPlaylists: s.userPlaylists.map((p) =>
            p.id === playlistId ? { ...p, tracks: p.tracks.filter((t) => t.videoId !== videoId) } : p
          ),
        }));
      },

      reorderPlaylistTracks: (playlistId, tracks) => {
        set((s) => ({
          userPlaylists: s.userPlaylists.map((p) => (p.id === playlistId ? { ...p, tracks } : p)),
        }));
      },

      addRecentSearch: (q) => {
        const trimmed = q.trim();
        if (!trimmed) return;
        set((s) => ({
          recentSearches: [
            trimmed,
            ...s.recentSearches.filter((r) => r.toLowerCase() !== trimmed.toLowerCase()),
          ].slice(0, 8),
        }));
      },

      clearRecentSearches: () => set({ recentSearches: [] }),

      importLibrary: (data) => {
        set((s) => ({
          favorites: data.favorites ?? s.favorites,
          librarySongs: data.librarySongs ?? s.librarySongs,
          userPlaylists: data.userPlaylists ?? s.userPlaylists,
        }));
        get().showToast({ message: 'Biblioteca importada correctamente' });
      },

      openContextMenu: (menu) => set({ contextMenu: menu }),
      closeContextMenu: () => set({ contextMenu: null }),
      openModal: (modal) => set({ modal, contextMenu: null }),
      closeModal: () => set({ modal: null }),

      showToast: (toast) => {
        if (toastTimer) window.clearTimeout(toastTimer);
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        set({ toast: { id, ...toast } });
        toastTimer = window.setTimeout(() => {
          if (get().toast?.id === id) set({ toast: null });
        }, toast.actionLabel || toast.onAction ? 6500 : 2800);
      },

      dismissToast: () => {
        if (toastTimer) window.clearTimeout(toastTimer);
        set({ toast: null });
      },
    }),
    {
      name: 'apple-music-web-store-v1',
      partialize: (state) => ({
        favorites: state.favorites,
        librarySongs: state.librarySongs,
        libraryAlbums: state.libraryAlbums,
        userPlaylists: state.userPlaylists,
        recentTracks: state.recentTracks,
        recentSearches: state.recentSearches,
        volume: state.volume,
        prevVolume: state.prevVolume,
        isMuted: state.isMuted,
        shuffle: state.shuffle,
        repeat: state.repeat,
        theme: state.theme,
        lyricsOffsetSec: state.lyricsOffsetSec,
        lyricsOffsetsBySong: state.lyricsOffsetsBySong,
        disabledLyricsProviders: state.disabledLyricsProviders,
        autoPlay: state.autoPlay,
        fadeEnabled: state.fadeEnabled,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.theme) {
          applyThemeClass(state.theme);
        }
        // Never restore Smart Shuffle activated by accident across sessions
        if (state) {
          state.shuffleMode = 'off';
        }
      },
    }
  )
);
