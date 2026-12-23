export type MotionProviderId = 'boidu' | 'm8tec' | 'spotify' | 'apple';

export type MotionFormat =
  | 'squareMp4'
  | 'squareHls'
  | 'verticalMp4'
  | 'verticalHls'
  | 'canvasMp4';

export interface MotionCandidate {
  provider: MotionProviderId;
  format: MotionFormat;
  url: string;
  isHls: boolean;
}

export interface MotionArtworkApiResponse {
  ok: true;
  provider: MotionProviderId | null;
  squareMp4: string | null;
  squareHls: string | null;
  verticalMp4: string | null;
  verticalHls: string | null;
  canvasMp4: string | null;
  candidates: MotionCandidate[];
  latencyMs: number;
  cached: boolean;
}

export type AspectFormat = '1:1' | '3:4' | '9:16';
export type AspectMode = 'auto' | AspectFormat;

export const DEFAULT_ASPECT_ORDER: AspectFormat[] = ['3:4', '9:16', '1:1'];

export interface CandidateSelectionOptions {
  aspect: 'square' | 'vertical';
  aspectMode: AspectMode;
  aspectOrder: AspectFormat[];
  allowVerticalInSquare: boolean;
  qualityMode: 'saver' | 'max';
}

export function shouldSkipMotionForNetwork(nav?: {
  connection?: { saveData?: boolean; effectiveType?: string };
}): boolean {
  const conn =
    nav?.connection ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
      : undefined);
  if (!conn) return false;
  if (conn.saveData === true) return true;
  const eff = String(conn.effectiveType ?? '').toLowerCase();
  return eff === '2g' || eff === 'slow-2g' || eff === '3g';
}

function formatsForAspect(aspect: AspectFormat, isSaver: boolean): MotionFormat[] {
  if (aspect === '1:1') {
    return isSaver ? ['squareHls', 'squareMp4'] : ['squareMp4', 'squareHls'];
  }
  if (aspect === '3:4') {
    return isSaver ? ['verticalHls', 'verticalMp4'] : ['verticalMp4', 'verticalHls'];
  }
  return ['canvasMp4'];
}

function isDefaultAspectOrder(order: AspectFormat[]): boolean {
  return (
    order.length === DEFAULT_ASPECT_ORDER.length &&
    order.every((v, i) => v === DEFAULT_ASPECT_ORDER[i])
  );
}

function sanitizeAspectOrder(order: AspectFormat[]): AspectFormat[] {
  const seen = new Set<AspectFormat>();
  const out: AspectFormat[] = [];
  for (const item of order) {
    if ((item === '1:1' || item === '3:4' || item === '9:16') && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  for (const fallback of DEFAULT_ASPECT_ORDER) {
    if (!seen.has(fallback)) out.push(fallback);
  }
  return out;
}

/**
 * Pure selector enforcing exact aspect rules:
 * - Strict mode ('1:1' | '3:4' | '9:16'): ONLY accepts that exact format or returns [] (static cover fallback).
 * - Auto mode ('auto'):
 *   - Vertical containers (mobile full-bleed): follows user's aspectOrder (#1 -> #2 -> #3).
 *   - Square containers (PC, Album header, TV):
 *     - If allowVerticalInSquare is OFF: strictly 1:1 only.
 *     - If allowVerticalInSquare is ON: prioritizes 1:1 unless user customized aspectOrder.
 * - Saver mode prioritizes HLS (.m3u8) for H.264 <=720p capping; Max mode prioritizes direct MP4 HD.
 */
export function selectMotionCandidates(
  data: MotionArtworkApiResponse,
  opts: CandidateSelectionOptions
): MotionCandidate[] {
  const pool = Array.isArray(data.candidates) ? data.candidates.filter((c) => Boolean(c.url)) : [];
  if (pool.length === 0) return [];

  const isSaver = opts.qualityMode === 'saver';
  let aspectPriority: AspectFormat[];

  if (opts.aspectMode !== 'auto') {
    aspectPriority = [opts.aspectMode];
  } else {
    const cleanOrder = sanitizeAspectOrder(opts.aspectOrder ?? DEFAULT_ASPECT_ORDER);
    if (opts.aspect === 'square') {
      if (!opts.allowVerticalInSquare) {
        aspectPriority = ['1:1'];
      } else if (isDefaultAspectOrder(cleanOrder)) {
        aspectPriority = ['1:1', ...cleanOrder.filter((f) => f !== '1:1')];
      } else {
        aspectPriority = cleanOrder;
      }
    } else {
      aspectPriority = cleanOrder;
    }
  }

  const formatPriority: MotionFormat[] = [];
  for (const a of aspectPriority) {
    formatPriority.push(...formatsForAspect(a, isSaver));
  }

  const out: MotionCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const fmt of formatPriority) {
    for (const c of pool) {
      if (c.format !== fmt || seenUrls.has(c.url)) continue;
      seenUrls.add(c.url);
      out.push(c);
    }
  }
  return out;
}

export function isH264Level(level: { videoCodec?: string; attrs?: Record<string, string> }): boolean {
  const codecs = String(level.videoCodec ?? level.attrs?.CODECS ?? '').toLowerCase();
  if (!codecs) return true; // Keep unknown codec levels to be safe, watchdog guards videoWidth === 0
  if (codecs.includes('hvc1') || codecs.includes('hev1') || codecs.includes('hevc')) return false;
  return codecs.includes('avc1') || codecs.includes('avc3');
}

export function pickMax720pLevelIndex(
  levels: Array<{ height?: number; width?: number; videoCodec?: string; attrs?: Record<string, string> }>
): number {
  let bestIdx = -1;
  let bestHeight = 0;
  for (let i = 0; i < levels.length; i += 1) {
    const lv = levels[i];
    if (!isH264Level(lv)) continue;
    const h = Number(lv.height ?? 0);
    if (h > 0 && h <= 720 && h >= bestHeight) {
      bestHeight = h;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function isRectVisibleInViewport(
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  vw: number,
  vh: number
): boolean {
  if (rect.width < 20 || rect.height < 20) return false;
  if (rect.right <= 4 || rect.bottom <= 4) return false;
  if (rect.left >= vw - 4 || rect.top >= vh - 4) return false;
  return true;
}
