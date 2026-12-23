import { useMemo, useState } from 'react';
import { Heart, Music2 } from 'lucide-react';
import type { Track } from '../types/music';
import { buildCollageCovers } from '../utils/musicHelpers';

interface PlaylistCoverProps {
  tracks: Track[];
  fallbackCover?: string;
  title: string;
  variant?: 'default' | 'favorites';
  size?: 'card' | 'header' | 'row';
  className?: string;
}

export function PlaylistCover({
  tracks,
  fallbackCover,
  title,
  variant = 'default',
  size = 'card',
  className = '',
}: PlaylistCoverProps) {
  const covers = useMemo(() => buildCollageCovers(tracks), [tracks]);
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  const radiusClass =
    size === 'header' ? 'rounded-[14px]' : size === 'row' ? 'rounded-[8px]' : 'rounded-[12px]';
  const iconSize =
    size === 'header' ? 'h-20 w-20' : size === 'row' ? 'h-5 w-5' : 'h-12 w-12';

  if (variant === 'favorites') {
    return (
      <div
        aria-label={title}
        className={`relative flex aspect-square items-center justify-center overflow-hidden bg-gradient-to-br from-[#ff5a73] via-[var(--am-accent)] to-[#be123c] text-white shadow-[0_14px_34px_rgba(48,168,132,0.28)] ${radiusClass} ${className}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-1/4 -top-1/4 h-2/3 w-2/3 rounded-full bg-white/22 blur-2xl"
        />
        <Heart className={`relative z-10 fill-white text-white drop-shadow-sm ${iconSize}`} strokeWidth={1.6} />
      </div>
    );
  }

  const validCovers = covers.filter((url) => url && !broken[url]);

  if (validCovers.length >= 4) {
    return (
      <div
        aria-label={title}
        className={`grid aspect-square grid-cols-2 grid-rows-2 gap-0 overflow-hidden bg-[#1e1e22] ring-1 ring-inset ring-black/10 dark:ring-white/[0.08] ${radiusClass} ${className}`}
      >
        {validCovers.slice(0, 4).map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt=""
            loading={size === 'header' ? 'eager' : 'lazy'}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBroken((prev) => ({ ...prev, [url]: true }))}
            className="h-full w-full object-cover object-center select-none"
          />
        ))}
      </div>
    );
  }

  const singleSrc =
    (fallbackCover && !broken[fallbackCover] ? fallbackCover : '') || validCovers[0] || '';

  if (singleSrc) {
    return (
      <div
        className={`relative aspect-square overflow-hidden bg-[#1e1e22] ring-1 ring-inset ring-black/10 dark:ring-white/[0.08] ${radiusClass} ${className}`}
      >
        <img
          src={singleSrc}
          alt={title}
          loading={size === 'header' ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken((prev) => ({ ...prev, [singleSrc]: true }))}
          className="h-full w-full object-cover object-center select-none"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={title}
      className={`flex aspect-square items-center justify-center overflow-hidden bg-gradient-to-br from-[#2f2f36] via-[#232328] to-[#18181c] text-white/40 ring-1 ring-inset ring-white/[0.08] ${radiusClass} ${className}`}
    >
      <Music2 className={iconSize} strokeWidth={1.6} />
    </div>
  );
}
