import { useEffect, useRef, useState } from 'react';
import { Music } from 'lucide-react';
import { api } from '../utils/api';
import { safeExternalUrl } from '../utils/musicHelpers';

interface ArtworkProps {
  src?: string;
  alt: string;
  className?: string;
  rounded?: string;
  artist?: string;
  title?: string;
  loading?: 'lazy' | 'eager';
  circle?: boolean;
  children?: React.ReactNode;
}

const triedFallback = new Set<string>();
const loadedUrls = new Set<string>();

export function Artwork({
  src,
  alt,
  className = '',
  rounded = 'rounded-lg',
  artist,
  title,
  loading = 'lazy',
  circle = false,
  children,
}: ArtworkProps) {
  const safeSrc = safeExternalUrl(src);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState(safeSrc);
  const [loaded, setLoaded] = useState(Boolean(safeSrc && loadedUrls.has(safeSrc)));
  const [failed, setFailed] = useState(!safeSrc);

  useEffect(() => {
    const next = safeExternalUrl(src);
    setResolvedSrc(next);
    setFailed(!next);
    if (next && loadedUrls.has(next)) {
      setLoaded(true);
    } else if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0 && imgRef.current.src === next) {
      loadedUrls.add(next);
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  const handleLoad = () => {
    if (resolvedSrc) loadedUrls.add(resolvedSrc);
    setLoaded(true);
  };

  const handleError = () => {
    const fbKey = `${artist ?? ''}|${title ?? ''}`.toLowerCase();
    if ((artist || title) && !triedFallback.has(fbKey)) {
      triedFallback.add(fbKey);
      api
        .artworkFallback(artist ?? '', title ?? '')
        .then((res) => {
          if (res.cover && res.cover !== resolvedSrc) {
            setResolvedSrc(res.cover);
            setFailed(false);
            setLoaded(loadedUrls.has(res.cover));
          } else {
            setFailed(true);
          }
        })
        .catch(() => setFailed(true));
      return;
    }
    setFailed(true);
  };

  const radiusClass = circle ? 'rounded-full' : rounded;

  return (
    <div
      className={`relative overflow-hidden bg-[var(--am-surface)] ${radiusClass} ${className}`}
    >
      {!failed && resolvedSrc ? (
        <img
          ref={imgRef}
          src={resolvedSrc}
          alt={alt}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={handleError}
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            circle ? 'object-[center_20%]' : 'object-center'
          } ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : (
        <div
          aria-hidden="true"
          className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-700/60 via-neutral-800/70 to-neutral-900/80 text-white/35"
        >
          <Music className="h-[34%] w-[34%] max-h-12 max-w-12" strokeWidth={1.5} />
        </div>
      )}
      {/* Subtle Apple Music hairline inner ring */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${radiusClass} ring-1 ring-inset ring-black/10 dark:ring-white/[0.08]`}
      />
      {children}
    </div>
  );
}
