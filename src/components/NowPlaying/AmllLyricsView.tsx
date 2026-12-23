import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ExternalLink, Layers, MessageSquareQuote } from 'lucide-react';
import type {
  LyricAlternative,
  LyricBgVocal,
  LyricLine,
  LyricWord,
  LyricsData,
  LyricsGranularity,
} from '../../types/music';
import {
  findActiveLyricIndexMs,
  getLyricsFocusIndex,
  getWordVisualState,
  groupWordsIntoClusters,
  shouldShowInterludeDots,
  splitParentheticalBgVocal,
  splitTrailingParentheticalWords,
} from '../../utils/musicHelpers';
import { getInterpolatedPlaybackTime, getInterpolatedPlaybackTimeMs } from '../../utils/playbackClock';
import { GlassButton, GlassCard } from '../liquid-glass';
import { haptic } from '../../utils/haptics';

const SAFE_ATTR_HOSTS = new Set([
  'lrc.red',
  'www.lrc.red',
  'unison.betterlyrics.org',
  'better-lyrics.boidu.dev',
  'spicylyrics.org',
  'github.com',
  'lrclib.net',
  'genius.com',
  'www.letras.mus.br',
]);

function safeAttributionHref(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (!SAFE_ATTR_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function granularityTag(g: LyricsGranularity | undefined): string {
  switch (g) {
    case 'syllable':
      return 'Sílaba';
    case 'word':
      return 'Palabra';
    case 'line':
      return 'Línea';
    default:
      return 'Texto';
  }
}

interface AmllLyricsViewProps {
  lyrics: LyricsData;
  loading: boolean;
  currentTime: number;
  isPlaying: boolean;
  lyricsOffsetSec?: number;
  compact?: boolean;
  tvMode?: boolean;
  variant?: 'default' | 'fullbleed';
  showTranslations?: boolean;
  alternatives?: LyricAlternative[];
  sweepPending?: boolean;
  onSelectSource?: (providerId: string) => void;
  onSeek: (time: number) => void;
  onBackgroundTap?: () => void;
  selectionMode?: boolean;
  selectedIndices?: number[];
  onStartShareSelection?: (initialIdx?: number) => void;
  onToggleSelectLine?: (idx: number) => void;
  onCancelShareSelection?: () => void;
  onCreateShareCard?: () => void;
}

interface FlatWordEntry {
  slot: number;
  word: LyricWord;
  lineIdx: number;
  isBg: boolean;
}

interface FlatBgEntry {
  bgSlot: number;
  lineIdx: number;
  startMs: number;
  endMs?: number;
  isEstimated: boolean;
}

interface PreparedLine {
  line: LyricLine;
  idx: number;
  displayText: string;
  bgInfo?: LyricBgVocal;
  bgSlot: number;
  hasMainWords: boolean;
  hasBgWords: boolean;
  mainClusters: Array<{
    items: Array<{ slot: number; word: LyricWord }>;
    hasTrailingSpace: boolean;
  }>;
  bgClusters: Array<{
    items: Array<{ slot: number; word: LyricWord }>;
    hasTrailingSpace: boolean;
  }>;
}

function getLineVisuals(
  distSigned: number,
  isFocused: boolean,
  isIntroPreview: boolean,
  clearFocus: boolean,
  compact: boolean,
  isWordModeLine: boolean,
  fullbleed = false
): { blur: number; opacity: number } {
  if (clearFocus) return { blur: 0, opacity: isFocused ? 1 : 0.78 };
  // Line 0 during intro dots stays sharpest and most legible (never dimmer than line 1)
  if (isFocused) return { blur: 0, opacity: 1 };
  const absDist = Math.abs(distSigned);
  if (fullbleed) {
    if (absDist === 1) return { blur: compact ? 0.6 : 0.8, opacity: 0.58 };
    if (absDist === 2) return { blur: compact ? 1.2 : 1.8, opacity: 0.4 };
    if (absDist === 3) return { blur: compact ? 2.0 : 3.0, opacity: 0.24 };
    return { blur: compact ? 2.0 : 3.0, opacity: 0.16 };
  }
  if (absDist > 3) return { blur: 0, opacity: 0.22 };
  // During intro dots, keep future lines softly recessed so line 0 leads clearly
  if (isIntroPreview) {
    if (absDist === 1) return { blur: compact ? 0.6 : 0.9, opacity: 0.56 };
    if (absDist === 2) return { blur: compact ? 1.3 : 1.8, opacity: 0.38 };
    return { blur: compact ? 2.0 : 2.8, opacity: 0.24 };
  }
  // For word-mode future lines, keep container opacity slightly higher so rgba(255,255,255,0.34) stays legible
  const isFutureWord = isWordModeLine && distSigned > 0;
  if (absDist === 1) {
    return { blur: compact ? 0.6 : 0.9, opacity: isFutureWord ? 0.94 : 0.64 };
  }
  if (absDist === 2) {
    return { blur: compact ? 1.3 : 1.9, opacity: isFutureWord ? 0.78 : 0.44 };
  }
  return { blur: compact ? 2.0 : 2.8, opacity: isFutureWord ? 0.58 : 0.28 };
}

function applyWordStyle(
  el: HTMLSpanElement,
  nowMs: number,
  startMs: number,
  endMs: number,
  baseAlpha = 0.34
): 0 | 1 | 2 {
  const res = getWordVisualState(nowMs, startMs, endMs);
  if (res.state === 0) {
    el.style.backgroundImage = 'none';
    el.style.backgroundClip = '';
    el.style.webkitBackgroundClip = '';
    el.style.color = `rgba(255, 255, 255, ${baseAlpha})`;
    el.style.transform = 'translate3d(0, 0, 0)';
    return 0;
  }
  if (res.state === 2) {
    el.style.backgroundImage = 'none';
    el.style.backgroundClip = '';
    el.style.webkitBackgroundClip = '';
    el.style.color = 'rgba(255, 255, 255, 1)';
    el.style.transform = 'translate3d(0, 0, 0)';
    return 2;
  }
  el.style.color = 'transparent';
  el.style.webkitBackgroundClip = 'text';
  el.style.backgroundClip = 'text';
  el.style.backgroundImage =
    'linear-gradient(90deg, rgba(255,255,255,1) ' +
    res.solidEnd.toFixed(1) +
    `%, rgba(255,255,255,${baseAlpha}) ` +
    res.fadeEnd.toFixed(1) +
    '%)';
  el.style.transform = 'translate3d(0, ' + res.liftPx.toFixed(2) + 'px, 0)';
  return 1;
}

function applyForcedWordState(el: HTMLSpanElement, forcedState: 0 | 2, baseAlpha = 0.34): void {
  el.style.backgroundImage = 'none';
  el.style.backgroundClip = '';
  el.style.webkitBackgroundClip = '';
  el.style.color = forcedState === 2 ? 'rgba(255, 255, 255, 1)' : `rgba(255, 255, 255, ${baseAlpha})`;
  el.style.transform = 'translate3d(0, 0, 0)';
}

function InterludeDots({
  startTime,
  endTime,
  isPlaying,
  alignClass,
}: {
  startTime: number;
  endTime: number;
  isPlaying: boolean;
  alignClass: string;
}) {
  const dotRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null]);

  useEffect(() => {
    const updateDots = (now: number) => {
      const span = Math.max(1, endTime - startTime);
      const prog = Math.max(0, Math.min(1, (now - startTime) / span));
      for (let i = 0; i < 3; i += 1) {
        const el = dotRefs.current[i];
        if (!el) continue;
        const threshold = (i + 1) / 3;
        const lit = Math.max(0.28, Math.min(1, (prog - i * 0.28) / (threshold - i * 0.28 + 0.14)));
        el.style.opacity = lit.toFixed(2);
      }
    };
    updateDots(getInterpolatedPlaybackTime());
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      updateDots(getInterpolatedPlaybackTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [startTime, endTime, isPlaying]);

  return (
    <div
      aria-label="Interludio instrumental"
      className={`flex items-center gap-2.5 py-2 ${
        alignClass.includes('right')
          ? 'justify-end'
          : alignClass.includes('center')
            ? 'justify-center'
            : 'justify-start'
      }`}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          ref={(node) => {
            dotRefs.current[i] = node;
          }}
          className={`am-interlude-dot block h-2.5 w-2.5 rounded-full bg-white ${
            isPlaying ? 'am-interlude-dot-live' : ''
          }`}
          style={{ animationDelay: `${i * 0.22}s`, opacity: 0.35 }}
        />
      ))}
    </div>
  );
}

/**
 * Rebuilt strict 3-state AMLL lyrics engine:
 * - Zero fake word timings: LRCLIB / line-only lyrics stay strictly in mode='line'
 * - Every real TTML word/syllable renders in its own isolated <span class="lword">
 *   (display: inline-block; white-space: pre; transition: none !important)
 * - Backing vocals (x-bg) live in a separate <div class="lbg"> with independent startMs/endMs
 * - Uint8Array state cache avoids redundant DOM writes (0=pre, 1=active, 2=done)
 * - Zero React setState inside rAF word loop; setActiveIdx fires only on line transitions
 */
export function AmllLyricsView({
  lyrics,
  loading,
  currentTime,
  isPlaying,
  lyricsOffsetSec = 0,
  compact = false,
  tvMode = false,
  variant = 'default',
  showTranslations = false,
  alternatives = [],
  sweepPending = false,
  onSelectSource,
  onSeek,
  onBackgroundTap,
  selectionMode = false,
  selectedIndices = [],
  onStartShareSelection,
  onToggleSelectLine,
  onCancelShareSelection,
  onCreateShareCard,
}: AmllLyricsViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const wordElsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const wordStatesRef = useRef<Uint8Array>(new Uint8Array(0));
  const bgElsRef = useRef<Array<HTMLDivElement | null>>([]);
  const bgStatesRef = useRef<Uint8Array>(new Uint8Array(0));
  const userPausedUntilRef = useRef<number>(0);
  const autoReturnTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const lastPaintedNowMsRef = useRef<number>(-999999);
  const lastPaintedLineIdxRef = useRef<number>(-99);
  const lastExternalTimeRef = useRef<number>(currentTime);

  const [manualScrolling, setManualScrolling] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [footerPickerOpen, setFooterPickerOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    lyrics.mode === 'word' || lyrics.mode === 'line'
      ? findActiveLyricIndexMs(lyrics.lines, (currentTime + lyricsOffsetSec) * 1000, 80)
      : -1
  );

  const isWordMode = lyrics.mode === 'word';
  const isTimed = isWordMode || lyrics.mode === 'line';
  const isFullBleed = variant === 'fullbleed';
  const hasDuet = useMemo(() => lyrics.lines.some((l) => l.agent === 'v2'), [lyrics.lines]);

  const offsetMsRef = useRef(lyricsOffsetSec * 1000);
  offsetMsRef.current = lyricsOffsetSec * 1000;

  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;

  // Build flat indexed word registry + auto-collapsible bgVocals (zero fake timings!)
  const { preparedLines, flatWords, flatBgs } = useMemo(() => {
    if (!isTimed) {
      return {
        preparedLines: [] as PreparedLine[],
        flatWords: [] as FlatWordEntry[],
        flatBgs: [] as FlatBgEntry[],
      };
    }
    const flat: FlatWordEntry[] = [];
    const bgs: FlatBgEntry[] = [];

    const prepared: PreparedLine[] = lyrics.lines.map((line, idx) => {
      const lineCanWordSweep = isWordMode && line.lineMode !== 'line';
      let rawMain =
        lineCanWordSweep && Array.isArray(line.words) && line.words.length > 0 ? line.words : [];
      let rawBg =
        lineCanWordSweep && Array.isArray(line.bgVocals?.words) && line.bgVocals.words.length > 0
          ? line.bgVocals.words
          : lineCanWordSweep && Array.isArray(line.bgWords) && line.bgWords.length > 0
            ? line.bgWords
            : [];

      let displayText = line.text;
      let bgInfo: LyricBgVocal | undefined;

      if (line.bgVocals && line.bgVocals.text) {
        bgInfo = line.bgVocals;
      } else if (rawBg.length > 0) {
        const txt =
          line.bgText ||
          rawBg
            .map((w, i) => w.text + (w.endsWithSpace && i < rawBg.length - 1 ? ' ' : ''))
            .join('')
            .replace(/\s+/g, ' ')
            .trim();
        bgInfo = {
          text: txt,
          startMs: rawBg[0].startMs,
          endMs: rawBg[rawBg.length - 1].endMs,
          words: rawBg,
          isEstimated: false,
        };
      } else if (line.bgText) {
        bgInfo = {
          text: line.bgText,
          startMs: line.startMs,
          isEstimated: true,
        };
      } else if (rawMain.length > 0) {
        // Real word-timed trailing "(...)" without XML x-bg: preserve its REAL timestamps
        const splitW = splitTrailingParentheticalWords(rawMain);
        if (splitW.bgWords.length > 0) {
          rawMain = splitW.mainWords;
          rawBg = splitW.bgWords;
          displayText = rawMain
            .map((w, i) => w.text + (w.endsWithSpace && i < rawMain.length - 1 ? ' ' : ''))
            .join('')
            .replace(/\s+/g, ' ')
            .trim();
          const bgText = rawBg
            .map((w, i) => w.text + (w.endsWithSpace && i < rawBg.length - 1 ? ' ' : ''))
            .join('')
            .replace(/\s+/g, ' ')
            .trim();
          bgInfo = {
            text: bgText,
            startMs: rawBg[0].startMs,
            endMs: rawBg[rawBg.length - 1].endMs,
            words: rawBg,
            isEstimated: false,
          };
        }
      } else {
        // Fallback for line-mode / plain parenthetical ad-libs: NO fake word timings
        const splitText = splitParentheticalBgVocal(line.text);
        if (splitText.bgText) {
          displayText = splitText.mainText;
          bgInfo = {
            text: splitText.bgText,
            startMs: line.startMs,
            isEstimated: true,
          };
        }
      }

      let bgSlot = -1;
      if (bgInfo && bgInfo.text) {
        bgSlot = bgs.length;
        bgs.push({
          bgSlot,
          lineIdx: idx,
          startMs: bgInfo.startMs,
          endMs: bgInfo.endMs,
          isEstimated: Boolean(bgInfo.isEstimated),
        });
      }

      const mainClusters = groupWordsIntoClusters(
        rawMain.map((word) => {
          const slot = flat.length;
          flat.push({ slot, word, lineIdx: idx, isBg: false });
          return { slot, word, endsWithSpace: word.endsWithSpace };
        })
      ).map((c) => ({
        items: c.items.map((x) => ({ slot: x.slot, word: x.word })),
        hasTrailingSpace: c.hasTrailingSpace,
      }));

      const bgClusters = groupWordsIntoClusters(
        rawBg.map((word) => {
          const slot = flat.length;
          flat.push({ slot, word, lineIdx: idx, isBg: true });
          return { slot, word, endsWithSpace: word.endsWithSpace };
        })
      ).map((c) => ({
        items: c.items.map((x) => ({ slot: x.slot, word: x.word })),
        hasTrailingSpace: c.hasTrailingSpace,
      }));

      return {
        line,
        idx,
        displayText,
        bgInfo,
        bgSlot,
        hasMainWords: rawMain.length > 0,
        hasBgWords: rawBg.length > 0,
        mainClusters,
        bgClusters,
      };
    });

    return { preparedLines: prepared, flatWords: flat, flatBgs: bgs };
  }, [lyrics.lines, isTimed, isWordMode]);

  // Exact getBoundingClientRect() centering scroll (never offsetTop, never CSS scroll-behavior: smooth)
  const scrollToLine = (idx: number, behavior: ScrollBehavior = 'smooth') => {
    const container = scrollRef.current;
    if (!container) return;
    if (idx < 0) {
      container.scrollTo({ top: 0, behavior });
      return;
    }
    const lineEl = lineRefs.current.get(idx);
    if (!lineEl) return;
    const cRect = container.getBoundingClientRect();
    const lRect = lineEl.getBoundingClientRect();
    const anchor = window.innerWidth < 768 ? 0.34 : isFullBleed ? 0.24 : 0.38;
    const targetTop =
      container.scrollTop + (lRect.top - cRect.top) - cRect.height * anchor + lRect.height / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior });
  };

  // Resolve active line index safely (never returns 0 in a mid-song instrumental gap)
  const resolveTargetLineIdx = (nowMs: number): number => {
    if (activeIdxRef.current >= 0) return activeIdxRef.current;
    const first = lyrics.lines[0];
    if (!first) return -1;
    if (nowMs < first.startMs - 500) return -1;
    const found = findActiveLyricIndexMs(lyrics.lines, nowMs, 80);
    return found >= 0 ? found : 0;
  };

  // Reset caches, pause state, and scroll to current line when song lyrics change
  useEffect(() => {
    if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
    userPausedUntilRef.current = 0;
    setManualScrolling(false);
    setHoveredIdx(null);
    setFooterPickerOpen(false);
    wordStatesRef.current = new Uint8Array(flatWords.length);
    wordStatesRef.current.fill(255);
    wordElsRef.current = new Array<HTMLSpanElement | null>(flatWords.length).fill(null);
    bgStatesRef.current = new Uint8Array(flatBgs.length);
    bgStatesRef.current.fill(255);
    bgElsRef.current = new Array<HTMLDivElement | null>(flatBgs.length).fill(null);
    lastPaintedNowMsRef.current = -999999;
    lastPaintedLineIdxRef.current = -99;

    const nowMs = getInterpolatedPlaybackTimeMs() + offsetMsRef.current;
    const initIdx = isTimed ? findActiveLyricIndexMs(lyrics.lines, nowMs, 80) : -1;
    activeIdxRef.current = initIdx;
    setActiveIdx(initIdx);

    const rafId = requestAnimationFrame(() => {
      if (isTimed) {
        scrollToLine(initIdx, initIdx >= 0 ? 'smooth' : 'auto');
      } else if (scrollRef.current) {
        scrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [lyrics.lines, lyrics.mode, flatWords.length, flatBgs.length, isTimed]);

  // Immediate cache invalidation + forced resync on explicit seek or offset change
  useEffect(() => {
    if (!isTimed) return;
    const prevExt = lastExternalTimeRef.current;
    lastExternalTimeRef.current = currentTime;
    const isExplicitSeek = Math.abs(currentTime - prevExt) > 1.25;

    const nowMs = getInterpolatedPlaybackTimeMs() + offsetMsRef.current;
    if (Math.abs(nowMs - lastPaintedNowMsRef.current) > 350 || isExplicitSeek) {
      wordStatesRef.current.fill(255);
      bgStatesRef.current.fill(255);
      lastPaintedNowMsRef.current = -999999;
      const nextIdx = findActiveLyricIndexMs(lyrics.lines, nowMs, 80);
      if (nextIdx !== activeIdxRef.current) {
        activeIdxRef.current = nextIdx;
        setActiveIdx(nextIdx);
      }
      if (isExplicitSeek) {
        if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
        userPausedUntilRef.current = 0;
        setManualScrolling(false);
        requestAnimationFrame(() => scrollToLine(nextIdx, 'smooth'));
      }
    }
  }, [currentTime, lyricsOffsetSec, isTimed, lyrics.lines]);

  // High-frequency rAF loop (zero setState for word sweeps OR bg-vocal expand/collapse)
  useEffect(() => {
    if (!isTimed || preparedLines.length === 0) return;

    const repaintAllForced = (nowMs: number, actIdx: number) => {
      const states = wordStatesRef.current;
      const els = wordElsRef.current;
      for (let i = 0; i < flatWords.length; i += 1) {
        const entry = flatWords[i];
        const el = els[i];
        if (!el) continue;
        // During intro dots keep line 0 unplayed words crisp & legible while at 0% sweep
        const baseAlpha = actIdx < 0 && entry.lineIdx === 0 ? 0.78 : isFullBleed ? 0.56 : 0.34;
        // Every word evaluates against its OWN real startMs/endMs (never parent progress!)
        if (entry.lineIdx < actIdx && entry.word.endMs <= nowMs) {
          applyForcedWordState(el, 2, baseAlpha);
          states[i] = 2;
        } else if (entry.lineIdx > actIdx && entry.word.startMs >= nowMs) {
          applyForcedWordState(el, 0, baseAlpha);
          states[i] = 0;
        } else {
          states[i] = applyWordStyle(el, nowMs, entry.word.startMs, entry.word.endMs, baseAlpha);
        }
      }
    };

    const updateBgVocals = (nowMs: number, actIdx: number) => {
      const bStates = bgStatesRef.current;
      const bEls = bgElsRef.current;
      for (let i = 0; i < flatBgs.length; i += 1) {
        const entry = flatBgs[i];
        const el = bEls[i];
        if (!el) continue;
        let shouldOpen: boolean;
        if (entry.isEstimated) {
          shouldOpen = actIdx === entry.lineIdx;
        } else {
          const endMs = entry.endMs ?? entry.startMs + 2500;
          shouldOpen = nowMs >= entry.startMs - 250 && nowMs <= endMs + 800;
        }
        const desired = shouldOpen ? 1 : 0;
        if (bStates[i] !== desired) {
          bStates[i] = desired;
          el.dataset.bgOpen = shouldOpen ? 'true' : 'false';
        }
      }
    };

    const tickFrame = () => {
      const nowMs = getInterpolatedPlaybackTimeMs() + offsetMsRef.current;
      const nextIdx = findActiveLyricIndexMs(lyrics.lines, nowMs, 80);
      if (nextIdx !== activeIdxRef.current) {
        activeIdxRef.current = nextIdx;
        setActiveIdx(nextIdx);
      }

      if (flatBgs.length > 0) {
        updateBgVocals(nowMs, nextIdx);
      }

      if (isWordMode && flatWords.length > 0) {
        const states = wordStatesRef.current;
        const els = wordElsRef.current;
        const jumped =
          Math.abs(nowMs - lastPaintedNowMsRef.current) > 650 ||
          nextIdx !== lastPaintedLineIdxRef.current;

        if (jumped) {
          states.fill(255);
          repaintAllForced(nowMs, nextIdx);
          lastPaintedLineIdxRef.current = nextIdx;
        } else {
          for (let i = 0; i < flatWords.length; i += 1) {
            const entry = flatWords[i];
            const el = els[i];
            if (!el) continue;
            const w = entry.word;
            const prevState = states[i];

            let desired: 0 | 1 | 2;
            if (nowMs <= w.startMs) desired = 0;
            else if (nowMs >= w.endMs) desired = 2;
            else desired = 1;

            if (desired === 0 && prevState === 0) continue;
            if (desired === 2 && prevState === 2) continue;

            const baseAlpha = nextIdx < 0 && entry.lineIdx === 0 ? 0.78 : isFullBleed ? 0.56 : 0.34;
            states[i] = applyWordStyle(el, nowMs, w.startMs, w.endMs, baseAlpha);
          }
        }
        lastPaintedNowMsRef.current = nowMs;
      }
    };

    tickFrame();
    if (!isPlaying) return;

    let rafId = 0;
    const loop = () => {
      tickFrame();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isTimed, isWordMode, lyrics.lines, preparedLines.length, flatWords, flatBgs, isPlaying, lyricsOffsetSec]);

  // Auto-scroll immediately on active line change unless paused by a real user gesture
  useEffect(() => {
    if (!isTimed || activeIdx < 0) return;
    if (Date.now() < userPausedUntilRef.current) return;
    scrollToLine(activeIdx, 'smooth');
  }, [activeIdx, isTimed, compact]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const startLongPress = (idx: number) => {
    if (selectionMode || !onStartShareSelection) return;
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      haptic(18);
      onStartShareSelection(idx);
    }, 480);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // ONLY real human gestures pause auto-scroll (NEVER onScroll)
  const handleManualScrollGesture = () => {
    if (!isTimed) return;
    userPausedUntilRef.current = Date.now() + 4500;
    setManualScrolling(true);
    if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
    autoReturnTimerRef.current = window.setTimeout(() => {
      userPausedUntilRef.current = 0;
      setManualScrolling(false);
      scrollToLine(resolveTargetLineIdx(getInterpolatedPlaybackTimeMs() + offsetMsRef.current), 'smooth');
    }, 4500);
  };

  const handleResync = () => {
    if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
    userPausedUntilRef.current = 0;
    setManualScrolling(false);
    const targetIdx = resolveTargetLineIdx(getInterpolatedPlaybackTimeMs() + offsetMsRef.current);
    scrollToLine(targetIdx >= 0 ? targetIdx : 0, 'smooth');
  };

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    onBackgroundTap?.();
  };

  const firstLineTime = preparedLines[0]?.line.time ?? 0;
  const showIntroDots =
    isTimed &&
    shouldShowInterludeDots(0, firstLineTime, 6) &&
    currentTime + lyricsOffsetSec < firstLineTime;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        ref={scrollRef}
        onWheel={handleManualScrollGesture}
        onTouchMove={handleManualScrollGesture}
        onPointerDown={handleManualScrollGesture}
        onClick={handleContainerClick}
        onMouseLeave={() => setHoveredIdx(null)}
        className={`${isFullBleed ? 'am-lyrics-mask-fullbleed' : 'am-lyrics-mask'} am-lyrics-scroll ${
          isFullBleed ? 'am-lyrics-scroll-fullbleed' : ''
        } no-scrollbar relative flex-1 overflow-y-auto ${
          showIntroDots && activeIdx < 0 ? 'am-lyrics-scroll-intro' : ''
        } ${compact ? 'px-6' : isFullBleed ? 'pl-1 pr-2' : 'pl-3 pr-8'}`}
      >
        {/* Subtle lyric-line shimmer while loading */}
        {loading && (
          <div className={compact ? 'space-y-6 pt-4' : 'space-y-7'}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="am-lyric-shimmer h-9 rounded-xl"
                style={{ width: `${50 + ((i * 19) % 38)}%` }}
              />
            ))}
          </div>
        )}

        {/* Airy empty state */}
        {!loading && lyrics.mode === 'empty' && (
          <div className="flex h-[58%] flex-col items-center justify-center text-center text-white/62">
            <MessageSquareQuote className="mb-3 h-9 w-9 opacity-45" strokeWidth={1.5} />
            <p className="text-[18px] font-semibold tracking-[-0.015em]">
              Letra no disponible
            </p>
          </div>
        )}

        {/* Unsynced plain lyrics */}
        {!loading && lyrics.mode === 'plain' && (
          <div className={compact ? 'space-y-5' : 'space-y-6'}>
            {lyrics.lines.map((line, idx) => {
              const isSelected = selectionMode && selectedIndices.includes(idx);
              if (selectionMode && onToggleSelectLine) {
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onToggleSelectLine(idx)}
                    className={`block w-full rounded-xl px-3 py-2 text-left font-bold tracking-[-0.024em] transition-colors ${
                      isSelected
                        ? 'bg-white/22 text-white ring-1 ring-white/40'
                        : 'text-white/55 hover:bg-white/10 hover:text-white/85'
                    } ${
                      compact
                        ? 'text-[clamp(22px,6vw,26px)] leading-[1.24]'
                        : 'text-[clamp(26px,2.5vw,34px)] leading-[1.22]'
                    }`}
                  >
                    {line.text || '\u00A0'}
                  </button>
                );
              }
              return (
                <p
                  key={idx}
                  onPointerDown={() => line.text.trim() && startLongPress(idx)}
                  onPointerUp={cancelLongPress}
                  onPointerMove={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  className={`font-bold tracking-[-0.024em] text-white/86 ${
                    compact
                      ? 'text-[clamp(22px,6vw,26px)] leading-[1.24]'
                      : 'text-[clamp(26px,2.5vw,34px)] leading-[1.22]'
                  }`}
                >
                  {line.text || '\u00A0'}
                </p>
              );
            })}
            {lyrics.source && (() => {
              const safeUrl = safeAttributionHref(lyrics.attribution?.url);
              const label = lyrics.attribution?.label || lyrics.source;
              const submitter = lyrics.attribution?.submitter;
              return (
                <div className="pt-8">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-white/46">
                    <span>Letra por</span>
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 underline decoration-white/30 underline-offset-2 transition-colors hover:text-white/80"
                      >
                        <span>{label}</span>
                        <ExternalLink className="h-3 w-3 opacity-75" strokeWidth={2} />
                      </a>
                    ) : (
                      <span>{label}</span>
                    )}
                    {submitter && <span className="text-white/38">· colaboración de {submitter}</span>}
                    {onSelectSource && (alternatives.length > 1 || sweepPending) && (
                      <button
                        type="button"
                        onClick={() => setFooterPickerOpen((v) => !v)}
                        aria-label="Cambiar fuente de letra"
                        className="ml-1 inline-flex h-6 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-semibold text-white/75 transition-colors hover:bg-white/20 hover:text-white"
                      >
                        <Layers className="h-3 w-3" strokeWidth={2} />
                        <span className="tabular-nums">{alternatives.length}</span>
                      </button>
                    )}
                  </div>
                  {footerPickerOpen && onSelectSource && alternatives.length > 0 && (
                    <div className="mt-2.5 max-w-[300px] space-y-1 rounded-xl border border-white/14 bg-black/40 p-1.5 backdrop-blur-xl">
                      {alternatives.map((alt, idx) => {
                        const active = alt.id === lyrics.providerId;
                        return (
                          <button
                            key={`${alt.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              setFooterPickerOpen(false);
                              onSelectSource(alt.id);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                              active ? 'bg-white/18 text-white' : 'text-white/75 hover:bg-white/10'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {active && <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} />}
                              <span className="truncate font-semibold">{alt.name}</span>
                            </span>
                            <span className="shrink-0 rounded bg-white/12 px-1.5 py-px text-[10.5px] tabular-nums">
                              {granularityTag(alt.granularity)} · {Math.round(alt.matchRatio * 100)}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Strict Synced Lyrics (mode === 'word' OR mode === 'line') */}
        {!loading && isTimed && (
          <div className={compact ? 'space-y-[24px]' : isFullBleed ? 'space-y-[20px]' : 'space-y-[28px]'}>
            {showIntroDots && (
              <InterludeDots
                startTime={0}
                endTime={firstLineTime}
                isPlaying={isPlaying}
                alignClass="text-left"
              />
            )}

            {preparedLines.map(
              ({ line, idx, displayText, bgInfo, bgSlot, hasMainWords, hasBgWords, mainClusters, bgClusters }) => {
                const isActive = idx === activeIdx;
                const isPast = activeIdx >= 0 && idx < activeIdx;
                const focusIdx = getLyricsFocusIndex(activeIdx);
                const isIntroFocused = activeIdx < 0 && idx === 0;
                const isFocused = isActive || isIntroFocused;
                const distSigned = idx - focusIdx;
                const isSelected = selectionMode && selectedIndices.includes(idx);
                const clearFocus = selectionMode || manualScrolling || hoveredIdx !== null;
                const lineUsesWordSweep = isWordMode && line.lineMode !== 'line' && (hasMainWords || hasBgWords);
                const { blur: rawBlur, opacity } = selectionMode
                  ? { blur: 0, opacity: isSelected ? 1 : 0.42 }
                  : getLineVisuals(
                      distSigned,
                      isFocused,
                      activeIdx < 0,
                      clearFocus,
                      compact,
                      lineUsesWordSweep,
                      isFullBleed
                    );
                const blur = tvMode
                  ? Math.abs(distSigned) > 3
                    ? 0
                    : Math.min(rawBlur, 1.4)
                  : rawBlur;

                const alignClass =
                  line.agent === 'v2'
                    ? 'text-right origin-right ml-[16%] w-[84%]'
                    : line.agent === 'v1000'
                      ? 'text-center origin-center w-full'
                      : hasDuet
                        ? 'text-left origin-left mr-[16%] w-[84%]'
                        : 'text-left origin-left w-full';

                const prevLine = idx > 0 ? preparedLines[idx - 1].line : undefined;
                const prevEnd = prevLine
                  ? prevLine.endTime && prevLine.endTime > prevLine.time
                    ? prevLine.endTime
                    : prevLine.time + 2.5
                  : 0;
                const hasGapBefore =
                  idx > 0 &&
                  shouldShowInterludeDots(prevEnd, line.time, 6) &&
                  currentTime + lyricsOffsetSec >= prevEnd - 0.5 &&
                  currentTime + lyricsOffsetSec < line.time + 0.15;

                const lineTextColor = !lineUsesWordSweep
                  ? isActive
                    ? 'rgba(255, 255, 255, 1)'
                    : isIntroFocused
                      ? 'rgba(255, 255, 255, 0.88)'
                      : isPast
                        ? 'rgba(255, 255, 255, 0.85)'
                        : isFullBleed
                          ? 'rgba(255, 255, 255, 0.72)'
                          : 'rgba(255, 255, 255, 0.34)'
                  : undefined;

                const isNearViewport = Math.abs(distSigned) <= 4;

                return (
                  <div key={`${line.startMs}-${idx}`} className="w-full" style={{ contain: 'layout style' }}>
                    {hasGapBefore && (
                      <div className="mb-5">
                        <InterludeDots
                          startTime={prevEnd}
                          endTime={line.time}
                          isPlaying={isPlaying}
                          alignClass={alignClass}
                        />
                      </div>
                    )}

                    <button
                      ref={(node) => {
                        if (node) lineRefs.current.set(idx, node);
                        else lineRefs.current.delete(idx);
                      }}
                      type="button"
                      data-line-idx={idx}
                      data-intro-focus={isIntroFocused ? 'true' : undefined}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onPointerDown={() => startLongPress(idx)}
                      onPointerUp={cancelLongPress}
                      onPointerMove={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        if (selectionMode && onToggleSelectLine) {
                          onToggleSelectLine(idx);
                          return;
                        }
                        if (autoReturnTimerRef.current) window.clearTimeout(autoReturnTimerRef.current);
                        userPausedUntilRef.current = 0;
                        setManualScrolling(false);
                        activeIdxRef.current = idx;
                        setActiveIdx(idx);
                        onSeek(Math.max(0, line.time - lyricsOffsetSec));
                        scrollToLine(idx, 'smooth');
                      }}
                      className={`am-lyric-line block cursor-pointer font-bold ${
                        isFullBleed ? 'tracking-[-0.02em]' : 'tracking-[-0.028em]'
                      } ${
                        selectionMode
                          ? `rounded-xl px-3 py-1.5 ${
                              isSelected ? 'bg-white/22 ring-1 ring-white/40' : 'hover:bg-white/8'
                            }`
                          : ''
                      } ${
                        tvMode
                          ? 'text-[clamp(34px,3.6vw,50px)] leading-[1.15]'
                          : compact
                            ? 'text-[clamp(24px,6.6vw,30px)] leading-[1.2]'
                            : isFullBleed
                              ? 'text-[clamp(25px,2.5vw,35px)] leading-[1.24]'
                              : 'text-[clamp(30px,3.2vw,42px)] leading-[1.16]'
                      } ${alignClass}`}
                      style={{
                        opacity,
                        filter: blur > 0 ? `blur(${blur.toFixed(1)}px)` : 'none',
                        transform: isActive && !selectionMode ? 'scale(1.03)' : 'scale(1)',
                        willChange: isNearViewport ? 'transform, opacity' : 'auto',
                        color: selectionMode && isSelected ? '#ffffff' : lineTextColor,
                      }}
                    >
                      {/* Main verse text */}
                      {(displayText || (!bgInfo?.text && !hasBgWords)) && (
                        <div>
                          {lineUsesWordSweep && hasMainWords ? (
                            mainClusters.map((cluster, ci) => (
                              <span key={`mc-${idx}-${ci}`}>
                                <span className="inline-block whitespace-nowrap">
                                  {cluster.items.map(({ slot, word }) => (
                                    <span
                                      key={`mw-${slot}`}
                                      ref={(node) => {
                                        wordElsRef.current[slot] = node;
                                      }}
                                      className="lword"
                                    >
                                      {word.text}
                                    </span>
                                  ))}
                                </span>
                                {cluster.hasTrailingSpace ? ' ' : null}
                              </span>
                            ))
                          ) : displayText ? (
                            <span>{displayText}</span>
                          ) : (
                            <InterludeDots
                              startTime={line.time}
                              endTime={line.endTime ?? line.time + 5}
                              isPlaying={isPlaying}
                              alignClass={alignClass}
                            />
                          )}
                        </div>
                      )}

                      {/* Auto-expanding/collapsing backing vocal container (GPU CSS Grid, zero JS height calc) */}
                      {bgInfo?.text && bgSlot >= 0 && (
                        <div
                          ref={(node) => {
                            bgElsRef.current[bgSlot] = node;
                          }}
                          className="lbg-collapse"
                          data-bg-open="false"
                        >
                          <div
                            className="lbg-collapse-inner"
                            style={{
                              color: !(lineUsesWordSweep && hasBgWords)
                                ? isActive
                                  ? 'rgba(255, 255, 255, 0.82)'
                                  : 'rgba(255, 255, 255, 0.56)'
                                : undefined,
                            }}
                          >
                            <div className={displayText ? 'pt-[2px]' : ''}>
                              {lineUsesWordSweep && hasBgWords ? (
                                bgClusters.map((cluster, ci) => (
                                  <span key={`bc-${idx}-${ci}`}>
                                    <span className="inline-block whitespace-nowrap">
                                      {cluster.items.map(({ slot, word }) => (
                                        <span
                                          key={`bw-${slot}`}
                                          ref={(node) => {
                                            wordElsRef.current[slot] = node;
                                          }}
                                          className="lword"
                                        >
                                          {word.text}
                                        </span>
                                      ))}
                                    </span>
                                    {cluster.hasTrailingSpace ? ' ' : null}
                                  </span>
                                ))
                              ) : (
                                <span>{bgInfo.text}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Translations hidden by default (kept stored for future feature toggle) */}
                      {showTranslations && line.translation && (
                        <div
                          className={`mt-1.5 font-medium tracking-[-0.01em] ${
                            compact ? 'text-[14px] leading-snug' : 'text-[15.5px] leading-snug'
                          }`}
                          style={{
                            color: isActive ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.52)',
                          }}
                        >
                          {line.translation}
                        </div>
                      )}
                    </button>
                  </div>
                );
              }
            )}

            {lyrics.source && (() => {
              const safeUrl = safeAttributionHref(lyrics.attribution?.url);
              const label = lyrics.attribution?.label || lyrics.source;
              const submitter = lyrics.attribution?.submitter;
              return (
                <div className="pt-8">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-white/46">
                    <span>Letra sincronizada por</span>
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 underline decoration-white/30 underline-offset-2 transition-colors hover:text-white/80"
                      >
                        <span>{label}</span>
                        <ExternalLink className="h-3 w-3 opacity-75" strokeWidth={2} />
                      </a>
                    ) : (
                      <span>{label}</span>
                    )}
                    {submitter && <span className="text-white/38">· colaboración de {submitter}</span>}
                    {onSelectSource && (alternatives.length > 1 || sweepPending) && (
                      <button
                        type="button"
                        onClick={() => setFooterPickerOpen((v) => !v)}
                        aria-label="Cambiar fuente de letra"
                        className="ml-1 inline-flex h-6 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-semibold text-white/75 transition-colors hover:bg-white/20 hover:text-white"
                      >
                        <Layers className="h-3 w-3" strokeWidth={2} />
                        <span className="tabular-nums">{alternatives.length}</span>
                      </button>
                    )}
                  </div>
                  {footerPickerOpen && onSelectSource && alternatives.length > 0 && (
                    <div className="mt-2.5 max-w-[300px] space-y-1 rounded-xl border border-white/14 bg-black/40 p-1.5 backdrop-blur-xl">
                      {alternatives.map((alt, idx) => {
                        const active = alt.id === lyrics.providerId;
                        return (
                          <button
                            key={`${alt.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              setFooterPickerOpen(false);
                              onSelectSource(alt.id);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                              active ? 'bg-white/18 text-white' : 'text-white/75 hover:bg-white/10'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {active && <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} />}
                              <span className="truncate font-semibold">{alt.name}</span>
                            </span>
                            <span className="shrink-0 rounded bg-white/12 px-1.5 py-px text-[10.5px] tabular-nums">
                              {granularityTag(alt.granularity)} · {Math.round(alt.matchRatio * 100)}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Floating Liquid Glass resync pill OR Share Selection bar fixed outside scroll container */}
      <AnimatePresence>
        {selectionMode ? (
          <motion.div
            key="share-bar"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="absolute bottom-5 left-1/2 z-40 w-[min(92%,390px)] -translate-x-1/2"
          >
            <GlassCard
              blur={12}
              tint={0.35}
              className="flex items-center justify-between gap-2 rounded-full border border-white/22 bg-black/55 px-3 py-2 text-white shadow-[0_14px_34px_rgba(0,0,0,0.42)]"
            >
              <span className="tabular-nums pl-1.5 text-[12.5px] font-semibold text-white/92">
                {selectedIndices.length}/5 seleccionadas
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onCancelShareSelection}
                  className="rounded-full px-3 py-1.5 text-[12px] font-semibold text-white/75 transition-colors hover:bg-white/12 hover:text-white"
                >
                  Cancelar
                </button>
                <GlassButton
                  type="button"
                  size="sm"
                  material="tinted"
                  disabled={selectedIndices.length === 0}
                  onClick={onCreateShareCard}
                  className="rounded-full bg-[var(--am-accent)] px-3.5 text-[12px] font-semibold text-white"
                >
                  Crear tarjeta
                </GlassButton>
              </div>
            </GlassCard>
          </motion.div>
        ) : manualScrolling && isTimed && !tvMode ? (
          <motion.div
            key="resync-pill"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="absolute bottom-6 left-1/2 z-40 -translate-x-1/2"
          >
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              tint={0.28}
              onClick={handleResync}
              className="rounded-full border border-white/20 bg-white/16 px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_rgba(0,0,0,0.3)]"
            >
              Sincronizar
            </GlassButton>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
