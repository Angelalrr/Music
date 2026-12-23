import { useEffect, useRef, useState } from 'react';
import type { CategoryTileItem } from '../types/music';
import { safeExternalUrl } from '../utils/musicHelpers';

interface CategoryTileProps {
  category: CategoryTileItem;
  onClick: () => void;
}

/**
 * Apple Music-inspired Browse Category tile:
 * vibrant duotone gradient with a real artist photograph blended in luminosity,
 * or a full-color editorial photo tile when `duotone === false`.
 */
export function CategoryTile({ category, onClick }: CategoryTileProps) {
  const primary = safeExternalUrl(category.imageUrl);
  const fallback = safeExternalUrl(category.fallbackImageUrl);
  const [src, setSrc] = useState(primary || fallback);
  const [triedFallback, setTriedFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const duotone = category.duotone !== false;

  useEffect(() => {
    const next = safeExternalUrl(category.imageUrl) || safeExternalUrl(category.fallbackImageUrl);
    setSrc(next);
    setTriedFallback(false);
    setLoaded(false);
  }, [category.imageUrl, category.fallbackImageUrl]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [src]);

  const handleImgError = () => {
    if (!triedFallback && fallback && fallback !== src) {
      setTriedFallback(true);
      setSrc(fallback);
      setLoaded(false);
      return;
    }
    setSrc('');
  };

  const colorEnd = category.colorEnd ?? `color-mix(in srgb, ${category.color} 68%, #000)`;
  const bg = `linear-gradient(135deg, ${category.color} 0%, ${colorEnd} 100%)`;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`category-tile-${category.id}`}
      style={{ background: bg }}
      className="group relative aspect-[16/10] w-full overflow-hidden rounded-[12px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--am-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--am-bg)]"
    >
      {src && (
        <img
          ref={imgRef}
          src={src}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={handleImgError}
          style={
            duotone
              ? {
                  filter: 'grayscale(100%) contrast(1.18) brightness(1.06)',
                  mixBlendMode: 'luminosity',
                  opacity: 0.92,
                }
              : undefined
          }
          className={`absolute inset-0 h-full w-full object-cover object-[center_18%] transition-[transform,opacity] duration-350 ease-out group-hover:scale-[1.04] ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle bottom scrim for legibility */}
      <div
        aria-hidden="true"
        style={{ background: 'linear-gradient(180deg, transparent 45%, rgba(0,0,0,0.42) 100%)' }}
        className="pointer-events-none absolute inset-0 z-[1]"
      />

      <span className="absolute bottom-[11px] left-[14px] right-3.5 z-[2] truncate text-[14px] font-bold leading-tight text-white">
        {category.name}
      </span>
    </button>
  );
}
