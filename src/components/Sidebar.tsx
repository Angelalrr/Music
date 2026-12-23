import { useEffect } from 'react';
import {
  Home,
  Library,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { useSearchQuery } from '../store/useSearchQuery';
import { haptic } from '../utils/haptics';
import { PlaylistCover } from './PlaylistCover';
import { RichSearchAutocomplete } from './RichSearchAutocomplete';

interface SidebarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

type MainNavId = 'home' | 'search' | 'library';

const MAIN_NAV: Array<{
  id: MainNavId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'library', label: 'Biblioteca', icon: Library },
];

const NAV_ITEM_HEIGHT = 40;
const NAV_ITEM_GAP = 4;

export function Sidebar({ searchInputRef }: SidebarProps) {
  const route = useMusicStore((s) => s.route);
  const navigate = useMusicStore((s) => s.navigate);
  const userPlaylists = useMusicStore((s) => s.userPlaylists);
  const theme = useMusicStore((s) => s.theme);
  const toggleTheme = useMusicStore((s) => s.toggleTheme);
  const geminiAvailable = useMusicStore((s) => s.geminiAvailable);
  const openModal = useMusicStore((s) => s.openModal);
  const addRecentSearch = useMusicStore((s) => s.addRecentSearch);

  const query = useSearchQuery((s) => s.query);
  const setQuery = useSearchQuery((s) => s.setQuery);

  useEffect(() => {
    if (route.name === 'explore' && typeof route.query === 'string') {
      setQuery(route.query);
    }
  }, [route, setQuery]);

  const activeMainId: MainNavId =
    route.name === 'explore'
      ? 'search'
      : route.name === 'library' ||
          route.name === 'favorites' ||
          route.name === 'library-songs' ||
          route.name === 'library-albums' ||
          route.name === 'recents' ||
          route.name === 'user-playlist'
        ? 'library'
        : 'home';

  const activeIndex = Math.max(
    0,
    MAIN_NAV.findIndex((i) => i.id === activeMainId)
  );

  const submitSearch = (text: string) => {
    const clean = text.trim();
    if (!clean) {
      navigate({ name: 'explore', query: '', filter: 'all' });
      return;
    }
    setQuery(clean);
    addRecentSearch(clean);
    navigate({ name: 'explore', query: clean, filter: 'all' });
  };

  return (
    <aside className="ex-glass m-2.5 mr-0 hidden h-[calc(100%-20px)] w-[256px] shrink-0 flex-col rounded-[22px] border md:flex">
      {/* Brand mark */}
      <div className="flex items-center gap-2.5 px-5 pb-3 pt-5">
        <button
          type="button"
          onClick={() => navigate({ name: 'home' })}
          className="flex items-center gap-2 rounded-md text-left focus-visible:outline-[var(--am-accent)]"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-[9px] text-[#071310] shadow-[inset_0_1px_0_rgba(255,245,220,0.55),0_6px_18px_rgba(230,194,122,0.25)]"
            style={{ background: 'linear-gradient(145deg, var(--ex-gold-hover), var(--ex-gold))' }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M19.5 3.2v12.1a3.2 3.2 0 1 1-1.7-2.8V7.1l-9.3 2v8.2a3.2 3.2 0 1 1-1.7-2.8V6.8c0-.8.5-1.5 1.3-1.7l10.2-2.2c.7-.1 1.2.1 1.2.3Z" />
            </svg>
          </span>
          <span className="text-[20px] font-bold tracking-[-0.03em] text-[var(--ex-text)]">
            Music
          </span>
        </button>
      </div>

      {/* Live Rich Search Autocomplete */}
      <div className="relative px-3 pb-3">
        <RichSearchAutocomplete
          query={query}
          onQueryChange={setQuery}
          onSubmitSearch={submitSearch}
          inputRef={searchInputRef}
          placeholder="Buscar"
          variant="sidebar"
          onClear={() => {
            if (route.name === 'explore') {
              navigate({ name: 'explore', query: '', filter: 'all' });
            }
          }}
        />
      </div>

      {/* Exactly 3 Main Sections with single persistent GPU Liquid Glass Lens (zero white flash) */}
      <nav aria-label="Navegación principal" className="am-scroll flex-1 overflow-y-auto px-3 pb-6">
        <div
          role="tablist"
          aria-orientation="vertical"
          className="am-nav-capsule relative flex flex-col gap-1 rounded-[20px] p-1.5"
        >
          <div
            aria-hidden="true"
            data-testid="sidebar-nav-lens"
            style={{
              height: `${NAV_ITEM_HEIGHT}px`,
              transform: `translate3d(0, ${activeIndex * (NAV_ITEM_HEIGHT + NAV_ITEM_GAP)}px, 0)`,
            }}
            className="am-nav-lens absolute inset-x-1.5 top-1.5 z-0 rounded-full"
          />

          {MAIN_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeMainId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                style={{ height: `${NAV_ITEM_HEIGHT}px` }}
                onClick={() => {
                  haptic(6);
                  if (item.id === 'home') navigate({ name: 'home' });
                  else if (item.id === 'search') {
                    navigate({ name: 'explore', query: query.trim() || undefined });
                  } else navigate({ name: 'library' });
                }}
                className={`am-nav-tab-btn relative z-10 flex w-full items-center gap-2.5 rounded-full px-3 text-[14px] font-semibold transition-colors duration-150 whitespace-nowrap ${
                  active
                    ? 'am-nav-tab-active'
                    : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.85} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* User Playlists Quick Access (only when playlists exist — no empty list boxes) */}
        {userPlaylists.length > 0 && (
          <div className="mt-6">
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <h3 className="text-[11px] font-semibold tracking-[0.02em] text-[var(--am-text-tertiary)]">
                Playlists
              </h3>
              <button
                type="button"
                onClick={() => openModal({ type: 'create-playlist' })}
                aria-label="Crear nueva playlist"
                className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--am-text-tertiary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-accent)]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
              </button>
            </div>

            <div className="space-y-0.5">
              {userPlaylists.map((pl) => {
                const active = route.name === 'user-playlist' && route.id === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => navigate({ name: 'user-playlist', id: pl.id })}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[var(--am-accent-soft)] text-[var(--am-accent)]'
                        : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                    }`}
                  >
                    <PlaylistCover
                      tracks={pl.tracks}
                      title={pl.name}
                      size="row"
                      className="h-6 w-6 shrink-0 rounded-[5px]"
                    />
                    <span className="truncate">{pl.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="border-t border-[var(--am-border)] px-3 py-2.5">
        <button
          type="button"
          onClick={() => openModal({ type: 'settings' })}
          aria-label="Ajustes"
          className="mb-2 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-semibold text-[var(--ex-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
        >
          <span className="ex-rim flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--ex-border)] bg-[var(--am-surface)] text-[var(--ex-gold)]">
            <Settings className="h-3.5 w-3.5" strokeWidth={1.9} />
          </span>
          <span className="flex-1 truncate">Ajustes</span>
        </button>
        {geminiAvailable && (
          <button
            type="button"
            onClick={() => openModal({ type: 'ai-playlist' })}
            className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--am-accent)] transition-colors hover:bg-[var(--am-accent-soft)]"
          >
            <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            <span className="truncate">Playlist IA</span>
          </button>
        )}
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            ) : (
              <Moon className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            )}
            <span>{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
          </button>
          <button
            type="button"
            onClick={() => openModal({ type: 'settings' })}
            aria-label="Ajustes"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]"
          >
            <Settings className="h-4 w-4" strokeWidth={1.85} />
          </button>
        </div>
      </div>
    </aside>
  );
}
