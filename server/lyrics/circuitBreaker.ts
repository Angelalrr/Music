import { RateLimitError } from './http.ts';
import type { LyricsProvider, LyricsProviderStatus } from './types.ts';

interface ProviderState {
  failures: number;
  cooldownUntil: number;
  lastLatencyMs: number;
  totalLatencyMs: number;
  latencySamples: number;
  hits: number;
  attempts: number;
}

const BACKOFF_STEPS_MS = [30_000, 120_000, 600_000]; // 30s -> 2m -> 10m

export class LyricsCircuitBreaker {
  private readonly states = new Map<string, ProviderState>();

  private ensure(id: string): ProviderState {
    let st = this.states.get(id);
    if (!st) {
      st = {
        failures: 0,
        cooldownUntil: 0,
        lastLatencyMs: 0,
        totalLatencyMs: 0,
        latencySamples: 0,
        hits: 0,
        attempts: 0,
      };
      this.states.set(id, st);
    }
    return st;
  }

  isAvailable(id: string, now = Date.now()): boolean {
    const st = this.states.get(id);
    if (!st) return true;
    return now >= st.cooldownUntil;
  }

  getCooldownRemainingSec(id: string, now = Date.now()): number {
    const st = this.states.get(id);
    if (!st || now >= st.cooldownUntil) return 0;
    return Math.ceil((st.cooldownUntil - now) / 1000);
  }

  recordAttempt(id: string): void {
    this.ensure(id).attempts += 1;
  }

  recordSuccess(id: string, latencyMs: number, hadHit: boolean): void {
    const st = this.ensure(id);
    st.failures = 0;
    st.cooldownUntil = 0;
    st.lastLatencyMs = Math.max(0, Math.round(latencyMs));
    st.totalLatencyMs += st.lastLatencyMs;
    st.latencySamples += 1;
    if (hadHit) st.hits += 1;
  }

  recordFailure(id: string, err: unknown, latencyMs = 0, now = Date.now()): void {
    const st = this.ensure(id);
    st.failures += 1;
    if (latencyMs > 0) {
      st.lastLatencyMs = Math.round(latencyMs);
      st.totalLatencyMs += st.lastLatencyMs;
      st.latencySamples += 1;
    }

    if (err instanceof RateLimitError) {
      const cappedSec = Math.min(3600, Math.max(10, err.retryAfterSec));
      st.cooldownUntil = now + cappedSec * 1000;
      return;
    }

    // Trigger exponential backoff starting after 2 consecutive failures/timeouts
    if (st.failures >= 2) {
      const stepIdx = Math.min(BACKOFF_STEPS_MS.length - 1, st.failures - 2);
      st.cooldownUntil = now + BACKOFF_STEPS_MS[stepIdx];
    }
  }

  reset(id: string): void {
    this.states.delete(id);
  }

  getStatuses(providers: LyricsProvider[], now = Date.now()): LyricsProviderStatus[] {
    return providers.map((p) => {
      const configured = p.isConfigured ? p.isConfigured() : true;
      const st = this.states.get(p.id);
      const cooldownSec = st && now < st.cooldownUntil ? Math.ceil((st.cooldownUntil - now) / 1000) : 0;
      const attempts = st?.attempts ?? 0;
      const hits = st?.hits ?? 0;
      const avgLatencyMs =
        st && st.latencySamples > 0 ? Math.round(st.totalLatencyMs / st.latencySamples) : 0;

      return {
        id: p.id,
        name: p.name,
        tier: p.tier,
        granularity: p.defaultGranularity,
        optional: Boolean(p.optional),
        status: !configured ? 'requires_key' : cooldownSec > 0 ? 'cooldown' : 'active',
        cooldownRemainingSec: cooldownSec,
        failures: st?.failures ?? 0,
        lastLatencyMs: st?.lastLatencyMs ?? 0,
        avgLatencyMs,
        hits,
        attempts,
        hitRate: attempts > 0 ? Math.round((hits / attempts) * 100) : 0,
        ...(p.envHint ? { envHint: p.envHint } : {}),
        ...(p.attributionNote ? { attributionNote: p.attributionNote } : {}),
      };
    });
  }
}

export const circuitBreaker = new LyricsCircuitBreaker();
