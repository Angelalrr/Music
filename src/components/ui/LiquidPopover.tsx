import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type TargetAndTransition } from 'framer-motion';
import {
  autoUpdate,
  flip,
  shift,
  size as floatingSize,
  useFloating,
  type Placement,
  type VirtualElement,
} from '@floating-ui/react';

/* ──────────────────────────────────────────────────────────────────────────
   Single active popover registry: opening any popover closes the previous one.
   ────────────────────────────────────────────────────────────────────────── */
type ActiveEntry = { id: string; close: () => void };
let activeEntry: ActiveEntry | null = null;

export function closeActivePopover() {
  activeEntry?.close();
}

export function isPopoverOpen(): boolean {
  return activeEntry !== null;
}

let popoverSeq = 0;

export interface PopoverAnchor {
  x: number;
  y: number;
}

export type PopoverPlacement =
  | 'cursor'
  | 'bottom-start'
  | 'bottom-end'
  | 'bottom-center'
  | 'top-start'
  | 'top-end'
  | 'top-center';

/**
 * Synchronous anchor resolution. Call this directly inside onClick/onContextMenu
 * BEFORE setOpen(true), so the popover never starts at (0, 0).
 * Pointer click → exact cursor position.
 * Keyboard activation → top-right corner of the trigger button.
 */
export function getAnchorFromEvent(
  e: { type?: string; clientX: number; clientY: number; detail?: number },
  triggerEl?: Element | null
): PopoverAnchor {
  if (e.type === 'contextmenu') {
    return { x: e.clientX, y: e.clientY };
  }
  const rect = triggerEl?.getBoundingClientRect();
  if (rect) {
    const pointerInside =
      (e.detail ?? 0) > 0 &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (pointerInside) return { x: e.clientX, y: e.clientY };
    return { x: rect.right, y: rect.top };
  }
  const x = Number.isFinite(e.clientX) && e.clientX > 0 ? e.clientX : 12;
  const y = Number.isFinite(e.clientY) && e.clientY > 0 ? e.clientY : 12;
  return { x, y };
}

const MARGIN = 12;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

/** Floating UI placement that puts the top-right corner on the cursor. */
function placementFor(placement: PopoverPlacement): Placement {
  switch (placement) {
    case 'cursor':
      return 'bottom-end';
    case 'bottom-start':
      return 'bottom-start';
    case 'bottom-end':
      return 'bottom-end';
    case 'bottom-center':
      return 'bottom';
    case 'top-start':
      return 'top-start';
    case 'top-end':
      return 'top-end';
    case 'top-center':
      return 'top';
  }
}

export interface LiquidPopoverProps {
  open: boolean;
  onClose: () => void;
  anchor?: PopoverAnchor | null;
  triggerRef?: RefObject<HTMLElement | null>;
  placement?: PopoverPlacement;
  width?: number;
  estHeight?: number;
  mobileSheet?: boolean;
  role?: string;
  className?: string;
  children: ReactNode;
  testId?: string;
  /** Optional attribute markers, e.g. { 'data-audio-output-popover': 'true' } */
  dataAttrs?: Record<string, string>;
  closeOnResize?: boolean;
  /** 'scale' (menus, spring from cursor corner) or 'dropdown' (attached to input) */
  motionPreset?: 'scale' | 'dropdown';
}

interface PanelProps extends Omit<LiquidPopoverProps, 'open'> {
  id: string;
}

function LiquidPopoverPanel({
  onClose,
  anchor,
  triggerRef,
  placement = 'cursor',
  width = 248,
  estHeight = 320,
  mobileSheet = false,
  role = 'menu',
  className = '',
  children,
  testId,
  dataAttrs,
  closeOnResize = true,
  motionPreset = 'scale',
  id,
}: PanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [sheet, setSheet] = useState(
    () => mobileSheet && typeof window !== 'undefined' && window.innerWidth < 640
  );
  const [transformOrigin, setTransformOrigin] = useState('100% 0%');
  const [measured, setMeasured] = useState({ w: width, h: estHeight });
  const anchorRef = useRef<PopoverAnchor>({ x: MARGIN, y: MARGIN });

  const getTriggerRect = (): DOMRect | null => triggerRef?.current?.getBoundingClientRect() ?? null;

  const resolveAnchor = (): PopoverAnchor => {
    if (anchor && (anchor.x !== 0 || anchor.y !== 0)) return anchor;
    const r = getTriggerRect();
    if (r) return { x: r.right, y: r.top };
    return { x: MARGIN, y: MARGIN };
  };

  // Keep the resolved anchor stable for the lifetime of this panel.
  const anchorResolvedRef = useRef<PopoverAnchor | null>(null);
  if (!anchorResolvedRef.current) anchorResolvedRef.current = resolveAnchor();
  anchorRef.current = anchorResolvedRef.current;
  const resolved = anchorResolvedRef.current;

  const isCursor = placement === 'cursor';

  // VirtualElement at the cursor (or a trigger-point reference for non-cursor).
  const virtualRef = useRef<VirtualElement | null>(null);
  if (!virtualRef.current) {
    virtualRef.current = {
      getBoundingClientRect: () => {
        const a = anchorRef.current;
        return {
          x: a.x,
          y: a.y,
          left: a.x,
          top: a.y,
          right: a.x,
          bottom: a.y,
          width: 0,
          height: 0,
        } as DOMRect;
      },
    };
  }

  const triggerEl = triggerRef?.current ?? null;

  // For input-attached dropdowns, reference the real trigger element.
  const reference = isCursor ? virtualRef : (triggerEl ?? virtualRef);

  const { refs, x, y, strategy, placement: finalPlacement, isPositioned, middlewareData, update } =
    useFloating({
      open: true,
      placement: placementFor(placement),
      strategy: 'fixed',
      transform: false,
      whileElementsMounted: autoUpdate,
      middleware: [
        flip({ padding: MARGIN, fallbackStrategy: 'initialPlacement' }),
        shift({ padding: MARGIN, crossAxis: true }),
        floatingSize({
          padding: MARGIN,
          apply({ availableWidth, availableHeight, rects, elements }) {
            const maxW = Math.max(160, Math.min(width, availableWidth));
            elements.floating.style.maxWidth = `${Math.round(maxW)}px`;
            const maxH = Math.max(180, Math.min(Math.round(window.innerHeight * 0.72), availableHeight));
            elements.floating.style.maxHeight = `${Math.round(maxH)}px`;
            // Cache measured size for transform origin computation.
            const w = rects.floating.width || width;
            const h = rects.floating.height || estHeight;
            setMeasured((prev) =>
              Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }
            );
          },
        }),
      ],
    });

  useLayoutEffect(() => {
    if (!isCursor && triggerEl) refs.setReference(triggerEl);
    else refs.setReference(virtualRef.current);
    refs.setFloating(panelRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCursor, triggerEl]);

  // Recompute the transform origin so it always sits on the corner that touches
  // the cursor (top-right by default, flipped corner when it flips).
  useEffect(() => {
    if (sheet || !isPositioned) return;
    const px = typeof x === 'number' ? x : 0;
    const py = typeof y === 'number' ? y : 0;
    const ox = clamp(resolved.x - px, 0, measured.w);
    const oy = clamp(resolved.y - py, 0, measured.h);
    setTransformOrigin(`${Math.round(ox)}px ${Math.round(oy)}px`);
  }, [sheet, isPositioned, x, y, measured.w, measured.h, resolved.x, resolved.y, finalPlacement, middlewareData]);

  const requestClose = () => {
    onClose();
    const t = triggerRef?.current;
    if (t && typeof t.focus === 'function') {
      try {
        t.focus({ preventScroll: true });
      } catch {
        // ignore
      }
    }
  };

  // Register as the single active popover; claim ownership synchronously before paint.
  useLayoutEffect(() => {
    if (activeEntry && activeEntry.id !== id) activeEntry.close();
    activeEntry = { id, close: onClose };
    return () => {
      if (activeEntry && activeEntry.id === id) activeEntry = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef?.current && triggerRef.current.contains(target)) return;
      if ((target as HTMLElement).closest?.('[data-liquid-popover-trigger]')) return;
      onClose();
    };
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      onClose();
    };
    const onResize = () => {
      const nextSheet = mobileSheet && window.innerWidth < 640;
      setSheet(nextSheet);
      if (closeOnResize) onClose();
      else update();
    };

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileSheet, closeOnResize]);

  const attrs = dataAttrs ?? {};

  if (sheet) {
    return createPortal(
      <motion.div
        ref={panelRef}
        data-liquid-popover="true"
        {...attrs}
        role={role}
        data-testid={testId}
        initial={{ opacity: 0, y: '100%' }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: '100%', transition: { duration: 0.18, ease: [0.32, 0.72, 0, 1] } }}
        transition={{ type: 'spring', stiffness: 380, damping: 38, mass: 0.85 }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.4 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 70 || info.velocity.y > 600) onClose();
        }}
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 'var(--z-popovers)' as unknown as number,
          isolation: 'isolate',
          willChange: 'transform, opacity',
          backfaceVisibility: 'hidden',
        }}
        className={`am-liquid-popover am-liquid-sheet ${className}`}
      >
        <div aria-hidden="true" className="am-liquid-grabber" />
        <div className="am-liquid-sheet-inner">{children}</div>
      </motion.div>,
      document.body
    );
  }

  const isDropdown = motionPreset === 'dropdown';
  const initialMotion: TargetAndTransition = isDropdown
    ? { opacity: 0, y: -6, scale: 0.98 }
    : { opacity: 0, scale: 0.72 };
  const animateMotion: TargetAndTransition = isDropdown
    ? { opacity: 1, y: 0, scale: 1 }
    : { opacity: 1, scale: 1 };
  const exitMotion: TargetAndTransition = isDropdown
    ? { opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12, ease: [0.32, 0.72, 0, 1] } }
    : { opacity: 0, scale: 0.84, transition: { duration: 0.14, ease: [0.32, 0.72, 0, 1] } };

  return createPortal(
    <motion.div
      ref={(node) => {
        panelRef.current = node;
        refs.setFloating(node);
      }}
      data-liquid-popover="true"
      {...attrs}
      role={role}
      data-testid={testId}
      initial={initialMotion}
      animate={animateMotion}
      exit={exitMotion}
      transition={{ type: 'spring', stiffness: 480, damping: 32, mass: 0.78 }}
      style={{
        position: strategy,
        left: x,
        top: y,
        width,
        visibility: isPositioned ? 'visible' : 'hidden',
        transformOrigin,
        zIndex: 'var(--z-popovers)' as unknown as number,
        isolation: 'isolate',
        willChange: 'transform, opacity',
        backfaceVisibility: 'hidden',
      }}
      className={`am-liquid-popover ${className}`}
    >
      {children}
    </motion.div>,
    document.body
  );
}

export function LiquidPopover(props: LiquidPopoverProps) {
  const reactId = useId();
  const idRef = useRef<string>('');
  if (!idRef.current) idRef.current = `lp-${++popoverSeq}-${reactId}`;
  const { open } = props;
  return (
    <AnimatePresence>
      {open && <LiquidPopoverPanel key={idRef.current} id={idRef.current} {...props} />}
    </AnimatePresence>
  );
}

/* Convenience classes shared by all menu rows. */
export const POP_ITEM = 'am-pop-item';
export const POP_SEP = 'am-pop-sep';
