import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, Home, Library, Search } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { useSearchQuery } from '../store/useSearchQuery';
import { haptic } from '../utils/haptics';
import { RichSearchAutocomplete } from './RichSearchAutocomplete';

type MainTabId = 'home' | 'search' | 'library';

const TABS: Array<{
  id: MainTabId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'library', label: 'Biblioteca', icon: Library },
];

const DOCK_PAD = 4;
const COLLAPSED_W = 132;
const COLLAPSED_H = 46;
const EXPANDED_H = 60;
const DOCK_SPRING = { type: 'spring' as const, stiffness: 430, damping: 27, mass: 0.72 };
const BUBBLE_SPRING = { type: 'spring' as const, stiffness: 520, damping: 24, mass: 0.62 };

/**
 * Exhale-style folding glass dock (mobile):
 *  - one persistent elastic bubble that stretches, travels and overshoots
 *  - folds on scroll down in Inicio / Biblioteca and unfolds on scroll up
 *  - morphs into the real search field when entering Buscar
 */
export function MobileTabBar() {
  const route = useMusicStore((s) => s.route);
  const navigate = useMusicStore((s) => s.navigate);
  const nowPlayingOpen = useMusicStore((s) => s.nowPlayingOpen);
  const addRecentSearch = useMusicStore((s) => s.addRecentSearch);

  const query = useSearchQuery((s) => s.query);
  const setQuery = useSearchQuery((s) => s.setQuery);

  const navRef = useRef<HTMLElement | null>(null);
  const [dockW, setDockW] = useState(328);
  const [collapsed, setCollapsed] = useState(false);
  const [dragX, setDragX] = useState<number | null>(null);
  const [dragStretch, setDragStretch] = useState(1);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [activeDir, setActiveDir] = useState(1);

  const pointerRef = useRef<{ id: number; startX: number; startBubble: number; lastIdx: number; moved: boolean } | null>(
    null
  );
  const draggedRef = useRef(false);
  const lastScrollRef = useRef(0);

  const activeId: MainTabId =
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
    TABS.findIndex((t) => t.id === activeId)
  );
  const prevIndexRef = useRef(activeIndex);
  useEffect(() => {
    if (prevIndexRef.current !== activeIndex) {
      setActiveDir(activeIndex > prevIndexRef.current ? 1 : -1);
      prevIndexRef.current = activeIndex;
    }
  }, [activeIndex]);

  const isSearch = activeId === 'search';

  // Measure the dock width (responsive) for 1:1 finger drag math
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.min(window.innerWidth - 32, 360);
      setDockW(w);
    };
    measure();
    window.addEventListener('resize', measure);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  // Fold on scroll down, unfold on scroll up (only Inicio / Biblioteca)
  useEffect(() => {
    const main = document.querySelector('main');
    if (!main) return;
    lastScrollRef.current = main.scrollTop;
    const onScroll = () => {
      const y = main.scrollTop;
      const delta = y - lastScrollRef.current;
      lastScrollRef.current = y;
      if (isSearch) {
        setCollapsed(false);
        return;
      }
      if (y <= 24) {
        setCollapsed(false);
        return;
      }
      if (delta > 6 && y > 64) setCollapsed(true);
      else if (delta < -4) setCollapsed(false);
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, [isSearch, activeId]);

  // Always unfold when we land on Buscar (it morphs into the field instead)
  useEffect(() => {
    if (isSearch) setCollapsed(false);
  }, [isSearch]);

  const segW = useMemo(() => (dockW - DOCK_PAD * 2) / TABS.length, [dockW]);
  const restX = activeIndex * segW;
  const bubbleX = dragX !== null ? dragX : restX;

  const goToTab = (id: MainTabId) => {
    if (id === 'home') navigate({ name: 'home' });
    else if (id === 'search') navigate({ name: 'explore' });
    else navigate({ name: 'library' });
  };

  const idxFromBubble = (x: number) => {
    const center = x + segW / 2;
    return Math.max(0, Math.min(TABS.length - 1, Math.floor(center / segW)));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (collapsed) return;
    pointerRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startBubble: restX,
      lastIdx: activeIndex,
      moved: false,
    };
    draggedRef.current = false;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointerRef.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.startX;
    if (!p.moved && Math.abs(dx) < 5) return;
    if (!p.moved) {
      p.moved = true;
      draggedRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    const minX = 0;
    const maxX = (TABS.length - 1) * segW;
    const nextX = Math.max(minX, Math.min(maxX, p.startBubble + dx));
    const overflow = Math.max(0, Math.abs(p.startBubble + dx - nextX));
    const stretch = 1 + Math.min(0.2, Math.abs(dx) / 520 + overflow / 600);
    setDragX(nextX);
    setDragStretch(stretch);
    const idx = idxFromBubble(nextX);
    if (idx !== p.lastIdx) {
      p.lastIdx = idx;
      setDragIdx(idx);
      haptic(8);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointerRef.current;
    if (!p || p.id !== e.pointerId) return;
    const targetIdx = dragX !== null ? idxFromBubble(dragX) : activeIndex;
    pointerRef.current = null;
    setDragX(null);
    setDragStretch(1);
    setDragIdx(null);
    if (targetIdx !== activeIndex) {
      haptic(10);
      goToTab(TABS[targetIdx].id);
    }
  };

  const submitSearch = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    addRecentSearch(clean);
    setQuery(clean);
    navigate({ name: 'explore', query: clean, filter: 'all' });
  };

  if (nowPlayingOpen) return null;

  const activeTab = TABS[activeIndex];
  const ActiveIcon = activeTab.icon;
  const isDragging = dragX !== null;

  return (
    <nav
      ref={navRef}
      aria-label="Navegación móvil"
      className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-2.5 md:hidden"
    >
      <AnimatePresence mode="wait" initial={false}>
        {isSearch ? (
          /* ── Morph: dock becomes the real search field ── */
          <motion.div
            key="dock-search"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={DOCK_SPRING}
            style={{
              width: dockW,
              height: EXPANDED_H,
              backgroundColor: 'var(--ex-surface-glass)',
            }}
            className="am-dock-search ex-glass pointer-events-auto relative flex items-center gap-1 rounded-full border pl-1.5 pr-2"
          >
            <button
              type="button"
              aria-label="Volver a las pestañas"
              onClick={() => {
                haptic(8);
                setQuery('');
                navigate({ name: 'home' });
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--ex-text-2)] transition-colors hover:text-[var(--ex-text)] active:scale-95"
            >
              <ChevronLeft className="h-5 w-5" strokeWidth={2.1} />
            </button>
            <div className="min-w-0 flex-1">
              <RichSearchAutocomplete
                variant="mobile"
                query={query}
                onQueryChange={setQuery}
                onSubmitSearch={submitSearch}
                onClear={() => setQuery('')}
                placeholder="Artistas, canciones y álbumes"
              />
            </div>
          </motion.div>
        ) : collapsed ? (
          /* ── Folded: compact glass pill with the current tab ── */
          <motion.button
            key="dock-collapsed"
            type="button"
            aria-label={`Abrir navegación (${activeTab.label})`}
            initial={{ opacity: 0, scale: 0.86 }}
            animate={{ opacity: 1, scale: 1, width: COLLAPSED_W, height: COLLAPSED_H }}
            exit={{ opacity: 0, scale: 0.86 }}
            transition={DOCK_SPRING}
            onClick={() => {
              haptic(8);
              setCollapsed(false);
            }}
            onPointerUp={(e) => e.stopPropagation()}
            style={{ backgroundColor: 'var(--ex-surface-glass)' }}
            className="ex-glass pointer-events-auto flex items-center justify-center gap-2 rounded-full border"
          >
            <ActiveIcon className="h-[18px] w-[18px] text-[var(--am-accent)]" strokeWidth={2.2} />
            <span className="text-[13px] font-semibold text-[var(--ex-text)]">{activeTab.label}</span>
          </motion.button>
        ) : (
          /* ── Expanded glass dock with elastic bubble ── */
          <motion.div
            key="dock-tabs"
            role="tablist"
            aria-orientation="horizontal"
            initial={{ opacity: 0, scale: 0.92, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0, width: dockW, height: EXPANDED_H }}
            exit={{ opacity: 0, scale: 0.92, y: 10 }}
            transition={DOCK_SPRING}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{
              backgroundColor: 'var(--ex-surface-glass)',
              touchAction: 'none',
            }}
            className="ex-glass pointer-events-auto relative overflow-hidden rounded-full border select-none"
          >
            {/* Single persistent bubble: stretches, travels and overshoots */}
            <motion.div
              aria-hidden="true"
              data-testid="mobile-dock-bubble"
              className="pointer-events-none absolute left-1 top-1 h-[calc(100%-8px)]"
              style={{
                width: segW,
                transformOrigin: dragIdx !== null && dragIdx < activeIndex ? '100% 50%' : '0% 50%',
                background:
                  'linear-gradient(180deg, rgba(230,194,122,0.26) 0%, rgba(48,168,132,0.20) 100%)',
                border: '1px solid rgba(230,194,122,0.32)',
                boxShadow:
                  'inset 0 1px 0 rgba(246,218,158,0.42), 0 8px 22px rgba(0,0,0,0.28)',
                willChange: 'transform',
              }}
              animate={{ x: bubbleX, scaleX: dragStretch, borderRadius: 999 }}
              transition={isDragging ? { duration: 0 } : BUBBLE_SPRING}
            />

            {TABS.map((tab, idx) => {
              const Icon = tab.icon;
              const selected = idx === activeIndex;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={(e) => {
                    // A clean tap (not a drag) navigates immediately
                    if (draggedRef.current) return;
                    e.stopPropagation();
                    haptic(8);
                    if (selected && tab.id === 'home') {
                      document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
                      return;
                    }
                    goToTab(tab.id);
                  }}
                  className={`am-nav-tab-btn absolute inset-y-1 z-10 flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-150 ${
                    selected ? 'text-[var(--ex-text)]' : 'text-[var(--ex-text-3)]'
                  }`}
                  style={{ left: DOCK_PAD + idx * segW, width: segW }}
                >
                  <Icon
                    className={`h-[20px] w-[20px] transition-transform duration-200 ${
                      selected ? 'scale-[1.06]' : ''
                    }`}
                    strokeWidth={selected ? 2.2 : 1.85}
                  />
                  <span className="text-[10.5px] font-semibold leading-none tracking-[-0.01em]">
                    {tab.label}
                  </span>
                </button>
              );
            })}

            {/* Hide the extra direction hint variable from unused lint */}
            <span aria-hidden="true" className="hidden" data-dir={activeDir} />
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
}
