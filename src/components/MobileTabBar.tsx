import { useRef, useState } from 'react';
import { Home, Library, Search } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { haptic } from '../utils/haptics';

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

export function MobileTabBar() {
  const route = useMusicStore((s) => s.route);
  const navigate = useMusicStore((s) => s.navigate);
  const nowPlayingOpen = useMusicStore((s) => s.nowPlayingOpen);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [scrubOffsetPx, setScrubOffsetPx] = useState<number | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const movedRef = useRef(false);
  const lastIndexRef = useRef<number>(-1);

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

  const goToTab = (id: MainTabId) => {
    if (id === 'home') navigate({ name: 'home' });
    else if (id === 'search') navigate({ name: 'explore' });
    else navigate({ name: 'library' });
  };

  if (nowPlayingOpen) return null;

  const indexFromClientX = (clientX: number): { idx: number; offsetPx: number } => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return { idx: activeIndex, offsetPx: 0 };
    const pad = 4;
    const innerW = Math.max(1, rect.width - pad * 2);
    const relX = Math.max(0, Math.min(innerW, clientX - rect.left - pad));
    const idx = Math.min(TABS.length - 1, Math.floor((relX / innerW) * TABS.length));
    const segW = innerW / TABS.length;
    const clampedCenter = Math.max(segW / 2, Math.min(innerW - segW / 2, relX));
    return { idx, offsetPx: clampedCenter - segW / 2 };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    movedRef.current = false;
    lastIndexRef.current = activeIndex;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const dx = Math.abs(e.clientX - startXRef.current);
    if (!movedRef.current && dx < 8) return;

    if (!movedRef.current) {
      movedRef.current = true;
      setScrubbing(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
    }

    const { idx, offsetPx } = indexFromClientX(e.clientX);
    setScrubOffsetPx(offsetPx);
    setScrubIndex(idx);
    if (idx !== lastIndexRef.current) {
      lastIndexRef.current = idx;
      haptic(8);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const wasScrubbing = movedRef.current;
    const finalIdx = scrubIndex;
    pointerIdRef.current = null;
    movedRef.current = false;
    setScrubbing(false);
    setScrubIndex(null);
    setScrubOffsetPx(null);

    if (wasScrubbing && finalIdx !== null && TABS[finalIdx]) {
      const chosen = TABS[finalIdx];
      if (chosen.id !== activeId) {
        goToTab(chosen.id);
      }
    }
  };

  const displayIdx = scrubbing && scrubIndex !== null ? scrubIndex : activeIndex;

  // Single ALWAYS-mounted persistent lens moved strictly via GPU transform (zero white flash)
  const lensTransform =
    scrubbing && scrubOffsetPx !== null
      ? `translate3d(${scrubOffsetPx.toFixed(1)}px, 0, 0) scaleX(1.03)`
      : `translate3d(${activeIndex * 100}%, 0, 0) scaleX(1)`;

  return (
    <nav
      aria-label="Navegación móvil"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-2.5 md:hidden"
    >
      <div
        ref={trackRef}
        role="tablist"
        aria-orientation="horizontal"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ touchAction: scrubbing ? 'none' : 'pan-y' }}
        className="am-nav-capsule relative grid h-[60px] w-full max-w-[360px] grid-cols-3 items-center rounded-full p-1 select-none"
      >
        <div
          aria-hidden="true"
          data-testid="mobile-nav-lens"
          style={{
            width: `calc((100% - 8px) / ${TABS.length})`,
            transform: lensTransform,
          }}
          className={`am-nav-lens absolute bottom-1 left-1 top-1 z-0 rounded-full ${
            scrubbing ? 'am-nav-lens--scrubbing' : ''
          }`}
        />

        {TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const isSelected = idx === displayIdx;
          const isActive = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                if (scrubbing) return;
                haptic(8);
                goToTab(tab.id);
              }}
              className={`am-nav-tab-btn relative z-10 flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-150 ${
                isSelected ? 'am-nav-tab-active' : 'text-[var(--am-text-secondary)]'
              }`}
            >
              <Icon
                className={`h-[20px] w-[20px] transition-transform duration-150 ${
                  isSelected ? 'scale-[1.04]' : ''
                }`}
                strokeWidth={isSelected ? 2.2 : 1.85}
              />
              <span className="text-[10.5px] font-semibold leading-none tracking-[-0.01em]">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
