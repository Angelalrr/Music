import { useEffect, useRef, useState } from 'react';
import type { CategoryTileItem } from '../types/music';
import { safeExternalUrl } from '../utils/musicHelpers';

interface CategoryTileProps {
  category: CategoryTileItem;
  onClick: () => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(20, 20, 24, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(20, 20, 24, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Apple Music-inspired Browse Category tile featuring a real artist/album photograph,
 * smooth zoom-on-hover, automatic fallbackImageUrl swap on error, and legible bottom scrim.
 */
export function CategoryTile({ category, onClick }: CategoryTileProps) {
  const primary = safeExternalUrl(category.imageUrl);
  const fallback = safeExternalUrl(category.fallbackImageUrl);
  const [src, setSrc] = useState(primary || fallback);
  const [triedFallback, setTriedFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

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

  const scrimBg = `linear-gradient(180deg, rgba(0,0,0,0.04) 28%, ${hexToRgba(
    category.color,
    0.34
  )} 70%, rgba(0,0,0,0.72) 100%)`;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`category-tile-${category.id}`}
      style={{
        backgroundColor: category.color,
        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08), 0 6px 20px rgba(0,0,0,0.18)',
      }}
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
          className={`absolute inset-0 h-full w-full object-cover object-[center_22%] transition-[transform,opacity] duration-350 ease-out group-hover:scale-[1.05] ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle Apple Music color-tinted readability scrim */}
      <div
        aria-hidden="true"
        style={{ background: scrimBg }}
        className="pointer-events-none absolute inset-0"
      />

      <span className="absolute bottom-3 left-3.5 right-3 z-10 text-[15.5px] font-bold leading-tight tracking-[-0.02em] text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]">
        {category.name}
      </span>
    </button>
  );
}
