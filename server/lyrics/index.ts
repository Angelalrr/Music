import { TTLCache, TTL } from '../cache.ts';
import { circuitBreaker } from './circuitBreaker.ts';
import { enrichTrackMetadata } from './enrich.ts';
import {
  cleanArtistName,
  cleanTitlePreserveVersion,
  computeTrackKey,
  detectCjk,
  evaluateCandidate,
  extractVersionTags,
} from './matcher.ts';
import {
  ALL_LYRICS_PROVIDERS,
  PROVIDERS_BY_ID,
  STAGE1_PRIMARY_IDS,
  STAGE1_SECONDARY_IDS,
} from './providers/index.ts';
import type {
  LyricAlternative,
  LyricPayload,
  LyricsAggregatedResponse,
  LyricsContext,
  LyricsProvider,
  LyricsProviderStatus,
} from './types.ts';

interface SongCacheEntry {
  hits: Map<string, LyricPayload>;
  attempted: Set<string>;
  sweepPending: boolean;
  expiresAt: number;
  unisonExpiresAt?: number;
}

const songCache = new Map<string, SongCacheEntry>();
const MAX_SONG_CACHE = 300;
const UNISON_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TTL_MS = TTL.LYRICS;
const activeSweeps = new Set<string>();

function emptyPayload(): LyricPayload {
  return {
    mode: 'empty',
    granularity: 'plain',
    lines: [],
    source: '',
    providerId: '',
    providerName: '',
    score: 0,
    matchRatio: 0,
    hasDuet: false,
    hasBg: false,
    latencyMs: 0,
  };
}

function getOrCreateEntry(key: string): SongCacheEntry {
  const now = Date.now();
  const existing = songCache.get(key);
  if (existing && now < existing.expiresAt) {
    if (existing.unisonExpiresAt && now > existing.unisonExpiresAt) {
      existing.hits.delete('unison');
      existing.attempted.delete('unison');
      existing.unisonExpiresAt = undefined;
    }
    return existing;
  }
  if (songCache.size >= MAX_SONG_CACHE) {
    const oldest = songCache.keys().next().value;
    if (oldest) songCache.delete(oldest);
  }
  const fresh: SongCacheEntry = {
    hits: new Map(),
    attempted: new Set(),
    sweepPending: false,
    expiresAt: now + DEFAULT_TTL_MS,
  };
  songCache.set(key, fresh);
  return fresh;
}

function sortPayloads(hits: Iterable<LyricPayload>, disabled?: Set<string>): LyricPayload[] {
  return Array.from(hits)
    .filter((h) => !disabled?.has(h.providerId))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.latencyMs - b.latencyMs;
    });
}

function toAlternative(p: LyricPayload): LyricAlternative {
  return {
    id: p.providerId,
    name: p.providerName,
    mode: p.mode,
    granularity: p.granularity,
    score: p.score,
    matchRatio: p.matchRatio,
    hasDuet: p.hasDuet,
    hasBg: p.hasBg,
    latencyMs: p.latencyMs,
  };
}

function isStrongWordMatch(p: LyricPayload): boolean {
  return p.mode === 'word' && p.score >= 95 && p.matchRatio >= 0.78;
}

function buildContext(params: {
  artist: string;
  title: string;
  album?: string;
  duration?: number;
  videoId?: string;
  isrc?: string;
  spotifyId?: string;
}): LyricsContext {
  const cleanTitle = cleanTitlePreserveVersion(params.title || '');
  const cleanArtist = cleanArtistName(params.artist || '');
  const durationSec =
    params.duration && Number.isFinite(params.duration) && params.duration > 0
      ? Math.round(params.duration)
      : 0;

  return {
    artist: params.artist,
    title: params.title,
    album: params.album,
    durationSec,
    videoId: params.videoId,
    isrc: params.isrc,
    spotifyId: params.spotifyId,
    cleanArtist: cleanArtist || params.artist,
    cleanTitle: cleanTitle || params.title,
    versionTags: extractVersionTags(params.title || ''),
    hasCjk: detectCjk(`${params.title} ${params.artist}`),
    key: computeTrackKey(params.artist, params.title, params.videoId),
  };
}

function canRunProvider(
  provider: LyricsProvider,
  ctx: LyricsContext,
  disabled: Set<string>,
  ignoreCooldown = false
): boolean {
  if (disabled.has(provider.id)) return false;
  if (provider.isConfigured && !provider.isConfigured()) return false;
  if (provider.shouldRun && !provider.shouldRun(ctx)) return false;
  if (!ignoreCooldown && !circuitBreaker.isAvailable(provider.id)) return false;
  return true;
}

async function runSingleProvider(
  provider: LyricsProvider,
  ctx: LyricsContext,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<LyricPayload | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onParentAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const startedAt = Date.now();
  circuitBreaker.recordAttempt(provider.id);

  try {
    const raw = await provider.fetch(ctx, controller.signal);
    const latency = Date.now() - startedAt;
    if (!raw) {
      circuitBreaker.recordSuccess(provider.id, latency, false);
      return null;
    }
    const evaluated = evaluateCandidate(ctx, raw, provider, latency);
    circuitBreaker.recordSuccess(provider.id, latency, Boolean(evaluated));
    if (evaluated && provider.id === 'unison') {
      const entry = getOrCreateEntry(ctx.key);
      entry.unisonExpiresAt = Date.now() + (raw.cacheTtlMs ?? UNISON_TTL_MS);
    }
    return evaluated;
  } catch (err) {
    const latency = Date.now() - startedAt;
    circuitBreaker.recordFailure(provider.id, err, latency);
    return null;
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function runBatchWithConcurrency(
  providers: LyricsProvider[],
  ctx: LyricsContext,
  entry: SongCacheEntry,
  concurrency: number,
  timeoutMs: number
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, providers.length) }, async () => {
    while (cursor < providers.length) {
      const p = providers[cursor];
      cursor += 1;
      if (!p || entry.attempted.has(p.id)) continue;
      entry.attempted.add(p.id);
      const hit = await runSingleProvider(p, ctx, timeoutMs);
      if (hit) {
        entry.hits.set(p.id, hit);
      }
    }
  });
  await Promise.allSettled(workers);
}

function scheduleBackgroundSweep(ctx: LyricsContext, entry: SongCacheEntry, disabled: Set<string>): void {
  if (activeSweeps.has(ctx.key)) return;
  const remaining = ALL_LYRICS_PROVIDERS.filter(
    (p) => !entry.attempted.has(p.id) && canRunProvider(p, ctx, disabled)
  );
  if (remaining.length === 0) {
    entry.sweepPending = false;
    return;
  }

  activeSweeps.add(ctx.key);
  entry.sweepPending = true;

  void runBatchWithConcurrency(remaining, ctx, entry, 4, 4500)
    .finally(() => {
      entry.sweepPending = false;
      activeSweeps.delete(ctx.key);
    });
}

export async function getLyricsAggregated(params: {
  artist: string;
  title: string;
  album?: string;
  duration?: number;
  videoId?: string;
  isrc?: string;
  spotifyId?: string;
  provider?: string;
  disabled?: string[];
}): Promise<LyricsAggregatedResponse> {
  const disabled = new Set(
    (params.disabled ?? []).map((id) => id.trim()).filter((id) => PROVIDERS_BY_ID.has(id))
  );
  const requested = (params.provider ?? 'auto').trim();
  const baseCtx = buildContext(params);
  const entry = getOrCreateEntry(baseCtx.key);

  // Explicit single provider selection (1-click instant switch!)
  if (requested && requested !== 'auto' && PROVIDERS_BY_ID.has(requested)) {
    const cachedHit = entry.hits.get(requested);
    if (cachedHit) {
      return {
        winner: cachedHit,
        alternatives: sortPayloads(entry.hits.values(), disabled).map(toAlternative),
        sweepPending: entry.sweepPending,
        key: baseCtx.key,
      };
    }

    const targetProvider = PROVIDERS_BY_ID.get(requested)!;
    if (canRunProvider(targetProvider, baseCtx, new Set(), true)) {
      const meta = await enrichTrackMetadata(baseCtx.cleanArtist, baseCtx.cleanTitle, baseCtx.durationSec);
      const enrichedCtx: LyricsContext = {
        ...baseCtx,
        isrc: baseCtx.isrc ?? meta.isrc,
        album: baseCtx.album ?? meta.album,
        year: meta.year,
        durationSec: baseCtx.durationSec || meta.durationSec || 0,
      };
      const hit = await runSingleProvider(targetProvider, enrichedCtx, 4500);
      entry.attempted.add(requested);
      if (hit) {
        entry.hits.set(requested, hit);
        return {
          winner: hit,
          alternatives: sortPayloads(entry.hits.values(), disabled).map(toAlternative),
          sweepPending: entry.sweepPending,
          key: baseCtx.key,
        };
      }
    }
  }

  // Return fast if we already have cached hits for this track
  const existingSorted = sortPayloads(entry.hits.values(), disabled);
  if (existingSorted.length > 0 && entry.attempted.size >= 6) {
    if (entry.hits.size < 4 && !activeSweeps.has(baseCtx.key)) {
      scheduleBackgroundSweep(baseCtx, entry, disabled);
    }
    return {
      winner: existingSorted[0],
      alternatives: existingSorted.map(toAlternative),
      sweepPending: entry.sweepPending,
      key: baseCtx.key,
    };
  }

  // Enrich metadata (ISRC / album / year / duration) in parallel with Stage 1 primary start
  const enrichPromise = enrichTrackMetadata(
    baseCtx.cleanArtist,
    baseCtx.cleanTitle,
    baseCtx.durationSec
  ).catch(() => ({} as { isrc?: string; album?: string; year?: string; durationSec?: number }));

  const enrichedMeta = await Promise.race([
    enrichPromise,
    new Promise<{ isrc?: string; album?: string; year?: string; durationSec?: number }>((resolve) =>
      setTimeout(() => resolve({}), 1200)
    ),
  ]);

  const ctx: LyricsContext = {
    ...baseCtx,
    isrc: baseCtx.isrc ?? enrichedMeta.isrc,
    album: baseCtx.album ?? enrichedMeta.album,
    year: enrichedMeta.year,
    durationSec: baseCtx.durationSec || enrichedMeta.durationSec || 0,
  };

  // Stage 1A: fast parallel priority batch (4s timeout)
  const stage1Primary = STAGE1_PRIMARY_IDS.map((id) => PROVIDERS_BY_ID.get(id))
    .filter((p): p is LyricsProvider => Boolean(p && canRunProvider(p, ctx, disabled)));

  const stage1Secondary = STAGE1_SECONDARY_IDS.map((id) => PROVIDERS_BY_ID.get(id))
    .filter((p): p is LyricsProvider => Boolean(p && canRunProvider(p, ctx, disabled)));

  let winnerFast: LyricPayload | null = null;
  let secondaryStarted = false;
  let secondaryTimer: ReturnType<typeof setTimeout> | null = null;

  await new Promise<void>((resolve) => {
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      if (secondaryTimer) clearTimeout(secondaryTimer);
      resolve();
    };

    const primaryTasks = stage1Primary.map(async (p) => {
      entry.attempted.add(p.id);
      const hit = await runSingleProvider(p, ctx, 4000);
      if (hit) {
        entry.hits.set(p.id, hit);
        if (isStrongWordMatch(hit)) {
          if (!winnerFast || hit.score > winnerFast.score) {
            winnerFast = hit;
          }
          finish();
        }
      }
    });

    let secondaryPromise: Promise<unknown> | null = null;
    const startSecondary = () => {
      if (secondaryStarted || resolved) return;
      secondaryStarted = true;
      const tasks = stage1Secondary.map(async (p) => {
        entry.attempted.add(p.id);
        const hit = await runSingleProvider(p, ctx, 4000);
        if (hit) {
          entry.hits.set(p.id, hit);
          if (isStrongWordMatch(hit)) {
            if (!winnerFast || hit.score > winnerFast.score) {
              winnerFast = hit;
            }
            finish();
          }
        }
      });
      secondaryPromise = Promise.allSettled(tasks);
    };

    // If no strong word match by 1.8s, launch secondary Tier 1/2/3 wave
    secondaryTimer = setTimeout(startSecondary, 1800);

    void Promise.allSettled(primaryTasks).then(async () => {
      if (resolved) return;
      const currentBest = sortPayloads(entry.hits.values(), disabled)[0];
      if (currentBest && isStrongWordMatch(currentBest)) {
        finish();
        return;
      }
      startSecondary();
      if (secondaryPromise) await secondaryPromise;
      finish();
    });

    // Hard safety cap so Stage 1 never hangs
    setTimeout(finish, 4600);
  });

  // Always run Stage 2 background sweep for remaining providers (instant switching later)
  scheduleBackgroundSweep(ctx, entry, disabled);

  const sortedAfterStage1 = sortPayloads(entry.hits.values(), disabled);
  const winner = sortedAfterStage1[0] ?? emptyPayload();

  return {
    winner,
    alternatives: sortedAfterStage1.map(toAlternative),
    sweepPending: entry.sweepPending,
    key: ctx.key,
  };
}

export function getLyricsAlternatives(key: string): {
  alternatives: LyricAlternative[];
  sweepPending: boolean;
} {
  const entry = songCache.get(key);
  if (!entry || Date.now() > entry.expiresAt) {
    return { alternatives: [], sweepPending: false };
  }
  const sorted = sortPayloads(entry.hits.values());
  return {
    alternatives: sorted.map(toAlternative),
    sweepPending: entry.sweepPending,
  };
}

export function getProvidersHealth(): LyricsProviderStatus[] {
  return circuitBreaker.getStatuses(ALL_LYRICS_PROVIDERS);
}

export async function testProviderConnectivity(providerId: string): Promise<{
  id: string;
  ok: boolean;
  latencyMs: number;
  mode?: string;
  granularity?: string;
  error?: string;
}> {
  const provider = PROVIDERS_BY_ID.get(providerId);
  if (!provider) {
    return { id: providerId, ok: false, latencyMs: 0, error: 'Proveedor no encontrado' };
  }
  if (provider.isConfigured && !provider.isConfigured()) {
    return {
      id: providerId,
      ok: false,
      latencyMs: 0,
      error: provider.envHint ? `Requiere ${provider.envHint}` : 'No configurado',
    };
  }

  // Test with a widely-indexed reference track
  const testCtx = buildContext({
    artist: 'The Weeknd',
    title: 'Blinding Lights',
    duration: 200,
    videoId: 'fHI8X4OXluQ',
  });
  const started = Date.now();
  try {
    const hit = await runSingleProvider(provider, testCtx, 4500);
    const latency = Date.now() - started;
    if (!hit) {
      return {
        id: providerId,
        ok: false,
        latencyMs: latency,
        error: 'Sin coincidencia o tiempo agotado',
      };
    }
    return {
      id: providerId,
      ok: true,
      latencyMs: latency,
      mode: hit.mode,
      granularity: hit.granularity,
    };
  } catch (err) {
    return {
      id: providerId,
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Error de red',
    };
  }
}

export { TTLCache };
