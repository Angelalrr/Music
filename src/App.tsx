import { useCallback, useEffect, useRef, useState } from 'react';
import { useMusicStore } from './store/useMusicStore';
import { registerTvMirrorHandlers, useTvStore } from './store/useTvStore';
import { api } from './utils/api';
import { consumeDeviceEscapeParams, getCurrentDeviceKind, isTvRoute } from './utils/device';
import { useYouTubePlayer } from './hooks/useYouTubePlayer';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { GlassStyles } from './components/liquid-glass';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { LiquidPlayer } from './components/LiquidPlayer';
import { MobileTabBar } from './components/MobileTabBar';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { ContextMenu } from './components/ContextMenu';
import { Modals } from './components/Modals';
import { Toast } from './components/Toast';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { LibraryPage } from './pages/LibraryPage';
import { AlbumPage } from './pages/AlbumPage';
import { ArtistPage } from './pages/ArtistPage';
import { PlaylistPage } from './pages/PlaylistPage';
import { TvPage } from './pages/TvPage';

function getPageTitle(
  route: ReturnType<typeof useMusicStore.getState>['route'],
  userPlaylists: ReturnType<typeof useMusicStore.getState>['userPlaylists']
): string {
  switch (route.name) {
    case 'home':
      return 'Inicio';
    case 'explore':
      return route.query ? 'Resultados' : 'Buscar';
    case 'library':
      return 'Biblioteca';
    case 'recents':
      return 'Recientes';
    case 'favorites':
      return 'Canciones que te gustan';
    case 'library-songs':
      return 'Canciones';
    case 'library-albums':
      return 'Álbumes';
    case 'album':
      return 'Álbum';
    case 'artist':
      return 'Artista';
    case 'remote-playlist':
      return 'Playlist';
    case 'user-playlist':
      return userPlaylists.find((p) => p.id === route.id)?.name || 'Playlist';
  }
}

function MusicApp() {
  const route = useMusicStore((s) => s.route);
  const userPlaylists = useMusicStore((s) => s.userPlaylists);
  const navigate = useMusicStore((s) => s.navigate);
  const setGeminiAvailable = useMusicStore((s) => s.setGeminiAvailable);
  const applyRemoteTvState = useMusicStore((s) => s.applyRemoteTvState);
  const showToast = useMusicStore((s) => s.showToast);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  // Indestructible singleton YouTube playback engine
  useYouTubePlayer();

  // Mirror incoming TV_STATE snapshots into the local Music store
  useEffect(() => {
    return registerTvMirrorHandlers({
      onState: (st) => applyRemoteTvState(st),
      onClosed: () => showToast({ message: 'Desconectado de la TV' }),
    });
  }, [applyRemoteTvState, showToast]);

  // Handle native QR scan deep link: /?pair=<qrToken>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pairToken = params.get('pair')?.trim();
    if (!pairToken) return;
    // Clean token from URL immediately
    params.delete('pair');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    const st = useMusicStore.getState();
    void useTvStore
      .getState()
      .pairByQrToken(pairToken, {
        track: st.currentTrack,
        queue: st.queue,
        currentTime: st.currentTime,
        isPlaying: st.isPlaying,
      })
      .then((ok) => {
        if (ok) showToast({ message: 'Conectado a la TV' });
      });
  }, [showToast]);

  // Check server health & optional Gemini capability
  useEffect(() => {
    const controller = new AbortController();
    api
      .health(controller.signal)
      .then((res) => setGeminiAvailable(Boolean(res.gemini)))
      .catch(() => setGeminiAvailable(false));
    return () => controller.abort();
  }, [setGeminiAvailable]);

  // Reset scroll when changing route
  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [route]);

  const focusSearch = useCallback(() => {
    if (window.innerWidth < 768) {
      navigate({ name: 'explore' });
      return;
    }
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [navigate]);

  useKeyboardShortcuts(focusSearch);

  const topTitle = getPageTitle(route, userPlaylists);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--am-bg)] text-[var(--am-text)]">
      <Sidebar searchInputRef={searchInputRef} />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <main
          ref={mainRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="am-scroll relative flex-1 overflow-y-auto overflow-x-hidden"
        >
          <Topbar title={topTitle} scrollTop={scrollTop} />

          <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8">
            {route.name === 'home' && <HomePage />}
            {route.name === 'explore' && (
              <SearchPage initialQuery={route.query} initialFilter={route.filter} />
            )}
            {route.name === 'library' && <LibraryPage />}
            {route.name === 'album' && (
              <AlbumPage albumId={route.id} albumTitle={route.title} albumArtist={route.artist} />
            )}
            {route.name === 'artist' && <ArtistPage artistId={route.id} />}
            {route.name === 'favorites' && <PlaylistPage mode="favorites" />}
            {route.name === 'recents' && <PlaylistPage mode="recents" />}
            {route.name === 'library-songs' && <PlaylistPage mode="library-songs" />}
            {route.name === 'library-albums' && <PlaylistPage mode="library-albums" />}
            {route.name === 'remote-playlist' && (
              <PlaylistPage mode="remote-playlist" id={route.id} />
            )}
            {route.name === 'user-playlist' && (
              <PlaylistPage mode="user-playlist" id={route.id} />
            )}
          </div>
        </main>
      </div>

      {/* Persistent playback & mobile navigation */}
      <LiquidPlayer />
      <MobileTabBar />

      {/* Full-screen overlays & feedback */}
      <NowPlayingOverlay />
      <ContextMenu />
      <Modals />
      <Toast />
    </div>
  );
}

export default function App() {
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  // Listen to browser navigation & auto-redirect detected TVs from / to /tv
  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', syncPath);

    const escaped = consumeDeviceEscapeParams();
    const params = new URLSearchParams(window.location.search);
    const hasPairParam = params.has('pair');
    if (
      !escaped &&
      !isTvRoute(window.location.pathname) &&
      !hasPairParam &&
      getCurrentDeviceKind() === 'tv'
    ) {
      window.history.replaceState({}, '', `/tv${window.location.search}`);
      setPathname('/tv');
    } else if (escaped) {
      setPathname(window.location.pathname);
    }

    return () => window.removeEventListener('popstate', syncPath);
  }, []);

  if (isTvRoute(pathname)) {
    return (
      <ErrorBoundary>
        <TvPage />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <GlassStyles />
      <MusicApp />
    </ErrorBoundary>
  );
}
