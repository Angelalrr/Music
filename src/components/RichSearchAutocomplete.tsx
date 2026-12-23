import { useEffect, useRef, useState } from 'react';
import { ArrowUpLeft, Clock, Search, X } from 'lucide-react';
import type { Artist, Track } from '../types/music';
import { api } from '../utils/api';
import { useMusicStore } from '../store/useMusicStore';
import { Artwork } from './Artwork';
import { ExplicitBadge } from './ExplicitBadge';
import { GlassCard } from './liquid-glass';

interface RichSearchAutocompleteProps {
  query: string;
  onQueryChange: (val: string) => void;
  onSubmitSearch: (val: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  variant?: 'sidebar' | 'mobile';
  autoFocus?: boolean;
  onClear?: () => void;
}

export function RichSearchAutocomplete({
  query,
  onQueryChange,
  onSubmitSearch,
  inputRef,
  placeholder = 'Buscar',
  variant = 'sidebar',
  autoFocus = false,
  onClear,
}: RichSearchAutocompleteProps) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [topArtist, setTopArtist] = useState<Artist | null>(null);
  const [topSongs, setTopSongs] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const theme = useMusicStore((s) => s.theme);
  const navigate = useMusicStore((s) => s.navigate);
  const playTrack = useMusicStore((s) => s.playTrack);
  const recentSearches = useMusicStore((s) => s.recentSearches);
  const addRecentSearch = useMusicStore((s) => s.addRecentSearch);
  const clearRecentSearches = useMusicStore((s) => s.clearRecentSearches);
  const isDark = theme === 'dark';

  const resolvedInputRef = inputRef ?? localInputRef;

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      if (suggestAbortRef.current) suggestAbortRef.current.abort();
      if (searchAbortRef.current) searchAbortRef.current.abort();
      setSuggestions([]);
      setTopArtist(null);
      setTopSongs([]);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      if (suggestAbortRef.current) suggestAbortRef.current.abort();
      if (searchAbortRef.current) searchAbortRef.current.abort();
      suggestAbortRef.current = new AbortController();
      searchAbortRef.current = new AbortController();

      setLoading(true);
      Promise.allSettled([
        api.suggest(trimmed, suggestAbortRef.current.signal),
        api.search(trimmed, 'all', searchAbortRef.current.signal),
      ])
        .then(([sugRes, richRes]) => {
          if (suggestAbortRef.current?.signal.aborted && searchAbortRef.current?.signal.aborted) {
            return;
          }
          if (sugRes.status === 'fulfilled') {
            setSuggestions(sugRes.value.suggestions.slice(0, 5));
          } else {
            setSuggestions([]);
          }
          if (richRes.status === 'fulfilled') {
            const data = richRes.value;
            setTopArtist(data.artists[0] ?? null);
            setTopSongs(data.songs.slice(0, 2));
          } else {
            setTopArtist(null);
            setTopSongs([]);
          }
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    return () => {
      suggestAbortRef.current?.abort();
      searchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, []);

  const trimmed = query.trim();
  const hasRich = Boolean(topArtist || topSongs.length > 0);
  const showEmptyRecents = open && trimmed.length < 2 && recentSearches.length > 0;
  const showResults = open && trimmed.length >= 2 && (suggestions.length > 0 || hasRich || loading);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpen(false);
    resolvedInputRef.current?.blur();
    onSubmitSearch(query);
  };

  const handlePickSuggestion = (text: string) => {
    setOpen(false);
    onQueryChange(text);
    addRecentSearch(text);
    onSubmitSearch(text);
  };

  const handleFillSuggestion = (e: React.MouseEvent, text: string) => {
    e.stopPropagation();
    onQueryChange(text);
    resolvedInputRef.current?.focus();
    setOpen(true);
  };

  const handlePickArtist = (artist: Artist) => {
    setOpen(false);
    addRecentSearch(artist.name);
    navigate({ name: 'artist', id: artist.browseId });
  };

  const handlePickSong = (track: Track) => {
    setOpen(false);
    addRecentSearch(track.title);
    playTrack(track, topSongs.length > 0 ? topSongs : [track], 'search');
  };

  const isMobile = variant === 'mobile';

  return (
    <div ref={wrapRef} className="relative w-full">
      <form onSubmit={handleSubmit} className="relative">
        <Search
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-[var(--am-text-tertiary)] ${
            isMobile ? 'left-3 h-4 w-4' : 'left-2.5 h-3.5 w-3.5'
          }`}
          strokeWidth={2}
        />
        <input
          ref={resolvedInputRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              resolvedInputRef.current?.blur();
            }
          }}
          placeholder={placeholder}
          aria-label="Buscar canciones, álbumes o artistas"
          className={
            isMobile
              ? 'h-10 w-full rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] pl-9 pr-9 text-[15px] text-[var(--am-text)] placeholder:text-[var(--am-text-tertiary)] focus:border-[var(--am-accent)]/70 focus:outline-none focus-visible:outline-none'
              : 'h-[32px] w-full rounded-lg border border-[var(--am-border)] bg-[var(--am-surface)] pl-8 pr-7 text-[13px] text-[var(--am-text)] placeholder:text-[var(--am-text-tertiary)] transition-colors focus:border-[var(--am-accent)]/70 focus:outline-none focus-visible:outline-none'
          }
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              onQueryChange('');
              setSuggestions([]);
              setTopArtist(null);
              setTopSongs([]);
              onClear?.();
              resolvedInputRef.current?.focus();
            }}
            aria-label="Limpiar búsqueda"
            className={`absolute top-1/2 -translate-y-1/2 rounded-full text-[var(--am-text-tertiary)] hover:text-[var(--am-text)] ${
              isMobile ? 'right-2.5 p-1' : 'right-2 p-0.5'
            }`}
          >
            <X className={isMobile ? 'h-4 w-4' : 'h-3 w-3'} strokeWidth={2.2} />
          </button>
        )}
      </form>

      {(showEmptyRecents || showResults) && (
        <div
          style={{ zIndex: 'var(--z-popovers)' }}
          className={`absolute left-0 right-0 ${isMobile ? 'top-[46px]' : 'top-[38px]'} ${
            isMobile ? 'w-full' : 'w-[280px]'
          }`}
          data-testid={`search-autocomplete-${variant}`}
        >
          <GlassCard
            blur={14}
            tint={0.94}
            optics={{
              tintColor: isDark ? '#1e1e22' : '#ffffff',
              borderAlpha: isDark ? 0.16 : 0.14,
              dark: { tintColor: isDark ? '#1e1e22' : '#ffffff', borderAlpha: isDark ? 0.16 : 0.14, tint: 0.94 },
            }}
            className="overflow-hidden rounded-2xl border border-black/10 bg-white/95 py-1.5 text-[var(--am-text)] shadow-[0_20px_50px_rgba(0,0,0,0.22)] dark:border-white/[0.14] dark:bg-[#1e1e22]/94 dark:shadow-[0_22px_54px_rgba(0,0,0,0.58)]"
          >
            {/* Empty + focused: Recent searches */}
            {showEmptyRecents && (
              <div className="px-3 py-2">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--am-text-tertiary)]">
                    Recientes
                  </span>
                  <button
                    type="button"
                    onClick={() => clearRecentSearches()}
                    className="text-[11.5px] font-semibold text-[var(--am-accent)] hover:underline"
                  >
                    Borrar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recentSearches.slice(0, 6).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handlePickSuggestion(item)}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--am-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]"
                    >
                      <Clock className="h-3 w-3 text-[var(--am-text-tertiary)]" strokeWidth={2} />
                      <span className="max-w-[140px] truncate">{item}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live typing results */}
            {showResults && (
              <div>
                {/* Block 1: up to 5 text suggestions */}
                {suggestions.length > 0 && (
                  <div>
                    {suggestions.map((text) => (
                      <div
                        key={text}
                        className="flex items-center justify-between gap-1 px-2 py-0.5 transition-colors hover:bg-[var(--am-surface-hover)]"
                      >
                        <button
                          type="button"
                          onClick={() => handlePickSuggestion(text)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left text-[13px] font-medium text-[var(--am-text)]"
                        >
                          <Search
                            className="h-3.5 w-3.5 shrink-0 text-[var(--am-text-tertiary)]"
                            strokeWidth={2}
                          />
                          <span className="truncate">{text}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleFillSuggestion(e, text)}
                          aria-label={`Completar "${text}"`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--am-text-tertiary)] transition-colors hover:bg-[var(--am-surface)] hover:text-[var(--am-text)]"
                        >
                          <ArrowUpLeft className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {suggestions.length > 0 && hasRich && (
                  <div className="my-1 h-px bg-[var(--am-border)]" />
                )}

                {/* Block 2: instant rich results (max 1 artist + 2 songs) */}
                {hasRich && (
                  <div className="space-y-0.5 px-1.5 pb-0.5">
                    {topArtist && (
                      <button
                        type="button"
                        onClick={() => handlePickArtist(topArtist)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-[var(--am-surface-hover)]"
                      >
                        <Artwork
                          src={topArtist.cover}
                          alt={topArtist.name}
                          circle={true}
                          loading="eager"
                          className="h-10 w-10 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-[var(--am-text)]">
                            {topArtist.name}
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--am-text-secondary)]">
                            Artista
                          </p>
                        </div>
                      </button>
                    )}

                    {topSongs.map((track) => (
                      <button
                        key={track.videoId || `${track.artist}|${track.title}`}
                        type="button"
                        onClick={() => handlePickSong(track)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-[var(--am-surface-hover)]"
                      >
                        <Artwork
                          src={track.cover}
                          alt={track.title}
                          rounded="rounded-[6px]"
                          loading="eager"
                          className="h-10 w-10 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate text-[13px] font-semibold text-[var(--am-text)]">
                              {track.title}
                            </p>
                            {track.isExplicit && <ExplicitBadge />}
                          </div>
                          <p className="truncate text-[11.5px] text-[var(--am-text-secondary)]">
                            {track.artist}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {!loading && suggestions.length === 0 && !hasRich && (
                  <p className="px-3.5 py-3 text-[12.5px] text-[var(--am-text-secondary)]">
                    Sin sugerencias para “{trimmed}”
                  </p>
                )}

                {loading && suggestions.length === 0 && !hasRich && (
                  <div className="space-y-2 px-3 py-2">
                    <div className="am-skeleton h-4 w-3/4 rounded" />
                    <div className="am-skeleton h-9 w-full rounded-lg" />
                  </div>
                )}
              </div>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
}
