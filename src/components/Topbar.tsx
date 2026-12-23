import { useEffect, useRef, useState } from 'react';
import { Airplay, ChevronLeft, Moon, Settings, Sparkles, Sun } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { useTvStore } from '../store/useTvStore';
import { AudioOutputPopover } from './AudioOutputPopover';

interface TopbarProps {
  title: string;
  scrollTop: number;
}

export function Topbar({ title, scrollTop }: TopbarProps) {
  const historyLength = useMusicStore((s) => s.history.length);
  const route = useMusicStore((s) => s.route);
  const goBack = useMusicStore((s) => s.goBack);
  const theme = useMusicStore((s) => s.theme);
  const toggleTheme = useMusicStore((s) => s.toggleTheme);
  const geminiAvailable = useMusicStore((s) => s.geminiAvailable);
  const openModal = useMusicStore((s) => s.openModal);
  const tvStatus = useTvStore((s) => s.status);
  const tvConnected = tvStatus === 'connected' || tvStatus === 'reconnecting';

  const [audioOpen, setAudioOpen] = useState(false);
  const [audioAnchor, setAudioAnchor] = useState<{ x: number; y: number } | null>(null);
  const airplayBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!audioOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (airplayBtnRef.current?.contains(target) || target?.closest('[data-audio-output-popover]')) {
        return;
      }
      setAudioOpen(false);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [audioOpen]);

  const reveal = Math.max(0, Math.min(1, (scrollTop - 24) / 48));
  const showBack = historyLength > 0 || route.name !== 'home';

  return (
    <header
      className="topbar-glass sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 px-4 transition-colors sm:px-6 lg:px-8"
      style={{
        borderBottom: reveal > 0.15 ? '1px solid var(--am-border)' : '1px solid transparent',
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        {showBack && (
          <button
            type="button"
            onClick={goBack}
            aria-label="Atrás"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--am-accent)] transition-colors hover:bg-[var(--am-surface-hover)]"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>
        )}
        <span
          className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--am-text)] will-change-transform"
          style={{
            opacity: reveal,
            transform: `translateY(${Math.round((1 - reveal) * 8)}px)`,
          }}
        >
          {title}
        </span>
      </div>

      {/* Right side: Apple-style frosted circular Settings (all sizes) + compact mobile utilities */}
      <div className="flex shrink-0 items-center gap-1.5">
      <div className="flex shrink-0 items-center gap-0.5 md:hidden">
        {geminiAvailable && (
          <button
            type="button"
            onClick={() => openModal({ type: 'ai-playlist' })}
            aria-label="Crear playlist con IA"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--am-accent)]"
          >
            <Sparkles className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>
        )}
        <div ref={airplayBtnRef} className="relative">
          <button
            type="button"
            onClick={(e) => {
              if (audioOpen) {
                setAudioOpen(false);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const inside =
                e.detail > 0 &&
                e.clientX >= rect.left && e.clientX <= rect.right &&
                e.clientY >= rect.top && e.clientY <= rect.bottom;
              setAudioAnchor(
                inside ? { x: e.clientX, y: e.clientY } : { x: rect.right, y: rect.top }
              );
              setAudioOpen(true);
            }}
            aria-label="Salida de audio"
            className={`relative flex h-9 w-9 items-center justify-center rounded-full ${
              tvConnected ? 'text-[var(--am-accent)]' : 'text-[var(--am-text-secondary)]'
            }`}
          >
            <Airplay className="h-[18px] w-[18px]" strokeWidth={1.9} />
            {tvConnected && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--am-accent)] ring-2 ring-[var(--am-bg)]"
              />
            )}
          </button>
          <AudioOutputPopover
            open={audioOpen}
            onClose={() => setAudioOpen(false)}
            anchor={audioAnchor}
            anchorRef={airplayBtnRef}
          />
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--am-text-secondary)]"
        >
          {theme === 'dark' ? (
            <Sun className="h-[18px] w-[18px]" strokeWidth={1.9} />
          ) : (
            <Moon className="h-[18px] w-[18px]" strokeWidth={1.9} />
          )}
        </button>
      </div>
      <button
        type="button"
        onClick={() => openModal({ type: 'settings' })}
        aria-label="Ajustes"
        title="Ajustes"
        className="ex-glass ex-rim flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[var(--ex-text)] transition-transform duration-150 hover:scale-105 active:scale-95"
      >
        <Settings className="h-[18px] w-[18px]" strokeWidth={1.9} />
      </button>
      </div>
    </header>
  );
}
