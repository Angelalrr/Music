import { useLayoutEffect, useRef, useState } from 'react';

/**
 * tile-expand: remembers the bounding box of the card that opened a detail page,
 * so the detail page can grow out of that exact tile (FLIP) and fall back to a
 * fade + scale when it was opened from search, a URL or a deep link.
 */
interface TileOrigin {
  left: number;
  top: number;
  width: number;
  height: number;
}

let pendingOrigin: TileOrigin | null = null;

export function captureTileOrigin(target: HTMLElement | Element | null) {
  if (!target || typeof window === 'undefined') {
    pendingOrigin = null;
    return;
  }
  const el = (target as HTMLElement).closest?.('button, a, [data-tile]') ?? (target as HTMLElement);
  const rect = el.getBoundingClientRect();
  if (!rect || rect.width < 8 || rect.height < 8) {
    pendingOrigin = null;
    return;
  }
  pendingOrigin = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export function clearTileOrigin() {
  pendingOrigin = null;
}

/**
 * Returns motion values for a detail page wrapper. When a tile origin exists,
 * the page starts collapsed into that tile and springs open to its real box.
 */
export function useTileExpand() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [initial, setInitial] = useState<{ x: number; y: number; scale: number; opacity: number }>({
    opacity: 0,
    x: 0,
    y: 10,
    scale: 0.97,
  });

  useLayoutEffect(() => {
    const origin = pendingOrigin;
    pendingOrigin = null;
    const el = ref.current;
    if (!origin || !el) return;
    const target = el.getBoundingClientRect();
    if (!target || target.width < 40 || target.height < 40) return;
    const scale = Math.max(0.1, Math.min(0.85, origin.width / target.width));
    setInitial({
      opacity: 0.55,
      x: origin.left - target.left,
      y: origin.top - target.top,
      scale,
    });
  }, []);

  return {
    ref,
    initial,
    animate: { opacity: 1, x: 0, y: 0, scale: 1 },
    transition: { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.85 },
  };
}
