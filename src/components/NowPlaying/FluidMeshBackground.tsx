import { useEffect, useRef } from 'react';

interface FluidMeshBackgroundProps {
  palette: Array<[number, number, number]>;
  isPlaying: boolean;
  luminance?: number;
}

type Rgb = [number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Lightweight 128x128 fluid canvas backdrop for 60fps mobile performance:
 * - Zero blur(96px) GPU div layers; draws 4 soft radial gradients orbiting smoothly with sin/cos
 * - Preserves vivid luminous artwork colors, adding light dark scrim only on near-white covers
 */
export function FluidMeshBackground({
  palette,
  isPlaying,
  luminance = 95,
}: FluidMeshBackgroundProps) {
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
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const mobileQuery =
      typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)') : null;
    let isMobile = mobileQuery?.matches ?? false;
    const handleMediaChange = (e: MediaQueryListEvent) => {
      isMobile = e.matches;
    };
    if (mobileQuery) {
      mobileQuery.addEventListener('change', handleMediaChange);
    }

    let rafId = 0;
    let frameCount = 0;
    let phase = Math.random() * 100;
    let lastTs = performance.now();

    const drawFrame = (ts: number) => {
      frameCount += 1;
      // On mobile (<768px), draw every 2nd frame (~30fps) to keep lyrics scrolling silky smooth
      if (isMobile && frameCount % 2 === 1) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const dt = Math.min(0.08, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const colorMix = 1 - Math.exp(-dt * 2.2);
      const cur = currentRef.current;
      const tgt = targetRef.current;
      for (let i = 0; i < 4; i += 1) {
        cur[i][0] = lerp(cur[i][0], tgt[i][0], colorMix);
        cur[i][1] = lerp(cur[i][1], tgt[i][1], colorMix);
        cur[i][2] = lerp(cur[i][2], tgt[i][2], colorMix);
      }

      if (!prefersReduced) {
        phase += dt * (playingRef.current ? 0.36 : 0.12);
      }

      const w = canvas.width;
      const h = canvas.height;

      // Vivid deep base derived from average artwork color (never muddy dark/olive)
      const baseR = Math.round((cur[0][0] + cur[1][0] + cur[2][0] + cur[3][0]) * 0.11);
      const baseG = Math.round((cur[0][1] + cur[1][1] + cur[2][1] + cur[3][1]) * 0.11);
      const baseB = Math.round((cur[0][2] + cur[1][2] + cur[2][2] + cur[3][2]) * 0.12);
      ctx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
      ctx.fillRect(0, 0, w, h);

      const blobs: Array<{ x: number; y: number; r: number; c: Rgb; a: number }> = [
        {
          x: w * (0.20 + 0.18 * Math.sin(phase * 0.85)),
          y: h * (0.22 + 0.18 * Math.cos(phase * 0.62)),
          r: w * 0.72,
          c: cur[0],
          a: 0.94,
        },
        {
          x: w * (0.82 + 0.16 * Math.cos(phase * 0.74 + 1.1)),
          y: h * (0.24 + 0.18 * Math.sin(phase * 0.58 + 0.6)),
          r: w * 0.68,
          c: cur[1],
          a: 0.90,
        },
        {
          x: w * (0.24 + 0.18 * Math.sin(phase * 0.54 + 2.4)),
          y: h * (0.80 + 0.16 * Math.cos(phase * 0.68 + 1.7)),
          r: w * 0.70,
          c: cur[2],
          a: 0.88,
        },
        {
          x: w * (0.78 + 0.16 * Math.cos(phase * 0.66 + 3.2)),
          y: h * (0.78 + 0.17 * Math.sin(phase * 0.49 + 2.8)),
          r: w * 0.66,
          c: cur[3],
          a: 0.86,
        },
      ];

      ctx.globalCompositeOperation = 'source-over';
      for (const b of blobs) {
        const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        const rr = Math.round(b.c[0]);
        const gg = Math.round(b.c[1]);
        const bb = Math.round(b.c[2]);
        grad.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${b.a})`);
        grad.addColorStop(0.42, `rgba(${rr}, ${gg}, ${bb}, ${b.a * 0.58})`);
        grad.addColorStop(0.76, `rgba(${rr}, ${gg}, ${bb}, ${b.a * 0.16})`);
        grad.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      if (mobileQuery) {
        mobileQuery.removeEventListener('change', handleMediaChange);
      }
    };
  }, []);

  // Light dark scrim ONLY strengthens when artwork is very bright / nearly white
  const overBright = Math.max(0, Math.min(1, (luminance - 135) / 95));
  const scrimAlpha = (0.10 + overBright * 0.24).toFixed(3);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-[#16181c]">
      <canvas
        ref={canvasRef}
        width={128}
        height={128}
        className="block h-full w-full"
      />
      <div
        className="absolute inset-0 transition-opacity duration-[1000ms] ease-out"
        style={{ backgroundColor: `rgba(0, 0, 0, ${scrimAlpha})` }}
      />
    </div>
  );
}
