import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  Clock,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Sparkles,
  X,
} from 'lucide-react';
import { useMusicStore } from '../../store/useMusicStore';
import { getInterpolatedPlaybackTimeMs } from '../../utils/playbackClock';
import { ensureAudioAnalyser, sampleBassLevel } from '../../utils/audioLevel';
import { getPaletteLuminance } from '../../utils/musicHelpers';
import { haptic } from '../../utils/haptics';
import {
  NP_TYPE_STYLE_LABEL,
  formatImmersiveDate,
  formatImmersiveTime,
  type ImmersiveTypeStyle,
  type NpClockFormat,
} from '../../utils/npModes';
import type { LyricLine } from '../../types/music';
import {
  LiquidPopover,
  getAnchorFromEvent,
  POP_ITEM,
  POP_SEP,
  type PopoverAnchor,
} from '../ui/LiquidPopover';

interface ImmersiveLyricsViewProps {
  palette: Array<[number, number, number]>;
  showClock: boolean;
  wavesEnabled: boolean;
  typeStyle: ImmersiveTypeStyle;
  clockFormat: NpClockFormat;
  renderQueueContent: (compact?: boolean) => React.ReactNode;
  onDismiss: () => void;
  onExitToNormal: () => void;
  onToggleClock: () => void;
  onToggleWaves: () => void;
  onChangeTypeStyle: (style: ImmersiveTypeStyle) => void;
}

/** Whole word merged from TTML syllables — faithful port of ImmersiveWords.kt WordTunnel. */
interface StageWord {
  text: string;
  startMs: number;
  endMs: number;
  lineIdx: number;
  slanted: boolean;
  isConnector: boolean;
}

interface StagePhrase {
  id: string;
  lineIdx: number;
  words: StageWord[];
  startMs: number;
  endMs: number;
  bgText?: string;
  bgStartMs?: number;
  bgEndMs?: number;
  /** True only when the line lacks real word timestamps (mode === 'line'). */
  isLineOnly: boolean;
  lineText: string;
}

const LEAD_MS = 130;
const FIRST_CJK = 0x3040;
const MAX_WORDS_PER_PHRASE = 5;

const CONNECTORS = new Set([
  'oh', 'no', 'ah', 'it', 'i', 'you', 'a', 'an', 'the', 'and', 'to', 'my', 'me', 'be', 'in', 'on',
  'of', 'is', 'we', 'so', 'do', 'go', 'up', 'if', 'or', 'as', 'at', 'by', 'de', 'la', 'que', 'el',
  'en', 'un', 'una', 'y', 'mi', 'tu', 'se', 'lo', 'si', 'por', 'con', 'pa', 'va', 'al', 'del', 'es',
  'era', 'o', 'u', 'e', 'ni', 'ya', 'te', 'su', 'me', 'nos', 'les', 'lo',
]);

function isConnectorWord(text: string): boolean {
  const clean = text.toLowerCase().replace(/[^a-záéíóúüñ]/g, '');
  return clean.length <= 2 || CONNECTORS.has(clean);
}

/**
 * Port of WordTunnel.of() from ozyern/exhale desktop/.../ImmersiveWords.kt:
 * - Merges syllable pieces into whole words (preserving unspaced CJK pairs)
 * - Strips outer punctuation wrappers () []
 * - Enforces >= 60ms spacing against overlapping word sources
 * - Splits long lines into 2-5 word editorial phrases so the stage breathes like "Oh no, Ah it"
 */
function buildStagePhrases(lines: LyricLine[], isWordMode: boolean): StagePhrase[] {
  const phrases: StagePhrase[] = [];
  let prevEndStart = -1;

  lines.forEach((line, lineIdx) => {
    const rawBgText = line.bgVocals?.text?.trim() || '';
    const bgStartMs = line.bgVocals?.startMs ?? line.startMs;
    const bgEndMs = line.bgVocals?.endMs ?? line.endMs ?? line.startMs + 4000;
    const leadPieces =
      isWordMode && line.lineMode !== 'line' && Array.isArray(line.words)
        ? line.words.filter((w) => !w.isBackground && w.text.length > 0)
        : [];

    if (leadPieces.length === 0) {
      const text = (line.text || rawBgText).trim();
      if (!text) return;
      phrases.push({
        id: `line-${lineIdx}`,
        lineIdx,
        words: [],
        startMs: line.startMs,
        endMs: line.endMs ?? line.startMs + 4000,
        bgText: line.text?.trim() ? rawBgText : undefined,
        bgStartMs,
        bgEndMs,
        isLineOnly: true,
        lineText: text,
      });
      return;
    }

    const merged: StageWord[] = [];
    let buf = '';
    let wordStart = 0;
    let wordEnd = 0;

    leadPieces.forEach((piece, i) => {
      if (buf.length === 0) {
        wordStart = piece.startMs;
        wordEnd = piece.endMs;
      } else {
        wordEnd = Math.max(wordEnd, piece.endMs);
      }
      buf += piece.text;

      const next = leadPieces[i + 1];
      const lastChar = piece.text[piece.text.length - 1] || '';
      const nextChar = next?.text?.[0] || '';
      const unspacedCjk =
        Boolean(next) &&
        nextChar.charCodeAt(0) >= FIRST_CJK &&
        lastChar.charCodeAt(0) >= FIRST_CJK;
      const pieceEndsWord =
        Boolean(piece.endsWithSpace) ||
        /\s$/.test(piece.text) ||
        !next ||
        unspacedCjk;

      if (!pieceEndsWord) return;

      const cleaned = buf.trim().replace(/^[([\]\s]+|[()[\]\s]+$/g, '').trim();
      buf = '';
      if (!cleaned) return;

      const at = Math.max(wordStart, prevEndStart + 60);
      prevEndStart = at;
      merged.push({
        text: cleaned,
        startMs: at,
        endMs: Math.max(wordEnd, at + 60),
        lineIdx,
        slanted: lineIdx % 3 === 2,
        isConnector: isConnectorWord(cleaned),
      });
    });

    if (merged.length === 0) return;

    // Partition into balanced 2-5 word chunks so the stage stays clean and editorial
    const chunks: StageWord[][] = [];
    if (merged.length <= MAX_WORDS_PER_PHRASE) {
      chunks.push(merged);
    } else {
      let i = 0;
      while (i < merged.length) {
        const remaining = merged.length - i;
        let size = Math.min(4, remaining);
        if (remaining === 5) size = 5;
        else if (remaining === 6) size = 3;
        else if (remaining - size === 1) size = Math.max(2, size - 1);
        chunks.push(merged.slice(i, i + size));
        i += size;
      }
    }

    chunks.forEach((chunk, ci) => {
      const isLast = ci === chunks.length - 1;
      phrases.push({
        id: `p-${lineIdx}-${ci}`,
        lineIdx,
        words: chunk,
        startMs: chunk[0].startMs,
        endMs: chunk[chunk.length - 1].endMs,
        bgText: isLast && rawBgText ? rawBgText : undefined,
        bgStartMs: isLast && rawBgText ? bgStartMs : undefined,
        bgEndMs: isLast && rawBgText ? bgEndMs : undefined,
        isLineOnly: false,
        lineText: chunk.map((w) => w.text).join(' '),
      });
    });
  });

  return phrases;
}

function useIsNarrow(breakpoint = 640): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  );
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < breakpoint);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [breakpoint]);
  return narrow;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/* ── Port of EdgeLight perimeter beams, caustic wisps & Speck dust from
 *    ozyern/exhale ImmersiveLyrics.kt and StagePaint.kt in lightweight Canvas 2D ── */
function ImmersiveCanvas({
  palette,
  wavesEnabled,
  active,
  playing,
  energyRef,
}: {
  palette: Array<[number, number, number]>;
  wavesEnabled: boolean;
  active: boolean;
  playing: boolean;
  energyRef: React.MutableRefObject<number>;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const paletteKey = palette.flat().join(',');

  useEffect(() => {
    if (!wavesEnabled || !active) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.innerWidth < 768;
    const dprCap = isMobile ? 1.25 : 1.5;
    let w = 0;
    let h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Deterministic seeded specks matching Speck(Random(seed * 6151 + 17)) in StagePaint.kt
    const seeded = (seed: number) => {
      const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const COUNT = isMobile ? 45 : 52;
    const specks = Array.from({ length: COUNT }, (_, i) => {
      const s = i * 6151 + 17;
      return {
        turn: seeded(s + 1) * Math.PI * 2,
        start: seeded(s + 2),
        pace: 0.5 + seeded(s + 3) * 0.9,
        weight: 0.5 + seeded(s + 4) * 0.9,
      };
    });

    const p0 = palette[0] ?? [165, 205, 215];
    const tintR = Math.round(p0[0] * 0.3 + 255 * 0.7);
    const tintG = Math.round(p0[1] * 0.3 + 255 * 0.7);
    const tintB = Math.round(p0[2] * 0.3 + 255 * 0.7);

    // Perimeter helper from EdgeLight around()
    const perimeterPoint = (sNorm: number): [number, number] => {
      const perim = 2 * (w + h);
      let s = (((sNorm % 1) + 1) % 1) * perim;
      if (s < w) return [s, 0];
      s -= w;
      if (s < h) return [w, s];
      s -= h;
      if (s < w) return [w - s, h];
      s -= w;
      return [0, h - s];
    };

    const drawBand = (head: number, span: number, level: number) => {
      const steps = 42;
      const glowDepth = 30 + 42 * level;
      ctx.beginPath();
      for (let i = 0; i <= steps; i += 1) {
        const d = i / steps;
        const s = head + d * span;
        const [x, y] = perimeterPoint(s);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Wide outer bloom matching EdgeLight exp(-d / (34 + 40 * level))
      ctx.strokeStyle = `rgba(${tintR},${tintG},${tintB},${(0.09 + 0.08 * level).toFixed(3)})`;
      ctx.lineWidth = 20 + 18 * level;
      ctx.shadowBlur = glowDepth;
      ctx.shadowColor = `rgba(${tintR},${tintG},${tintB},${(0.42 + 0.24 * level).toFixed(3)})`;
      ctx.stroke();

      // Mid glowing rim
      ctx.strokeStyle = `rgba(${tintR},${tintG},${tintB},${(0.22 + 0.16 * level).toFixed(3)})`;
      ctx.lineWidth = 5 + 6 * level;
      ctx.shadowBlur = glowDepth * 0.6;
      ctx.stroke();

      // Crisp inner highlight core
      ctx.strokeStyle = `rgba(255,255,255,${(0.44 + 0.28 * level).toFixed(3)})`;
      ctx.lineWidth = 1.6 + 1.8 * level;
      ctx.shadowBlur = 10;
      ctx.stroke();
    };

    // Soft caustic strand() wave wisps inspired by EdgeLight shader in ImmersiveLyrics.kt
    const drawSideStrand = (
      side: -1 | 1,
      atNorm: number,
      bend: number,
      seed: number,
      t: number,
      alphaBase: number
    ) => {
      const xBase = side < 0 ? w * 0.01 : w * 0.99;
      const maxXReach = Math.min(170, w * 0.16);
      ctx.beginPath();
      const segs = isMobile ? 32 : 48;
      for (let i = 0; i <= segs; i += 1) {
        const u = i / segs; // 0..1 vertically
        const qy = u * 2 - 1;
        const wave =
          Math.sin(qy * 2.4 + t * 0.25 + seed) * bend +
          Math.sin(qy * 4.8 - t * 0.31 + seed * 1.7) * 0.09;
        const alive = smoothstep(0.1, 0.92, 0.5 + 0.5 * Math.sin(qy * 3.6 + seed * 2.4 - t * 0.29));
        const envelope = 1 - smoothstep(0.55, 1.0, Math.abs(qy));
        const offset = (atNorm * 58 + (0.5 + 0.5 * wave) * maxXReach * 0.62) * (0.65 + 0.35 * alive) * envelope;
        const x = xBase - side * offset;
        const y = u * h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${tintR},${tintG},${tintB},${(alphaBase * 0.62).toFixed(3)})`;
      ctx.lineWidth = 4.2;
      ctx.shadowBlur = 24;
      ctx.shadowColor = `rgba(${tintR},${tintG},${tintB},${(alphaBase * 2.1).toFixed(3)})`;
      ctx.stroke();

      ctx.strokeStyle = `rgba(255,255,255,${(alphaBase * 0.95).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.shadowBlur = 12;
      ctx.stroke();
    };

    let seconds = 0;
    let flight = 0;
    let level = 0.4;
    let lastTs = performance.now();

    const draw = (dt: number) => {
      const isPlayingNow = playingRef.current;
      // Decay word impact energy like ImmersiveLyrics.kt: rest = 0.40 + 0.08*sin(1.7t)
      const rest = isPlayingNow ? 0.4 + 0.08 * Math.sin(seconds * 1.7) : 0.12;
      energyRef.current = rest + (energyRef.current - rest) * Math.exp(-dt * 1.7);
      const energy = energyRef.current;

      // Audio-reactive bass level when same-origin stream allows AnalyserNode; else smooth sin/cos
      const heard = isPlayingNow ? sampleBassLevel() : -1;
      const targetLevel =
        heard < 0 || !isPlayingNow
          ? (isPlayingNow ? 0.46 : 0.3) + 0.12 * Math.sin(seconds * 1.3)
          : heard;
      const tau = targetLevel > level ? 0.07 : 0.34;
      level += (targetLevel - level) * (1 - Math.exp(-dt / tau));

      seconds += dt;
      flight += dt * (0.08 + 0.62 * energy + 0.22 * level);

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Two opposite perimeter light bands (EdgeLight turn/band formulas)
      const turn = seconds * 0.062 + 0.02 * Math.sin(seconds * 0.37);
      drawBand(turn, 0.4, level);
      drawBand(turn + 0.5, 0.37, level);

      // Subtle caustic edge strands flaring with word energy
      const wispAlpha = 0.09 + 0.13 * energy;
      drawSideStrand(-1, 0.12, 0.3, 0.7, seconds, wispAlpha);
      drawSideStrand(-1, 0.52, 0.16, 2.9, seconds, wispAlpha * 0.72);
      drawSideStrand(1, 0.3, 0.26, 4.1, seconds, wispAlpha);
      drawSideStrand(1, -0.22, 0.18, 1.8, seconds, wispAlpha * 0.72);

      // Radial dust specks in headlights (exact formula from StagePaint.kt Speck.draw)
      ctx.shadowBlur = 0;
      const cx = w * 0.5;
      const cy = h * 0.3;
      const diag = Math.hypot(w, h) * 0.62;
      const minDim = Math.min(w, h);
      for (const s of specks) {
        const life = (s.start + flight * s.pace) % 1;
        const out = Math.pow(life, 2.1) * diag;
        if (out < minDim * 0.1) continue;
        const dx = Math.cos(s.turn);
        const dy = Math.sin(s.turn);
        const x0 = cx + dx * out;
        const y0 = cy + dy * out;
        if (x0 < 0 || x0 > w || y0 < 0 || y0 > h) continue;
        const len = out * (0.012 + 0.085 * energy);
        const x1 = x0 + dx * len;
        const y1 = y0 + dy * len;
        const a = Math.min(1, life * 2.2) * Math.pow(1 - life, 0.6) * 0.62;
        const grad = ctx.createLinearGradient(x0, y0, x1, y1);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, `rgba(255,255,255,${a.toFixed(3)})`);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.strokeStyle = grad;
        ctx.lineCap = 'round';
        ctx.lineWidth = s.weight * 1.3 * (0.5 + life);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (reduce) {
      draw(0);
      return () => window.removeEventListener('resize', resize);
    }

    let raf = 0;
    let lastDraw = 0;
    const minStep = 1000 / (isMobile ? 30 : 60);
    const loop = (ts: number) => {
      if (!document.hidden && ts - lastDraw >= minStep - 0.5) {
        const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
        lastTs = ts;
        lastDraw = ts;
        draw(dt);
      } else if (document.hidden) {
        lastTs = ts;
      }
      raf = requestAnimationFrame(loop);
    };
    const onVis = () => {
      lastDraw = 0;
      lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVis);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wavesEnabled, active, paletteKey]);

  if (!wavesEnabled || !active) return null;
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="np-immersive-canvas"
      className="pointer-events-none absolute inset-0 z-[2] h-full w-full"
    />
  );
}

function getWordTypeStyle(
  typeStyle: ImmersiveTypeStyle,
  protagonist: boolean,
  slanted: boolean
): React.CSSProperties {
  if (typeStyle === 'bold') {
    return {
      fontSize: 'clamp(30px, 5.4vw, 76px)',
      fontWeight: 800,
      lineHeight: 1.04,
      letterSpacing: '-0.025em',
      color: '#ffffff',
      textShadow: '0 0 28px rgba(255,255,255,0.34)',
    };
  }
  if (typeStyle === 'serif') {
    return {
      fontSize: protagonist ? 'clamp(32px, 5.8vw, 80px)' : 'clamp(22px, 3.6vw, 48px)',
      fontWeight: protagonist ? 600 : 500,
      fontStyle: !protagonist || slanted ? 'italic' : 'normal',
      fontFamily: "Georgia, 'Sitka Display', 'Times New Roman', serif",
      lineHeight: 1.06,
      color: protagonist ? '#ffffff' : 'rgba(255,255,255,0.74)',
      textShadow: protagonist ? '0 0 26px rgba(255,255,255,0.32)' : '0 0 18px rgba(255,255,255,0.18)',
    };
  }
  // Expresivo mixto (default — faithful to "Oh no, Ah it")
  if (protagonist) {
    return {
      fontSize: 'clamp(34px, 6.2vw, 90px)',
      fontWeight: 900,
      lineHeight: 0.98,
      letterSpacing: '-0.03em',
      color: '#ffffff',
      textShadow: '0 0 30px rgba(255,255,255,0.40)',
    };
  }
  return {
    fontSize: 'clamp(20px, 3.2vw, 44px)',
    fontWeight: 500,
    fontStyle: 'italic',
    lineHeight: 1.1,
    color: 'rgba(255,255,255,0.68)',
    textShadow: '0 0 18px rgba(255,255,255,0.18)',
  };
}

function KineticPhraseStage({
  phrases,
  nowMs,
  typeStyle,
  onWordImpact,
}: {
  phrases: StagePhrase[];
  nowMs: number;
  typeStyle: ImmersiveTypeStyle;
  onWordImpact: (holdMs: number) => void;
}) {
  const lastWordIdRef = useRef<string>('');

  const { activePhrase, nextPhrase } = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < phrases.length; i += 1) {
      if (phrases[i].startMs <= nowMs + 10) idx = i;
      else break;
    }
    return {
      activePhrase: idx >= 0 ? phrases[idx] : null,
      nextPhrase: idx >= 0 && idx + 1 < phrases.length ? phrases[idx + 1] : null,
    };
  }, [phrases, nowMs]);

  // Port of holdAt() from ImmersiveWords.kt: fade cleanly during long instrumental breaks
  const gapFade = useMemo(() => {
    if (!activePhrase) return 0;
    const gap = (nextPhrase?.startMs ?? Number.POSITIVE_INFINITY) - activePhrase.endMs;
    if (gap < 2500) return 1;
    const elapsedSinceEnd = nowMs - activePhrase.endMs - 900;
    if (elapsedSinceEnd <= 0) return 1;
    return Math.max(0, Math.min(1, 1 - elapsedSinceEnd / 600));
  }, [activePhrase, nextPhrase, nowMs]);

  // Trigger EdgeLight / Speck energy flare on each newly spoken word
  useEffect(() => {
    if (!activePhrase || activePhrase.isLineOnly) return;
    let latestWord: StageWord | null = null;
    for (let i = activePhrase.words.length - 1; i >= 0; i -= 1) {
      if (activePhrase.words[i].startMs <= nowMs + 10) {
        latestWord = activePhrase.words[i];
        break;
      }
    }
    if (!latestWord) return;
    const key = `${activePhrase.id}:${latestWord.startMs}:${latestWord.text}`;
    if (key !== lastWordIdRef.current) {
      lastWordIdRef.current = key;
      onWordImpact(latestWord.endMs - latestWord.startMs);
    }
  }, [activePhrase, nowMs, onWordImpact]);

  if (!activePhrase || gapFade <= 0.02) {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6">
        <span className="text-[12px] font-medium uppercase tracking-[0.32em] text-white/30">
          {phrases.length === 0 ? 'Sin letra sincronizada' : '• • •'}
        </span>
      </div>
    );
  }

  const bgVisible =
    Boolean(activePhrase.bgText) &&
    typeof activePhrase.bgStartMs === 'number' &&
    nowMs >= activePhrase.bgStartMs - 80 &&
    nowMs <= (activePhrase.bgEndMs ?? activePhrase.endMs) + 450;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-5"
      style={{ opacity: gapFade }}
    >
      <div className="relative mx-auto flex h-full w-full max-w-[min(82vw,1060px)] items-center justify-center">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={activePhrase.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{
              opacity: 0,
              y: -24,
              scale: 0.9,
              filter: 'blur(6px)',
              transition: { duration: 0.34, ease: 'easeIn' },
            }}
            transition={{ duration: 0.16 }}
            className="flex flex-col items-center justify-center"
          >
            {activePhrase.isLineOnly ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.78, y: 16, filter: 'blur(4px)' }}
                animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
                transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
                className="max-w-full text-center"
                style={getWordTypeStyle(typeStyle, true, false)}
              >
                {activePhrase.lineText}
              </motion.div>
            ) : (
              <div className="flex max-w-full flex-wrap items-baseline justify-center gap-x-[0.34em] gap-y-2 text-center">
                {activePhrase.words.map((word, wIdx) => {
                  // STRICT: zero pre-painted future words! Enter ONLY at exact startMs
                  if (word.startMs > nowMs + 10) return null;
                  const protagonist =
                    typeStyle === 'mixed'
                      ? !word.isConnector || (activePhrase.words.length <= 2 && wIdx === 0)
                      : true;
                  const isCurrentWord = nowMs <= word.endMs + 260;
                  return (
                    <motion.span
                      key={`${activePhrase.id}-${wIdx}-${word.startMs}`}
                      data-testid="np-immersive-word"
                      initial={{ opacity: 0, scale: 0.72, y: 14, filter: 'blur(4px)' }}
                      animate={{
                        opacity: isCurrentWord ? 1 : protagonist ? 0.9 : 0.64,
                        scale: 1,
                        y: 0,
                        filter: 'blur(0px)',
                      }}
                      transition={{
                        duration: 0.42,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      style={getWordTypeStyle(typeStyle, protagonist, word.slanted)}
                      className="inline-block max-w-full break-words"
                    >
                      {word.text}
                    </motion.span>
                  );
                })}
              </div>
            )}

            {bgVisible && activePhrase.bgText && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.92, filter: 'blur(3px)' }}
                animate={{ opacity: 0.66, y: 0, scale: 1, filter: 'blur(0px)' }}
                transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                className={`mt-3 text-center ${
                  typeStyle === 'serif' ? "[font-family:Georgia,'Times New Roman',serif]" : ''
                }`}
                style={{
                  fontSize: 'clamp(15px, 2vw, 28px)',
                  fontWeight: 500,
                  fontStyle: 'italic',
                  color: 'rgba(255,255,255,0.74)',
                  textShadow: '0 0 18px rgba(255,255,255,0.18)',
                }}
              >
                {activePhrase.bgText}
              </motion.div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

export function ImmersiveLyricsView({
  palette,
  showClock,
  wavesEnabled,
  typeStyle,
  clockFormat,
  renderQueueContent,
  onDismiss,
  onExitToNormal,
  onToggleClock,
  onToggleWaves,
  onChangeTypeStyle,
}: ImmersiveLyricsViewProps) {
  const narrow = useIsNarrow(640);
  const track = useMusicStore((s) => s.currentTrack);
  const lyrics = useMusicStore((s) => s.lyrics);
  const lyricsOffsetSec = useMusicStore((s) => s.lyricsOffsetSec);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const favorites = useMusicStore((s) => s.favorites);
  const repeat = useMusicStore((s) => s.repeat);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const cycleRepeat = useMusicStore((s) => s.cycleRepeat);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);

  const [nowMs, setNowMs] = useState(
    () => getInterpolatedPlaybackTimeMs() + lyricsOffsetSec * 1000
  );
  const [clockNow, setClockNow] = useState(() => new Date());
  const [listOpen, setListOpen] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [driftX, setDriftX] = useState(0);
  const ttRef = useRef<HTMLButtonElement | null>(null);
  const energyRef = useRef(0.4);
  const offsetMsRef = useRef(lyricsOffsetSec * 1000);
  offsetMsRef.current = lyricsOffsetSec * 1000;

  // Attempt safe same-origin AnalyserNode hookup when waves are enabled and audio plays
  useEffect(() => {
    if (!wavesEnabled || !isPlaying) return;
    ensureAudioAnalyser();
  }, [wavesEnabled, isPlaying, track?.videoId]);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    let lastDrift = 0;
    const t0 = performance.now();
    const tick = (ts: number) => {
      if (ts - last >= 33) {
        last = ts;
        // Include Exhale Lead (130ms) only softly via +0 so zero words pre-paint early
        setNowMs(getInterpolatedPlaybackTimeMs() + offsetMsRef.current);
      }
      if (ts - lastDrift >= 120) {
        lastDrift = ts;
        const sec = (ts - t0) / 1000;
        // Gentle cover drift matching TunnelStage sin(t * 0.13) in ImmersiveLyrics.kt
        setDriftX(Math.sin(sec * 0.13) * 2.2);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!showClock) return;
    setClockNow(new Date());
    const id = window.setInterval(() => setClockNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, [showClock]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !popoverOpen) {
        onExitToNormal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExitToNormal, popoverOpen]);

  const lines = useMemo(
    () => (lyrics && lyrics.mode !== 'empty' ? lyrics.lines : []),
    [lyrics]
  );
  const isWordMode = lyrics.mode === 'word';
  const phrases = useMemo(() => buildStagePhrases(lines, isWordMode), [lines, isWordMode]);

  const handleWordImpact = useMemo(
    () => (holdMs: number) => {
      // Exact formula from ImmersiveLyrics.kt: max(energy, min(1, 0.62 + held / 1600))
      const boost = Math.min(1, 0.62 + Math.max(0, holdMs) / 1600);
      energyRef.current = Math.max(energyRef.current, boost);
    },
    []
  );

  if (!track) return null;

  const cover = track.coverHD || track.cover;
  const isFav = favorites.some((t) => t.videoId === track.videoId);
  const light = palette[0] ?? [110, 170, 170];
  const mid = palette[1] ?? [160, 110, 70];
  const deep = palette[2] ?? [40, 30, 30];
  const luma = getPaletteLuminance(palette) / 255;
  // Exact contrast scrim from ImmersiveLyrics.kt: min(0.56, 0.04 + 0.80 * luma)
  const lumaScrim = Math.min(0.56, 0.04 + 0.8 * luma);

  const capBtn = `flex shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-200 active:scale-90 ${
    narrow ? 'h-10 w-10' : 'h-9 w-9'
  }`;

  const capsuleStyle: React.CSSProperties = {
    borderRadius: 999,
    background: 'rgba(14, 16, 18, 0.72)',
    backdropFilter: 'blur(28px)',
    WebkitBackdropFilter: 'blur(28px)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    padding: narrow ? '6px 8px' : '6px 10px',
    gap: 6,
  };

  const repeatActive = repeat !== 'off';
  // Expose LEAD_MS reference for parity note (used internally when needed)
  void LEAD_MS;

  return (
    <div
      data-testid="np-immersive"
      className="absolute inset-0 h-[100dvh] w-screen overflow-hidden"
      style={{ background: '#07080B' }}
    >
      {/* Layer 1 — ambient cover gradient + blurred portrait/cover with slow drift + warm halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background: `radial-gradient(58% 82% at 64% 84%, rgba(${mid.join(',')},0.64) 0%, transparent 70%), radial-gradient(52% 72% at 16% 28%, rgba(${light.join(',')},0.46) 0%, transparent 72%), radial-gradient(46% 64% at 86% 18%, rgba(${light.join(',')},0.28) 0%, transparent 70%), linear-gradient(160deg, rgba(${deep.join(',')},0.92) 0%, #07080B 56%, #080B10 100%)`,
        }}
      />
      <img
        src={cover}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] h-full w-full object-cover opacity-[0.34] blur-[18px] saturate-[1.18]"
        style={{
          objectPosition: 'center 20%',
          transform: `translate3d(${driftX.toFixed(2)}%, 0, 0) scale(1.16)`,
          transition: 'transform 160ms linear',
          WebkitMaskImage:
            'radial-gradient(ellipse 62% 72% at 50% 42%, #000 26%, transparent 80%)',
          maskImage:
            'radial-gradient(ellipse 62% 72% at 50% 42%, #000 26%, transparent 80%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background: `rgba(0, 0, 0, ${lumaScrim.toFixed(2)})`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 46%, rgba(255,255,255,0.06) 0%, transparent 38%, rgba(8,11,16,0.74) 100%)',
        }}
      />

      {/* Layer 2 — Exhale EdgeLight perimeter beams + caustic wisps + Speck dust */}
      <ImmersiveCanvas
        palette={palette}
        wavesEnabled={wavesEnabled}
        active
        playing={isPlaying}
        energyRef={energyRef}
      />

      {/* Layer 3 — outlined editorial clock */}
      {showClock && (
        <motion.div
          layout="position"
          layoutId="ex-clock"
          className="pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center"
          style={{ top: 'clamp(22px, 5vh, 48px)' }}
        >
          <div className="text-[13.5px] font-semibold tracking-wide text-white/[0.88] [text-shadow:0_2px_14px_rgba(0,0,0,0.5)] sm:text-[15px]">
            {formatImmersiveDate(clockNow)}
          </div>
          <div
            className="np-immersive-clock leading-none tabular-nums"
            style={{
              fontFamily:
                typeStyle === 'bold'
                  ? 'var(--font-sf)'
                  : "'Sitka Display', Constantia, Georgia, 'Times New Roman', serif",
              color: 'rgba(255, 255, 255, 0.08)',
              WebkitTextStroke: '1.5px rgba(255, 255, 255, 0.56)',
            }}
          >
            {formatImmersiveTime(clockNow, clockFormat)}
          </div>
        </motion.div>
      )}

      {/* Layer 4 — kinetic real-time phrases */}
      <div
        className="absolute inset-x-0 z-10"
        style={{
          top: narrow ? 'clamp(150px, 27vh, 230px)' : 'clamp(200px, 30vh, 310px)',
          bottom: narrow ? 'clamp(140px, 20vh, 190px)' : 'clamp(120px, 18vh, 170px)',
        }}
      >
        <KineticPhraseStage
          phrases={phrases}
          nowMs={nowMs}
          typeStyle={typeStyle}
          onWordImpact={handleWordImpact}
        />
        <span className="sr-only">
          {isWordMode ? 'Letras palabra por palabra' : 'Letras por línea'}
        </span>
      </div>

      {/* Layer 5 — floating 42×42 mini cover + 7-button capsule */}
      <div
        className={`np-peripheral-controls absolute z-30 flex flex-col gap-2.5 ${
          narrow
            ? 'bottom-[max(14px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 items-center'
            : 'bottom-6 right-6 items-end'
        }`}
      >
        <motion.button
          layout
          layoutId="np-cover"
          type="button"
          onClick={() => {
            haptic(8);
            onExitToNormal();
          }}
          aria-label="Volver al reproductor normal"
          title="Volver al reproductor normal"
          className="h-[42px] w-[42px] overflow-hidden rounded-[10px] shadow-[0_10px_26px_rgba(0,0,0,0.45)] ring-1 ring-white/25 transition-transform active:scale-95"
        >
          <img src={cover} alt={track.title} className="h-full w-full object-cover" />
        </motion.button>

        <motion.div
          layout
          layoutId="ex-cap-r"
          data-testid="np-immersive-capsule"
          className="flex items-center"
          style={capsuleStyle}
        >
          {/* 1. Play / Pause */}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              togglePlayPause();
            }}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className={`${capBtn} bg-white/[0.92] text-[#111514] hover:bg-white`}
          >
            {isPlaying ? (
              <Pause className="h-[17px] w-[17px] fill-current" strokeWidth={0} />
            ) : (
              <Play className="ml-0.5 h-[17px] w-[17px] fill-current" strokeWidth={0} />
            )}
          </button>

          {/* 2. Repeat (no circle, icon + 3 dots) */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              cycleRepeat();
            }}
            aria-label={`Repetir: ${repeat}`}
            aria-pressed={repeatActive}
            className={`relative ${capBtn} ${
              repeatActive ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            {repeat === 'one' ? (
              <Repeat1 className="h-[17px] w-[17px]" strokeWidth={1.9} />
            ) : (
              <Repeat className="h-[17px] w-[17px]" strokeWidth={1.8} />
            )}
            {repeatActive && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0.5 left-1/2 flex -translate-x-1/2 gap-[2px]"
              >
                {[0, 1, 2].map((i) => (
                  <span key={i} className="block h-[2.5px] w-[2.5px] rounded-full bg-white/90" />
                ))}
              </span>
            )}
          </button>

          {/* 3. Clock toggle */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              onToggleClock();
            }}
            aria-label={showClock ? 'Ocultar reloj y fecha' : 'Mostrar reloj y fecha'}
            aria-pressed={showClock}
            className={`${capBtn} ${
              showClock ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            <Clock className="h-[17px] w-[17px]" strokeWidth={1.9} />
          </button>

          {/* 4. Favorite */}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              toggleFavorite(track);
            }}
            aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            aria-pressed={isFav}
            className={`${capBtn} ${isFav ? 'text-white' : 'text-white/70 hover:text-white'}`}
          >
            <Heart className={`h-[17px] w-[17px] ${isFav ? 'fill-white' : ''}`} strokeWidth={1.9} />
          </button>

          {/* 5. Queue / list */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setListOpen((v) => !v);
            }}
            aria-label="Cola de reproducción"
            aria-pressed={listOpen}
            className={`${capBtn} ${
              listOpen ? 'bg-white/[0.92] text-[#111514]' : 'text-white/70 hover:text-white'
            }`}
          >
            <ListMusic className="h-[17px] w-[17px]" strokeWidth={1.9} />
          </button>

          {/* 6. TT typography / options */}
          <button
            ref={ttRef}
            type="button"
            data-liquid-popover-trigger
            onClick={(e) => {
              e.stopPropagation();
              haptic(8);
              if (popoverOpen) {
                setPopoverOpen(false);
                return;
              }
              setAnchor(getAnchorFromEvent(e.nativeEvent, ttRef.current));
              setPopoverOpen(true);
            }}
            aria-label="Estilo tipográfico y opciones de Immersive"
            aria-expanded={popoverOpen}
            className={`${capBtn} !w-auto px-2 text-[13px] font-bold tracking-tight ${
              popoverOpen ? 'bg-white/[0.16] text-white' : 'text-white/78 hover:text-white'
            }`}
          >
            TT
          </button>

          {/* 7. Close / back to normal */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              onExitToNormal();
            }}
            aria-label="Salir de Exhale Immersive"
            title="Salir de Exhale Immersive"
            className={`${capBtn} text-white/70 hover:bg-white/10 hover:text-white`}
          >
            <X className="h-[17px] w-[17px]" strokeWidth={1.9} />
          </button>
        </motion.div>
      </div>

      {/* Queue panel overlay */}
      <AnimatePresence>
        {listOpen && (
          <motion.div
            key="immersive-queue"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            className={`absolute z-20 overflow-hidden rounded-[26px] border border-white/[0.12] bg-black/55 p-2 shadow-[0_24px_60px_rgba(0,0,0,0.5)] backdrop-blur-2xl ${
              narrow
                ? 'inset-x-3 bottom-[136px] top-[120px]'
                : 'bottom-[110px] right-6 top-[84px] w-[min(380px,40vw)]'
            }`}
          >
            <div className="h-full min-h-0">{renderQueueContent(narrow)}</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TT popover (floating-ui, 4 quadrants) */}
      <LiquidPopover
        open={popoverOpen}
        onClose={() => setPopoverOpen(false)}
        anchor={anchor}
        triggerRef={ttRef}
        placement="cursor"
        width={252}
        estHeight={420}
        mobileSheet
        role="menu"
      >
        <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--am-text-tertiary)]">
          Estilo tipográfico
        </div>
        {(['mixed', 'bold', 'serif'] as ImmersiveTypeStyle[]).map((style) => (
          <button
            key={style}
            type="button"
            role="menuitemradio"
            aria-checked={typeStyle === style}
            className={POP_ITEM}
            onClick={() => {
              haptic(8);
              onChangeTypeStyle(style);
            }}
          >
            <span>{NP_TYPE_STYLE_LABEL[style]}</span>
            {typeStyle === style && <span className="am-pop-item-trailing font-semibold">ON</span>}
          </button>
        ))}
        <div className={POP_SEP} />
        <button
          type="button"
          role="menuitem"
          className={POP_ITEM}
          onClick={() => {
            haptic(8);
            onToggleWaves();
          }}
        >
          <Sparkles strokeWidth={1.85} />
          <span>Ondas de luz y partículas</span>
          <span className="am-pop-item-trailing font-semibold">{wavesEnabled ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={POP_ITEM}
          onClick={() => {
            haptic(8);
            onToggleClock();
          }}
        >
          <Clock strokeWidth={1.85} />
          <span>Mostrar reloj y fecha</span>
          <span className="am-pop-item-trailing font-semibold">{showClock ? 'ON' : 'OFF'}</span>
        </button>
        <div className={POP_SEP} />
        <button
          type="button"
          role="menuitem"
          className={POP_ITEM}
          onClick={() => {
            setPopoverOpen(false);
            haptic(8);
            onExitToNormal();
          }}
        >
          <ChevronLeft strokeWidth={1.85} />
          <span>Cerrar Letras</span>
        </button>
      </LiquidPopover>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar reproductor"
        className="sr-only"
        tabIndex={-1}
      />
    </div>
  );
}
