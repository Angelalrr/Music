import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface HorizontalCarouselProps {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  gapClass?: string;
}

export function HorizontalCarousel({
  title,
  subtitle,
  children,
  action,
  gapClass = 'gap-4',
}: HorizontalCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateArrows();
    const el = scrollerRef.current;
    if (!el) return;
    el.addEventListener('scroll', updateArrows, { passive: true });
    window.addEventListener('resize', updateArrows);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateArrows) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', updateArrows);
      window.removeEventListener('resize', updateArrows);
      ro?.disconnect();
    };
  }, [updateArrows, children]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <section className="group/carousel relative">
      {(title || action) && (
        <div className="mb-3.5 flex items-baseline justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[19px] font-bold tracking-[-0.02em] text-[var(--am-text)]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[13px] text-[var(--am-text-secondary)]">{subtitle}</p>
            )}
          </div>
          {action}
        </div>
      )}

      <div className="relative -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {canPrev && (
          <button
            type="button"
            onClick={() => scrollByPage(-1)}
            aria-label={`Desplazar ${title ?? 'carrusel'} a la izquierda`}
            className="absolute left-1 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--am-glass-border)] bg-[var(--am-elevated)]/90 text-[var(--am-text)] opacity-0 shadow-lg backdrop-blur-md transition-[opacity,transform] duration-150 hover:scale-105 group-hover/carousel:opacity-100 md:flex"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={2} />
          </button>
        )}

        <div
          ref={scrollerRef}
          className={`no-scrollbar flex ${gapClass} overflow-x-auto pb-2 scroll-smooth`}
        >
          {children}
        </div>

        {canNext && (
          <button
            type="button"
            onClick={() => scrollByPage(1)}
            aria-label={`Desplazar ${title ?? 'carrusel'} a la derecha`}
            className="absolute right-1 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--am-glass-border)] bg-[var(--am-elevated)]/90 text-[var(--am-text)] opacity-0 shadow-lg backdrop-blur-md transition-[opacity,transform] duration-150 hover:scale-105 group-hover/carousel:opacity-100 md:flex"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={2} />
          </button>
        )}
      </div>
    </section>
  );
}
