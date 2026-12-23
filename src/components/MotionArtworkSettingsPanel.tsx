import { useState } from 'react';
import { AnimatePresence, Reorder, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, GripVertical, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import {
  ASPECT_FORMAT_LABELS,
  MOTION_PROVIDER_LABELS,
  useMotionArtworkStore,
} from '../store/useMotionArtworkStore';
import { api } from '../utils/api';
import {
  shouldSkipMotionForNetwork,
  type AspectFormat,
  type AspectMode,
} from '../utils/motionArtworkHelpers';
import { Switch } from './liquid-glass/controls/Switch';

export function MotionArtworkSettingsPanel({
  onNotify,
}: {
  onNotify: (message: string) => void;
}) {
  const enabled = useMotionArtworkStore((s) => s.enabled);
  const tvEnabled = useMotionArtworkStore((s) => s.tvEnabled);
  const providerOrder = useMotionArtworkStore((s) => s.providerOrder);
  const enabledProviders = useMotionArtworkStore((s) => s.enabledProviders);
  const aspectMode = useMotionArtworkStore((s) => s.aspectMode);
  const aspectOrder = useMotionArtworkStore((s) => s.aspectOrder);
  const allowVerticalInSquare = useMotionArtworkStore((s) => s.allowVerticalInSquare);
  const qualityMode = useMotionArtworkStore((s) => s.qualityMode);

  const setEnabled = useMotionArtworkStore((s) => s.setEnabled);
  const setTvEnabled = useMotionArtworkStore((s) => s.setTvEnabled);
  const moveProvider = useMotionArtworkStore((s) => s.moveProvider);
  const toggleProvider = useMotionArtworkStore((s) => s.toggleProvider);
  const setAspectMode = useMotionArtworkStore((s) => s.setAspectMode);
  const moveAspect = useMotionArtworkStore((s) => s.moveAspect);
  const reorderAspect = useMotionArtworkStore((s) => s.reorderAspect);
  const setAllowVerticalInSquare = useMotionArtworkStore((s) => s.setAllowVerticalInSquare);
  const setQualityMode = useMotionArtworkStore((s) => s.setQualityMode);
  const resetOrder = useMotionArtworkStore((s) => s.resetOrder);
  const bumpCacheVersion = useMotionArtworkStore((s) => s.bumpCacheVersion);

  const [clearing, setClearing] = useState(false);
  const isSaveData = shouldSkipMotionForNetwork();

  const handleClearCache = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await api.clearMotionArtworkCache();
      bumpCacheVersion();
      onNotify('Caché de portadas animadas limpia');
    } catch {
      onNotify('No se pudo limpiar la caché de portadas');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-3.5 border-t border-[var(--am-border)] pt-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-[var(--am-text)]">
            Carátulas animadas
          </p>
          <p className="text-[12px] text-[var(--am-text-secondary)]">
            Reproduce portadas en movimiento cuando el proveedor las tenga disponibles.
          </p>
        </div>
        <Switch
          checked={enabled}
          onChange={(next) => setEnabled(next)}
          label=""
          size="sm"
          color="var(--am-accent)"
        />
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[var(--am-text)]">
            Carátulas animadas en TV
          </p>
          <p className="text-[11.5px] text-[var(--am-text-secondary)]">
            Desactivado por defecto para cuidar la memoria en Xiaomi TV Stick HD (1 GB RAM).
          </p>
        </div>
        <Switch
          checked={tvEnabled}
          onChange={(next) => setTvEnabled(next)}
          label=""
          size="sm"
          color="var(--am-accent)"
        />
      </div>

      {isSaveData && (
        <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-700 dark:text-amber-300">
          Tu navegador reporta ahorro de datos o red lenta: las carátulas animadas se omiten automáticamente.
        </p>
      )}

      {/* Priority order & per-provider toggles */}
      <div className="space-y-2 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-semibold text-[var(--am-text)]">
            Orden de prioridad de proveedores
          </p>
          <button
            type="button"
            onClick={() => {
              resetOrder();
              onNotify('Orden recomendado restablecido');
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--am-accent)] transition-colors hover:bg-[var(--am-accent-soft)]"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={2.2} />
            <span>Restablecer orden recomendado</span>
          </button>
        </div>

        <div className="space-y-1.5">
          {providerOrder.map((id, idx) => {
            const meta = MOTION_PROVIDER_LABELS[id];
            const active = enabledProviders[id];
            return (
              <div
                key={id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/8 tabular-nums text-[11px] font-bold text-[var(--am-text-secondary)] dark:bg-white/10">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`truncate text-[12.5px] font-semibold ${
                        active ? 'text-[var(--am-text)]' : 'text-[var(--am-text-tertiary)] line-through'
                      }`}
                    >
                      {meta.name}
                    </p>
                    <p className="truncate text-[11px] text-[var(--am-text-tertiary)]">
                      {meta.note}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveProvider(id, -1)}
                    aria-label={`Subir ${meta.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.2} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === providerOrder.length - 1}
                    onClick={() => moveProvider(id, 1)}
                    aria-label={`Bajar ${meta.name}`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" strokeWidth={2.2} />
                  </button>
                  <Switch
                    checked={active}
                    onChange={() => toggleProvider(id)}
                    label=""
                    size="sm"
                    color="var(--am-accent)"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Format & Quality options */}
      <div className="space-y-2.5 pt-1">
        <div className="space-y-1.5">
          <p className="text-[12.5px] font-semibold text-[var(--am-text)]">
            Formato de portada
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Formato de portada">
            {(
              [
                { id: 'auto', label: 'Automático' },
                { id: '1:1', label: 'Solo 1:1' },
                { id: '3:4', label: 'Solo 3:4' },
                { id: '9:16', label: 'Solo 9:16' },
              ] as Array<{ id: AspectMode; label: string }>
            ).map((opt) => {
              const selected = aspectMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setAspectMode(opt.id)}
                  className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                    selected
                      ? 'bg-[var(--am-accent)] text-white shadow-[0_2px_10px_rgba(250,36,60,0.28)]'
                      : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <AnimatePresence initial={false}>
            {aspectMode === 'auto' && (
              <motion.div
                key="aspect-order-list"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="pt-1.5"
                data-testid="aspect-order-panel"
              >
                <p className="mb-1.5 text-[11.5px] text-[var(--am-text-secondary)]">
                  Prioridad automática de formatos (arrastra o usa las flechas). Si ninguno está disponible, se muestra la portada estática.
                </p>
                <Reorder.Group
                  axis="y"
                  values={aspectOrder}
                  onReorder={(next) => reorderAspect(next as AspectFormat[])}
                  className="space-y-1.5"
                >
                  {aspectOrder.map((fmt, idx) => {
                    const meta = ASPECT_FORMAT_LABELS[fmt];
                    return (
                      <Reorder.Item
                        key={fmt}
                        value={fmt}
                        className="flex cursor-grab items-center justify-between gap-2 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-2.5 py-2 active:cursor-grabbing"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--am-text-tertiary)]" strokeWidth={2} />
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/8 tabular-nums text-[11px] font-bold text-[var(--am-text-secondary)] dark:bg-white/10">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[12.5px] font-semibold text-[var(--am-text)]">
                              {meta.name}
                            </p>
                            <p className="truncate text-[11px] text-[var(--am-text-tertiary)]">
                              {meta.note}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveAspect(fmt, -1)}
                            aria-label={`Subir ${meta.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.2} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === aspectOrder.length - 1}
                            onClick={() => moveAspect(fmt, 1)}
                            aria-label={`Bajar ${meta.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)] disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" strokeWidth={2.2} />
                          </button>
                        </div>
                      </Reorder.Item>
                    );
                  })}
                </Reorder.Group>
              </motion.div>
            )}
          </AnimatePresence>

          {aspectMode !== 'auto' && (
            <p className="text-[11.5px] text-[var(--am-text-secondary)]">
              Modo estricto: solo se reproduce {aspectMode}. Si no existe en ese formato, permanece la portada estática.
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-[var(--am-text)]">
              Permitir verticales en cuadro 1:1
            </p>
            <p className="text-[11.5px] text-[var(--am-text-secondary)]">
              En modo Automático, PC, álbum y TV priorizan 1:1 salvo que actives esta opción.
            </p>
          </div>
          <Switch
            checked={allowVerticalInSquare}
            onChange={(next) => setAllowVerticalInSquare(next)}
            label=""
            size="sm"
            color="var(--am-accent)"
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-[12.5px] font-semibold text-[var(--am-text)]">
            Calidad en móvil / TV
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'saver', label: 'Ahorro HLS H.264 ≤ 720p' },
                { id: 'max', label: 'Máxima MP4 HD' },
              ] as Array<{ id: 'saver' | 'max'; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setQualityMode(opt.id)}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                  qualityMode === opt.id
                    ? 'bg-[var(--am-accent)] text-white'
                    : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-1">
          <button
            type="button"
            disabled={clearing}
            onClick={() => void handleClearCache()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)] disabled:opacity-55"
          >
            {clearing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--am-accent)]" strokeWidth={2} />
            ) : (
              <Trash2 className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2} />
            )}
            <span>Limpiar caché de portadas</span>
          </button>
        </div>
      </div>
    </div>
  );
}
