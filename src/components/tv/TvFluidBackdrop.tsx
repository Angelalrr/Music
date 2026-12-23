import { useEffect, useRef } from 'react';

interface TvFluidBackdropProps {
  palette: Array<[number, number, number]>;
  isPlaying: boolean;
  luminance?: number;
  paused?: boolean;
}

type Rgb = [number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Ultra-lightweight 96x96 canvas fluid backdrop capped at ~24fps
 * specifically tuned for Xiaomi TV Stick HD (1 GB RAM, Android TV / TV Bro).
 */
export function TvFluidBackdrop({ palette, isPlaying, luminance = 95, paused = false }: TvFluidBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRef = useRef<Rgb[]>(
    palette.length >= 4
      ? palette.slice(0, 4)
      : [
          [78, 128, 108],
          [116, 152, 86],
          [56, 108, 134],
          [94, 112, 92],
        ]
  );
  const currentRef = useRef<Rgb[]>(targetRef.current.map((c) => [...c] as Rgb));
  const playingRef = useRef(isPlaying);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if (palette.length === 0) return;
    targetRef.current = [0, 1, 2, 3].map((i) => {
      const c = palette[i % palette.length];
      return [c[0], c[1], c[2]];
    });
  }, [palette]);

  useEffect(() => {
    if (paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 12;
    let lastDraw = 0;
    const frameInterval = 42; // ~24 fps cap for low-RAM TV sticks

    const draw = (ts: number) => {
      rafId = requestAnimationFrame(draw);
      if (ts - lastDraw < frameInterval) return;
      const dt = Math.min(0.12, Math.max(0.01, lastDraw ? (ts - lastDraw) / 1000 : 0.04));
      lastDraw = ts;

      const mix = 1 - Math.exp(-dt * 2.0);
      const cur = currentRef.current;
      const tgt = targetRef.current;
      for (let i = 0; i < 4; i += 1) {
        cur[i][0] = lerp(cur[i][0], tgt[i][0], mix);
        cur[i][1] = lerp(cur[i][1], tgt[i][1], mix);
        cur[i][2] = lerp(cur[i][2], tgt[i][2], mix);
      }
      if (!prefersReduced) {
        phase += dt * (playingRef.current ? 0.28 : 0.08);
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = `rgb(${Math.round((cur[0][0] + cur[1][0] + cur[2][0] + cur[3][0]) * 0.11)}, ${Math.round((cur[0][1] + cur[1][1] + cur[2][1] + cur[3][1]) * 0.11)}, ${Math.round((cur[0][2] + cur[1][2] + cur[2][2] + cur[3][2]) * 0.12)})`;
      ctx.fillRect(0, 0, w, h);

      const blobs: Array<{ x: number; y: number; r: number; c: Rgb }> = [
        { x: w * (0.22 + 0.16 * Math.sin(phase * 0.8)), y: h * (0.22 + 0.16 * Math.cos(phase * 0.6)), r: w * 0.72, c: cur[0] },
        { x: w * (0.80 + 0.15 * Math.cos(phase * 0.7 + 1.1)), y: h * (0.25 + 0.16 * Math.sin(phase * 0.55 + 0.6)), r: w * 0.68, c: cur[1] },
        { x: w * (0.24 + 0.16 * Math.sin(phase * 0.5 + 2.4)), y: h * (0.80 + 0.14 * Math.cos(phase * 0.65 + 1.7)), r: w * 0.68, c: cur[2] },
        { x: w * (0.78 + 0.14 * Math.cos(phase * 0.6 + 3.2)), y: h * (0.78 + 0.15 * Math.sin(phase * 0.48 + 2.8)), r: w * 0.66, c: cur[3] },
      ];

      for (const b of blobs) {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        const rr = Math.round(b.c[0]);
        const gg = Math.round(b.c[1]);
        const bb = Math.round(b.c[2]);
        g.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, 0.9)`);
        g.addColorStop(0.5, `rgba(${rr}, ${gg}, ${bb}, 0.42)`);
        g.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [paused]);

  const overBright = Math.max(0, Math.min(1, (luminance - 135) / 95));
  const scrimAlpha = (0.14 + overBright * 0.24).toFixed(3);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#14161a]">
      <canvas ref={canvasRef} width={96} height={96} className="block h-full w-full" />
      <div className="absolute inset-0" style={{ backgroundColor: `rgba(0, 0, 0, ${scrimAlpha})` }} />
    </div>
  );
}
