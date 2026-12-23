import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, X } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { safeExternalUrl } from '../utils/musicHelpers';
import { GlassCard } from './liquid-glass';
import { Portal } from './Portal';

export function Toast() {
  const toast = useMusicStore((s) => s.toast);
  const dismissToast = useMusicStore((s) => s.dismissToast);
  const safeHref = safeExternalUrl(toast?.actionUrl);

  return (
    <Portal>
      <div
        aria-live="polite"
        style={{ zIndex: 'var(--z-toasts)' }}
        className="pointer-events-none fixed inset-x-0 top-14 flex justify-center px-4"
      >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96, transition: { duration: 0.16, ease: [0.32, 0.72, 0, 1] } }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="pointer-events-auto"
          >
            <GlassCard
              blur={12}
              tint={0.78}
              optics={{ borderAlpha: 0.12, dark: { borderAlpha: 0.16, tint: 0.72 } }}
              className="flex max-w-lg items-center gap-3 rounded-2xl border border-black/10 px-4 py-2.5 text-[13px] font-medium text-[var(--am-text)] dark:border-white/[0.14]"
            >
              <span className="min-w-0 leading-snug">{toast.message}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--am-accent)] px-2.5 py-1 text-[12px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
                >
                  <span>{toast.actionLabel}</span>
                </button>
              )}
              {toast.actionLabel && !toast.onAction && safeHref && (
                <button
                  type="button"
                  onClick={() => {
                    window.open(safeHref, '_blank', 'noopener,noreferrer');
                    dismissToast();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--am-accent)] px-2.5 py-1 text-[12px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
                >
                  <span>{toast.actionLabel}</span>
                  <ExternalLink className="h-3 w-3" strokeWidth={2} />
                </button>
              )}
              <button
                type="button"
                onClick={dismissToast}
                aria-label="Cerrar aviso"
                className="shrink-0 rounded-full p-0.5 text-[var(--am-text-secondary)] transition-colors hover:text-[var(--am-text)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </Portal>
  );
}
