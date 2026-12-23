import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useMusicStore } from './store/useMusicStore';
import { registerTvMirrorHandlers, useTvStore } from './store/useTvStore';
import { api } from './utils/api';
import { consumeDeviceEscapeParams, getCurrentDeviceKind, isTvRoute } from './utils/device';
import { useYouTubePlayer } from './hooks/useYouTubePlayer';
import { extractDominantColor } from './utils/musicHelpers';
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
import { LaunchIntro } from './components/LaunchIntro';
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
  const currentTrack = useMusicStore((s) => s.currentTrack);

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

  // Apply accent color mode (dynamic from cover vs fixed red)
  useEffect(() => {
    const isDark = document.documentElement.classList.contains('dark') || document.documentElement.getAttribute('data-theme') === 'dark';
    const applyFixed = () => {
      const root = document.documentElement;
      root.style.removeProperty('--am-accent');
      root.style.removeProperty('--am-accent-hover');
      root.style.removeProperty('--am-accent-soft');
    };
    const applyDynamic = async (track: typeof currentTrack) => {
      const root = document.documentElement;
      if (!track?.cover) { applyFixed(); return; }
      try {
        const [r, g, b] = await extractDominantColor(track.cover, track.title || '');
        // saturation check (skip grey)
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        let hex = '#30a884';
        let hover = '#3fc29c';
        let soft = 'rgba(48, 168, 132, 0.16)';
        if (sat >= 0.15) {
          hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          // darken hover
          const dr = Math.max(0, Math.round(r * 0.85));
          const dg = Math.max(0, Math.round(g * 0.85));
          const db = Math.max(0, Math.round(b * 0.85));
          hover = `#${[dr, dg, db].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          soft = `rgba(${r}, ${g}, ${b}, 0.12)`;
          // WCAG adjust: ensure contrast against surface
          const surface = isDark ? [31, 31, 31] : [255, 255, 255];
          const lum = (rr: number, gg: number, bb: number) => (rr * 299 + gg * 587 + bb * 114) / 1000;
          // simple: if too close to surface luminance, darken (dark mode) or darken (light mode)
          let rr = r, gg = g, bb = b;
          for (let i = 0; i < 12; i++) {
            const cLum = lum(rr, gg, bb);
            const sLum = lum(surface[0], surface[1], surface[2]);
            // target contrast ~4.5: approximate by ensuring luminance gap
            const gap = Math.abs(cLum - sLum);
            if (gap >= 120) break;
            // darken
            rr = Math.max(0, Math.round(rr * 0.9));
            gg = Math.max(0, Math.round(gg * 0.9));
            bb = Math.max(0, Math.round(bb * 0.9));
          }
          hex = `#${[rr, gg, bb].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          const hr = Math.max(0, Math.round(rr * 0.85));
          const hg = Math.max(0, Math.round(gg * 0.85));
          const hb = Math.max(0, Math.round(bb * 0.85));
          hover = `#${[hr, hg, hb].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          soft = `rgba(${rr}, ${gg}, ${bb}, 0.12)`;
        }
        root.style.setProperty('--am-accent', hex);
        root.style.setProperty('--am-accent-hover', hover);
        root.style.setProperty('--am-accent-soft', soft);
      } catch {
        applyFixed();
      }
    };
    const mode = (localStorage.getItem('am-accent-mode') as 'dynamic' | 'fixed') || 'fixed';
    if (mode === 'dynamic') {
      void applyDynamic(currentTrack);
    } else {
      applyFixed();
    }
  }, [currentTrack]);

  // Listen for mode changes from settings
  useEffect(() => {
    const handler = (e: Event) => {
      const mode = (e as CustomEvent).detail as 'dynamic' | 'fixed';
      const track = useMusicStore.getState().currentTrack;
      if (mode === 'dynamic') {
        // trigger re-apply by dispatching a fake currentTrack change is complex; just apply now
        const isDark = document.documentElement.classList.contains('dark') || document.documentElement.getAttribute('data-theme') === 'dark';
        void (async () => {
          if (!track?.cover) { document.documentElement.style.removeProperty('--am-accent'); return; }
          const [r, g, b] = await extractDominantColor(track.cover, track.title || '');
          const max = Math.max(r, g, b); const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          if (sat < 0.15) { document.documentElement.style.removeProperty('--am-accent'); return; }
          let rr = r, gg = g, bb = b;
          for (let i = 0; i < 12; i++) {
            const lum = (x: number, y: number, z: number) => (x * 299 + y * 587 + z * 114) / 1000;
            const gap = Math.abs(lum(rr, gg, bb) - (isDark ? lum(31, 31, 31) : lum(255, 255, 255)));
            if (gap >= 120) break;
            rr = Math.max(0, Math.round(rr * 0.9));
            gg = Math.max(0, Math.round(gg * 0.9));
            bb = Math.max(0, Math.round(bb * 0.9));
          }
          const hex = `#${[rr, gg, bb].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          const hr = Math.max(0, Math.round(rr * 0.85));
          const hg = Math.max(0, Math.round(gg * 0.85));
          const hb = Math.max(0, Math.round(bb * 0.85));
          const hover = `#${[hr, hg, hb].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          document.documentElement.style.setProperty('--am-accent', hex);
          document.documentElement.style.setProperty('--am-accent-hover', hover);
          document.documentElement.style.setProperty('--am-accent-soft', `rgba(${rr}, ${gg}, ${bb}, 0.12)`);
        })();
      } else {
        document.documentElement.style.removeProperty('--am-accent');
        document.documentElement.style.removeProperty('--am-accent-hover');
        document.documentElement.style.removeProperty('--am-accent-soft');
      }
    };
    window.addEventListener('am:accent-mode', handler);
    return () => window.removeEventListener('am:accent-mode', handler);
  }, []);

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
  const routeKey = `${route.name}|${'id' in route ? route.id : ''}|${'mode' in route ? route.mode : ''}|${'query' in route ? route.query ?? '' : ''}|${'filter' in route ? route.filter ?? '' : ''}`;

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
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={routeKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1, ease: 'easeIn' } }}
                transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              >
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
              </motion.div>
            </AnimatePresence>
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
      <LaunchIntro />
      <MusicApp />
    </ErrorBoundary>
  );
}
