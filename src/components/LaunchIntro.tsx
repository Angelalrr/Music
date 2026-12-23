import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const SESSION_KEY = 'am-launch-intro-seen';

/**
 * Exhale-style launch intro: ~0.75 s deep-emerald canvas with a candlelit-gold
 * wordmark that glows out of Brina Glass. Plays once per session, is cancelable
 * on any tap/key, and is skipped with prefers-reduced-motion.
 */
export function LaunchIntro() {
  const [show, setShow] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return false;
      sessionStorage.setItem(SESSION_KEY, '1');
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
      return true;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!show) return;
    const dismiss = () => setShow(false);
    const timer = window.setTimeout(dismiss, 750);
    window.addEventListener('pointerdown', dismiss, { passive: true });
    window.addEventListener('keydown', dismiss);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', dismiss);
    };
  }, [show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="launch-intro"
          aria-hidden="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03, transition: { duration: 0.28, ease: [0.32, 0.72, 0, 1] } }}
          onClick={() => setShow(false)}
          style={{ zIndex: 400, backgroundColor: '#071310' }}
          className="fixed inset-0 flex flex-col items-center justify-center overflow-hidden select-none"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(45% 45% at 50% 46%, rgba(230,194,122,0.18), transparent 70%), radial-gradient(60% 55% at 50% 105%, rgba(48,168,132,0.28), transparent 72%)',
            }}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26, mass: 0.7 }}
            className="relative flex flex-col items-center gap-3"
          >
            <span
              className="flex h-[68px] w-[68px] items-center justify-center rounded-[20px]"
              style={{
                background: 'linear-gradient(145deg, rgba(230,194,122,0.28), rgba(13,33,27,0.72))',
                border: '1px solid rgba(246,218,158,0.34)',
                boxShadow: 'inset 0 1px 0 rgba(246,218,158,0.42), 0 22px 54px rgba(0,0,0,0.55), 0 0 44px rgba(230,194,122,0.22)',
              }}
            >
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M19.5 3.2v12.1a3.2 3.2 0 1 1-1.7-2.8V7.1l-9.3 2v8.2a3.2 3.2 0 1 1-1.7-2.8V6.8c0-.8.5-1.5 1.3-1.7l10.2-2.2c.7-.1 1.2.1 1.2.3Z"
                  fill="#e6c27a"
                />
              </svg>
            </span>
            <span
              className="text-[30px] font-bold tracking-[-0.035em]"
              style={{
                color: '#e6c27a',
                textShadow: '0 0 28px rgba(230,194,122,0.42), 0 1px 0 rgba(255,245,220,0.3)',
              }}
            >
              Music
            </span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
