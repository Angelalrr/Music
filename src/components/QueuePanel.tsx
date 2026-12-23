import { useEffect } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { GripVertical } from 'lucide-react';
import type { Track } from '../types/music';
import { useMusicStore } from '../store/useMusicStore';
import { haptic } from '../utils/haptics';
import { Artwork } from './Artwork';

function QueueRow({
  item,
  idx,
  isActive,
  onPlay,
}: {
  item: Track;
  idx: number;
  isActive: boolean;
  onPlay: () => void;
}) {
  const rowDragControls = useDragControls();
  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={rowDragControls}
      whileDrag={{
        scale: 1.015,
        zIndex: 30,
        backgroundColor: 'rgba(128, 128, 128, 0.22)',
        boxShadow: '0 14px 32px rgba(0, 0, 0, 0.42)',
      }}
      data-testid={`queue-panel-row-${idx}`}
      className={`group relative flex list-none items-center gap-2 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-[var(--am-surface-hover)] ${
        isActive ? 'bg-[var(--am-surface)]' : ''
      }`}
    >
      <button
        type="button"
        onClick={onPlay}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <Artwork
          src={item.cover}
          alt={item.title}
          rounded="rounded-[6px]"
          className="h-[42px] w-[42px] shrink-0 shadow-sm"
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[13px] font-semibold leading-tight ${
              isActive ? 'text-[var(--am-accent)]' : 'text-[var(--am-text)]'
            }`}
          >
            {item.title}
          </p>
          <p className="mt-0.5 truncate text-[12px] leading-tight text-[var(--am-text-secondary)]">
            {item.artist}
          </p>
        </div>
      </button>

      <span className="shrink-0 tabular-nums text-[12px] text-[var(--am-text-tertiary)]">
        {item.durationText}
      </span>

      <button
        type="button"
        aria-label={`Arrastrar ${item.title} para reordenar`}
        data-testid={`queue-panel-handle-${idx}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          haptic(8);
          rowDragControls.start(e);
        }}
        className="grid h-10 w-6 shrink-0 cursor-grab touch-none select-none place-items-center rounded-md text-[var(--am-text-tertiary)] opacity-0 transition-[opacity,color,background-color] hover:bg-[var(--am-surface)] hover:text-[var(--am-text)] group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing max-md:opacity-100"
      >
        <GripVertical className="h-4 w-4" strokeWidth={1.9} />
      </button>
    </Reorder.Item>
  );
}

/**
 * Desktop floating "Siguiente" (Up Next) panel — Apple Music style frosted glass panel on the right.
 * Opened from the queue icon in the floating player capsule.
 */
export function QueuePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queue = useMusicStore((s) => s.queue);
  const currentIndex = useMusicStore((s) => s.currentIndex);
  const playQueueAt = useMusicStore((s) => s.playQueueAt);
  const reorderQueue = useMusicStore((s) => s.reorderQueue);
  const clearQueue = useMusicStore((s) => s.clearQueue);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
    <motion.aside
      data-testid="queue-floating-panel"
      aria-label="Siguiente"
      initial={{ x: 32, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 32, opacity: 0, transition: { duration: 0.18, ease: [0.32, 0.72, 0, 1] } }}
      transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
      style={{ zIndex: 110, willChange: 'transform, opacity' }}
      className="am-queue-panel fixed bottom-[14px] right-[14px] top-[14px] hidden w-[320px] flex-col overflow-hidden rounded-[20px] md:flex"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-3 pt-4">
        <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--am-text)]">Siguiente</h2>
        <button
          type="button"
          onClick={clearQueue}
          disabled={queue.length <= 1}
          className="rounded-full px-2 py-1 text-[13px] font-medium text-[var(--am-text-secondary)] transition-colors hover:text-[var(--am-accent)] disabled:cursor-default disabled:opacity-40 disabled:hover:text-[var(--am-text-secondary)]"
        >
          Limpiar
        </button>
      </div>

      <div
        data-testid="queue-floating-scroll"
        className="am-scroll flex-1 overflow-y-auto overscroll-y-contain px-2.5 pb-[84px]"
      >
        {queue.length === 0 ? (
          <p className="px-2 py-8 text-center text-[13px] text-[var(--am-text-secondary)]">
            La cola está vacía
          </p>
        ) : (
          <Reorder.Group axis="y" values={queue} onReorder={reorderQueue} className="space-y-0.5">
            {queue.map((item, idx) => (
              <QueueRow
                key={item.queueUid || `${item.videoId || `${item.artist}|${item.title}`}-${idx}`}
                item={item}
                idx={idx}
                isActive={idx === currentIndex}
                onPlay={() => playQueueAt(idx)}
              />
            ))}
          </Reorder.Group>
        )}
      </div>
    </motion.aside>
      )}
    </AnimatePresence>
  );
}
