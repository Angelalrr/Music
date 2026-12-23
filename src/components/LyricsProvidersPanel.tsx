import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import type { LyricsProviderStatus } from '../types/music';
import { api } from '../utils/api';

interface TestResultState {
  loading: boolean;
  ok?: boolean;
  latencyMs?: number;
  label?: string;
}

export function LyricsProvidersPanel() {
  const disabledProviders = useMusicStore((s) => s.disabledLyricsProviders);
  const toggleProvider = useMusicStore((s) => s.toggleLyricsProvider);

  const [providers, setProviders] = useState<LyricsProviderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tierFilter, setTierFilter] = useState<0 | 1 | 2 | 3>(0);
  const [tests, setTests] = useState<Record<string, TestResultState>>({});

  const loadProviders = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.lyricsProviders(signal);
      setProviders(res.providers);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'No se pudo cargar el estado.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    void loadProviders(ac.signal);
    return () => ac.abort();
  }, [loadProviders]);

  const handleTest = async (id: string) => {
    setTests((prev) => ({ ...prev, [id]: { loading: true } }));
    try {
      const res = await api.testLyricsProvider(id);
      setTests((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          ok: res.ok,
          latencyMs: res.latencyMs,
          label: res.ok ? `${res.latencyMs}ms` : res.error || 'Sin respuesta',
        },
      }));
      void loadProviders();
    } catch (err: unknown) {
      setTests((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          ok: false,
          label: err instanceof Error ? err.message : 'Error',
        },
      }));
    }
  };

  const visible = tierFilter === 0 ? providers : providers.filter((p) => p.tier === tierFilter);
  const activeCount = providers.filter((p) => p.status === 'active' && !disabledProviders.includes(p.id)).length;
  const cooldownCount = providers.filter((p) => p.status === 'cooldown').length;

  return (
    <div className="space-y-3 border-t border-[var(--am-border)] pt-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-semibold tracking-tight">Proveedores de letras</h3>
          <p className="text-[11.5px] text-[var(--am-text-secondary)]">
            {activeCount} activos · {cooldownCount} en espera · {providers.length} fuentes totales
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadProviders()}
          disabled={loading}
          aria-label="Actualizar estado de proveedores"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--am-border-strong)] bg-[var(--am-surface)] text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={2} />
        </button>
      </div>

      {/* Tier Filter */}
      <div className="flex flex-wrap gap-1.5">
        {([
          [0, 'Todos'],
          [1, 'Sílaba / Palabra'],
          [2, 'Línea'],
          [3, 'Texto'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTierFilter(value)}
            className={`rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              tierFilter === value
                ? 'bg-[var(--am-accent)] text-white'
                : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="text-[12px] text-[var(--am-accent)]">{error}</p>}

      <div className="am-scroll max-h-[290px] space-y-1.5 overflow-y-auto pr-1">
        {loading && providers.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-[12.5px] text-[var(--am-text-secondary)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={2} />
            <span>Cargando proveedores...</span>
          </div>
        ) : (
          visible.map((p) => {
            const isDisabled = disabledProviders.includes(p.id);
            const testState = tests[p.id];
            const isKeyMissing = p.status === 'requires_key';

            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-3 py-2 transition-opacity ${
                  isDisabled ? 'opacity-55' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-semibold">{p.name}</span>
                    <span className="rounded bg-[var(--am-surface-hover)] px-1.5 py-px text-[10px] font-medium text-[var(--am-text-secondary)]">
                      T{p.tier}
                    </span>
                    {p.status === 'cooldown' && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-px text-[10px] font-medium text-amber-400">
                        <Clock className="h-2.5 w-2.5" strokeWidth={2.2} />
                        {p.cooldownRemainingSec}s
                      </span>
                    )}
                    {isKeyMissing && (
                      <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-px text-[10px] font-medium text-[var(--am-text-secondary)]">
                        <KeyRound className="h-2.5 w-2.5" strokeWidth={2.2} />
                        {p.envHint || 'Requiere clave'}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] tabular-nums text-[var(--am-text-tertiary)]">
                    <span>{p.avgLatencyMs > 0 ? `${p.avgLatencyMs}ms prom` : 'Sin datos'}</span>
                    {p.attempts > 0 && <span>{p.hitRate}% acierto</span>}
                    {testState && !testState.loading && (
                      <span
                        className={`inline-flex items-center gap-0.5 font-medium ${
                          testState.ok ? 'text-emerald-400' : 'text-[var(--am-accent)]'
                        }`}
                      >
                        {testState.ok ? (
                          <CheckCircle2 className="h-3 w-3" strokeWidth={2.2} />
                        ) : (
                          <XCircle className="h-3 w-3" strokeWidth={2.2} />
                        )}
                        <span className="max-w-[130px] truncate">{testState.label}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isKeyMissing || testState?.loading}
                    onClick={() => void handleTest(p.id)}
                    aria-label={`Probar conectividad de ${p.name}`}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--am-border-strong)] px-2 text-[11px] font-medium text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:opacity-40"
                  >
                    {testState?.loading ? (
                      <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
                    ) : (
                      <Wifi className="h-3 w-3" strokeWidth={2} />
                    )}
                    <span className="hidden sm:inline">Probar</span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={!isDisabled && !isKeyMissing}
                    aria-label={`Activar o desactivar ${p.name}`}
                    disabled={isKeyMissing}
                    onClick={() => toggleProvider(p.id)}
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
                      !isDisabled && !isKeyMissing ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-border-strong)]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-150 ${
                        !isDisabled && !isKeyMissing ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
