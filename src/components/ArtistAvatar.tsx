import { useEffect, useRef, useState } from 'react';
import { safeExternalUrl } from '../utils/musicHelpers';

interface ArtistAvatarProps {
  name: string;
  src?: string;
  loading?: boolean;
  sizeClass?: string;
  className?: string;
}

const AVATAR_GRADIENTS: Array<[string, string]> = [
  ['#3b82f6', '#1d4ed8'],
  ['#ec4899', '#be185d'],
  ['#f97316', '#c2410c'],
  ['#8b5cf6', '#6d28d9'],
  ['#10b981', '#047857'],
  ['var(--am-accent)', '#9f1239'],
  ['#06b6d4', '#0e7490'],
];

function getInitial(name: string): string {
  const clean = (name ?? '').trim();
  if (!clean) return '?';
  return clean.charAt(0).toUpperCase();
}

function getGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const [c1, c2] = AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
  return `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;
}

/**
 * Circular artist portrait component.
 * Never falls back to a song/album cover — shows a clean shimmer while resolving
 * or an elegant typographic monogram if no real artist portrait exists.
 */
export function ArtistAvatar({
  name,
  src,
  loading = false,
  sizeClass = 'h-[80px] w-[80px]',
  className = '',
}: ArtistAvatarProps) {
  const safeSrc = safeExternalUrl(src);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFailed(false);
    setImgLoaded(Boolean(imgRef.current?.complete && imgRef.current.naturalWidth > 0 && imgRef.current.currentSrc === safeSrc));
  }, [safeSrc]);

  const showShimmer = loading && !safeSrc;
  const showPhoto = Boolean(safeSrc) && !failed;

  return (
    <div
      className={`relative overflow-hidden rounded-full bg-[var(--am-surface)] ring-1 ring-inset ring-black/10 dark:ring-white/[0.1] ${sizeClass} ${className}`}
    >
      {showShimmer ? (
        <div
          aria-hidden="true"
          className="h-full w-full animate-pulse bg-[var(--am-surface-hover)]"
        />
      ) : showPhoto ? (
        <>
          {!imgLoaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-[var(--am-surface-hover)]"
            />
          )}
          <img
            ref={imgRef}
            src={safeSrc}
            alt={name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={() => setFailed(true)}
            className={`h-full w-full object-cover object-[center_20%] transition-opacity duration-200 ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          style={{ background: getGradient(name) }}
          className="flex h-full w-full items-center justify-center text-white/95"
        >
          <span className="select-none text-[clamp(20px,30%,36px)] font-bold tracking-tight">
            {getInitial(name)}
          </span>
        </div>
      )}
    </div>
  );
}
