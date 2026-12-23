import { useEffect, useRef, useState } from 'react';

interface Props {
  top: string;
  bottom: string;
  resetKey?: string;
  className?: string;
}

export function SyncedMarqueePair({ top, bottom, resetKey, className }: Props) {
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const topWrapRef = useRef<HTMLDivElement>(null);
  const bottomWrapRef = useRef<HTMLDivElement>(null);
  const [topOverflow, setTopOverflow] = useState(false);
  const [bottomOverflow, setBottomOverflow] = useState(false);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const measure = () => {
      const topEl = topRef.current;
      const bottomEl = bottomRef.current;
      const topWrap = topWrapRef.current;
      const bottomWrap = bottomWrapRef.current;
      if (!topEl || !bottomEl || !topWrap || !bottomWrap) return;
      const topOv = topEl.scrollWidth > topWrap.clientWidth + 1;
      const bottomOv = bottomEl.scrollWidth > bottomWrap.clientWidth + 1;
      setTopOverflow(topOv);
      setBottomOverflow(bottomOv);
      if (topOv || bottomOv) {
        const maxScroll = Math.max(
          topOv ? topEl.scrollWidth - topWrap.clientWidth : 0,
          bottomOv ? bottomEl.scrollWidth - bottomWrap.clientWidth : 0
        );
        const speed = 30; // px/s
        const moveTime = maxScroll / speed;
        const total = 2.0 + moveTime + 1.5;
        setDuration(total);
      } else {
        setDuration(0);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (topWrapRef.current) ro.observe(topWrapRef.current);
    if (bottomWrapRef.current) ro.observe(bottomWrapRef.current);
    return () => ro.disconnect();
  }, [top, bottom, resetKey]);

  const maskStyle = (overflow: boolean): React.CSSProperties =>
    overflow
      ? { maskImage: 'linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%)', WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 6%, #000 94%, transparent 100%)' }
      : {};

  const animStyle = (overflow: boolean, paused: boolean): React.CSSProperties => {
    if (!overflow || duration <= 0) return {};
    return {
      animation: `am-marquee ${duration}s linear infinite`,
      animationPlayState: paused ? 'paused' : 'running',
      animationDelay: '2s',
    };
  };

  // We need per-line hover pause; use state per line
  const [topPaused, setTopPaused] = useState(false);
  const [bottomPaused, setBottomPaused] = useState(false);

  return (
    <div className={className}>
      <div
        ref={topWrapRef}
        style={maskStyle(topOverflow)}
        onMouseEnter={() => setTopPaused(true)}
        onMouseLeave={() => setTopPaused(false)}
      >
        <div ref={topRef} style={animStyle(topOverflow, topPaused)}>
          {top}
        </div>
      </div>
      <div
        ref={bottomWrapRef}
        style={maskStyle(bottomOverflow)}
        onMouseEnter={() => setBottomPaused(true)}
        onMouseLeave={() => setBottomPaused(false)}
      >
        <div ref={bottomRef} style={animStyle(bottomOverflow, bottomPaused)}>
          {bottom}
        </div>
      </div>
    </div>
  );
}